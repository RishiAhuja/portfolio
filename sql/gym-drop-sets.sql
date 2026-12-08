-- Run after gym-logger.sql, before deploying the app with drop-set support.
BEGIN;

ALTER TABLE public.gym_sets
  ADD COLUMN IF NOT EXISTS drop_steps jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK (
    CASE WHEN jsonb_typeof(drop_steps) = 'array'
      THEN jsonb_array_length(drop_steps) <= 8
      ELSE false
    END
  );

CREATE OR REPLACE FUNCTION public.save_gym_workout(
  p_owner uuid, p_workout jsonb, p_base_revision uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  target_id uuid := (p_workout->>'id')::uuid;
  new_revision uuid := (p_workout->>'revision')::uuid;
  is_discarded boolean := (p_workout->>'discarded')::boolean;
  saved_revision uuid;
  inserted boolean;
  previous_drops jsonb;
BEGIN
  IF p_base_revision IS NULL THEN
    INSERT INTO public.gym_workouts (
      id, owner_id, revision, title, workout_date, started_at, completed_at,
      duration_minutes, notes, discarded
    )
    VALUES (
      target_id, p_owner, new_revision, p_workout->>'title', (p_workout->>'date')::date,
      (p_workout->>'startedAt')::timestamptz, (p_workout->>'completedAt')::timestamptz,
      (p_workout->>'durationMinutes')::integer, p_workout->>'notes', is_discarded
    )
    ON CONFLICT (id) DO NOTHING;
    inserted := FOUND;
  END IF;

  IF NOT coalesce(inserted, false) THEN
    SELECT w.revision INTO saved_revision
      FROM public.gym_workouts w WHERE w.id = target_id AND w.owner_id = p_owner
      FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('status', 'missing');
    ELSIF saved_revision = new_revision THEN
      RETURN jsonb_build_object('status', 'saved');
    ELSIF saved_revision IS DISTINCT FROM p_base_revision THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;

    UPDATE public.gym_workouts w SET
      revision = new_revision,
      title = p_workout->>'title',
      workout_date = (p_workout->>'date')::date,
      started_at = (p_workout->>'startedAt')::timestamptz,
      completed_at = (p_workout->>'completedAt')::timestamptz,
      duration_minutes = (p_workout->>'durationMinutes')::integer,
      notes = p_workout->>'notes',
      discarded = is_discarded
    WHERE w.id = target_id AND w.owner_id = p_owner;

    -- Older clients omit drop steps. Keep the saved chain for those set IDs.
    SELECT jsonb_object_agg(s.id, s.drop_steps) INTO previous_drops
    FROM public.gym_sets s
    JOIN public.gym_workout_exercises e ON e.id = s.entry_id
    WHERE e.workout_id = target_id AND s.drop_steps <> '[]'::jsonb;

    DELETE FROM public.gym_workout_exercises e WHERE e.workout_id = target_id;
  END IF;

  IF NOT is_discarded THEN
    INSERT INTO public.gym_exercises (owner_id, exercise_key, name, kind, muscle_group)
    SELECT DISTINCT ON (entry->>'key') p_owner, entry->>'key', entry->>'name', entry->>'kind', entry->>'group'
    FROM jsonb_array_elements(p_workout->'exercises') AS e(entry)
    ORDER BY entry->>'key'
    ON CONFLICT (owner_id, exercise_key) DO NOTHING;

    INSERT INTO public.gym_workout_exercises (id, workout_id, owner_id, exercise_key, position)
    SELECT (entry->>'id')::uuid, target_id, p_owner, entry->>'key', ordinal - 1
    FROM jsonb_array_elements(p_workout->'exercises') WITH ORDINALITY AS e(entry, ordinal);

    INSERT INTO public.gym_sets (id, entry_id, position, weight_kg, reps, seconds, drop_steps)
    SELECT (s.value->>'id')::uuid, (entry->>'id')::uuid, s.ordinal - 1,
      (s.value->>'weightKg')::numeric, (s.value->>'reps')::integer, (s.value->>'seconds')::integer,
      coalesce(s.value->'drops', previous_drops->(s.value->>'id'), '[]'::jsonb)
    FROM jsonb_array_elements(p_workout->'exercises') AS e(entry)
    CROSS JOIN LATERAL jsonb_array_elements(e.entry->'sets') WITH ORDINALITY AS s(value, ordinal);
  END IF;

  RETURN jsonb_build_object('status', 'saved');
END;
$$;

REVOKE ALL ON FUNCTION public.save_gym_workout(uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_gym_workout(uuid, jsonb, uuid) TO service_role;

COMMIT;
