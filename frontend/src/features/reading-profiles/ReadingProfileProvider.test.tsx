import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '../auth/AuthContext';
import { activeProfileStorageKey, clearPrivateState, privateQueryKey } from '../auth/privateState';
import { createQueryClient } from '../../lib/api/queryClient';
import { AuthenticatedApiError } from '../../lib/api/authenticatedClient';
import { DEFAULT_READER_SETTINGS } from '../reader/logic/readerCore';
import { ReadingProfileProvider } from './ReadingProfileProvider';
import { useReadingProfile } from './ReadingProfileContext';
import { preferencesFromReader, type ReadingProfile } from './types';

const api = vi.hoisted(() => ({ list: vi.fn(), one: vi.fn() }));
vi.mock('./service', async original => ({ ...await original<typeof import('./service')>(), getReadingProfiles: api.list, getReadingProfile: api.one }));
const A = '00000000-0000-4000-8000-000000000001', B = '00000000-0000-4000-8000-000000000002', FOREIGN = '00000000-0000-4000-8000-000000000003';
const profile = (id = A): ReadingProfile => ({ id, display_name: id === A ? 'Leitor A' : 'Leitor B', profile_type: 'child', avatar_key: 'book', preferences: preferencesFromReader(DEFAULT_READER_SETTINGS), archived_at: null, created_at: '2026-11-01T12:00:00Z', updated_at: '2026-11-01T12:00:00Z' });
let auth: AuthState;
const session = (id: string, token = 'test-token') => ({ user: { id }, access_token: token } as Session);
function Consumer() {
  const state = useReadingProfile();
  return <><h1>Biblioteca pública</h1><output data-testid="status">{state.status}</output><output data-testid="profiles">{state.profiles.map(p=>p.display_name).join(',')}</output><output data-testid="active">{state.activeProfile?.id ?? ''}</output>{state.error && <p role="alert">{state.error}</p>}
    <button onClick={()=>void state.selectProfile(A).catch(()=>{})}>Select A</button><button onClick={()=>void state.selectProfile(B).catch(()=>{})}>Select B</button><button onClick={()=>void state.selectProfile(FOREIGN).catch(()=>{})}>Select foreign</button><button onClick={()=>void state.selectProfile(null)}>Clear</button><button onClick={()=>void state.refresh()}>Refresh</button></>;
}
function tree(client: ReturnType<typeof createQueryClient>, enabled = true) {
  return <QueryClientProvider client={client}><AuthContext.Provider value={auth}><ReadingProfileProvider enabled={enabled}><Consumer/></ReadingProfileProvider></AuthContext.Provider></QueryClientProvider>;
}
function open(enabled = true) { const client = createQueryClient(); return { ...render(tree(client,enabled)), client }; }
function deferred<T>() { let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve}; }
beforeEach(()=>{
  vi.clearAllMocks();sessionStorage.clear();localStorage.clear();
  auth={status:'authenticated',session:session('parent-a'),account:{id:'account-a',display_name:'Responsável',role:'reader'},accountStatus:'ready',error:null,bootstrap:vi.fn(),retry:vi.fn(),signOut:vi.fn(),updateDisplayName:vi.fn()};
  api.list.mockResolvedValue([profile(),profile(B)]);api.one.mockImplementation(async(id:string)=>profile(id));
});

describe('fundação do perfil ativo',()=>{
  it('desativado não solicita endpoints nem bloqueia os filhos',()=>{
    open(false);expect(screen.getByTestId('status')).toHaveTextContent('disabled');expect(screen.getByRole('heading',{name:'Biblioteca pública'})).toBeInTheDocument();expect(api.list).not.toHaveBeenCalled();
  });
  it('não escolhe perfil automaticamente, mesmo com perfis disponíveis',async()=>{
    open();await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('ready'));expect(screen.getByTestId('active')).toBeEmptyDOMElement();expect(api.one).not.toHaveBeenCalled();
  });
  it('ausência de perfis não bloqueia a navegação nem dispara criação',async()=>{
    api.list.mockResolvedValue([]);open();await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('ready'));expect(screen.getByTestId('profiles')).toBeEmptyDOMElement();expect(screen.getByRole('heading')).toHaveTextContent('Biblioteca pública');expect(auth.bootstrap).not.toHaveBeenCalled();
  });
  it('visitante e provisionamento pendente não consultam perfis',()=>{
    auth={...auth,session:null,account:null,status:'unauthenticated'};const view=open();expect(api.list).not.toHaveBeenCalled();expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated');
    auth={...auth,session:session('parent-a'),status:'authenticated',accountStatus:'not-provisioned'};view.rerender(tree(view.client));expect(screen.getByTestId('status')).toHaveTextContent('idle');expect(api.list).not.toHaveBeenCalled();
  });
  it('seleção salva só é restaurada após leitura validada pelo backend',async()=>{
    sessionStorage.setItem(activeProfileStorageKey('parent-a'),A);const pending=deferred<ReadingProfile>();api.one.mockReturnValueOnce(pending.promise);
    open();await waitFor(()=>expect(api.one).toHaveBeenCalled());expect(screen.getByTestId('active')).toBeEmptyDOMElement();
    await act(async()=>pending.resolve(profile()));expect(screen.getByTestId('active')).toHaveTextContent(A);expect(api.one).toHaveBeenCalledWith(A,'parent-a',expect.any(AbortSignal));
  });
  it.each([FOREIGN,'not-a-profile'])('descarta candidato inexistente, estrangeiro ou inválido: %s',async value=>{
    sessionStorage.setItem(activeProfileStorageKey('parent-a'),value);open();await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('ready'));
    expect(screen.getByTestId('active')).toBeEmptyDOMElement();expect(sessionStorage.getItem(activeProfileStorageKey('parent-a'))).toBeNull();expect(api.one).not.toHaveBeenCalled();
  });
  it('perfil arquivado/excluído entre listagem e restauração não é selecionado',async()=>{
    sessionStorage.setItem(activeProfileStorageKey('parent-a'),A);api.one.mockRejectedValueOnce(new AuthenticatedApiError('missing',404));open();
    await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('ready'));expect(screen.getByTestId('active')).toBeEmptyDOMElement();expect(sessionStorage.getItem(activeProfileStorageKey('parent-a'))).toBeNull();
  });
  it('seleciona, persiste por conta e limpa no logout sem tocar nos legados',async()=>{
    localStorage.setItem('jardim-de-papel:favorites','["guest"]');localStorage.setItem('jardim-de-papel:reader-settings','guest-settings');
    const view=open();await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('ready'));fireEvent.click(screen.getByText('Select A'));await waitFor(()=>expect(screen.getByTestId('active')).toHaveTextContent(A));
    expect(sessionStorage.getItem(activeProfileStorageKey('parent-a'))).toBe(A);
    auth={...auth,session:null,account:null,status:'unauthenticated'};view.rerender(tree(view.client));expect(screen.getByTestId('active')).toBeEmptyDOMElement();expect(screen.getByTestId('profiles')).toBeEmptyDOMElement();
    expect(sessionStorage.getItem(activeProfileStorageKey('parent-a'))).toBeNull();expect(view.client.getQueryData(privateQueryKey('parent-a','reading-profiles'))).toBeUndefined();
    expect(localStorage.getItem('jardim-de-papel:favorites')).toBe('["guest"]');expect(localStorage.getItem('jardim-de-papel:reader-settings')).toBe('guest-settings');
  });
  it('mudança de conta ignora resposta lenta anterior',async()=>{
    const old=deferred<ReadingProfile[]>();api.list.mockReturnValueOnce(old.promise).mockResolvedValueOnce([profile(B)]);const view=open();
    auth={...auth,session:session('parent-b'),account:{id:'account-b',display_name:'Outra conta',role:'reader'}};view.rerender(tree(view.client));await waitFor(()=>expect(screen.getByTestId('profiles')).toHaveTextContent('Leitor B'));
    await act(async()=>old.resolve([profile()]));expect(screen.getByTestId('profiles')).not.toHaveTextContent('Leitor A');expect(view.client.getQueryData(privateQueryKey('parent-a','reading-profiles'))).toBeUndefined();
  });
  it('uma seleção lenta não vence outra seleção mais recente',async()=>{
    open();await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('ready'));const old=deferred<ReadingProfile>();api.one.mockReturnValueOnce(old.promise);
    fireEvent.click(screen.getByText('Select A'));fireEvent.click(screen.getByText('Select B'));await waitFor(()=>expect(screen.getByTestId('active')).toHaveTextContent(B));
    await act(async()=>old.resolve(profile()));expect(screen.getByTestId('active')).toHaveTextContent(B);expect(sessionStorage.getItem(activeProfileStorageKey('parent-a'))).toBe(B);
  });
  it('seleção pendente não restaura dados depois de trocar de conta',async()=>{
    const view=open();await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('ready'));const old=deferred<ReadingProfile>();api.one.mockReturnValueOnce(old.promise);
    fireEvent.click(screen.getByText('Select A'));auth={...auth,session:session('parent-b'),account:{id:'account-b',display_name:'Outro responsável',role:'reader'}};api.list.mockResolvedValue([profile(B)]);view.rerender(tree(view.client));
    await waitFor(()=>expect(screen.getByTestId('profiles')).toHaveTextContent('Leitor B'));await act(async()=>old.resolve(profile()));
    expect(screen.getByTestId('active')).toBeEmptyDOMElement();expect(sessionStorage.getItem(activeProfileStorageKey('parent-a'))).toBeNull();expect(sessionStorage.getItem(activeProfileStorageKey('parent-b'))).toBeNull();
  });
  it('renovação normal do token não limpa o perfil selecionado',async()=>{
    const view=open();await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('ready'));fireEvent.click(screen.getByText('Select A'));await waitFor(()=>expect(screen.getByTestId('active')).toHaveTextContent(A));
    auth={...auth,session:session('parent-a','renewed-token'),accountStatus:'loading'};view.rerender(tree(view.client));expect(screen.getByTestId('active')).toHaveTextContent(A);expect(api.list).toHaveBeenCalledOnce();
  });
  it('falha de rede é recuperável sem logout e sem redirecionar',async()=>{
    api.list.mockRejectedValueOnce(new Error('offline'));open();expect(await screen.findByRole('alert')).toHaveTextContent('Confira a conexão');expect(auth.signOut).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Refresh'));await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('ready'));expect(screen.getByRole('heading')).toHaveTextContent('Biblioteca pública');
  });
  it('rejeita seleção fora da lista e não chama outro perfil',async()=>{
    open();await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('ready'));fireEvent.click(screen.getByText('Select foreign'));expect(await screen.findByRole('alert')).toHaveTextContent('não está disponível');expect(api.one).not.toHaveBeenCalled();
  });
  it('limpeza de autenticação preserva somente candidato da mesma conta para revalidar',()=>{
    const client=createQueryClient();sessionStorage.setItem(activeProfileStorageKey('parent-a'),A);sessionStorage.setItem(activeProfileStorageKey('parent-b'),B);
    clearPrivateState(client,'parent-a');expect(sessionStorage.getItem(activeProfileStorageKey('parent-a'))).toBe(A);expect(sessionStorage.getItem(activeProfileStorageKey('parent-b'))).toBeNull();
    clearPrivateState(client);expect(sessionStorage.getItem(activeProfileStorageKey('parent-a'))).toBeNull();
  });
});
