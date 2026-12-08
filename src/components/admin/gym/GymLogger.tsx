import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, CalendarDays, ChevronRight, Plus, RotateCcw, Share, Trash2 } from 'lucide-react';
import {
  displayDate, exerciseKey, setCountLabel, today, type GymExercise, type GymLibrary, type GymRoutine, type GymSet,
  type GymWorkout,
} from '../../../lib/gym';
import GymScreen from './GymScreen';
import WorkoutEditor from './WorkoutEditor';
import WorkoutShareCard from './WorkoutShareCard';
import useGymJournal, { GymRequestError, useGymRequest } from './useGymJournal';
import { beginWorkoutDraft, type WorkoutDraft } from './workoutDraft';
import '../../../styles/gym-admin.css';

type View = 'Today' | 'History' | 'Routines';
const views: View[] = ['Today', 'History', 'Routines'];
const emptyLibrary: GymLibrary = { workouts: [], routines: [], exercises: [], nextOffset: null };

type Drafts = Record<string, WorkoutDraft>;

function loadDrafts(key: string): Drafts {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

function orderWorkouts(a: GymWorkout, b: GymWorkout) {
  return b.date.localeCompare(a.date) || b.startedAt.localeCompare(a.startedAt);
}

function WorkoutRow({ workout, open, showDate = true }: { workout: GymWorkout; open: () => void; showDate?: boolean }) {
  return (
    <button type="button" className="gym-picker-row gym-workout-row" onClick={open}>
      <span>
        <strong>{workout.title}</strong>
        <small>{showDate && `${displayDate(workout.date)} · `}{setCountLabel(workout)}{workout.durationMinutes ? ` · ${workout.durationMinutes} min` : ''}</small>
      </span>
      <ChevronRight size={19} aria-hidden="true" />
    </button>
  );
}

function ShareDayButton({ date, open }: { date: string; open: (date: string, trigger: HTMLElement) => void }) {
  return (
    <button type="button" className="gym-button gym-outline gym-share-trigger"
      aria-label={`Share card for ${displayDate(date)}`} onClick={event => open(date, event.currentTarget)}>
      <Share size={17} aria-hidden="true" /> Share card
    </button>
  );
}

export default function GymLogger({ token, email }: { token: string; email: string }) {
  const [view, setView] = useState<View>('Today');
  const draftKey = `admin:gym:entry-drafts:v1:${email.trim().toLowerCase()}`;
  const [drafts, setDrafts] = useState(() => loadDrafts(draftKey));
  const [editor, setEditor] = useState<WorkoutDraft>();
  const [draftError, setDraftError] = useState('');
  const [library, setLibrary] = useState(emptyLibrary);
  const [loading, setLoading] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [moreError, setMoreError] = useState('');
  const [actionError, setActionError] = useState('');
  const [routineDraft, setRoutineDraft] = useState<GymRoutine>();
  const [removing, setRemoving] = useState<GymRoutine>();
  const [savingRoutine, setSavingRoutine] = useState(false);
  const [lastSavedId, setLastSavedId] = useState<string>();
  const [shareDay, setShareDay] = useState<{ date: string; pending: GymWorkout[] }>();
  const [resolving, setResolving] = useState(false);
  const routineTrigger = useRef<HTMLElement | null>(null);
  const shareTrigger = useRef<HTMLElement | null>(null);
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
        : 'Couldn’t load workout history. You can still log a workout on this device.');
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
  const currentDate = today();
  const historyByDate = new Map<string, GymWorkout[]>();
  if (view === 'History') {
    for (const workout of history) {
      const day = historyByDate.get(workout.date);
      if (day) day.push(workout);
      else historyByDate.set(workout.date, [workout]);
    }
  }
  const unfinished = workouts.filter(workout => !workout.completedAt && !drafts[workout.id]);
  const localDrafts = Object.values(drafts);
  const lastSaved = workouts.find(workout => workout.id === lastSavedId);

  const recent = useMemo(() => {
    const entries = workouts.flatMap(workout => workout.exercises.filter(entry => entry.sets.length));
    const unique = new Map<string, GymExercise>();
    for (const entry of entries) {
      if (!unique.has(exerciseKey(entry))) unique.set(exerciseKey(entry), entry);
    }
    return [...unique.values()];
  }, [workouts]);

  const pending = Object.values(journal.journal);
  const openShareDay = (date: string, trigger: HTMLElement) => {
    shareTrigger.current = trigger;
    setShareDay({ date, pending: pending.map(change => change.draft) });
  };
  const closeShareDay = () => {
    setShareDay(undefined);
    window.requestAnimationFrame(() => shareTrigger.current?.focus());
  };
  const conflict = pending.find(change => change.conflict);
  const { syncState } = journal;
  const syncText = syncState === 'syncing' ? 'Syncing…'
    : syncState === 'signed-out' ? 'Sign in again to sync'
    : syncState === 'invalid' ? 'A change needs review'
    : 'Saved on this device · waiting to sync';

  const storeDrafts = (next: Drafts) => {
    setDrafts(next);
    try {
      if (Object.keys(next).length) localStorage.setItem(draftKey, JSON.stringify(next));
      else localStorage.removeItem(draftKey);
      setDraftError('');
    } catch {
      setDraftError('This device couldn’t keep the draft. Leave this screen open until you save the workout.');
    }
  };

  const edit = (workout: GymWorkout) => setEditor(drafts[workout.id] ?? beginWorkoutDraft(workout));

  const changeDraft = (draft: WorkoutDraft) => {
    setEditor(draft);
    storeDrafts({ ...loadDrafts(draftKey), [draft.base.id]: draft });
  };

  const clearDraft = (id: string) => {
    const next = loadDrafts(draftKey);
    delete next[id];
    storeDrafts(next);
    setEditor(undefined);
  };

  const save = (workout: GymWorkout) => {
    if (!journal.save(workout)) return;
    clearDraft(workout.id);
    setLastSavedId(workout.id);
    setView('Today');
  };

  const discard = (draft: WorkoutDraft) => {
    const { base } = draft;
    if (base.revision && !journal.save({
      ...base, discarded: true, exercises: [], title: 'Discarded workout', notes: '', durationMinutes: null,
    })) return;
    clearDraft(base.id);
  };

  const log = (template?: {
    title: string;
    exercises: (GymExercise & { sets?: GymSet[] })[];
  }) => {
    const workout: GymWorkout = {
      id: crypto.randomUUID(),
      revision: null,
      title: template?.title ?? 'Workout',
      date: today(),
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMinutes: null,
      notes: '',
      discarded: false,
      exercises: (template?.exercises ?? []).map(({ name, kind, group, sets }) => ({
        name, kind, group, id: crypto.randomUUID(),
        sets: (sets ?? []).map(set => ({ ...set, id: crypto.randomUUID() })),
      })),
    };
    edit(workout);
    setLastSavedId(undefined);
  };

  const useRoutine = (routine: GymRoutine) => log({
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

  const leaveRoutineScreen = () => {
    if (savingRoutine) return;
    setRoutineDraft(undefined);
    setRemoving(undefined);
    window.requestAnimationFrame(() => routineTrigger.current?.focus());
  };

  const saveAsRoutine = (workout: GymWorkout) => {
    routineTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
      if (!editor) setView('Routines');
      window.requestAnimationFrame(() => {
        if (editor) routineTrigger.current?.focus();
        else document.getElementById('gym-routines-title')?.focus();
      });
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
      window.requestAnimationFrame(() => document.getElementById('gym-routines-title')?.focus());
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
      <div hidden={Boolean(routineDraft || removing || shareDay)}>
        {(journal.deviceError || draftError) && <p role="alert" className="gym-error">{journal.deviceError || draftError}</p>}
        {pending.length > 0 && <div className="gym-sync">
          <span role="status">{syncText}</span>
          {pending.some(change => !change.conflict) && syncState !== 'syncing' && (
            <button type="button" className="gym-button gym-quiet" onClick={() => void journal.sync()}>Retry sync</button>
          )}
        </div>}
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
        {editor ? (
          <WorkoutEditor key={editor.base.id} draft={editor} history={history} library={library.exercises}
            recent={recent} update={changeDraft} save={save} discard={() => discard(editor)}
            close={() => setEditor(undefined)} saveRoutine={() => saveAsRoutine(editor.base)} />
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
                {lastSaved && (
                  <section className="gym-notice gym-row">
                    <p><strong>{journal.journal[lastSaved.id] ? 'Workout queued to sync' : 'Workout saved'}</strong><br />
                      {setCountLabel(lastSaved)}{lastSaved.durationMinutes ? ` · ${lastSaved.durationMinutes} min` : ''}</p>
                    <button type="button" className="gym-button" onClick={() => saveAsRoutine(lastSaved)}>Save as routine</button>
                  </section>
                )}
                <section className="gym-start-card" aria-label="New workout">
                  <div className="gym-row">
                    <h2>{displayDate(currentDate)}</h2>
                    {history.some(workout => workout.date === currentDate) && (
                      <ShareDayButton date={currentDate} open={openShareDay} />
                    )}
                  </div>
                  <div className="gym-start-actions">
                    <button className="gym-button gym-primary" type="button" onClick={() => log()}><Plus size={19} /> Log workout</button>
                    {history[0] && <button className="gym-button" type="button" onClick={() => log(history[0])}>
                      <RotateCcw size={17} /> Copy last workout
                    </button>}
                  </div>
                </section>
                {(unfinished.length > 0 || localDrafts.length > 0) && <section>
                  <h2>Drafts</h2>
                  {localDrafts.map(draft => (
                    <button key={draft.base.id} type="button" className="gym-picker-row"
                      onClick={() => setEditor(draft)}>
                      <span><strong>{draft.title.trim() || 'Workout'}</strong><small>Continue editing</small></span>
                      <ChevronRight size={19} aria-hidden="true" />
                    </button>
                  ))}
                  {unfinished.map(workout => <WorkoutRow key={workout.id} workout={workout} open={() => edit(workout)} />)}
                </section>}
                {library.routines.length > 0 && (
                  <section>
                    <h2>Start from a routine</h2>
                    {library.routines.slice(0, 4).map(routine => (
                      <button key={routine.id} type="button" className="gym-picker-row" onClick={() => useRoutine(routine)}>
                        <span>{routine.name}<small>{routine.exercises.length} exercises</small></span>
                        <ArrowRight size={18} />
                      </button>
                    ))}
                  </section>
                )}
                {history[0] && !lastSaved && (
                  <section>
                    <h2>Last workout</h2>
                    <WorkoutRow workout={history[0]} open={() => edit(history[0])} />
                  </section>
                )}
              </div>
            )}
            {view === 'History' && (
              <section className="gym-stack">
                <div className="gym-row gym-history-heading">
                  <h2>Workout history</h2>
                  <button type="button" className="gym-button" onClick={() => log()}>
                    <CalendarDays size={18} /> Log workout
                  </button>
                </div>
                {history.length ? <div className="gym-history-days">
                  {[...historyByDate.entries()].map(([date, day]) => (
                    <section key={date} aria-label={displayDate(date)}>
                      <div className="gym-row">
                        <h3>{displayDate(date)}</h3>
                        <ShareDayButton date={date} open={openShareDay} />
                      </div>
                      {day.map(workout => <WorkoutRow key={workout.id} workout={workout} showDate={false}
                        open={() => edit(workout)} />)}
                    </section>
                  ))}
                </div> : <div className="gym-empty"><p>{loading ? 'Loading workouts…' : 'Saved workouts appear here.'}</p></div>}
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
                <h2 id="gym-routines-title" tabIndex={-1}>Saved routines</h2>
                {library.routines.length ? <div>
                  {library.routines.map(routine => (
                    <div className="gym-row gym-routine-row" key={routine.id}>
                      <div><strong>{routine.name}</strong><p>{routine.exercises.length} exercises</p></div>
                      <div className="gym-actions">
                        <button type="button" className="gym-button" onClick={() => useRoutine(routine)}>Use routine</button>
                        <button type="button" className="gym-icon" aria-label={`Remove routine ${routine.name}`}
                          onClick={event => {
                            routineTrigger.current = event.currentTarget;
                            setActionError('');
                            setRemoving(routine);
                          }}><Trash2 size={18} /></button>
                      </div>
                    </div>
                  ))}
                </div> : <div className="gym-empty"><p>{loading ? 'Loading routines…' : 'Save any workout as a routine to use its exercises again.'}</p></div>}
              </section>
            )}
          </>
        )}
      </div>
      {shareDay && <WorkoutShareCard date={shareDay.date} pendingWorkouts={shareDay.pending}
        request={request} back={closeShareDay} />}
      {routineDraft && (
        <GymScreen title="Save as routine" back={leaveRoutineScreen}
          backLabel={editor ? 'Back to workout' : 'Back to Gym'} busy={savingRoutine}>
          <form className="gym-form" onSubmit={addRoutine}>
            <label>Routine name<input value={routineDraft.name} maxLength={80} required
              onChange={event => setRoutineDraft({ ...routineDraft, name: event.target.value })} /></label>
            <ul className="gym-routine-exercises" aria-label="Exercises in this routine">
              {routineDraft.exercises.map((exercise, index) => <li key={index}>{exercise.name}</li>)}
            </ul>
            {actionError && <p role="alert" className="gym-error">{actionError}</p>}
            <button className="gym-button gym-primary" disabled={savingRoutine || !routineDraft.name.trim()}>
              {savingRoutine ? 'Saving…' : 'Save routine'}
            </button>
          </form>
        </GymScreen>
      )}
      {removing && (
        <GymScreen title="Remove this routine?" back={leaveRoutineScreen} backLabel="Back to routines" busy={savingRoutine}>
          <div className="gym-confirmation">
            <p>Your saved workouts will stay in history.</p>
            {actionError && <p role="alert" className="gym-error">{actionError}</p>}
            <div className="gym-confirm-actions">
              <button type="button" disabled={savingRoutine} className="gym-button gym-outline"
                onClick={leaveRoutineScreen}>Keep routine</button>
              <button type="button" disabled={savingRoutine} className="gym-button gym-danger"
                onClick={() => void removeRoutine(removing)}>Remove routine</button>
            </div>
          </div>
        </GymScreen>
      )}
    </div>
  );
}
