import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, CalendarDays, Check, ChevronRight, Dumbbell, Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  displayDate, exerciseKey, setCountLabel, today, type GymExercise, type GymLibrary, type GymRoutine,
  type GymWorkout,
} from '../../../lib/gym';
import GymDialog from './GymDialog';
import WorkoutEditor from './WorkoutEditor';
import useGymJournal, { GymRequestError, useGymRequest } from './useGymJournal';
import '../../../styles/gym-admin.css';

type View = 'Today' | 'History' | 'Routines';
const views: View[] = ['Today', 'History', 'Routines'];
const emptyLibrary: GymLibrary = { workouts: [], routines: [], exercises: [], nextOffset: null };

function orderWorkouts(a: GymWorkout, b: GymWorkout) {
  return b.date.localeCompare(a.date) || b.startedAt.localeCompare(a.startedAt);
}

function WorkoutRow({ workout, open }: { workout: GymWorkout; open: () => void }) {
  return (
    <button type="button" className="gym-picker-row gym-workout-row" onClick={open}>
      <span>
        <strong>{workout.title}</strong>
        <small>{displayDate(workout.date)} · {setCountLabel(workout)}{workout.durationMinutes ? ` · ${workout.durationMinutes} min` : ''}</small>
      </span>
      <ChevronRight size={19} aria-hidden="true" />
    </button>
  );
}

export default function GymLogger({ token, email }: { token: string; email: string }) {
  const [view, setView] = useState<View>('Today');
  const [openId, setOpenId] = useState<string>();
  const [library, setLibrary] = useState(emptyLibrary);
  const [loading, setLoading] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [moreError, setMoreError] = useState('');
  const [actionError, setActionError] = useState('');
  const [backdate, setBackdate] = useState(false);
  const [routineDraft, setRoutineDraft] = useState<GymRoutine>();
  const [removing, setRemoving] = useState<GymRoutine>();
  const [savingRoutine, setSavingRoutine] = useState(false);
  const [lastFinished, setLastFinished] = useState<string>();
  const [resolving, setResolving] = useState(false);
  const request = useGymRequest(token);

  const applyWorkout = useCallback((workout: GymWorkout) => {
    setLibrary(current => ({
      ...current,
      workouts: [...current.workouts.filter(item => item.id !== workout.id), workout],
    }));
  }, []);

  const journal = useGymJournal(email, request, applyWorkout);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError('');
    try {
      const loaded = await request<GymLibrary>();
      if (signal?.aborted) return;
      setLibrary(current => ({
        ...loaded,
        workouts: Array.from(new Map([...loaded.workouts, ...current.workouts].map(workout => [workout.id, workout])).values()),
      }));
    } catch (error) {
      if (!signal?.aborted) setLoadError(error instanceof GymRequestError && error.status === 401
        ? 'Sign in again to load your workouts.'
        : 'Couldn’t load workout history. You can still log a set on this device.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  const workouts = useMemo(() => {
    const all = new Map(library.workouts.map(workout => [workout.id, workout]));
    for (const { draft } of Object.values(journal.journal)) all.set(draft.id, draft);
    return [...all.values()].filter(workout => !workout.discarded).sort(orderWorkouts);
  }, [journal.journal, library.workouts]);
  const history = workouts.filter(workout => workout.completedAt);
  const active = workouts.filter(workout => !workout.completedAt);
  const openWorkout = workouts.find(workout => workout.id === openId);
  const finished = workouts.find(workout => workout.id === lastFinished);

  const recent = useMemo(() => {
    const entries = workouts.flatMap(workout => workout.exercises.filter(entry => entry.sets.length));
    const unique = new Map<string, GymExercise>();
    for (const entry of entries) {
      if (!unique.has(exerciseKey(entry))) unique.set(exerciseKey(entry), entry);
    }
    return [...unique.values()];
  }, [workouts]);

  const pending = Object.values(journal.journal);
  const conflict = pending.find(change => change.conflict);
  const { syncState } = journal;
  const syncText = syncState === 'syncing' ? 'Syncing…'
    : syncState === 'signed-out' ? 'Sign in again to sync'
    : syncState === 'invalid' ? 'A change needs review'
    : 'Saved on this device · waiting to sync';

  const start = (template?: { title: string; exercises: GymExercise[] }, date = today()) => {
    const workout: GymWorkout = {
      id: crypto.randomUUID(),
      revision: null,
      title: template?.title ?? 'Workout',
      date,
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMinutes: null,
      notes: '',
      discarded: false,
      exercises: (template?.exercises ?? []).map(({ name, kind, group }) => ({
        name, kind, group, id: crypto.randomUUID(), sets: [],
      })),
    };
    if (journal.save(workout)) {
      setOpenId(workout.id);
      setBackdate(false);
      setLastFinished(undefined);
    }
  };

  const startRoutine = (routine: GymRoutine) => start({
    title: routine.name,
    exercises: routine.exercises,
  });

  const getOlder = async () => {
    if (library.nextOffset === null) return;
    setLoadingHistory(true);
    setMoreError('');
    try {
      const page = await request<Pick<GymLibrary, 'workouts' | 'nextOffset'>>(`?offset=${library.nextOffset}`);
      setLibrary(current => ({
        ...current,
        workouts: Array.from(new Map([...page.workouts, ...current.workouts].map(workout => [workout.id, workout])).values()),
        nextOffset: page.nextOffset,
      }));
    } catch {
      setMoreError('Couldn’t load older workouts. Try again.');
    } finally {
      setLoadingHistory(false);
    }
  };

  const saveAsRoutine = (workout: GymWorkout) => {
    setActionError('');
    setRoutineDraft({
      id: crypto.randomUUID(),
      name: workout.title,
      exercises: workout.exercises.map(({ name, kind, group }) => ({ name, kind, group })),
    });
  };

  const addRoutine = async (event: FormEvent) => {
    event.preventDefault();
    if (!routineDraft || !routineDraft.name.trim()) return;
    setSavingRoutine(true);
    setActionError('');
    const routine = { ...routineDraft, name: routineDraft.name.trim() };
    try {
      await request('', { method: 'PUT', body: JSON.stringify(routine) });
      setLibrary(current => ({ ...current, routines: [routine, ...current.routines] }));
      setRoutineDraft(undefined);
      if (!openId) setView('Routines');
    } catch {
      setActionError('Couldn’t save the routine. Try again when you’re online.');
    } finally {
      setSavingRoutine(false);
    }
  };

  const removeRoutine = async (routine: GymRoutine) => {
    setSavingRoutine(true);
    setActionError('');
    try {
      await request(`?routine=${routine.id}`, { method: 'DELETE' });
      setLibrary(current => ({ ...current, routines: current.routines.filter(item => item.id !== routine.id) }));
      setRemoving(undefined);
    } catch {
      setActionError('Couldn’t remove the routine. Try again when you’re online.');
    } finally {
      setSavingRoutine(false);
    }
  };

  const resolve = async (id: string, keepDraft: boolean) => {
    setResolving(true);
    setActionError('');
    try {
      await journal.resolve(id, keepDraft);
    } catch {
      setActionError('Couldn’t load the saved version. Your draft is still on this device.');
    } finally {
      setResolving(false);
    }
  };

  return (
    <div className="gym-logger">
      {journal.deviceError && <p role="alert" className="gym-error">{journal.deviceError}</p>}
      <div className="gym-sync">
        <span role="status">{pending.length ? syncText : openWorkout ? <><Check size={15} /> Saved</> : null}</span>
        {pending.some(change => !change.conflict) && syncState !== 'syncing' && (
          <button type="button" className="gym-button gym-quiet" onClick={() => void journal.sync()}>Retry sync</button>
        )}
      </div>
      {conflict && (
        <div className="gym-notice">
          <p><strong>{conflict.draft.title}</strong> changed on another device. Choose which version to keep.</p>
          <div className="gym-actions">
            <button type="button" className="gym-button" disabled={resolving}
              onClick={() => void resolve(conflict.draft.id, false)}>Use saved version</button>
            <button type="button" className="gym-button" disabled={resolving}
              onClick={() => void resolve(conflict.draft.id, true)}>Keep this device’s version</button>
          </div>
          {actionError && <p role="alert" className="gym-error">{actionError}</p>}
        </div>
      )}
      {openWorkout ? (
        <WorkoutEditor key={openWorkout.id} workout={openWorkout} history={history}
          library={library.exercises} recent={recent}
          update={workout => {
            if (!journal.save(workout)) return false;
            if (!openWorkout.completedAt && workout.completedAt) {
              setLastFinished(workout.id);
              setView('Today');
            }
            return true;
          }}
          close={() => setOpenId(undefined)} saveRoutine={() => saveAsRoutine(openWorkout)} />
      ) : (
        <>
          <nav className="gym-nav" aria-label="Gym sections">
            {views.map(item => <button key={item} type="button" className="gym-button"
              aria-current={view === item ? 'page' : undefined} onClick={() => setView(item)}>{item}</button>)}
          </nav>
          {loadError && <div className="gym-notice gym-row">
            <p>{loadError}</p>
            <button type="button" className="gym-button" disabled={loading} onClick={() => void refresh()}>Retry</button>
          </div>}
          {view === 'Today' && (
            <div className="gym-stack">
              {finished && (
                <section className="gym-notice gym-row">
                  <p><strong>Workout finished</strong><br />{setCountLabel(finished)} logged{finished.durationMinutes ? ` · ${finished.durationMinutes} min` : ''}</p>
                  <button type="button" className="gym-button" onClick={() => saveAsRoutine(finished)}>Save as routine</button>
                </section>
              )}
              <section className="gym-start-card">
                <div className="gym-start-icon"><Dumbbell size={24} strokeWidth={1.7} aria-hidden="true" /></div>
                <div>
                  <h2>{active.length ? active[0].title : 'Ready to train?'}</h2>
                  <p>{active.length ? `${setCountLabel(active[0])} logged · ${displayDate(active[0].date)}` : displayDate(today())}</p>
                </div>
                {active.length > 0 ? (
                  <button className="gym-button gym-primary" type="button" onClick={() => setOpenId(active[0].id)}>
                    Resume workout <ArrowRight size={18} />
                  </button>
                ) : (
                  <div className="gym-actions">
                    <button className="gym-button gym-primary" type="button" onClick={() => start()}><Plus size={19} /> Start workout</button>
                    {history[0] && <button className="gym-button" type="button" onClick={() => start(history[0])}>
                      <RotateCcw size={17} /> Repeat last workout
                    </button>}
                  </div>
                )}
              </section>
              {active.length > 1 && <section>
                <h2>Other unfinished workouts</h2>
                {active.slice(1).map(workout => <WorkoutRow key={workout.id} workout={workout} open={() => setOpenId(workout.id)} />)}
              </section>}
              {library.routines.length > 0 && (
                <section>
                  <h2>Start from a routine</h2>
                  {library.routines.slice(0, 4).map(routine => (
                    <button key={routine.id} type="button" className="gym-picker-row" onClick={() => startRoutine(routine)}>
                      <span>{routine.name}<small>{routine.exercises.length} exercises</small></span>
                      <ArrowRight size={18} />
                    </button>
                  ))}
                </section>
              )}
              {history[0] && !finished && (
                <section>
                  <h2>Last workout</h2>
                  <WorkoutRow workout={history[0]} open={() => setOpenId(history[0].id)} />
                </section>
              )}
            </div>
          )}
          {view === 'History' && (
            <section className="gym-stack">
              <div className="gym-row">
                <h2>Workout history</h2>
                <button type="button" className="gym-button" onClick={() => setBackdate(true)}>
                  <CalendarDays size={18} /> Log a past workout
                </button>
              </div>
              {history.length ? <div>
                {history.map(workout => <WorkoutRow key={workout.id} workout={workout} open={() => setOpenId(workout.id)} />)}
              </div> : <div className="gym-empty"><p>{loading ? 'Loading workouts…' : 'Finished workouts appear here.'}</p></div>}
              {moreError && <p role="alert" className="gym-error">{moreError}</p>}
              {library.nextOffset !== null && (
                <button type="button" className="gym-button" disabled={loadingHistory} onClick={() => void getOlder()}>
                  {loadingHistory ? 'Loading…' : 'Load older workouts'}
                </button>
              )}
            </section>
          )}
          {view === 'Routines' && (
            <section className="gym-stack">
              <h2>Saved routines</h2>
              {library.routines.length ? <div>
                {library.routines.map(routine => (
                  <div className="gym-row gym-routine-row" key={routine.id}>
                    <div><strong>{routine.name}</strong><p>{routine.exercises.length} exercises</p></div>
                    <div className="gym-actions">
                      <button type="button" className="gym-button" onClick={() => startRoutine(routine)}>Start</button>
                      <button type="button" className="gym-icon" aria-label={`Remove routine ${routine.name}`}
                        onClick={() => { setActionError(''); setRemoving(routine); }}><Trash2 size={18} /></button>
                    </div>
                  </div>
                ))}
              </div> : <div className="gym-empty"><p>{loading ? 'Loading routines…' : 'Save any workout as a routine to use its exercises again.'}</p></div>}
            </section>
          )}
        </>
      )}
      {backdate && (
        <GymDialog title="Log a past workout" close={() => setBackdate(false)}>
          <form className="gym-form" onSubmit={event => {
            event.preventDefault();
            const date = String(new FormData(event.currentTarget).get('date'));
            const repeat = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'repeat';
            start(repeat ? history[0] : undefined, date);
          }}>
            <label>Workout date<input type="date" name="date" defaultValue={today()} min="1900-01-01"
              max={today()} required /></label>
            <button className="gym-button gym-primary">Add workout</button>
            {history[0] && <button className="gym-button" value="repeat">Use last workout’s exercises</button>}
          </form>
        </GymDialog>
      )}
      {routineDraft && (
        <GymDialog title="Save as routine" close={() => { if (!savingRoutine) setRoutineDraft(undefined); }}>
          <form className="gym-form" onSubmit={addRoutine}>
            <label>Routine name<input value={routineDraft.name} maxLength={80} required
              onChange={event => setRoutineDraft({ ...routineDraft, name: event.target.value })} /></label>
            <p>{routineDraft.exercises.map(exercise => exercise.name).join(' · ')}</p>
            {actionError && <p role="alert" className="gym-error">{actionError}</p>}
            <button className="gym-button gym-primary" disabled={savingRoutine || !routineDraft.name.trim()}>
              {savingRoutine ? 'Saving…' : 'Save routine'}
            </button>
          </form>
        </GymDialog>
      )}
      {removing && (
        <GymDialog title="Remove this routine?" close={() => { if (!savingRoutine) setRemoving(undefined); }}>
          <p>Your logged workouts will stay in history.</p>
          {actionError && <p role="alert" className="gym-error">{actionError}</p>}
          <div className="gym-actions gym-dialog-action">
            <button type="button" disabled={savingRoutine} className="gym-button" onClick={() => setRemoving(undefined)}>Keep routine</button>
            <button type="button" disabled={savingRoutine} className="gym-button gym-danger"
              onClick={() => void removeRoutine(removing)}>Remove routine</button>
          </div>
        </GymDialog>
      )}
    </div>
  );
}
