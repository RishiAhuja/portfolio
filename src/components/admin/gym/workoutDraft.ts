import {
  MAX_GYM_DROPS, supportsGymDrops, type GymDrop, type GymEntry, type GymExercise, type GymSet, type GymWorkout,
} from '../../../lib/gym';

export type DropDraft = { id: string; weight: string; reps: string };

export type SetBatch = {
  id: string;
  ids: string[];
  sets: string;
  reps: string;
  weight: string;
  minutes: string;
  seconds: string;
  drops?: DropDraft[];
};

export type ExerciseDraft = GymExercise & { id: string; batches: SetBatch[] };

export type WorkoutDraft = {
  base: GymWorkout;
  title: string;
  date: string;
  duration: string;
  notes: string;
  exercises: ExerciseDraft[];
};

export function emptyBatch(): SetBatch {
  return { id: crypto.randomUUID(), ids: [], sets: '1', reps: '', weight: '', minutes: '', seconds: '' };
}

function sameSet(a: GymSet, b: GymSet) {
  const aDrops = a.drops ?? [];
  const bDrops = b.drops ?? [];
  return a.reps === b.reps && a.weightKg === b.weightKg && a.seconds === b.seconds &&
    aDrops.length === bDrops.length &&
    aDrops.every((drop, index) => drop.reps === bDrops[index].reps && drop.weightKg === bDrops[index].weightKg);
}

export function groupSets(sets: GymSet[]): GymSet[][] {
  const groups: GymSet[][] = [];
  for (const set of sets) {
    const lastGroup = groups.at(-1);
    if (lastGroup && sameSet(lastGroup[0], set)) lastGroup.push(set);
    else groups.push([set]);
  }
  return groups;
}

export function batchSets(sets: GymSet[], keepIds = true): SetBatch[] {
  if (!sets.length) return [emptyBatch()];

  return groupSets(sets).map(group => {
    const set = group[0];
    const ids = group.map(item => keepIds ? item.id : crypto.randomUUID());
    return {
      id: ids[0],
      ids,
      sets: String(ids.length),
      reps: set.reps?.toString() ?? '',
      weight: set.weightKg?.toString() ?? '',
      minutes: set.seconds === null ? '' : String(Math.floor(set.seconds / 60)),
      seconds: set.seconds === null ? '' : String(set.seconds % 60),
      drops: set.drops?.map(drop => ({
        id: crypto.randomUUID(), weight: String(drop.weightKg), reps: String(drop.reps),
      })),
    };
  });
}

export function beginWorkoutDraft(base: GymWorkout): WorkoutDraft {
  return {
    base,
    title: base.title,
    date: base.date,
    duration: base.durationMinutes?.toString() ?? '',
    notes: base.notes,
    exercises: base.exercises.map(({ id, name, kind, group, sets }) => ({
      id, name, kind, group, batches: batchSets(sets),
    })),
  };
}

const integer = (value: string, min: number, max: number) =>
  /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max;

export function hasBatchInput(batch: SetBatch) {
  return Boolean(batch.drops?.length) || batch.sets !== '1' || Boolean(batch.reps.trim() || batch.weight.trim() || batch.minutes.trim() || batch.seconds.trim());
}

function parseWeight(value: string) {
  const weight = value.trim().replace(',', '.');
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(weight) || Number(weight) > 10000) return null;
  return Number(weight);
}

function measurements(batch: SetBatch, kind: GymExercise['kind']): Omit<GymSet, 'id'> | null {
  if (kind === 'time') {
    const seconds = Number(batch.minutes) * 60 + Number(batch.seconds);
    if ((batch.minutes !== '' && !integer(batch.minutes, 0, 1440)) ||
        (batch.seconds !== '' && !integer(batch.seconds, 0, 59)) ||
        seconds < 1 || seconds > 86400) return null;
    return { reps: null, weightKg: null, seconds };
  }

  if (!integer(batch.reps, 1, 10000)) return null;
  if (kind === 'bodyweight') return { reps: Number(batch.reps), weightKg: null, seconds: null };
  const weightKg = parseWeight(batch.weight);
  if (weightKg === null) return null;
  return { reps: Number(batch.reps), weightKg, seconds: null };
}

export function workoutFromDraft(draft: WorkoutDraft):
  { workout: GymWorkout; error?: never } | { error: string; workout?: never } {
  if (draft.duration && !integer(draft.duration, 1, 1440)) {
    return { error: 'Enter a workout duration between 1 and 1,440 minutes.' };
  }

  const exercises: GymEntry[] = [];
  for (const { batches, ...exercise } of draft.exercises) {
    const sets: GymSet[] = [];
    for (const [index, batch] of batches.entries()) {
      if (!hasBatchInput(batch)) continue;
      if (!integer(batch.sets, 1, 100) || sets.length + Number(batch.sets) > 100) {
        return { error: `${exercise.name}, row ${index + 1}. Enter a set count of 1 to 100, with at most 100 sets per exercise.` };
      }
      const values = measurements(batch, exercise.kind);
      if (!values) {
        return { error: `${exercise.name}, row ${index + 1}. Check the ${exercise.kind === 'time' ? 'duration' : exercise.kind === 'bodyweight' ? 'reps' : 'reps and weight'}.` };
      }
      const draftDrops = batch.drops ?? [];
      const drops: GymDrop[] = [];
      if (draftDrops.length > MAX_GYM_DROPS || (draftDrops.length && !supportsGymDrops(exercise.kind))) {
        return { error: `${exercise.name}, row ${index + 1}. Check the drop steps.` };
      }
      for (const [dropIndex, drop] of draftDrops.entries()) {
        const weightKg = parseWeight(drop.weight);
        if (weightKg === null || !integer(drop.reps, 1, 10000)) {
          return { error: `${exercise.name}, row ${index + 1}, drop ${dropIndex + 1}. Enter the weight and reps.` };
        }
        drops.push({ weightKg, reps: Number(drop.reps) });
      }
      for (let index = 0; index < Number(batch.sets); index += 1) {
        sets.push({ id: batch.ids[index] ?? crypto.randomUUID(), ...values, drops });
      }
    }
    if (sets.length) exercises.push({ ...exercise, sets });
  }

  if (!exercises.length) return { error: 'Enter at least one set to save your workout.' };
  const items = exercises.reduce((count, exercise) => count + exercise.sets.length + 1, 0);
  if (items > 500) return { error: 'This workout has too many sets. Save up to 500 sets and exercises combined.' };

  return { workout: {
    ...draft.base,
    title: draft.title.trim() || 'Workout',
    date: draft.date,
    durationMinutes: draft.duration ? Number(draft.duration) : null,
    notes: draft.notes,
    completedAt: draft.base.completedAt ?? new Date().toISOString(),
    exercises,
  } };
}
