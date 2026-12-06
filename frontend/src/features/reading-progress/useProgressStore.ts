import { useContext, useEffect, useMemo, useState } from 'react';
import type { Story } from '../../types/story';
import { AuthContext } from '../auth/AuthContext';
import { ReadingProfileContext } from '../reading-profiles/ReadingProfileContext';
import type { ReaderProgress } from '../reader/logic/readerCore';
import { deviceProgressStore, profileProgressStore, type ProgressStore, type ProgressSummary } from './progressStore';

/**
 * Store for the current reader, or null while it is still unknown whether a
 * profile will be active (session or profiles still loading). Without an active
 * profile (flag off, no login, none selected or profiles failed) progress stays
 * on the device, exactly as before LEI-14. Outside the providers (isolated
 * screens, tests) it is the device store too.
 */
export function useProgressStore(): ProgressStore | null {
  const auth = useContext(AuthContext);
  const profiles = useContext(ReadingProfileContext);
  if (!profiles || profiles.status === 'disabled' || profiles.status === 'unauthenticated' || profiles.status === 'error') return deviceProgressStore;
  if (profiles.status === 'loading') return null;
  if (profiles.status === 'idle') return auth?.status === 'loading' || auth?.accountStatus === 'loading' ? null : deviceProgressStore;
  const subject = auth?.session?.user.id;
  return profiles.activeProfile && subject ? profileProgressStore(subject, profiles.activeProfile.id) : deviceProgressStore;
}

type Summaries = { key: string; items: ProgressSummary[] };
const NONE: ProgressSummary[] = [];

/** Progress of every story for the current reader; empty while loading (nothing is shown rather than a guess). */
export function useProgressSummaries(): { loading: boolean; items: readonly ProgressSummary[]; byStory: ReadonlyMap<string, ProgressSummary> } {
  const store = useProgressStore();
  const [loaded, setLoaded] = useState<Summaries | null>(null);
  useEffect(() => {
    if (!store) return;
    const controller = new AbortController();
    store.summaries(controller.signal).then(
      items => { if (!controller.signal.aborted) setLoaded({ key: store.key, items }); },
      () => { if (!controller.signal.aborted) setLoaded({ key: store.key, items: NONE }); },
    );
    return () => controller.abort();
  }, [store]);
  const ready = !!store && loaded?.key === store.key;
  const items = ready ? loaded.items : NONE;
  const byStory = useMemo(() => new Map(items.map(item => [item.storyId, item])), [items]);
  return { loading: !ready, items, byStory };
}

type Loaded = { key: string; progress: ReaderProgress | null };

/** Progress of one story in the chosen store; `loading` until the server answers (or fails, falling back to the private copy). */
export function useStoredProgress(story: Story | null, store: ProgressStore | null): { loading: boolean; progress: ReaderProgress | null } {
  const key = store && story ? `${store.key}|${story.id}` : null;
  const [loaded, setLoaded] = useState<Loaded | null>(() => store && story && !store.remote ? { key: `${store.key}|${story.id}`, progress: store.cached(story) } : null);
  useEffect(() => {
    if (!store || !story || !key) return;
    if (!store.remote) { setLoaded({ key, progress: store.cached(story) }); return; }
    const controller = new AbortController();
    store.load(story, controller.signal).then(
      progress => { if (!controller.signal.aborted) setLoaded({ key, progress }); },
      () => { if (!controller.signal.aborted) setLoaded({ key, progress: store.cached(story) }); },
    );
    return () => controller.abort();
  }, [key, store, story]);
  if (!store || !story) return { loading: true, progress: null };
  if (loaded?.key === key) return { loading: false, progress: loaded.progress };
  // The device store answers synchronously; never flash a wrong label for it.
  return store.remote ? { loading: true, progress: null } : { loading: false, progress: store.cached(story) };
}
