import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import { activeProfileStorageKey, privateQueryKey } from '../auth/privateState';
import { sessionScope } from '../auth/sessionScope';
import { AuthenticatedApiError } from '../../lib/api/authenticatedClient';
import { getReadingProfile, getReadingProfiles, isProfileId } from './service';
import { ReadingProfileContext, type ReadingProfileState } from './ReadingProfileContext';
import type { ReadingProfile } from './types';

const featureEnabled = import.meta.env.VITE_READING_PROFILES_ENABLED === 'true';
type Snapshot = Pick<ReadingProfileState, 'status' | 'profiles' | 'activeProfile' | 'error'> & { scope: string | null };
const empty = (status: Snapshot['status'], scope: string | null = null): Snapshot => ({ scope, status, profiles: [], activeProfile: null, error: null });
const message = 'Não foi possível carregar os perfis. Confira a conexão e tente novamente.';
function forget(subject: string) { try { sessionStorage.removeItem(activeProfileStorageKey(subject)); } catch { /* Storage optional. */ } }
function remember(subject: string, id: string) { try { sessionStorage.setItem(activeProfileStorageKey(subject), id); } catch { /* The current selection still works in memory. */ } }
function candidate(subject: string): string | null {
  try {
    const value = sessionStorage.getItem(activeProfileStorageKey(subject));
    if (value && isProfileId(value)) return value;
    if (value) forget(subject);
  } catch { /* Storage unavailable. */ }
  return null;
}

/** Foundation only: no redirects, UI, profile creation or reader integration. */
export function ReadingProfileProvider({ children, enabled = featureEnabled }: { children: ReactNode; enabled?: boolean }) {
  const auth = useAuth();
  const client = useQueryClient();
  const subject = auth.session?.user.id ?? null;
  // Keep a verified same-account selection stable across normal token refresh.
  const scope = auth.session && auth.account ? `${sessionScope(auth.session)}:${auth.account.id}` : null;
  const identity = useRef({ subject, scope });
  identity.current = { subject, scope };
  const previous = useRef<{ subject: string; scope: string } | null>(null);
  const mounted = useRef(false), sequence = useRef(0);
  const request = useRef<AbortController | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot>(() => empty(enabled ? 'idle' : 'disabled'));

  const refresh = useCallback(async () => {
    const owner = identity.current;
    if (!enabled || !mounted.current || !owner.subject || !owner.scope) return;
    const version = ++sequence.current;
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    const valid = () => mounted.current && !controller.signal.aborted && sequence.current === version && identity.current.scope === owner.scope;
    setSnapshot(empty('loading', owner.scope));
    try {
      const profiles = await getReadingProfiles(owner.subject, controller.signal);
      if (!valid()) return;
      let activeProfile: ReadingProfile | null = null;
      const saved = candidate(owner.subject);
      if (saved) {
        if (profiles.some(profile => profile.id === saved)) {
          try { activeProfile = await getReadingProfile(saved, owner.subject, controller.signal); }
          catch (error) {
            if (!valid()) return;
            if (!(error instanceof AuthenticatedApiError) || error.status !== 404) throw error;
            forget(owner.subject);
          }
        } else forget(owner.subject);
      }
      if (!valid()) return;
      client.setQueryData(privateQueryKey(owner.subject, 'reading-profiles'), profiles);
      setSnapshot({ scope: owner.scope, status: 'ready', profiles, activeProfile, error: null });
    } catch {
      if (valid()) setSnapshot({ ...empty('error', owner.scope), error: message });
    }
  }, [client, enabled]);

  useEffect(() => {
    const previousRef = previous, sequenceRef = sequence, mountedRef = mounted, requestRef = request;
    mountedRef.current = true;
    const old = previousRef.current;
    if (old && (old.scope !== scope || !enabled)) {
      forget(old.subject);
      client.removeQueries({ queryKey: privateQueryKey(old.subject, 'reading-profiles') });
    }
    previousRef.current = scope && subject ? { scope, subject } : null;
    if (enabled && scope) void refresh();
    else setSnapshot(empty(!enabled ? 'disabled' : subject ? 'idle' : 'unauthenticated'));
    return () => { mountedRef.current = false; ++sequenceRef.current; requestRef.current?.abort(); };
  }, [client, enabled, refresh, scope, subject]);

  const selectProfile = async (id: string | null) => {
    const owner = identity.current;
    if (!enabled || !mounted.current || !owner.subject || !owner.scope) throw new Error('Entre na conta antes de selecionar um perfil.');
    const version = ++sequence.current;
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    const valid = () => mounted.current && !controller.signal.aborted && sequence.current === version && identity.current.scope === owner.scope;
    if (id === null) {
      forget(owner.subject);
      setSnapshot(current => current.scope === owner.scope ? { ...current, activeProfile: null, error: null, status: 'ready' } : empty('ready', owner.scope));
      return;
    }
    if (!isProfileId(id) || snapshot.scope !== owner.scope || !snapshot.profiles.some(profile => profile.id === id)) {
      forget(owner.subject);
      if (valid()) setSnapshot(current => ({ ...current, status: 'error', activeProfile: null, error: 'Este perfil não está disponível.' }));
      throw new Error('Este perfil não está disponível.');
    }
    setSnapshot(current => ({ ...current, activeProfile: null, status: 'loading', error: null }));
    try {
      const profile = await getReadingProfile(id, owner.subject, controller.signal);
      if (!valid()) return;
      remember(owner.subject, profile.id);
      setSnapshot(current => ({ ...current, status: 'ready', activeProfile: profile, error: null }));
    } catch (error) {
      if (!valid()) return;
      if (error instanceof AuthenticatedApiError && error.status === 404) forget(owner.subject);
      setSnapshot(current => ({ ...current, activeProfile: null, status: 'error', error: message }));
      throw new Error(message);
    }
  };

  // Synchronously mask old data; effects may run only after the next paint.
  const visible = !enabled ? empty('disabled') : !scope ? empty(subject ? 'idle' : auth.status === 'loading' ? 'idle' : 'unauthenticated') : snapshot.scope === scope ? snapshot : empty('loading', scope);
  return <ReadingProfileContext.Provider value={{ status: visible.status, profiles: visible.profiles, activeProfile: visible.activeProfile, error: visible.error, refresh, selectProfile }}>{children}</ReadingProfileContext.Provider>;
}
