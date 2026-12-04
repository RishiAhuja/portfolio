-- Private workout storage for the Gym tab in /admin.
BEGIN;

CREATE TABLE IF NOT EXISTS public.gym_exercises (
  owner_id uuid NOT NULL REFERENCES public.admin_users(id) ON DELETE CASCADE,
  exercise_key text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('weight', 'per_hand', 'bodyweight', 'assisted', 'time')),
  muscle_group text,
  PRIMARY KEY (owner_id, exercise_key)
);

CREATE TABLE IF NOT EXISTS public.gym_workouts (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES public.admin_users(id) ON DELETE CASCADE,
  revision uuid NOT NULL,
  title text NOT NULL,
  workout_date date NOT NULL,
  started_at timestamptz NOT NULL,
  completed_at timestamptz,
  duration_minutes integer CHECK (duration_minutes BETWEEN 1 AND 1440),
  notes text NOT NULL DEFAULT '',
  discarded boolean NOT NULL DEFAULT false,
  UNIQUE (id, owner_id)
);

CREATE INDEX IF NOT EXISTS gym_workouts_owner_date_idx
  ON public.gym_workouts (owner_id, workout_date DESC, started_at DESC, id DESC)
  WHERE NOT discarded;

CREATE TABLE IF NOT EXISTS public.gym_workout_exercises (
  id uuid PRIMARY KEY,
  workout_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  exercise_key text NOT NULL,
  position integer NOT NULL CHECK (position >= 0),
  UNIQUE (workout_id, position),
  FOREIGN KEY (workout_id, owner_id) REFERENCES public.gym_workouts(id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, exercise_key) REFERENCES public.gym_exercises(owner_id, exercise_key)
);

CREATE TABLE IF NOT EXISTS public.gym_sets (
  id uuid PRIMARY KEY,
  entry_id uuid NOT NULL REFERENCES public.gym_workout_exercises(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0),
  weight_kg numeric(7, 2) CHECK (weight_kg >= 0),
  reps integer CHECK (reps > 0),
  seconds integer CHECK (seconds > 0),
  UNIQUE (entry_id, position),
  CHECK (
    (seconds IS NOT NULL AND reps IS NULL AND weight_kg IS NULL)
    OR (seconds IS NULL AND reps IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.gym_routines (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES public.admin_users(id) ON DELETE CASCADE,
  name text NOT NULL,
  exercises jsonb NOT NULL CHECK (jsonb_typeof(exercises) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.gym_exercises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gym_workouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gym_workout_exercises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gym_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gym_routines ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.gym_exercises, public.gym_workouts, public.gym_workout_exercises,
  public.gym_sets, public.gym_routines FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gym_exercises, public.gym_workouts,
  public.gym_workout_exercises, public.gym_sets, public.gym_routines TO service_role;

-- Save a workout and its children in one transaction. The client revision makes
-- retries safe. A base revision protects changes made on another device.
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

    INSERT INTO public.gym_sets (id, entry_id, position, weight_kg, reps, seconds)
    SELECT (s.value->>'id')::uuid, (entry->>'id')::uuid, s.ordinal - 1,
      (s.value->>'weightKg')::numeric, (s.value->>'reps')::integer, (s.value->>'seconds')::integer
    FROM jsonb_array_elements(p_workout->'exercises') AS e(entry)
    CROSS JOIN LATERAL jsonb_array_elements(e.entry->'sets') WITH ORDINALITY AS s(value, ordinal);
  END IF;

  RETURN jsonb_build_object('status', 'saved');
END;
$$;

REVOKE ALL ON FUNCTION public.save_gym_workout(uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_gym_workout(uuid, jsonb, uuid) TO service_role;

COMMIT;
