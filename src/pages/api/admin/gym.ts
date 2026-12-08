import type { APIRoute } from 'astro';
import { requireAdminSession } from '../../../lib/api-auth';
import {
  exerciseKey, MAX_GYM_DROPS, MUSCLE_GROUPS, supportsGymDrops, TRACKING, type GymDrop, type GymExercise, type GymKind, type GymRoutine,
  type GymWorkout, type GymSet,
} from '../../../lib/gym';
import { getSupabaseAdmin } from '../../../lib/supabase-admin';

export const prerender = false;

const PAGE_SIZE = 30;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const isWorkoutDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const workoutFields = `
  id, revision, title, workout_date, started_at, completed_at, duration_minutes, notes, discarded,
  gym_workout_exercises (
    id, position, gym_exercises (name, kind, muscle_group),
    gym_sets (id, position, weight_kg, reps, seconds, drop_steps)
  )
`;

type ExerciseRow = { name: string; kind: GymKind; muscle_group: GymExercise['group'] };
type SetRow = {
  id: string; position: number; weight_kg: number | null; reps: number | null; seconds: number | null;
  drop_steps: GymDrop[];
};
type WorkoutRow = {
  id: string; revision: string; title: string; workout_date: string; started_at: string;
  completed_at: string | null; duration_minutes: number | null; notes: string; discarded: boolean;
  gym_workout_exercises: {
    id: string; position: number; gym_exercises: ExerciseRow; gym_sets: SetRow[];
  }[];
};

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
});

const unauthorized = () => response({ error: 'Sign in again to sync your workouts.' }, 401);
const unavailable = () => response({ error: 'Gym storage is temporarily unavailable.' }, 503);
const invalid = () => response({ error: 'Check the workout details and try again.' }, 400);

function readExercise(row: ExerciseRow): GymExercise {
  return { name: row.name, kind: row.kind, group: row.muscle_group };
}

function readWorkout(row: WorkoutRow): GymWorkout {
  return {
    id: row.id, revision: row.revision, title: row.title, date: row.workout_date,
    startedAt: row.started_at, completedAt: row.completed_at, durationMinutes: row.duration_minutes,
    notes: row.notes, discarded: row.discarded,
    exercises: row.gym_workout_exercises.sort((a, b) => a.position - b.position).map(entry => ({
      ...readExercise(entry.gym_exercises),
      id: entry.id,
      sets: entry.gym_sets.sort((a, b) => a.position - b.position).map(set => ({
        id: set.id, weightKg: set.weight_kg, reps: set.reps, seconds: set.seconds, drops: set.drop_steps,
      })),
    })),
  };
}

export const GET: APIRoute = async ({ request, url }) => {
  const session = await requireAdminSession(request);
  if (!session) return unauthorized();

  const db = getSupabaseAdmin();
  const workouts = () => db.from('gym_workouts').select(workoutFields).eq('owner_id', session.admin_id);
  const id = url.searchParams.get('id');
  if (id !== null) {
    if (!UUID.test(id)) return invalid();
    const { data, error } = await workouts().eq('id', id).maybeSingle().overrideTypes<WorkoutRow, { merge: false }>();
    return error ? unavailable() : response({ workout: data ? readWorkout(data) : null });
  }

  const offset = Number(url.searchParams.get('offset') ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) return invalid();
  const date = url.searchParams.get('date');
  if (date !== null && !isWorkoutDate(date)) return invalid();

  const completed = workouts().eq('discarded', false).not('completed_at', 'is', null);
  const historyQuery = (date === null ? completed : completed.eq('workout_date', date))
    .order('workout_date', { ascending: false }).order('started_at', { ascending: false })
    .order('id', { ascending: false }).range(offset, offset + PAGE_SIZE).overrideTypes<WorkoutRow[], { merge: false }>();

  if (date !== null || offset > 0) {
    const { data, error } = await historyQuery;
    if (error) return unavailable();
    return response({
      workouts: data.slice(0, PAGE_SIZE).map(readWorkout),
      nextOffset: data.length > PAGE_SIZE ? offset + PAGE_SIZE : null,
    });
  }

  const [history, active, library, routines] = await Promise.all([
    historyQuery,
    workouts().eq('discarded', false).is('completed_at', null).order('started_at', { ascending: false }).overrideTypes<WorkoutRow[], { merge: false }>(),
    db.from('gym_exercises').select('name, kind, muscle_group').eq('owner_id', session.admin_id).order('name')
      .overrideTypes<ExerciseRow[], { merge: false }>(),
    db.from('gym_routines').select('id, name, exercises').eq('owner_id', session.admin_id)
      .order('created_at', { ascending: false }).overrideTypes<GymRoutine[], { merge: false }>(),
  ]);
  if (history.error || active.error || library.error || routines.error) return unavailable();
  return response({
    workouts: [...active.data, ...history.data.slice(0, PAGE_SIZE)].map(readWorkout),
    exercises: library.data.map(readExercise),
    routines: routines.data,
    nextOffset: history.data.length > PAGE_SIZE ? PAGE_SIZE : null,
  });
};

const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const isInteger = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

function exerciseFrom(input: Partial<GymExercise> | null | undefined): GymExercise | null {
  if (!input || typeof input.name !== 'string' || !Object.hasOwn(TRACKING, input.kind ?? '')) return null;
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (!name || name.length > 80 || (input.group !== null && !MUSCLE_GROUPS.includes(input.group!))) return null;
  return { name, kind: input.kind!, group: input.group ?? null };
}

const isWeight = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10000 &&
  Math.abs(value * 100 - Math.round(value * 100)) < 0.000001;

function validSet(set: GymSet, kind: GymKind): boolean {
  if (!set || !isId(set.id)) return false;
  if (set.drops !== undefined && (!Array.isArray(set.drops) || set.drops.length > MAX_GYM_DROPS ||
      (set.drops.length > 0 && !supportsGymDrops(kind)) ||
      !set.drops.every(drop => drop && isWeight(drop.weightKg) && isInteger(drop.reps, 1, 10000)))) return false;
  if (kind === 'time') return set.weightKg === null && set.reps === null && isInteger(set.seconds, 1, 86400);
  if (set.seconds !== null || !isInteger(set.reps, 1, 10000)) return false;
  if (kind === 'bodyweight') return set.weightKg === null;
  return isWeight(set.weightKg);
}

const isTimestamp = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value));

function workoutFrom(input: GymWorkout | undefined) {
  if (!input || !isId(input.id) || !isId(input.revision) ||
    typeof input.title !== 'string' || !input.title.trim() || input.title.length > 80 ||
    !isWorkoutDate(input.date) ||
    !isTimestamp(input.startedAt) ||
    (input.completedAt !== null && (!isTimestamp(input.completedAt) || Date.parse(input.completedAt) < Date.parse(input.startedAt))) ||
    (input.durationMinutes !== null && !isInteger(input.durationMinutes, 1, 1440)) ||
    typeof input.notes !== 'string' || input.notes.length > 2000 || typeof input.discarded !== 'boolean' ||
    !Array.isArray(input.exercises) || input.exercises.length > 50) return null;

  const ids = new Set<string>();
  const exercises = [];
  for (const entry of input.exercises) {
    const exercise = exerciseFrom(entry);
    if (!exercise || !isId(entry.id) || ids.has(entry.id) || !Array.isArray(entry.sets) || entry.sets.length > 100) return null;
    ids.add(entry.id);
    const sets = [];
    for (const set of entry.sets) {
      if (!validSet(set, exercise.kind) || ids.has(set.id)) return null;
      ids.add(set.id);
      sets.push({
        id: set.id, weightKg: set.weightKg, reps: set.reps, seconds: set.seconds,
        // A client built before drop sets can still edit a workout. An explicit
        // empty array clears drop steps, while an omitted field leaves them intact.
        drops: set.drops?.map(({ weightKg, reps }) => ({ weightKg, reps })),
      });
    }
    exercises.push({ ...exercise, id: entry.id, key: exerciseKey(exercise), sets });
  }
  if (ids.size > 500) return null;
  return { ...input, title: input.title.trim(), exercises };
}

export const POST: APIRoute = async ({ request }) => {
  const session = await requireAdminSession(request);
  if (!session) return unauthorized();

  const body = await request.json().catch(() => null);
  const workout = workoutFrom(body?.workout);
  if (!workout || (body.baseRevision !== null && !isId(body.baseRevision))) return invalid();

  const { data, error } = await getSupabaseAdmin().rpc('save_gym_workout', {
    p_owner: session.admin_id, p_workout: workout, p_base_revision: body.baseRevision,
  });
  if (error) return unavailable();
  if (data?.status !== 'saved') return response({ error: 'This workout changed on another device.' }, 409);
  return response({ saved: true });
};

export const PUT: APIRoute = async ({ request }) => {
  const session = await requireAdminSession(request);
  if (!session) return unauthorized();

  const routine = await request.json().catch(() => null) as GymRoutine | null;
  if (!routine || !isId(routine.id) || typeof routine.name !== 'string' || !routine.name.trim() ||
    routine.name.length > 80 || !Array.isArray(routine.exercises) ||
    !routine.exercises.length || routine.exercises.length > 50) return invalid();
  const exercises = routine.exercises.map(exerciseFrom);
  if (exercises.some(exercise => exercise === null)) return invalid();

  const { error } = await getSupabaseAdmin().from('gym_routines').upsert({
    id: routine.id, owner_id: session.admin_id, name: routine.name.trim(), exercises,
  }, { onConflict: 'id', ignoreDuplicates: true });
  return error ? unavailable() : response({ saved: true });
};

export const DELETE: APIRoute = async ({ request, url }) => {
  const session = await requireAdminSession(request);
  if (!session) return unauthorized();

  const id = url.searchParams.get('routine');
  if (!isId(id)) return invalid();
  const { error } = await getSupabaseAdmin().from('gym_routines').delete().eq('owner_id', session.admin_id).eq('id', id);
  return error ? unavailable() : response({ saved: true });
};
