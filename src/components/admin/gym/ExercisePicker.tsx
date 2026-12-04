import { useState, type FormEvent } from 'react';
import { Plus, Search } from 'lucide-react';
import {
  exerciseKey, MUSCLE_GROUPS, starterExercises, TRACKING, type GymExercise, type GymGroup,
  type GymKind,
} from '../../../lib/gym';
import GymDialog from './GymDialog';

export default function ExercisePicker({ recent, library, select, close, replacing }: {
  recent: GymExercise[];
  library: GymExercise[];
  select: (exercise: GymExercise) => void;
  close: () => void;
  replacing: boolean;
}) {
  const [search, setSearch] = useState('');
  const [custom, setCustom] = useState(false);
  const [kind, setKind] = useState<GymKind>('weight');
  const [group, setGroup] = useState<GymGroup | ''>('');
  const entries = Array.from(new Map([...starterExercises, ...library, ...recent]
    .map(exercise => [exerciseKey(exercise), exercise])).values());
  const recentKeys = new Set(recent.map(exerciseKey));
  const query = search.trim().toLowerCase();
  const results = entries.filter(entry => entry.name.toLowerCase().includes(query)).sort((a, b) =>
    Number(recentKeys.has(exerciseKey(b))) - Number(recentKeys.has(exerciseKey(a))) || a.name.localeCompare(b.name));
  const groups = query
    ? [{ title: 'Matches', exercises: results }]
    : [
      { title: 'Recent', exercises: recent.slice(0, 8) },
      { title: 'Exercise library', exercises: results.filter(entry => !recentKeys.has(exerciseKey(entry))) },
    ];

  const create = (event: FormEvent) => {
    event.preventDefault();
    const name = search.trim().replace(/\s+/g, ' ');
    if (!name) return;
    const exercise = { name, kind, group: group || null };
    select(entries.find(entry => exerciseKey(entry) === exerciseKey(exercise)) ?? exercise);
  };

  return (
    <GymDialog title={custom ? 'New exercise' : replacing ? 'Swap exercise' : 'Add exercise'} close={close}>
      {custom ? (
        <form className="gym-form" onSubmit={create}>
          <label>Name<input value={search} onChange={event => setSearch(event.target.value)}
            maxLength={80} placeholder="e.g. Chest-supported row" required /></label>
          <label>Track<select value={kind} onChange={event => setKind(event.target.value as GymKind)}>
            {Object.entries(TRACKING).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <label>Muscle group <small>Optional</small><select value={group}
            onChange={event => setGroup(event.target.value as GymGroup | '')}>
            <option value="">Choose later</option>
            {MUSCLE_GROUPS.map(item => <option key={item}>{item}</option>)}
          </select></label>
          <button className="gym-button gym-primary" disabled={!search.trim()}>{replacing ? 'Swap exercise' : 'Add exercise'}</button>
        </form>
      ) : (
        <>
          <label className="gym-search">
            <Search size={18} aria-hidden="true" />
            <input aria-label="Search exercises" type="search" value={search}
              onChange={event => setSearch(event.target.value)} placeholder="Find an exercise" maxLength={80} />
          </label>
          <button type="button" className="gym-button gym-new-exercise" onClick={() => setCustom(true)}>
            <Plus size={18} /> {query && !results.length ? `Add “${search.trim()}”` : 'Create an exercise'}
          </button>
          {groups.filter(group => group.exercises.length).map(group => (
            <section key={group.title} className="gym-picker-group">
              <h3>{group.title}</h3>
              {group.exercises.map(exercise => (
                <button key={exerciseKey(exercise)} type="button" className="gym-picker-row"
                  onClick={() => select(exercise)}>
                  <span>{exercise.name}<small>{[exercise.group, TRACKING[exercise.kind]].filter(Boolean).join(' · ')}</small></span>
                  <Plus size={18} aria-hidden="true" />
                </button>
              ))}
            </section>
          ))}
        </>
      )}
    </GymDialog>
  );
}
