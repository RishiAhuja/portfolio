export const TRACKING = {
  weight: 'Weight + reps',
  per_hand: 'Weight per hand + reps',
  bodyweight: 'Reps only',
  assisted: 'Assistance + reps',
  time: 'Time',
} as const;

export type GymKind = keyof typeof TRACKING;

export const MUSCLE_GROUPS = [
  'Chest', 'Back', 'Legs', 'Shoulders', 'Biceps', 'Triceps', 'Core', 'Cardio',
] as const;

export type GymGroup = typeof MUSCLE_GROUPS[number];

export type GymExercise = { name: string; kind: GymKind; group: GymGroup | null };

export const MAX_GYM_DROPS = 8;
export const supportsGymDrops = (kind: GymKind) => kind === 'weight' || kind === 'per_hand';

export type GymDrop = { weightKg: number; reps: number };

export type GymSet = {
  id: string;
  weightKg: number | null;
  reps: number | null;
  seconds: number | null;
  drops?: GymDrop[];
};

export type GymEntry = GymExercise & { id: string; sets: GymSet[] };

export type GymWorkout = {
  id: string;
  revision: string | null;
  title: string;
  date: string;
  startedAt: string;
  completedAt: string | null;
  durationMinutes: number | null;
  notes: string;
  discarded: boolean;
  exercises: GymEntry[];
};

export type GymRoutine = { id: string; name: string; exercises: GymExercise[] };

export type GymLibrary = {
  workouts: GymWorkout[];
  routines: GymRoutine[];
  exercises: GymExercise[];
  nextOffset: number | null;
};

export const exerciseKey = ({ name, kind }: GymExercise) =>
  `${kind}:${name.trim().replace(/\s+/g, ' ').toLowerCase()}`;

export const today = () => {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
};

export const displayDate = (date: string) =>
  new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${date}T00:00:00Z`));

export const setCount = (workout: GymWorkout) =>
  workout.exercises.reduce((count, entry) => count + entry.sets.length, 0);

export const setCountLabel = (workout: GymWorkout) => {
  const count = setCount(workout);
  return `${count} ${count === 1 ? 'set' : 'sets'}`;
};

export const formatSet = ({ weightKg, reps, seconds, drops }: GymSet, kind: GymKind) => {
  if (seconds !== null) {
    if (seconds < 60) return `${seconds}s`;
    return seconds % 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds / 60}m`;
  }
  if (weightKg === null) return `${reps} reps`;
  const qualifier = kind === 'per_hand' ? ' per hand' : kind === 'assisted' ? ' assisted' : '';
  return [`${weightKg} kg${qualifier} × ${reps}`,
    ...(drops ?? []).map(drop => `${drop.weightKg} kg${qualifier} × ${drop.reps}`),
  ].join(' → ');
};

export const starterExercises: GymExercise[] = [
  { name: 'Assisted pull-up', kind: 'assisted', group: 'Back' },
  { name: 'Barbell bench press', kind: 'weight', group: 'Chest' },
  { name: 'Barbell squat', kind: 'weight', group: 'Legs' },
  { name: 'Cable row', kind: 'weight', group: 'Back' },
  { name: 'Dumbbell curl', kind: 'per_hand', group: 'Biceps' },
  { name: 'Dumbbell lateral raise', kind: 'per_hand', group: 'Shoulders' },
  { name: 'Dumbbell shoulder press', kind: 'per_hand', group: 'Shoulders' },
  { name: 'Incline dumbbell press', kind: 'per_hand', group: 'Chest' },
  { name: 'Lat pulldown', kind: 'weight', group: 'Back' },
  { name: 'Leg curl', kind: 'weight', group: 'Legs' },
  { name: 'Leg extension', kind: 'weight', group: 'Legs' },
  { name: 'Leg press', kind: 'weight', group: 'Legs' },
  { name: 'Plank', kind: 'time', group: 'Core' },
  { name: 'Pull-up', kind: 'bodyweight', group: 'Back' },
  { name: 'Push-up', kind: 'bodyweight', group: 'Chest' },
  { name: 'Romanian deadlift', kind: 'weight', group: 'Legs' },
  { name: 'Treadmill', kind: 'time', group: 'Cardio' },
  { name: 'Triceps pushdown', kind: 'weight', group: 'Triceps' },
];
