import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import { AuthenticatedApiError } from '../../lib/api/authenticatedClient';
import { bootstrapAccount, getAccount, updateAccountName } from './account';
import { AuthContext, type AuthState } from './AuthContext';
import { clearPrivateState } from './privateState';
import { sessionScope } from './sessionScope';
import { revokeBeforeSignOut } from '../reading-profiles/parental';

type State = Pick<AuthState, 'status' | 'session' | 'account' | 'accountStatus' | 'error'>;
const empty: State = { status: 'unauthenticated', session: null, account: null, accountStatus: 'idle', error: null };

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [state, setState] = useState<State>({ ...empty, status: 'loading' });
  const current = useRef<Session | null>(null);
  const subject = useRef<string | null | undefined>(undefined);
  const sequence = useRef(0), revision = useRef(0), mounted = useRef(false);
  const request = useRef<AbortController | null>(null);
  const dedupe = useRef('');
  const scope = useRef<string | null>(null);
  const identityVersion = useRef(0);
  const saving = useRef<object | null>(null);

  const receive = useCallback(async (session: Session | null, force = false, name?: string) => {
    if (!mounted.current) return;
    if (session?.expires_at && session.expires_at * 1000 <= Date.now()) session = null;
    const key = session ? `${session.user.id}:${session.access_token}` : 'signed-out';
    if (!force && key === dedupe.current) return;
    dedupe.current = key;
    const version = ++sequence.current;
    request.current?.abort(); request.current = new AbortController();
    const controller = request.current;
    const nextScope = session ? sessionScope(session) : null;
    if (subject.current !== (session?.user.id ?? null) || scope.current !== nextScope) {
      ++identityVersion.current; saving.current = null;
      clearPrivateState(client, session?.user.id);
    }
    scope.current = nextScope;
    subject.current = session?.user.id ?? null; current.current = session;
    if (!session) { setState(empty); return; }
    setState(previous => ({ status: 'authenticated', session, account: previous.session?.user.id === session.user.id ? previous.account : null, accountStatus: 'loading', error: null }));
    try {
      const account = name === undefined ? await getAccount(controller.signal) : await bootstrapAccount(name, controller.signal);
      if (mounted.current && version === sequence.current) setState({ status: 'authenticated', session, account, accountStatus: 'ready', error: null });
    } catch (error) {
      if (!mounted.current || version !== sequence.current || controller.signal.aborted) return;
      if (error instanceof AuthenticatedApiError && error.status === 401) {
        ++identityVersion.current; scope.current = null; saving.current = null;
        current.current = null; subject.current = null; dedupe.current = ''; clearPrivateState(client);
        setState({ ...empty, error: error.message });
      } else if (error instanceof AuthenticatedApiError && error.status === 404 && error.code === 'account_not_provisioned') {
        setState({ status: 'authenticated', session, account: null, accountStatus: 'not-provisioned', error: null });
      } else {
        // A temporary refresh failure must not unmount an editor with unsaved text.
        setState(previous => ({ status: 'error', session, account: previous.session?.user.id === session.user.id ? previous.account : null, accountStatus: 'error', error: error instanceof Error ? error.message : 'Não foi possível carregar sua conta.' }));
      }
      if (name !== undefined) throw error;
    }
  }, [client]);

  useEffect(() => {
    let active = true;
    const revisionRef = revision, sequenceRef = sequence, identityRef = identityVersion;
    mounted.current = true; dedupe.current = '';
    if (!supabase) { setState({ ...empty, status: 'error', error: 'A autenticação não está configurada.' }); return () => { mounted.current = false; }; }
    const initialRevision = revision.current;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const eventRevision = ++revision.current;
      // Never invoke SDK async methods inside its auth callback/lock.
      queueMicrotask(() => { if (active && mounted.current && eventRevision === revision.current) void receive(session); });
    });
    void supabase.auth.getSession().then(({ data: restored, error }) => {
      if (!mounted.current || revision.current !== initialRevision) return;
      if (error) setState({ ...empty, status: 'error', error: 'Não foi possível restaurar sua sessão. Tente novamente.' });
      else void receive(restored.session);
    }).catch(() => { if (mounted.current && revision.current === initialRevision) setState({ ...empty, status: 'error', error: 'Não foi possível restaurar sua sessão. Tente novamente.' }); });
    return () => { active = false; mounted.current = false; ++identityRef.current; saving.current = null; ++revisionRef.current; ++sequenceRef.current; request.current?.abort(); data.subscription.unsubscribe(); };
  }, [receive]);

  useEffect(() => {
    if (!state.session?.expires_at) return;
    const token = state.session.access_token;
    const timer = window.setTimeout(() => { if (current.current?.access_token === token) void receive(null, true); }, Math.max(0, state.session.expires_at * 1000 - Date.now()));
    return () => window.clearTimeout(timer);
  }, [state.session, receive]);

  const retry = async () => {
    if (!supabase) return;
    const version = revision.current;
    try {
      const { data, error } = await supabase.auth.getSession();
      if (!mounted.current || version !== revision.current) return;
      if (error) throw error;
      await receive(data.session, true);
    } catch { if (mounted.current && version === revision.current) setState(previous => ({ ...previous, status: 'error', error: 'Não foi possível restaurar sua sessão. Tente novamente.' })); }
  };
  const bootstrap = async (name: string) => {
    if (!current.current) throw new Error('Entre na sua conta antes de continuar.');
    await receive(current.current, true, name);
  };
  const signOut = async () => {
    if (!supabase) { await receive(null, true); return; }
    const startedSubject = current.current?.user.id;
    // Server-side guardian confirmation is revoked while the session still exists.
    if (startedSubject) await revokeBeforeSignOut();
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) { setState(previous => ({ ...previous, status: 'error', error: 'Não foi possível encerrar a sessão. Tente novamente.' })); throw new Error('Não foi possível encerrar a sessão.'); }
    if (current.current && current.current.user.id !== startedSubject) return;
    ++revision.current; await receive(null, true);
  };
  const updateDisplayName = async (name: string) => {
    const identity = current.current?.user.id;
    const version = identityVersion.current;
    if (!identity) throw new Error('Entre na sua conta antes de continuar.');
    if (saving.current) throw new Error('Aguarde o salvamento em andamento.');
    const operation = {}; saving.current = operation;
    const unchanged = () => mounted.current && identityVersion.current === version && current.current?.user.id === identity;
    try {
      const account = await updateAccountName(name, identity);
      if (!unchanged()) throw new Error('O acesso mudou. Abra novamente as informações da conta.');
      // Stop an older account GET from overwriting the confirmed PATCH response.
      ++sequence.current; request.current?.abort();
      setState(previous => unchanged() ? { ...previous, status: 'authenticated', session: current.current, account, accountStatus: 'ready', error: null } : previous);
    } catch (error) {
      if (!unchanged()) throw new Error('O acesso mudou. Abra novamente as informações da conta.');
      if (error instanceof AuthenticatedApiError && error.status === 401) await receive(current.current, true);
      throw error;
    } finally {
      if (saving.current === operation) saving.current = null;
    }
  };
  return <AuthContext.Provider value={{ ...state, retry, bootstrap, signOut, updateDisplayName }}>{children}</AuthContext.Provider>;
}
