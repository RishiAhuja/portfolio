import { useState, type FormEvent } from 'react';
import { ArrowLeft, Check, Plus, Trash2, X } from 'lucide-react';
import { exerciseKey, today, type GymExercise, type GymWorkout } from '../../../lib/gym';
import ExercisePicker from './ExercisePicker';
import GymDialog from './GymDialog';
import { batchSets, emptyBatch, hasBatchInput, workoutFromDraft, type ExerciseDraft, type SetBatch, type WorkoutDraft } from './workoutDraft';

function BatchFields({ batch, exercise, index, update, remove }: {
  batch: SetBatch;
  exercise: ExerciseDraft;
  index: number;
  update: (batch: SetBatch) => void;
  remove: () => void;
}) {
  const timed = exercise.kind === 'time';
  const weighted = !timed && exercise.kind !== 'bodyweight';

  const field = (key: 'sets' | 'reps' | 'weight' | 'minutes' | 'seconds', label: string, placeholder: string) => (
    <label>
      {label}
      <input value={batch[key]} placeholder={placeholder} maxLength={key === 'weight' ? 8 : 5}
        inputMode={key === 'weight' ? 'decimal' : 'numeric'}
        onFocus={event => event.target.select()}
        onChange={event => update({ ...batch, [key]: event.target.value })} />
    </label>
  );

  return (
    <div className="gym-batch-row" role="group" aria-label={`${exercise.name}, row ${index + 1}`}>
      {field('sets', 'Sets', '1')}
      {weighted && field('weight',
        exercise.kind === 'per_hand' ? 'kg / hand' : exercise.kind === 'assisted' ? 'Assist kg' : 'Weight kg', '0')}
      {timed ? <>{field('minutes', 'Min', '0')}{field('seconds', 'Sec', '0')}</> : field('reps', 'Reps', '10')}
      <button type="button" className="gym-icon gym-remove-row" onClick={remove}
        aria-label={`Remove row ${index + 1} from ${exercise.name}`}><X size={18} /></button>
    </div>
  );
}

export default function WorkoutEditor({ draft, history, library, recent, update, save, discard, close, saveRoutine }: {
  draft: WorkoutDraft;
  history: GymWorkout[];
  library: GymExercise[];
  recent: GymExercise[];
  update: (draft: WorkoutDraft) => void;
  save: (workout: GymWorkout) => void;
  discard: () => void;
  close: () => void;
  saveRoutine: () => void;
}) {
  const [picker, setPicker] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState(false);
  const [error, setError] = useState('');
  const edited = Boolean(draft.base.completedAt);

  const addExercise = (exercise: GymExercise) => {
    update({ ...draft, exercises: [...draft.exercises, { ...exercise, id: crypto.randomUUID(), batches: [emptyBatch()] }] });
    setPicker(false);
  };

  const updateExercise = (exercise: ExerciseDraft) => {
    update({ ...draft, exercises: draft.exercises.map(item => item.id === exercise.id ? exercise : item) });
    setError('');
  };

  const saveEntry = (event: FormEvent) => {
    event.preventDefault();
    const result = workoutFromDraft(draft);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (result.workout) {
      setError('');
      save(result.workout);
    }
  };

  return (
    <section className="gym-editor" aria-label="Workout editor">
      <div className="gym-row gym-editor-top">
        <button type="button" onClick={close} className="gym-button gym-quiet"><ArrowLeft size={18} /> Gym</button>
        {edited && <button type="button" className="gym-button gym-quiet" onClick={saveRoutine}>Save as routine</button>}
      </div>
      <div className="gym-workout-heading">
        <h2>{edited ? 'Edit workout' : 'Log workout'}</h2>
      </div>
      <form className="gym-workout-form" onSubmit={saveEntry}>
        <div className="gym-workout-fields">
          <label>Workout name<input value={draft.title} maxLength={80}
            onChange={event => update({ ...draft, title: event.target.value })} /></label>
          <label>Date<input type="date" value={draft.date} min="1900-01-01" max={today()} required
            onInput={event => update({ ...draft, date: event.currentTarget.value })} /></label>
        </div>
        <details className="gym-workout-details">
          <summary>Duration and notes</summary>
          <div className="gym-form">
            <label>Minutes<input value={draft.duration} inputMode="numeric" maxLength={4}
              onChange={event => update({ ...draft, duration: event.target.value })} /></label>
            <label>Private notes<textarea value={draft.notes} rows={3} maxLength={2000}
              onChange={event => update({ ...draft, notes: event.target.value })} /></label>
          </div>
        </details>
        <div className="gym-exercises">
          {draft.exercises.map(exercise => {
            const previous = history.filter(item => item.id !== draft.base.id &&
              (item.date < draft.date || (item.date === draft.date && Date.parse(item.startedAt) < Date.parse(draft.base.startedAt))))
              .flatMap(item => item.exercises)
              .find(item => item.sets.length && exerciseKey(item) === exerciseKey(exercise));
            const blank = exercise.batches.length === 1 && !hasBatchInput(exercise.batches[0]);
            return (
              <section className="gym-exercise-card" key={exercise.id} aria-label={exercise.name}>
                <header className="gym-row gym-exercise-head">
                  <h3>{exercise.name}</h3>
                  <button type="button" className="gym-icon" onClick={() => {
                    update({ ...draft, exercises: draft.exercises.filter(item => item.id !== exercise.id) });
                    setError('');
                  }} aria-label={`Remove exercise ${exercise.name}`}><Trash2 size={17} /></button>
                </header>
                {exercise.batches.map((batch, index) => (
                  <BatchFields key={batch.id} batch={batch} exercise={exercise} index={index}
                    update={next => updateExercise({
                      ...exercise, batches: exercise.batches.map(item => item.id === batch.id ? next : item),
                    })}
                    remove={() => updateExercise({
                      ...exercise,
                      batches: exercise.batches.length === 1 ? [emptyBatch()] :
                        exercise.batches.filter(item => item.id !== batch.id),
                    })} />
                ))}
                <div className="gym-actions gym-batch-actions">
                  <button type="button" className="gym-button gym-quiet" disabled={exercise.batches.length >= 100}
                    onClick={() => updateExercise({ ...exercise, batches: [...exercise.batches, emptyBatch()] })}>
                    <Plus size={16} /> Add set row
                  </button>
                  {previous && blank && <button type="button" className="gym-button"
                    onClick={() => updateExercise({ ...exercise, batches: batchSets(previous.sets, false) })}>
                    Use last sets
                  </button>}
                </div>
              </section>
            );
          })}
        </div>
        <button type="button" className="gym-button gym-outline" onClick={() => setPicker(true)}
          disabled={draft.exercises.length >= 50}><Plus size={18} /> Add exercise</button>
        {error && <p className="gym-error" role="alert">{error}</p>}
        {draft.exercises.length > 0 && (
          <div className="gym-workout-submit">
            <button className="gym-button gym-primary"><Check size={18} /> {edited ? 'Save changes' : 'Save workout'}</button>
          </div>
        )}
      </form>
      {(draft.base.revision || draft.exercises.length > 0) && (
        <button type="button" className="gym-button gym-quiet gym-discard"
          onClick={() => setDeleteConfirmation(true)}>{draft.base.revision ? 'Discard workout' : 'Discard draft'}</button>
      )}
      {picker && <ExercisePicker recent={recent} library={library} select={addExercise}
        close={() => setPicker(false)} />}
      {deleteConfirmation && (
        <GymDialog title={draft.base.revision ? 'Discard this workout?' : 'Discard this draft?'}
          close={() => setDeleteConfirmation(false)}>
          <p>{draft.base.revision ? 'This removes the workout and its sets from your history.' : 'This clears the entry from this device.'}</p>
          <div className="gym-actions gym-dialog-action">
            <button type="button" className="gym-button" onClick={() => setDeleteConfirmation(false)}>Keep it</button>
            <button type="button" className="gym-button gym-danger" onClick={discard}>Discard</button>
          </div>
        </GymDialog>
      )}
    </section>
  );
}
