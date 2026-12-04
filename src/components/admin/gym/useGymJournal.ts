import { useCallback, useEffect, useRef, useState } from 'react';
import type { GymWorkout } from '../../../lib/gym';

export class GymRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function useGymRequest(token: string) {
  return useCallback(async <T,>(query = '', options: RequestInit = {}): Promise<T> => {
    const result = await fetch(`/api/admin/gym${query}`, {
      ...options,
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    const body = await result.json().catch(() => null);
    if (!result.ok || body === null) {
      throw new GymRequestError(result.status, body?.error ?? 'Could not reach Gym storage.');
    }
    return body as T;
  }, [token]);
}

type Change = {
  baseRevision: string | null;
  draft: GymWorkout;
  sending?: GymWorkout;
  conflict?: boolean;
};
type Journal = Record<string, Change>;
type SyncState = 'idle' | 'syncing' | 'waiting' | 'signed-out' | 'invalid';

function load(key: string): Journal {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export default function useGymJournal(
  owner: string, request: ReturnType<typeof useGymRequest>, applyWorkout: (workout: GymWorkout) => void,
) {
  const key = `admin:gym:journal:v1:${owner.trim().toLowerCase()}`;
  const [journal, setJournal] = useState(() => load(key));
  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [deviceError, setDeviceError] = useState('');
  const syncing = useRef(false);

  const persist = useCallback((value: Journal) => {
    try {
      if (Object.keys(value).length) localStorage.setItem(key, JSON.stringify(value));
      else localStorage.removeItem(key);
      setJournal(value);
      setDeviceError('');
      return true;
    } catch {
      setDeviceError('This device couldn’t save the change. Free some browser storage and try again.');
      return false;
    }
  }, [key]);

  const sync = useCallback(async () => {
    if (syncing.current) return;
    const pending = () => Object.values(load(key)).find(change => !change.conflict);
    if (!pending()) return;
    if (!navigator.onLine) {
      setSyncState('waiting');
      return;
    }
    syncing.current = true;
    setSyncState('syncing');
    try {
      let change = pending();
      while (change) {
        // Keep the exact in-flight snapshot on disk, including across a reload.
        // Its response may have been lost after the server committed it.
        const sent = change.sending ?? change.draft;
        const snapshot = load(key);
        snapshot[sent.id] = { ...change, sending: sent };
        if (!persist(snapshot)) return;
        try {
          await request('', {
            method: 'POST',
            body: JSON.stringify({ workout: sent, baseRevision: change.baseRevision }),
          });
        } catch (error) {
          if (!(error instanceof GymRequestError) || ![400, 409].includes(error.status)) throw error;

          const latest = load(key);
          const entry = latest[sent.id];
          if (entry?.sending?.revision === sent.revision) {
            latest[sent.id] = error.status === 409
              ? { ...entry, conflict: true }
              : { draft: entry.draft, baseRevision: entry.baseRevision };
            if (!persist(latest)) return;
          }
          if (error.status === 400 && entry?.draft.revision === sent.revision) throw error;
          change = pending();
          continue;
        }
        const latest = load(key);
        const entry = latest[sent.id];
        if (entry?.sending?.revision === sent.revision) {
          if (entry.draft.revision === sent.revision) delete latest[sent.id];
          else latest[sent.id] = { draft: entry.draft, baseRevision: sent.revision };
          applyWorkout(sent);
          if (!persist(latest)) return;
        }
        change = pending();
      }
      setSyncState('idle');
    } catch (error) {
      const status = error instanceof GymRequestError ? error.status : 0;
      setSyncState(status === 401 ? 'signed-out' : status === 400 ? 'invalid' : 'waiting');
    } finally {
      syncing.current = false;
    }
  }, [applyWorkout, key, persist, request]);

  useEffect(() => {
    void sync();
    const retry = () => { void sync(); };
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) setJournal(load(key));
    };
    window.addEventListener('online', retry);
    window.addEventListener('focus', retry);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('focus', retry);
      window.removeEventListener('storage', onStorage);
    };
  }, [key, sync]);

  const save = (workout: GymWorkout) => {
    const current = load(key);
    const existing = current[workout.id];
    if (existing && existing.draft.revision !== workout.revision) {
      setJournal(current);
      setDeviceError('This workout was updated in another tab. Review it and try the change again.');
      return false;
    }
    current[workout.id] = {
      ...existing,
      baseRevision: existing ? existing.baseRevision : workout.revision,
      draft: { ...workout, revision: crypto.randomUUID() },
    };
    if (!persist(current)) return false;
    void sync();
    return true;
  };

  async function resolve(id: string, keepDraft: boolean) {
    const { workout } = await request<{ workout: GymWorkout | null }>(`?id=${encodeURIComponent(id)}`);
    const current = load(key);
    if (!current[id]?.conflict) return;
    if (keepDraft) {
      current[id] = {
        baseRevision: workout?.revision ?? null,
        draft: { ...current[id].draft, revision: crypto.randomUUID() },
      };
    } else {
      delete current[id];
    }
    if (!persist(current)) return;
    if (workout) applyWorkout(workout);
    void sync();
  }

  return { journal, save, sync, syncState, deviceError, resolve };
}
