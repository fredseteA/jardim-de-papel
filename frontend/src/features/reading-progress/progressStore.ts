import type { Story } from '../../types/story';
import { privateStorageKey } from '../auth/privateState';
import { AuthenticatedApiError } from '../../lib/api/authenticatedClient';
import { clearProgress, readProgress, writeProgress, type ReaderMode, type ReaderProgress, type ReaderStorage } from '../reader/logic/readerCore';
import { clearProfileProgress, getProfileProgress, getProfileProgressList, isServerId, saveProfileProgress, type ServerProgress } from './service';

/**
 * Where the reading position of a story lives.
 *
 * - device: the original localStorage record, shared by whoever reads on this
 *   device without an active profile. Unchanged by LEI-14.
 * - profile: the server is the source of truth (LEI-14). A private copy per
 *   profile (wiped on logout) gives an instant start and survives failures; a
 *   pending flag marks a local change not yet confirmed by the server, so it is
 *   resent on the next save or the next opening instead of being overwritten.
 */
export type ProgressStore = {
  readonly key: string;
  readonly remote: boolean;
  cached(story: Story): ReaderProgress | null;
  load(story: Story, signal?: AbortSignal): Promise<ReaderProgress | null>;
  save(story: Story, index: number, mode: ReaderMode, completed: boolean): void;
  clear(storyId: string): void;
  /** Sends what is waiting for the debounce now (leaving the page or the reader). */
  flush(): void;
  /** Progress of every story, most recent first ("Continuar lendo" and library cards). */
  summaries(signal?: AbortSignal): Promise<ProgressSummary[]>;
};

/** Display-only summary; the story opening still validates the position against the story itself. */
export type ProgressSummary = { storyId: string; percentage: number; completed: boolean; lastReadAt: string };

function summaryOf(raw: string | null): ProgressSummary | null {
  try {
    const value: unknown = raw ? JSON.parse(raw) : null;
    if (!value || typeof value !== 'object') return null;
    const p = value as Record<string, unknown>;
    if (p.version !== 1 || typeof p.storyId !== 'string' || typeof p.completed !== 'boolean' ||
        typeof p.percentage !== 'number' || !Number.isFinite(p.percentage) || p.percentage < 0 || p.percentage > 100 ||
        typeof p.lastReadAt !== 'string' || !Number.isFinite(Date.parse(p.lastReadAt))) return null;
    return { storyId: p.storyId, percentage: Math.round(p.percentage), completed: p.completed, lastReadAt: p.lastReadAt };
  } catch { return null; }
}

/** Records under `prefix`, ignoring anything unreadable. */
function scanSummaries(prefix: string): ProgressSummary[] {
  const found: ProgressSummary[] = [];
  try {
    const storage = localStorageOrNull();
    if (!storage) return found;
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const summary = summaryOf(storage.getItem(key));
      if (summary && key === prefix + encodeURIComponent(summary.storyId)) found.push(summary);
    }
  } catch { /* Storage unavailable: nothing to show. */ }
  return found;
}

const recentFirst = (items: ProgressSummary[]) => [...items].sort((a, b) => Date.parse(b.lastReadAt) - Date.parse(a.lastReadAt));
const DEVICE_PREFIX = 'jardim-de-papel:reader-progress:';

export const SAVE_DELAY_MS = 1_500;

export const deviceProgressStore: ProgressStore = {
  key: 'device',
  remote: false,
  cached: story => readProgress(story),
  load: story => Promise.resolve(readProgress(story)),
  save: (story, index, mode, completed) => { writeProgress(story, index, mode, completed); },
  clear: storyId => clearProgress(storyId),
  flush: () => {},
  summaries: () => Promise.resolve(recentFirst(scanSummaries(DEVICE_PREFIX))),
};

function localStorageOrNull(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

/** Retrying is pointless when the server refused the content itself (story unpublished, invalid page, archived profile). */
function permanent(error: unknown): boolean {
  return error instanceof AuthenticatedApiError && error.status !== undefined && error.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status);
}

type CachedPosition = { chapterId: string; pageId: string; mode: ReaderMode; completed: boolean };
function cachedPosition(raw: string | null): CachedPosition | null {
  try {
    const value: unknown = raw ? JSON.parse(raw) : null;
    if (!value || typeof value !== 'object') return null;
    const p = value as Record<string, unknown>;
    if (typeof p.chapterId !== 'string' || typeof p.pageId !== 'string' || (p.mode !== 'immersive' && p.mode !== 'traditional') || typeof p.completed !== 'boolean') return null;
    return { chapterId: p.chapterId, pageId: p.pageId, mode: p.mode, completed: p.completed };
  } catch { return null; }
}

function createProfileStore(subject: string, profileId: string): ProgressStore {
  const timers = new Map<string, number>();
  const queues = new Map<string, Promise<void>>();
  const versions = new Map<string, number>();
  const cacheKey = (storyId: string) => privateStorageKey(subject, `reading-progress:${storyId}`, profileId);
  const pendingKey = (storyId: string) => privateStorageKey(subject, `reading-progress-pending:${storyId}`, profileId);
  // readerCore keeps validating the record; only the key changes per profile.
  const cache = (storyId: string): ReaderStorage => ({
    getItem: () => localStorageOrNull()?.getItem(cacheKey(storyId)) ?? null,
    setItem: (_key, value) => localStorageOrNull()?.setItem(cacheKey(storyId), value),
    removeItem: () => localStorageOrNull()?.removeItem(cacheKey(storyId)),
  });
  const pending = (storyId: string) => { try { return localStorageOrNull()?.getItem(pendingKey(storyId)) === '1'; } catch { return false; } };
  const setPending = (storyId: string, value: boolean) => {
    try { if (value) localStorageOrNull()?.setItem(pendingKey(storyId), '1'); else localStorageOrNull()?.removeItem(pendingKey(storyId)); } catch { /* The change is still sent in this visit. */ }
  };
  const changed = (storyId: string) => { versions.set(storyId, (versions.get(storyId) ?? 0) + 1); setPending(storyId, true); };

  const sync = (storyId: string, keepalive = false) => {
    const previous = queues.get(storyId) ?? Promise.resolve();
    const next = previous.then(async () => {
      if (!pending(storyId)) return;
      const version = versions.get(storyId) ?? 0;
      let raw: string | null = null;
      try { raw = localStorageOrNull()?.getItem(cacheKey(storyId)) ?? null; } catch { /* Treated as no local position. */ }
      const position = cachedPosition(raw);
      try {
        if (position) await saveProfileProgress(profileId, storyId, position, subject, keepalive);
        else await clearProfileProgress(profileId, storyId, subject, keepalive);
        if ((versions.get(storyId) ?? 0) === version) setPending(storyId, false);
      } catch (error) {
        if (permanent(error) && (versions.get(storyId) ?? 0) === version) setPending(storyId, false);
      }
    });
    queues.set(storyId, next);
    void next.finally(() => { if (queues.get(storyId) === next) queues.delete(storyId); });
  };
  const schedule = (storyId: string, delay: number) => {
    const timer = timers.get(storyId);
    if (timer !== undefined) window.clearTimeout(timer);
    timers.delete(storyId);
    if (delay <= 0) { sync(storyId); return; }
    timers.set(storyId, window.setTimeout(() => { timers.delete(storyId); sync(storyId); }, delay));
  };
  const storeServer = (story: Story, server: ServerProgress) => {
    try {
      localStorageOrNull()?.setItem(cacheKey(story.id), JSON.stringify({ version: 1, storyId: story.id, chapterId: server.chapter_id, pageId: server.scene_id, mode: server.mode, percentage: server.percentage, lastReadAt: server.last_read_at, completed: server.completed }));
    } catch { /* Returned below from memory when storage is unavailable. */ }
  };

  return {
    key: `profile:${subject}:${profileId}`,
    remote: true,
    cached: story => isServerId(story.id) ? readProgress(story, cache(story.id)) : readProgress(story),
    async load(story, signal) {
      if (!isServerId(story.id)) return readProgress(story);
      if (pending(story.id)) { sync(story.id); return readProgress(story, cache(story.id)); }
      try {
        const server = await getProfileProgress(profileId, story.id, subject, signal);
        // A save made while the request was in flight is newer than the answer.
        if (pending(story.id)) return readProgress(story, cache(story.id));
        if (!server) { cache(story.id).removeItem(''); return null; }
        storeServer(story, server);
        return readProgress(story, cache(story.id));
      } catch (error) {
        if (signal?.aborted) throw error;
        return readProgress(story, cache(story.id));
      }
    },
    save(story, index, mode, completed) {
      if (!isServerId(story.id)) { writeProgress(story, index, mode, completed); return; }
      if (!writeProgress(story, index, mode, completed, cache(story.id))) return;
      changed(story.id);
      schedule(story.id, completed ? 0 : SAVE_DELAY_MS);
    },
    clear(storyId) {
      if (!isServerId(storyId)) { clearProgress(storyId); return; }
      clearProgress(storyId, cache(storyId));
      changed(storyId);
      schedule(storyId, 0);
    },
    flush() {
      for (const [storyId, timer] of [...timers]) { window.clearTimeout(timer); timers.delete(storyId); sync(storyId, true); }
    },
    async summaries(signal) {
      const cached = scanSummaries(privateStorageKey(subject, 'reading-progress:', profileId));
      let items: ProgressSummary[];
      try {
        items = (await getProfileProgressList(profileId, subject, signal)).map(item => ({ storyId: item.story_id, percentage: item.percentage, completed: item.completed, lastReadAt: item.last_read_at }));
      } catch (error) {
        if (signal?.aborted) throw error;
        return recentFirst(cached);
      }
      // Local changes the server has not confirmed yet win (e.g. a save still in flight after leaving the reader).
      const byStory = new Map(items.map(item => [item.storyId, item]));
      for (const storyId of new Set([...byStory.keys(), ...cached.map(item => item.storyId)])) {
        if (!pending(storyId)) continue;
        const local = cached.find(item => item.storyId === storyId);
        if (local) byStory.set(storyId, local); else byStory.delete(storyId);
      }
      return recentFirst([...byStory.values()]);
    },
  };
}

// One store per profile, so every screen shares the same send queue.
const profileStores = new Map<string, ProgressStore>();
export function profileProgressStore(subject: string, profileId: string): ProgressStore {
  const key = `${subject}:${profileId}`;
  let store = profileStores.get(key);
  if (!store) { store = createProfileStore(subject, profileId); profileStores.set(key, store); }
  return store;
}
/** Tests only. */
export function resetProfileProgressStores() { profileStores.clear(); }
