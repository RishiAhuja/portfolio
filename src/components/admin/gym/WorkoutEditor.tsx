import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Check, ChevronRight, Clock3, Ellipsis, Plus } from 'lucide-react';
import {
  displayDate, exerciseKey, formatSet, setCount, today, TRACKING, type GymEntry,
  type GymExercise, type GymKind, type GymSet, type GymWorkout,
} from '../../../lib/gym';
import ExercisePicker from './ExercisePicker';
import GymDialog from './GymDialog';

type SetValues = Omit<GymSet, 'id'>;

function SetForm({ kind, suggested, submit, label }: {
  kind: GymKind;
  suggested?: SetValues;
  submit: (values: SetValues) => void;
  label: string;
}) {
  const [weight, setWeight] = useState<string>();
  const [reps, setReps] = useState<string>();
  const [minutes, setMinutes] = useState<string>();
  const [seconds, setSeconds] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  const timed = kind === 'time';
  const weighted = !timed && kind !== 'bodyweight';
  const weightValue = weight ?? suggested?.weightKg?.toString() ?? '';
  const repValue = reps ?? suggested?.reps?.toString() ?? '';
  const suggestedSeconds = suggested?.seconds ?? 0;
  const minuteValue = minutes ?? (suggestedSeconds ? String(Math.floor(suggestedSeconds / 60)) : '');
  const secondValue = seconds ?? (suggestedSeconds ? String(suggestedSeconds % 60) : '');

  const log = (event: FormEvent) => {
    event.preventDefault();
    const enteredWeight = weightValue.trim().replace(',', '.');
    const load = Number(enteredWeight);
    const count = Number(repValue);
    const duration = Number(minuteValue) * 60 + Number(secondValue);
    if ((weighted && (!/^\d+(?:\.\d{1,2})?$/.test(enteredWeight) || load > 10000)) ||
      (!timed && (!Number.isInteger(count) || count < 1 || count > 10000)) ||
      (timed && (!/^\d*$/.test(minuteValue) || !/^\d*$/.test(secondValue) || Number(secondValue) > 59 || duration < 1 || duration > 86400))) {
      setInvalid(true);
      return;
    }
    submit({ weightKg: weighted ? load : null, reps: timed ? null : count, seconds: timed ? duration : null });
    setInvalid(false);
  };

  return (
    <form className="gym-set-form" onSubmit={log}>
      <div className="gym-set-fields">
        {weighted && <label>{kind === 'per_hand' ? 'kg / hand' : kind === 'assisted' ? 'Assistance (kg)' : 'Weight (kg)'}
          <input inputMode="decimal" value={weightValue} placeholder="0" required maxLength={8}
            onChange={event => setWeight(event.target.value)} onFocus={event => event.target.select()} /></label>}
        {timed ? <>
          <label>Minutes<input inputMode="numeric" value={minuteValue} placeholder="0" maxLength={4}
            onChange={event => setMinutes(event.target.value)} onFocus={event => event.target.select()} /></label>
          <label>Seconds<input inputMode="numeric" value={secondValue} placeholder="0" maxLength={2}
            onChange={event => setSeconds(event.target.value)} onFocus={event => event.target.select()} /></label>
        </> : <label>Reps<input inputMode="numeric" value={repValue} placeholder="10" required maxLength={5}
            onChange={event => setReps(event.target.value)} onFocus={event => event.target.select()} /></label>}
      </div>
      {invalid && <p className="gym-error" role="alert">{timed ? 'Enter a time with fewer than 60 seconds.' : 'Enter valid reps and, if needed, weight to two decimal places.'}</p>}
      <button className="gym-button gym-primary gym-log-button"><Check size={18} />{label}</button>
    </form>
  );
}

function RestTimer() {
  const [until, setUntil] = useState(0);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (!until) return;
    const update = () => {
      const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(seconds);
      if (!seconds) setUntil(0);
    };
    const interval = window.setInterval(update, 250);
    return () => window.clearInterval(interval);
  }, [until]);

  return (
    <button type="button" className="gym-button gym-quiet gym-rest" onClick={() => {
      setLeft(until ? 0 : 90);
      setUntil(until ? 0 : Date.now() + 90000);
    }} aria-label={until ? 'Stop rest timer' : 'Start a 90 second rest timer'}>
      <Clock3 size={17} /> {until ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Rest'}
    </button>
  );
}

function WorkoutDetails({ workout, update, close }: {
  workout: GymWorkout;
  update: (workout: GymWorkout) => boolean;
  close: () => void;
}) {
  return (
    <GymDialog title="Workout details" close={close}>
      <form className="gym-form" onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const title = String(fields.get('title') ?? '').trim();
        if (!title) return;
        const duration = fields.get('duration');
        if (update({
          ...workout,
          title,
          date: String(fields.get('date')),
          notes: String(fields.get('notes') ?? ''),
          durationMinutes: duration ? Number(duration) : null,
        })) close();
      }}>
        <label>Name<input name="title" defaultValue={workout.title} required maxLength={80} /></label>
        <label>Date<input type="date" name="date" defaultValue={workout.date}
          min="1900-01-01" max={today()} required /></label>
        <label>Minutes <small>Optional</small><input type="number" name="duration" inputMode="numeric"
          min={1} max={1440} defaultValue={workout.durationMinutes ?? ''} /></label>
        <label>Private notes <small>Optional</small><textarea name="notes" rows={3}
          defaultValue={workout.notes} maxLength={2000} /></label>
        <button className="gym-button gym-primary">Save details</button>
      </form>
    </GymDialog>
  );
}

export default function WorkoutEditor({ workout, history, library, recent, update, close, saveRoutine }: {
  workout: GymWorkout;
  history: GymWorkout[];
  library: GymExercise[];
  recent: GymExercise[];
  update: (workout: GymWorkout) => boolean;
  close: () => void;
  saveRoutine: () => void;
}) {
  const [entryId, setEntryId] = useState<string | undefined>(() =>
    [...workout.exercises].reverse().find(item => item.sets.length)?.id ?? workout.exercises[0]?.id);
  const [picker, setPicker] = useState<'add' | 'swap'>();
  const [dialog, setDialog] = useState<'details' | 'actions' | 'discard'>();
  const [editing, setEditing] = useState<GymSet>();
  const [undo, setUndo] = useState<{ entryId: string; id: string }>();
  const entry = workout.exercises.find(item => item.id === entryId) ?? workout.exercises[0];
  const after = entry ? workout.exercises[workout.exercises.indexOf(entry) + 1] : undefined;
  const previous = entry && history.filter(item => item.id !== workout.id &&
    (item.date < workout.date || (item.date === workout.date && Date.parse(item.startedAt) < Date.parse(workout.startedAt))))
    .flatMap(item => item.exercises).find(item => exerciseKey(item) === exerciseKey(entry) && item.sets.length);
  const lastSet = previous?.sets[entry?.sets.length ?? 0] ?? previous?.sets.at(-1);
  const suggestion = entry?.sets.at(-1) ?? lastSet;
  const count = setCount(workout);
  const totalEntriesAndSets = count + workout.exercises.length;

  const updateEntry = (updated: GymEntry) => update({
    ...workout,
    exercises: workout.exercises.map(item => item.id === updated.id ? updated : item),
  });

  const addExercise = (exercise: GymExercise) => {
    const added = { ...exercise, id: crypto.randomUUID(), sets: [] };
    const saved = picker === 'swap' && entry
      ? updateEntry({ ...added, id: entry.id })
      : update({ ...workout, exercises: [...workout.exercises, added] });
    if (saved) {
      setEntryId(picker === 'swap' ? entry?.id : added.id);
      setPicker(undefined);
    }
  };

  const removeExercise = () => {
    if (!entry) return;
    if (update({ ...workout, exercises: workout.exercises.filter(item => item.id !== entry.id) })) {
      setEntryId(after?.id);
      setDialog(undefined);
    }
  };

  const finish = () => {
    if (!count || workout.completedAt) return;
    const completedAt = new Date().toISOString();
    const elapsed = Math.round((Date.parse(completedAt) - Date.parse(workout.startedAt)) / 60000);
    const duration = workout.date === today() && elapsed >= 1 && elapsed <= 360 ? elapsed : null;
    if (update({ ...workout, completedAt, durationMinutes: workout.durationMinutes ?? duration })) close();
  };

  return (
    <section className="gym-editor" aria-label="Workout editor">
      <div className="gym-row gym-editor-top">
        <button type="button" onClick={close} className="gym-button gym-quiet"><ArrowLeft size={18} /> Gym</button>
        <button type="button" onClick={() => setDialog('details')} className="gym-button gym-quiet">Details</button>
      </div>
      <div className="gym-workout-heading">
        <h2>{workout.title}</h2>
        <p>{displayDate(workout.date)} · {count} {count === 1 ? 'set' : 'sets'}{workout.completedAt ? ' · Finished' : ''}</p>
      </div>
      <div className="gym-exercise-toolbar">
        {workout.exercises.length > 0 && (
          <nav className="gym-exercise-strip" aria-label="Workout exercises">
            {workout.exercises.map((item, index) => (
              <button type="button" key={item.id} aria-pressed={entry?.id === item.id}
                className="gym-button gym-chip" onClick={event => {
                  setEntryId(item.id);
                  event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }}>
                {index + 1}. {item.name}{item.sets.length ? <small>{item.sets.length}</small> : null}
              </button>
            ))}
          </nav>
        )}
        <button type="button" className="gym-button gym-chip gym-add" onClick={() => setPicker('add')}
          disabled={workout.exercises.length >= 50 || totalEntriesAndSets >= 500} aria-label="Add exercise">
          <Plus size={17} /> {entry ? 'Add' : 'Add exercise'}
        </button>
      </div>
      {entry ? (
        <div className="gym-exercise-card">
          <header className="gym-row gym-exercise-head">
            <div>
              <h3>{entry.name}</h3>
              <p>{lastSet ? `Last time · ${formatSet(lastSet, entry.kind)}` : TRACKING[entry.kind]}</p>
            </div>
            <div className="gym-actions">
              {!workout.completedAt && <RestTimer />}
              <button type="button" className="gym-icon" aria-label="Workout and exercise options"
                onClick={() => setDialog('actions')}><Ellipsis size={22} /></button>
            </div>
          </header>
          {entry.sets.length < 100 && totalEntriesAndSets < 500 && (
            <SetForm key={`${entry.id}:${entry.sets.length}:${entry.kind}`} kind={entry.kind} suggested={suggestion}
              label={`Log set ${entry.sets.length + 1}`} submit={values => {
                const set = { ...values, id: crypto.randomUUID() };
                if (updateEntry({ ...entry, sets: [...entry.sets, set] })) setUndo({ entryId: entry.id, id: set.id });
              }} />
          )}
          {entry.sets.length > 0 && (
            <div className="gym-logged">
              <div className="gym-row gym-logged-header">
                <h4>Logged sets</h4>
                {undo?.entryId === entry.id && <button type="button" className="gym-button gym-quiet"
                  onClick={() => {
                    if (updateEntry({ ...entry, sets: entry.sets.filter(set => set.id !== undo.id) })) setUndo(undefined);
                  }}>Undo last set</button>}
              </div>
              <ol>
                {entry.sets.map((set, index) => (
                  <li key={set.id}><button type="button" className="gym-picker-row" onClick={() => setEditing(set)}
                    aria-label={`Edit set ${index + 1}, ${formatSet(set, entry.kind)}`}>
                    <span className="gym-set-index">{index + 1}</span>
                    <span>{formatSet(set, entry.kind)}</span>
                    <ChevronRight size={18} />
                  </button></li>
                ))}
              </ol>
            </div>
          )}
        </div>
      ) : (
        <div className="gym-empty">
          <p>Pick the first exercise to start logging sets.</p>
        </div>
      )}
      <div className="gym-editor-actions">
        {after && <button type="button" className="gym-button" onClick={() => setEntryId(after.id)}>
          Next exercise <ChevronRight size={17} />
        </button>}
        {workout.completedAt ? (
          <button type="button" className="gym-button" onClick={saveRoutine}>Save as routine</button>
        ) : (
          <button type="button" className="gym-button gym-outline" onClick={finish} disabled={!count}>Finish workout</button>
        )}
        {!entry && <button type="button" className="gym-button gym-quiet"
          onClick={() => setDialog('discard')}>Discard workout</button>}
      </div>
      {picker && <ExercisePicker recent={recent} library={library} select={addExercise}
        close={() => setPicker(undefined)} replacing={picker === 'swap'} />}
      {editing && entry && (
        <GymDialog title={`Edit set ${entry.sets.findIndex(set => set.id === editing.id) + 1}`} close={() => setEditing(undefined)}>
          <SetForm kind={entry.kind} suggested={editing} label="Save set"
            submit={values => {
              const sets = entry.sets.map(set => set.id === editing.id ? { ...values, id: set.id } : set);
              if (updateEntry({ ...entry, sets })) setEditing(undefined);
            }} />
          <button type="button" className="gym-button gym-danger gym-dialog-action" onClick={() => {
            if (updateEntry({ ...entry, sets: entry.sets.filter(set => set.id !== editing.id) })) {
              if (undo?.id === editing.id) setUndo(undefined);
              setEditing(undefined);
            }
          }}>Remove set</button>
        </GymDialog>
      )}
      {dialog === 'details' && <WorkoutDetails workout={workout} update={update} close={() => setDialog(undefined)} />}
      {dialog === 'actions' && entry && (
        <GymDialog title="Workout options" close={() => setDialog(undefined)}>
          <div className="gym-form">
            {!entry.sets.length && (
              <>
                <button type="button" className="gym-button" onClick={() => { setDialog(undefined); setPicker('swap'); }}>
                  Swap {entry.name}
                </button>
                <button type="button" className="gym-button gym-quiet" onClick={removeExercise}>Remove {entry.name}</button>
              </>
            )}
            <button type="button" className="gym-button" onClick={() => { setDialog(undefined); saveRoutine(); }}>Save as routine</button>
            <button type="button" className="gym-button gym-danger" onClick={() => setDialog('discard')}>Discard workout</button>
          </div>
        </GymDialog>
      )}
      {dialog === 'discard' && (
        <GymDialog title="Discard this workout?" close={() => setDialog(undefined)}>
          <p>This removes the workout and its logged sets from your history.</p>
          <div className="gym-actions gym-dialog-action">
            <button type="button" className="gym-button" onClick={() => setDialog(undefined)}>Keep workout</button>
            <button type="button" className="gym-button gym-danger" onClick={() => {
              if (update({ ...workout, discarded: true, exercises: [], title: 'Discarded workout', notes: '', durationMinutes: null })) close();
            }}>Discard workout</button>
          </div>
        </GymDialog>
      )}
    </section>
  );
}
