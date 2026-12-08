import { displayDate, exerciseKey, supportsGymDrops, type GymWorkout } from '../../../lib/gym';

type ExerciseSummary = { name: string; sets: number; reps: number; volume: number };

const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const count = (value: number, noun: string) => `${number.format(value)} ${noun}${value === 1 ? '' : 's'}`;

export function summarizeGymDay(date: string, saved: GymWorkout[], pending: GymWorkout[]) {
  const workouts = new Map(saved.map(workout => [workout.id, workout]));
  for (const workout of pending) workouts.set(workout.id, workout);

  const exercises = new Map<string, ExerciseSummary>();
  for (const workout of workouts.values()) {
    if (workout.date !== date || !workout.completedAt || workout.discarded) continue;
    for (const exercise of workout.exercises) {
      if (!exercise.sets.length) continue;
      const key = exerciseKey(exercise);
      const stats = exercises.get(key) ?? { name: exercise.name, sets: 0, reps: 0, volume: 0 };
      const countsWeight = supportsGymDrops(exercise.kind);
      const hands = exercise.kind === 'per_hand' ? 2 : 1;
      stats.sets += exercise.sets.length;

      for (const set of exercise.sets) {
        const reps = set.reps ?? 0;
        stats.reps += reps;
        if (!countsWeight) continue;

        // Sum in hundredths of a kilogram so decimal weights round consistently.
        stats.volume += Math.round((set.weightKg ?? 0) * 100) * reps * hands;
        for (const drop of set.drops ?? []) {
          stats.reps += drop.reps;
          stats.volume += Math.round(drop.weightKg * 100) * drop.reps * hands;
        }
      }
      exercises.set(key, stats);
    }
  }

  const items = Array.from(exercises.values());
  const totalSets = items.reduce((total, item) => total + item.sets, 0);
  const totalReps = items.reduce((total, item) => total + item.reps, 0);
  const volumeKg = items.reduce((total, item) => total + item.volume, 0) / 100;
  return { date, exercises: items, totalSets, totalReps, volumeKg };
}

type GymDay = ReturnType<typeof summarizeGymDay>;

export function gymDayCardText(day: GymDay) {
  return {
    date: displayDate(day.date),
    headline: day.volumeKg > 0 ? `${number.format(day.volumeKg)} kg` : count(day.totalSets, 'set'),
    label: day.volumeKg > 0 ? 'Training volume' : 'Sets logged',
    details: [
      count(day.exercises.length, 'exercise'),
      day.volumeKg > 0 ? count(day.totalSets, 'set') : null,
      day.totalReps ? count(day.totalReps, 'rep') : null,
    ].filter(Boolean).join(' · '),
    exercises: day.exercises.map(exercise => ({
      name: exercise.name,
      details: [
        count(exercise.sets, 'set'),
        exercise.volume > 0 ? `${number.format(exercise.volume / 100)} kg` :
          exercise.reps > 0 ? count(exercise.reps, 'rep') : null,
      ].filter(Boolean).join(' · '),
    })),
  };
}

export const gymCardFormats = ['portrait', 'landscape'] as const;
export type GymCardFormat = typeof gymCardFormats[number];

const ink = '#242832';
const muted = '#56606a';
const paper = '#faf8f3';
const headlineInk = '#183751';
const rule = '#dddcd6';
const font = (size: number, weight = 400) => `${weight} ${size}px Athletics, system-ui, sans-serif`;

function wrapText(context: CanvasRenderingContext2D, value: string, width: number) {
  const lines: string[] = [];
  let line = '';
  for (const word of value.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (context.measureText(candidate).width <= width) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const letter of word) {
      if (line && context.measureText(line + letter).width > width) {
        lines.push(line);
        line = '';
      }
      line += letter;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function renderGymDayCard(day: GymDay, format: GymCardFormat) {
  const landscape = format === 'landscape';
  const card = gymDayCardText(day);
  const art = new Image();
  art.src = '/images/gym/dumbbell.webp';
  await Promise.all([
    art.decode(),
    Promise.allSettled([document.fonts.load(font(34)), document.fonts.load(font(120, 600))]),
  ]);

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is unavailable');

  const margin = 76;
  const contentTop = 166;
  const summaryHeight = 245;
  const exerciseHeadingHeight = 62;
  const listLeft = landscape ? 610 : margin;
  const portraitGap = 52;
  const columnGap = 62;
  const exerciseCount = Math.max(1, card.exercises.length);
  // Long landscape lists get more columns before the type needs to change size.
  const columnCount = landscape ? Math.ceil(Math.sqrt(exerciseCount / 7)) : 1;
  const minWidth = landscape
    ? Math.max(1400, listLeft + columnCount * 630 + (columnCount - 1) * columnGap + margin)
    : Math.min(1080, 668 + 48 * exerciseCount);
  const columnWidth = (minWidth - listLeft - margin - (columnCount - 1) * columnGap) / columnCount;
  const perColumn = Math.ceil(exerciseCount / columnCount);
  const rows = card.exercises.map(exercise => {
    context.font = font(28);
    const detailWidth = Math.min(295, context.measureText(exercise.details).width);
    context.font = font(34, 600);
    const lines = wrapText(context, exercise.name, columnWidth - detailWidth - 32);
    return { ...exercise, lines, height: 78 + (lines.length - 1) * 42 };
  });
  const columns = Array.from({ length: columnCount }, (_, index) => rows.slice(index * perColumn, (index + 1) * perColumn));
  const listHeight = exerciseHeadingHeight +
    Math.max(...columns.map(column => column.reduce((total, row) => total + row.height, 0)));
  const contentHeight = landscape ? Math.max(summaryHeight, listHeight) : summaryHeight + portraitGap + listHeight;
  const summaryTop = landscape ? contentTop + (contentHeight - summaryHeight) / 2 : contentTop;
  const listTop = landscape ? contentTop + (contentHeight - listHeight) / 2 : contentTop + summaryHeight + portraitGap;
  const footerHeight = 94;
  const fittedHeight = contentTop + contentHeight + 24 + footerHeight;
  const height = landscape ? fittedHeight : Math.max(minWidth + 30, fittedHeight);
  const width = landscape ? Math.max(minWidth, height + 48) : minWidth;
  canvas.width = width;
  canvas.height = height;
  const right = width - margin;
  const columnStep = (right - listLeft + columnGap) / columnCount;

  const text = (value: string, x: number, y: number, size: number, {
    weight = 400, color = ink, align = 'left', maxWidth,
  }: { weight?: number; color?: string; align?: CanvasTextAlign; maxWidth?: number } = {}) => {
    context.font = font(size, weight);
    context.fillStyle = color;
    context.textAlign = align;
    if (maxWidth !== undefined) {
      const measured = context.measureText(value).width;
      if (measured > maxWidth) context.font = font(Math.floor(size * maxWidth / measured), weight);
    }
    context.fillText(value, x, y);
  };

  const divider = (left: number, y: number) => {
    context.fillStyle = rule;
    context.fillRect(left, y, right - left, 2);
  };

  context.fillStyle = paper;
  context.fillRect(0, 0, width, height);
  text('Workout log', margin, 92, 28, { weight: 600 });
  text(card.date, right, 92, 28, { color: muted, align: 'right' });

  const summaryWidth = landscape ? listLeft - margin - 70 : right - margin;
  const valueY = summaryTop + 166;
  const unitBoundary = card.headline.lastIndexOf(' ');
  const value = card.headline.slice(0, unitBoundary);
  const unit = card.headline.slice(unitBoundary + 1);
  const numberSize = landscape ? 117 : 138;
  const unitSize = 45;
  const unitGap = 17;
  context.font = font(numberSize, 600);
  const valueWidth = context.measureText(value).width;
  context.font = font(unitSize);
  const unitWidth = context.measureText(unit).width;
  const scale = Math.min(1, (summaryWidth - unitGap) / (valueWidth + unitWidth));
  text(card.label, margin, summaryTop + 29, 28, { color: muted });
  text(value, margin, valueY, Math.floor(numberSize * scale), { weight: 600, color: headlineInk });
  const unitX = margin + context.measureText(value).width + unitGap;
  text(unit, unitX, valueY, Math.floor(unitSize * scale), { color: muted });
  text(card.details, margin, valueY + 56, 29, { color: muted, maxWidth: summaryWidth });

  text('Exercises', listLeft, listTop + 29, 28, { weight: 600 });
  divider(listLeft, listTop + 49);
  for (const [index, column] of columns.entries()) {
    const left = listLeft + index * columnStep;
    const end = left + columnStep - columnGap;
    let top = listTop + exerciseHeadingHeight;
    for (const row of column) {
      for (const [lineIndex, line] of row.lines.entries()) {
        text(line, left, top + 48 + lineIndex * 42, 34, { weight: 600 });
      }
      text(row.details, end, top + 48, 28, { color: muted, align: 'right', maxWidth: 295 });
      top += row.height;
    }
  }

  const footerTop = height - footerHeight;
  divider(margin, footerTop);
  if (day.volumeKg > 0) text('Logged weight × reps', margin, footerTop + 55, 25, { color: muted });
  const stampWidth = 89;
  const stampHeight = stampWidth * art.naturalHeight / art.naturalWidth;
  context.drawImage(art, right - stampWidth, footerTop + (footerHeight - stampHeight) / 2, stampWidth, stampHeight);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(result => result ? resolve(result) : reject(new Error('Could not export the image')), 'image/png');
  });
  return { file: new File([blob], `gym-${day.date}-${format}.png`, { type: 'image/png' }), width, height };
}
