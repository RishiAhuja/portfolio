import { useRef, useState, type FormEvent } from 'react';
import { Check, ChevronDown, CornerDownRight, Plus, Trash2, X } from 'lucide-react';
import { exerciseKey, formatSet, MAX_GYM_DROPS, supportsGymDrops, today, type GymExercise, type GymWorkout } from '../../../lib/gym';
import ExercisePicker from './ExercisePicker';
import GymScreen from './GymScreen';
import { batchSets, emptyBatch, groupSets, hasBatchInput, workoutFromDraft, type DropDraft, type ExerciseDraft, type SetBatch, type WorkoutDraft } from './workoutDraft';

function BatchFields({ batch, exercise, index, update, remove }: {
  batch: SetBatch;
  exercise: ExerciseDraft;
  index: number;
  update: (batch: SetBatch) => void;
  remove: () => void;
}) {
  const timed = exercise.kind === 'time';
  const weighted = !timed && exercise.kind !== 'bodyweight';
  const drops = batch.drops ?? [];
  const canDrop = supportsGymDrops(exercise.kind);
  const weightLabel = exercise.kind === 'per_hand' ? 'kg / hand' : exercise.kind === 'assisted' ? 'Assist kg' : 'kg';

  const changeDrop = (drop: DropDraft) =>
    update({ ...batch, drops: drops.map(item => item.id === drop.id ? drop : item) });

  const addDrop = () => {
    const id = crypto.randomUUID();
    update({ ...batch, drops: [...drops, { id, weight: '', reps: '' }] });
    window.requestAnimationFrame(() => document.getElementById(`gym-drop-${id}`)?.focus());
  };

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
    <div className="gym-batch-group" role="group" aria-label={`${exercise.name}, row ${index + 1}`}>
      <div className="gym-batch-row">
        <div className="gym-batch-fields">
          {field('sets', 'Sets', '1')}
          {weighted && field('weight', weightLabel, '0')}
          {timed ? <>{field('minutes', 'Min', '0')}{field('seconds', 'Sec', '0')}</> : field('reps', 'Reps', '10')}
        </div>
        <button type="button" className="gym-icon gym-remove-row" onClick={remove}
          aria-label={`Remove row ${index + 1} from ${exercise.name}`}><X size={18} /></button>
      </div>
      {canDrop && (
        <div className="gym-drops">
          {drops.map((drop, dropIndex) => (
            <div className="gym-drop" key={drop.id} role="group" aria-label={`Drop ${dropIndex + 1}`}>
              <p><CornerDownRight size={16} aria-hidden="true" /> Drop {dropIndex + 1}</p>
              <div className="gym-batch-row">
                <div className="gym-batch-fields">
                  <label>{weightLabel}<input id={`gym-drop-${drop.id}`} value={drop.weight}
                    inputMode="decimal" maxLength={8} onFocus={event => event.target.select()}
                    onChange={event => changeDrop({ ...drop, weight: event.target.value })} /></label>
                  <label>Reps<input value={drop.reps} inputMode="numeric" maxLength={5}
                    onFocus={event => event.target.select()}
                    onChange={event => changeDrop({ ...drop, reps: event.target.value })} /></label>
                </div>
                <button type="button" className="gym-icon gym-remove-row"
                  onClick={() => update({ ...batch, drops: drops.filter(item => item.id !== drop.id) })}
                  aria-label={`Remove drop ${dropIndex + 1}`}><X size={18} /></button>
              </div>
            </div>
          ))}
          {drops.length > 0 && Number(batch.sets) > 1 && <small>Drops apply to each of these sets.</small>}
          <button type="button" className="gym-button gym-quiet gym-add-drop" onClick={addDrop}
            disabled={drops.length >= MAX_GYM_DROPS}>
            <Plus size={17} aria-hidden="true" /> Add drop
          </button>
        </div>
      )}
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
  const [screen, setScreen] = useState<'picker' | 'discard'>();
  const [error, setError] = useState('');
  const addButton = useRef<HTMLButtonElement>(null);
  const discardButton = useRef<HTMLButtonElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);
  const edited = Boolean(draft.base.completedAt);

  const returnToWorkout = (target: () => HTMLElement | null) => {
    setScreen(undefined);
    window.requestAnimationFrame(() => {
      const element = target();
      element?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: 'nearest' });
    });
  };

  const addExercise = (exercise: GymExercise) => {
    const id = crypto.randomUUID();
    update({ ...draft, exercises: [...draft.exercises, { ...exercise, id, batches: [emptyBatch()] }] });
    returnToWorkout(() => document.getElementById(`gym-exercise-${id}`));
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
      window.requestAnimationFrame(() => errorMessage.current?.scrollIntoView({ block: 'center' }));
      return;
    }
    if (result.workout) {
      setError('');
      save(result.workout);
    }
  };

  return (
    <>
      <div className="gym-editor" hidden={Boolean(screen)}>
        <GymScreen title={edited ? 'Edit workout' : 'Log workout'} back={close} backLabel="Back to Gym">
          <form className="gym-workout-form" onSubmit={saveEntry}>
            <div className="gym-workout-fields">
              <label>Workout name<input value={draft.title} maxLength={80}
                onChange={event => update({ ...draft, title: event.target.value })} /></label>
              <label>Date<input type="date" value={draft.date} min="1900-01-01" max={today()} required
                onInput={event => update({ ...draft, date: event.currentTarget.value })} /></label>
            </div>
            <details className="gym-workout-details">
              <summary><ChevronDown size={17} aria-hidden="true" /> Duration and notes</summary>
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
                      <h3 id={`gym-exercise-${exercise.id}`} tabIndex={-1}>{exercise.name}</h3>
                      <button type="button" className="gym-icon" onClick={() => {
                        update({ ...draft, exercises: draft.exercises.filter(item => item.id !== exercise.id) });
                        setError('');
                      }} aria-label={`Remove exercise ${exercise.name}`}><Trash2 size={17} /></button>
                    </header>
                    {previous && (
                      <details className="gym-last-sets">
                        <summary><ChevronDown size={17} aria-hidden="true" /> Last time</summary>
                        <ul>
                          {groupSets(previous.sets).map(group => (
                            <li key={group[0].id}>
                              {group.length} {group.length === 1 ? 'set' : 'sets'} · {formatSet(group[0], exercise.kind)}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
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
                        <Plus size={17} /> Add set row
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
            {error && <p ref={errorMessage} className="gym-error gym-entry-error" role="alert">{error}</p>}
            <div className="gym-workout-actions">
              <button ref={addButton} type="button" className={`gym-button ${draft.exercises.length ? 'gym-outline' : 'gym-primary'}`}
                onClick={() => setScreen('picker')} disabled={draft.exercises.length >= 50}>
                <Plus size={19} aria-hidden="true" /> Add exercise
              </button>
              {draft.exercises.length > 0 && (
                <button className="gym-button gym-primary"><Check size={19} aria-hidden="true" />
                  {edited ? 'Save changes' : 'Save workout'}
                </button>
              )}
            </div>
          </form>
          <div className="gym-editor-tools">
            {edited && <button type="button" className="gym-button gym-quiet" onClick={saveRoutine}>Save as routine</button>}
            {(draft.base.revision || draft.exercises.length > 0) && (
              <button ref={discardButton} type="button" className="gym-button gym-quiet" onClick={() => setScreen('discard')}>
                {draft.base.revision ? 'Discard workout' : 'Discard draft'}
              </button>
            )}
          </div>
        </GymScreen>
      </div>
      {screen === 'picker' && <ExercisePicker recent={recent} library={library} select={addExercise}
        close={() => returnToWorkout(() => addButton.current)} />}
      {screen === 'discard' && (
        <GymScreen title={draft.base.revision ? 'Discard this workout?' : 'Discard this draft?'}
          back={() => returnToWorkout(() => discardButton.current)} backLabel="Back to workout">
          <div className="gym-confirmation">
            <p>{draft.base.revision ? 'This removes the workout and its sets from your history.' : 'This clears the entry from this device.'}</p>
            <div className="gym-confirm-actions">
              <button type="button" className="gym-button gym-outline"
                onClick={() => returnToWorkout(() => discardButton.current)}>Keep it</button>
              <button type="button" className="gym-button gym-danger" onClick={discard}>Discard</button>
            </div>
          </div>
        </GymScreen>
      )}
    </>
  );
}
