import { useMemo, useState, type FormEvent } from 'react';
import { Plus, Search } from 'lucide-react';
import {
  exerciseKey, MUSCLE_GROUPS, starterExercises, TRACKING, type GymExercise, type GymGroup, type GymKind,
} from '../../../lib/gym';
import GymScreen from './GymScreen';

export default function ExercisePicker({ recent, library, select, close }: {
  recent: GymExercise[];
  library: GymExercise[];
  select: (exercise: GymExercise) => void;
  close: () => void;
}) {
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [custom, setCustom] = useState(false);
  const [kind, setKind] = useState<GymKind>('weight');
  const [group, setGroup] = useState<GymGroup | ''>('');

  const entries = useMemo(() => Array.from(new Map([...starterExercises, ...library, ...recent]
    .map(exercise => [exerciseKey(exercise), exercise])).values())
    .sort((a, b) => a.name.localeCompare(b.name)), [library, recent]);
  const featured = recent.slice(0, 5);
  const featuredKeys = new Set(featured.map(exerciseKey));
  const query = search.trim().toLowerCase();
  const results = entries.filter(entry => entry.name.toLowerCase().includes(query));
  const groups = query
    ? [{ title: 'Results', exercises: results }]
    : [
      { title: 'Recent', exercises: featured },
      { title: 'Exercise library', exercises: entries.filter(entry => !featuredKeys.has(exerciseKey(entry))) },
    ];

  const create = (event: FormEvent) => {
    event.preventDefault();
    const normalizedName = name.trim().replace(/\s+/g, ' ');
    if (!normalizedName) return;
    const exercise = { name: normalizedName, kind, group: group || null };
    select(entries.find(entry => exerciseKey(entry) === exerciseKey(exercise)) ?? exercise);
  };

  return (
    <GymScreen title={custom ? 'New exercise' : 'Add exercise'}
      back={custom ? () => setCustom(false) : close} backLabel={custom ? 'Back to exercises' : 'Back to workout'}
      toolbar={!custom && (
        <label className="gym-search">
          <Search size={20} aria-hidden="true" />
          <input aria-label="Search exercises" type="search" value={search}
            onChange={event => setSearch(event.target.value)} placeholder="Search exercises" maxLength={80} />
        </label>
      )}>
      {custom ? (
        <form className="gym-form" onSubmit={create}>
          <label>Name<input value={name} onChange={event => setName(event.target.value)}
            maxLength={80} placeholder="e.g. Chest-supported row" required /></label>
          <label>Track<select value={kind} onChange={event => setKind(event.target.value as GymKind)}>
            {Object.entries(TRACKING).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <label>Muscle group <small>Optional</small><select value={group}
            onChange={event => setGroup(event.target.value as GymGroup | '')}>
            <option value="">Choose a group</option>
            {MUSCLE_GROUPS.map(item => <option key={item}>{item}</option>)}
          </select></label>
          <button className="gym-button gym-primary" disabled={!name.trim()}><Plus size={19} /> Add exercise</button>
        </form>
      ) : (
        <>
          {query && !results.length && <p className="gym-empty">No exercises match “{search.trim()}”.</p>}
          <button type="button" className="gym-button gym-outline gym-new-exercise" onClick={() => {
            setName(search.trim());
            setCustom(true);
          }}><Plus size={19} /> Create exercise</button>
          {groups.filter(group => group.exercises.length).map(group => (
            <section key={group.title} className="gym-picker-group">
              <h3>{group.title}</h3>
              {group.exercises.map(exercise => (
                <button key={exerciseKey(exercise)} type="button" className="gym-picker-row"
                  onClick={() => select(exercise)}>
                  <span>{exercise.name}<small>{[exercise.group, TRACKING[exercise.kind]].filter(Boolean).join(' · ')}</small></span>
                  <Plus size={19} aria-hidden="true" />
                </button>
              ))}
            </section>
          ))}
        </>
      )}
    </GymScreen>
  );
}
