import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { StrictMode, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '../../lib/api/queryClient';
import { AuthProvider } from './AuthProvider';
import { useAuth } from './AuthContext';
import { FAMILY_CONFIRMATION_KEY, FAMILY_RECOVERY_KEY, privateQueryKey, privateStorageKey } from './privateState';
import { AuthenticatedApiError } from '../../lib/api/authenticatedClient';
import { AdminProvider } from '../admin/AdminProvider';
import { useAdmin } from '../admin/AdminContext';
import { ReadingProfileProvider } from '../reading-profiles/ReadingProfileProvider';
import { useReadingProfile } from '../reading-profiles/ReadingProfileContext';

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), signOut: vi.fn(), onAuthStateChange: vi.fn(), account: vi.fn(), bootstrap: vi.fn(), update: vi.fn(), admin: vi.fn(), revoke: vi.fn() }));
vi.mock('../reading-profiles/parental', () => ({ revokeBeforeSignOut: mocks.revoke }));
vi.mock('../../lib/supabase', () => ({ supabase: { auth: { getSession: mocks.getSession, signOut: mocks.signOut, onAuthStateChange: mocks.onAuthStateChange } } }));
vi.mock('./account', () => ({ getAccount: mocks.account, bootstrapAccount: mocks.bootstrap, updateAccountName: mocks.update }));
vi.mock('../admin/auth', async () => ({ ...await import('../../lib/supabase'), fetchAdmin: mocks.admin, AdminAuthError: class extends Error {} }));
let session: Session | null;
const listeners = new Set<(event: string, value: Session | null) => void>();
const user = (id: string, token = id): Session => ({ user: { id }, access_token: token, refresh_token: 'test-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now()/1000)+3600, expires_in: 3600 } as Session);
const account = (id = 'a') => ({ id, display_name: 'Responsável', role: 'reader' as const });
async function emit(value: Session | null, event = 'SIGNED_IN') { session = value; await act(async () => { listeners.forEach(listener => listener(event, value)); }); }
function Consumer() {
  const auth = useAuth();
  const [saved,setSaved]=useState('');
  return <><output data-testid="name">{auth.account?.display_name ?? ''}</output><output data-testid="save-result">{saved}</output><button onClick={() => void auth.updateDisplayName('Nome editado').then(()=>setSaved('saved'),()=>setSaved('failed'))}>Save name</button><output data-testid="status">{auth.status}</output><output data-testid="account-status">{auth.accountStatus}</output><output data-testid="user">{auth.session?.user.id ?? ''}</output><output data-testid="account">{auth.account?.id ?? ''}</output>{auth.error && <p role="alert">{auth.error}</p>}<button onClick={() => void auth.retry()}>Retry</button><button onClick={() => void auth.signOut().catch(()=>{})}>Logout</button><button onClick={() => void auth.bootstrap('Nome real').catch(()=>{})}>Bootstrap</button></>;
}
function open(children = <Consumer />, strict = false) {
  const client = createQueryClient();
  const tree = <QueryClientProvider client={client}><AuthProvider>{children}</AuthProvider></QueryClientProvider>;
  return { ...render(strict ? <StrictMode>{tree}</StrictMode> : tree), client };
}
beforeEach(() => {
  vi.resetAllMocks(); localStorage.clear(); sessionStorage.clear(); listeners.clear(); session = null;
  mocks.getSession.mockImplementation(async () => ({ data: { session }, error: null }));
  mocks.onAuthStateChange.mockImplementation((callback) => { listeners.add(callback); return { data: { subscription: { unsubscribe: () => listeners.delete(callback) } } }; });
  mocks.account.mockResolvedValue(account()); mocks.bootstrap.mockResolvedValue(account()); mocks.update.mockResolvedValue({...account(),display_name:'Nome editado'});
  mocks.signOut.mockImplementation(async () => { session = null; listeners.forEach(callback => callback('SIGNED_OUT', null)); return { error: null }; });
  mocks.admin.mockResolvedValue({ id:'admin',role:'admin',email:null });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('sessão familiar global', () => {
  it('contexto de leitura desativado não altera a restauração da conta nem inicia chamadas privadas',async()=>{
    function ReadingState(){const profile=useReadingProfile();return <p>Perfis: {profile.status}</p>;}
    session=user('a');open(<ReadingProfileProvider enabled={false}><Consumer/><ReadingState/></ReadingProfileProvider>);
    await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    expect(screen.getByText('Perfis: disabled')).toBeInTheDocument();expect(mocks.getSession).toHaveBeenCalledOnce();expect(mocks.account).toHaveBeenCalledOnce();
  });
  it('restaura o nome confirmado pelo backend depois de remontar o provider',async()=>{
    session=user('a');const view=open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    fireEvent.click(screen.getByText('Save name'));await waitFor(()=>expect(screen.getByTestId('name')).toHaveTextContent('Nome editado'));view.unmount();
    mocks.account.mockResolvedValue({...account(),display_name:'Nome editado'});open();await waitFor(()=>expect(screen.getByTestId('name')).toHaveTextContent('Nome editado'));
    expect(mocks.bootstrap).not.toHaveBeenCalled();
  });
  it('renovação durante PATCH não produz falso erro e GET antigo não desfaz a gravação',async()=>{
    session=user('a');open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    let finishWrite!:(value:ReturnType<typeof account>)=>void,finishRead!:(value:ReturnType<typeof account>)=>void;
    mocks.update.mockImplementationOnce(()=>new Promise(resolve=>{finishWrite=resolve;}));
    fireEvent.click(screen.getByText('Save name'));
    mocks.account.mockImplementationOnce(()=>new Promise(resolve=>{finishRead=resolve;}));
    await emit(user('a','renewed'),'TOKEN_REFRESHED');
    await act(async()=>finishWrite({...account(),display_name:'Nome editado'}));
    expect(screen.getByTestId('save-result')).toHaveTextContent('saved');
    await act(async()=>finishRead(account()));
    expect(screen.getByTestId('name')).toHaveTextContent('Nome editado');expect(mocks.signOut).not.toHaveBeenCalled();
  });
  it('falha temporária na consulta de renovação mantém a conta e não impede salvar',async()=>{
    session=user('a');open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    mocks.account.mockRejectedValueOnce(new AuthenticatedApiError('temporário',503));await emit(user('a','renewed'),'TOKEN_REFRESHED');
    expect(screen.getByTestId('name')).toHaveTextContent('Responsável');expect(screen.getByTestId('status')).toHaveTextContent('error');
    fireEvent.click(screen.getByText('Save name'));await waitFor(()=>expect(screen.getByTestId('save-result')).toHaveTextContent('saved'));
    expect(screen.getByTestId('name')).toHaveTextContent('Nome editado');expect(screen.getByTestId('status')).toHaveTextContent('authenticated');
  });
  it('descarta PATCH pendente depois de logout mesmo se a resposta chegar depois',async()=>{
    session=user('a');open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    let finish!:(value:ReturnType<typeof account>)=>void;mocks.update.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    fireEvent.click(screen.getByText('Save name'));await emit(null,'SIGNED_OUT');await act(async()=>finish({...account(),display_name:'Nome antigo'}));
    expect(screen.getByTestId('name')).toBeEmptyDOMElement();expect(screen.getByTestId('save-result')).toHaveTextContent('failed');expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated');
  });
  it('descarta a resposta de uma sessão anterior da mesma pessoa',async()=>{
    const token=(id:string)=>`${btoa('{}')}.${btoa(JSON.stringify({session_id:id}))}.test`;
    session=user('a',token('old-session'));open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    let finish!:(value:ReturnType<typeof account>)=>void;mocks.update.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));fireEvent.click(screen.getByText('Save name'));
    await emit(user('a',token('new-session')));await act(async()=>finish({...account(),display_name:'Nome de sessão antiga'}));
    expect(screen.getByTestId('save-result')).toHaveTextContent('failed');expect(screen.getByTestId('name')).not.toHaveTextContent('Nome de sessão antiga');
  });
  it('impede escritas simultâneas e libera nova tentativa após erro real',async()=>{
    session=user('a');open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    let fail!:(reason:Error)=>void;mocks.update.mockImplementationOnce(()=>new Promise((_,reject)=>{fail=reject;}));
    fireEvent.click(screen.getByText('Save name'));fireEvent.click(screen.getByText('Save name'));expect(mocks.update).toHaveBeenCalledOnce();
    await act(async()=>fail(new Error('offline')));expect(screen.getByTestId('name')).toHaveTextContent('Responsável');
    fireEvent.click(screen.getByText('Save name'));await waitFor(()=>expect(screen.getByTestId('save-result')).toHaveTextContent('saved'));
  });
  it('JWT recusado em uma escrita é revalidado e não mantém dados de uma sessão inválida',async()=>{
    session=user('a');open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    mocks.update.mockRejectedValueOnce(new AuthenticatedApiError('expirou',401));mocks.account.mockRejectedValueOnce(new AuthenticatedApiError('expirou',401));
    fireEvent.click(screen.getByText('Save name'));await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));
    expect(screen.getByTestId('name')).toBeEmptyDOMElement();expect(screen.getByTestId('save-result')).toHaveTextContent('failed');
  });
  it('salva o nome da própria conta e atualiza o estado global sem refazer o cadastro',async()=>{
    session=user('a');open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    fireEvent.click(screen.getByText('Save name'));await waitFor(()=>expect(screen.getByTestId('name')).toHaveTextContent('Nome editado'));
    expect(mocks.update).toHaveBeenCalledWith('Nome editado','a');expect(mocks.bootstrap).not.toHaveBeenCalled();
  });
  it('salvamento anterior não altera o nome de outra identidade',async()=>{
    let finish!:(value:ReturnType<typeof account>)=>void;session=user('a');open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    mocks.update.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));fireEvent.click(screen.getByText('Save name'));await emit(user('b'));
    await act(async()=>finish({...account('a'),display_name:'Nome antigo'}));expect(screen.getByTestId('user')).toHaveTextContent('b');expect(screen.getByTestId('name')).not.toHaveTextContent('Nome antigo');
  });
  it('preserva recibo da mesma identidade na restauração e remove provas ao sair ou trocar de conta',async()=>{
    session=user('a');sessionStorage.setItem(FAMILY_CONFIRMATION_KEY,JSON.stringify({subject:'a',until:Date.now()+10000}));
    open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));expect(sessionStorage.getItem(FAMILY_CONFIRMATION_KEY)).not.toBeNull();
    sessionStorage.setItem(FAMILY_RECOVERY_KEY,'a');await emit(user('b'));expect(sessionStorage.getItem(FAMILY_CONFIRMATION_KEY)).toBeNull();expect(sessionStorage.getItem(FAMILY_RECOVERY_KEY)).toBeNull();
    sessionStorage.setItem(FAMILY_RECOVERY_KEY,'b');fireEvent.click(screen.getByText('Logout'));await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));expect(sessionStorage.getItem(FAMILY_RECOVERY_KEY)).toBeNull();
  });
  it('inicializa sem sessão e não consulta nem provisiona uma conta', async () => {
    open(); await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));
    expect(mocks.account).not.toHaveBeenCalled();expect(mocks.bootstrap).not.toHaveBeenCalled();
  });
  it('restaura sessão e deduplica eventos repetidos', async () => {
    session=user('a');open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    await emit(session,'INITIAL_SESSION');await emit(session);expect(mocks.account).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('user')).toHaveTextContent('a');
  });
  it('aceita token renovado sem logout nem limpeza do cache da mesma conta', async () => {
    session=user('a');const {client}=open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    client.setQueryData(privateQueryKey('a','test'),'mine');await emit(user('a','renewed'),'TOKEN_REFRESHED');
    await waitFor(()=>expect(mocks.account).toHaveBeenCalledTimes(2));expect(client.getQueryData(privateQueryKey('a','test'))).toBe('mine');expect(mocks.signOut).not.toHaveBeenCalled();
  });
  it('distingue conta não provisionada e só cria com um nome explícito',async()=>{
    session=user('a');mocks.account.mockRejectedValue(new AuthenticatedApiError('missing',404,'account_not_provisioned'));open();
    await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('not-provisioned'));
    expect(screen.getByTestId('status')).toHaveTextContent('authenticated');expect(mocks.bootstrap).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Bootstrap'));await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    expect(mocks.bootstrap).toHaveBeenCalledWith('Nome real',expect.any(AbortSignal));
  });
  it('preserva sessão em falha de rede ou schema e permite nova tentativa',async()=>{
    session=user('a');mocks.account.mockRejectedValueOnce(new AuthenticatedApiError('temporário',503));open();
    await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('error'));expect(screen.getByTestId('user')).toHaveTextContent('a');
    expect(mocks.signOut).not.toHaveBeenCalled();fireEvent.click(screen.getByText('Retry'));
    await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
  });
  it('não confunde outro 404 com conta não provisionada',async()=>{
    session=user('a');mocks.account.mockRejectedValue(new AuthenticatedApiError('endpoint indisponível',404));open();
    await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('error'));expect(mocks.bootstrap).not.toHaveBeenCalled();
  });
  it('trata JWT recusado pelo backend e sessão já expirada',async()=>{
    session=user('a');mocks.account.mockRejectedValueOnce(new AuthenticatedApiError('expirou',401));open();
    await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));expect(screen.getByTestId('user')).toBeEmptyDOMElement();
    await emit({...user('b'),expires_at:1});expect(mocks.account).toHaveBeenCalledTimes(1);
  });
  it('logout real limpa apenas estado privado e não importa dados de visitante',async()=>{
    session=user('a');const {client}=open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    client.setQueryData(privateQueryKey('a','test'),'secret');client.setQueryData(['stories'],'public');
    localStorage.setItem(privateStorageKey('a','favorites'),'private');localStorage.setItem('jardim-de-papel:favorites','guest');
    fireEvent.click(screen.getByText('Logout'));await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));
    expect(mocks.signOut).toHaveBeenCalledWith({scope:'local'});expect(client.getQueryData(privateQueryKey('a','test'))).toBeUndefined();expect(client.getQueryData(['stories'])).toBe('public');
    expect(localStorage.getItem(privateStorageKey('a','favorites'))).toBeNull();expect(localStorage.getItem('jardim-de-papel:favorites')).toBe('guest');
  });
  it('revoga a confirmação do responsável no servidor antes de encerrar a sessão',async()=>{
    const order:string[]=[];mocks.revoke.mockImplementation(async()=>{order.push('revoke');});
    const signOut=mocks.signOut.getMockImplementation()!;mocks.signOut.mockImplementation(async(...args:unknown[])=>{order.push('signOut');return signOut(...args);});
    session=user('a');open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    fireEvent.click(screen.getByText('Logout'));await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated'));
    expect(order).toEqual(['revoke','signOut']);
  });
  it('troca de conta cancela resposta anterior sem expor seus dados',async()=>{
    let finish!:(value:ReturnType<typeof account>)=>void;session=user('a');mocks.account.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce(account('b'));
    const {client}=open();await waitFor(()=>expect(mocks.account).toHaveBeenCalledTimes(1));client.setQueryData(privateQueryKey('a','test'),'old');
    await emit(user('b'));await waitFor(()=>expect(screen.getByTestId('account')).toHaveTextContent('b'));await act(async()=>finish(account('a')));
    expect(screen.getByTestId('user')).toHaveTextContent('b');expect(screen.getByTestId('account')).toHaveTextContent('b');expect(client.getQueryData(privateQueryKey('a','test'))).toBeUndefined();
  });
  it('um evento mais recente vence restauração lenta durante a inicialização',async()=>{
    let finish!:(value:unknown)=>void;mocks.getSession.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));open();
    await emit(user('b'));await waitFor(()=>expect(screen.getByTestId('user')).toHaveTextContent('b'));
    await act(async()=>finish({data:{session:user('a')},error:null}));expect(screen.getByTestId('user')).toHaveTextContent('b');expect(mocks.account).toHaveBeenCalledTimes(1);
  });
  it('não bloqueia rotas públicas durante verificação inicial',()=>{
    mocks.getSession.mockReturnValue(new Promise(()=>{}));
    open(<MemoryRouter initialEntries={['/biblioteca']}><Routes><Route path="/biblioteca" element={<h1>Biblioteca pública</h1>}/></Routes></MemoryRouter>);
    expect(screen.getByRole('heading',{name:'Biblioteca pública'})).toBeInTheDocument();
  });
  it('mantém a autorização administrativa independente da falha familiar',async()=>{
    function Admin(){return <p>{useAdmin().identity?.role ?? 'verificando admin'}</p>;}
    session=user('a');mocks.account.mockRejectedValue(new AuthenticatedApiError('schema pendente',503));
    open(<><Consumer/><AdminProvider><Admin/></AdminProvider></>);await emit(session);
    expect(await screen.findByText('admin')).toBeInTheDocument();expect(screen.getByTestId('status')).toHaveTextContent('error');
    expect(mocks.admin).toHaveBeenCalled();
  });
  it('tolera StrictMode e limpa assinaturas ao desmontar',async()=>{
    session=user('a');const result=open(<Consumer/>,true);await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    expect(mocks.account).toHaveBeenCalledTimes(1);expect(listeners.size).toBe(1);result.unmount();expect(listeners.size).toBe(0);
  });
  it('expira a sessão em memória se não houver renovação do SDK',async()=>{
    vi.useFakeTimers();session={...user('a'),expires_at:Math.floor(Date.now()/1000)+2};
    await act(async()=>{open();});expect(screen.getByTestId('user')).toHaveTextContent('a');
    await act(async()=>{await vi.advanceTimersByTimeAsync(2100);});
    expect(screen.getByTestId('status')).toHaveTextContent('unauthenticated');expect(mocks.signOut).not.toHaveBeenCalled();
  });
  it('não informa logout concluído quando o SDK falha',async()=>{
    session=user('a');open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    mocks.signOut.mockResolvedValueOnce({error:new Error('offline')});fireEvent.click(screen.getByText('Logout'));
    await waitFor(()=>expect(screen.getByTestId('status')).toHaveTextContent('error'));expect(screen.getByTestId('user')).toHaveTextContent('a');
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível encerrar');
  });
  it('não deixa logout lento da conta anterior apagar a nova identidade',async()=>{
    let finish!:(value:unknown)=>void;session=user('a');open();await waitFor(()=>expect(screen.getByTestId('account-status')).toHaveTextContent('ready'));
    mocks.signOut.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));fireEvent.click(screen.getByText('Logout'));
    await emit(user('b'));await act(async()=>finish({error:null}));expect(screen.getByTestId('user')).toHaveTextContent('b');
  });
});
