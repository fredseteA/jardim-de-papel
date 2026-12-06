import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from './AuthContext';
import { AccountInformation } from './AccountInformation';
const calls = vi.hoisted(() => ({ email: vi.fn() }));
vi.mock('./familyAuth', async original => ({ ...await original<typeof import('./familyAuth')>(), familyEmailIdentity: calls.email }));
let auth: AuthState;
afterEach(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks();
  calls.email.mockResolvedValue({ email: 'maria@example.test', confirmed: true });
  auth = { status: 'authenticated', session: { user: { id: 'parent' } } as AuthState['session'], account: { id: 'a', display_name: 'Maria Silva', role: 'reader' }, accountStatus: 'ready', error: null, retry: vi.fn(), bootstrap: vi.fn(), updateDisplayName: vi.fn().mockResolvedValue(undefined), signOut: vi.fn() };
});
function open() { return render(<AuthContext.Provider value={auth}><MemoryRouter><AccountInformation /></MemoryRouter></AuthContext.Provider>); }
function edit(value: string) { fireEvent.click(screen.getByRole('button', { name: 'Editar informações' })); fireEvent.change(screen.getByLabelText('Nome completo', {exact:true}), { target: { value } }); }
describe('informações da conta', () => {
  it('apresenta e edita nomes compostos sem divisões nem selo de confirmação automática',async()=>{
    auth.account={...auth.account!,display_name:'Ana Maria de Oliveira'};open();await screen.findByText('maria@example.test');
    expect(screen.queryByText('Primeiro nome')).not.toBeInTheDocument();expect(screen.queryByText('Sobrenome')).not.toBeInTheDocument();
    expect(screen.queryByText('Verificação registrada')).not.toBeInTheDocument();expect(screen.queryByText('Sem verificação registrada')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Editar informações'}));expect(screen.getByLabelText('Nome completo')).toHaveValue('Ana Maria de Oliveira');
    fireEvent.change(screen.getByLabelText('Nome completo'),{target:{value:' Ana   Maria de   Oliveira '}});fireEvent.click(screen.getByRole('button',{name:'Salvar alterações'}));
    expect(await screen.findByRole('status')).toHaveTextContent('Nenhuma alteração');expect(auth.updateDisplayName).not.toHaveBeenCalled();
  });
  it('normaliza espaços antes de salvar o nome inteiro',async()=>{
    open();await screen.findByText('maria@example.test');edit('  João   Luís da   Conceição  ');fireEvent.click(screen.getByRole('button',{name:'Salvar alterações'}));
    await waitFor(()=>expect(auth.updateDisplayName).toHaveBeenCalledWith('João Luís da Conceição'));
  });
  it('valida nome completo obrigatório e o limite de 80 caracteres',async()=>{
    open();await screen.findByText('maria@example.test');edit('');fireEvent.click(screen.getByRole('button',{name:'Salvar alterações'}));
    expect(screen.getByLabelText('Nome completo',{exact:true})).toHaveAttribute('aria-invalid','true');expect(auth.updateDisplayName).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Nome completo',{exact:true}),{target:{value:'A'.repeat(81)}});fireEvent.click(screen.getByRole('button',{name:'Salvar alterações'}));expect(await screen.findByText(/nome completo deve ter até 80/)).toBeInTheDocument();expect(auth.updateDisplayName).not.toHaveBeenCalled();
  });
  it('bloqueia retorno com edição pendente e só descarta após confirmação',async()=>{
    // Node's native Request rejects jsdom's AbortSignal. There are no loaders
    // in this routing test; adapt only that boundary, not application routing.
    const NativeRequest = Request;
    vi.stubGlobal('Request', class extends NativeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) { super(input, { ...init, signal: undefined }); }
    });
    const router=createMemoryRouter([{path:'/perfil/informacoes',element:<AccountInformation/>},{path:'/perfil',element:<p>Perfil destino</p>}],{initialEntries:['/perfil/informacoes']});
    render(<AuthContext.Provider value={auth}><RouterProvider router={router}/></AuthContext.Provider>);await screen.findByText('maria@example.test');edit('Nome novo');fireEvent.click(screen.getByRole('link',{name:'Voltar ao Perfil'}));expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Continuar editando'}));expect(screen.getByLabelText('Nome completo',{exact:true})).toHaveValue('Nome novo');fireEvent.click(screen.getByRole('link',{name:'Voltar ao Perfil'}));fireEvent.click(screen.getByRole('button',{name:'Descartar alterações'}));expect(await screen.findByText('Perfil destino')).toBeInTheDocument();expect(auth.updateDisplayName).not.toHaveBeenCalled();
  });
  it('visitante não vê dados pessoais na subpágina',()=>{
    auth={...auth,session:null,account:null,status:'unauthenticated',accountStatus:'idle'};open();expect(screen.getByRole('link',{name:'Entrar'})).toBeInTheDocument();expect(screen.queryByText('Maria Silva')).not.toBeInTheDocument();expect(calls.email).not.toHaveBeenCalled();
  });
  it('exibe dados da conta e entrada para recuperação de senha sem ampliar cadastro', async () => {
    open(); expect(screen.getByRole('heading',{name:'Maria Silva'})).toBeInTheDocument(); expect(await screen.findByText('maria@example.test')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Redefinir minha senha' })).toHaveAttribute('href', '/esqueci-senha'); expect(screen.queryByLabelText('Nome completo', {exact:true})).not.toBeInTheDocument();
  });
  it('edita e informa sucesso depois da gravação', async () => {
    open(); await screen.findByText('maria@example.test'); edit('Maria Souza'); fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    expect(await screen.findByRole('status')).toHaveTextContent('salvas com sucesso'); expect(auth.updateDisplayName).toHaveBeenCalledWith('Maria Souza'); expect(auth.bootstrap).not.toHaveBeenCalled();
  });
  it('falha libera nova tentativa e preserva o nome digitado', async () => {
    auth.updateDisplayName = vi.fn().mockRejectedValueOnce(new Error('Serviço indisponível')); open(); await screen.findByText('maria@example.test'); edit('Maria Souza'); fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('indisponível'); expect(screen.getByLabelText('Nome completo', {exact:true})).toHaveValue('Maria Souza'); expect(screen.getByRole('button', { name: 'Salvar alterações' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' })); await waitFor(() => expect(auth.updateDisplayName).toHaveBeenCalledTimes(2));
  });
  it('cancelar descarta edição sem chamada ao backend', async () => {
    open(); await screen.findByText('maria@example.test'); edit('Outro nome'); fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));fireEvent.click(screen.getByRole('button',{name:'Descartar alterações'})); expect(screen.getByRole('heading',{name:'Maria Silva'})).toBeInTheDocument(); expect(auth.updateDisplayName).not.toHaveBeenCalled();
  });
  it('impede duplo envio enquanto salva', async () => {
    let finish!: () => void; auth.updateDisplayName = vi.fn().mockImplementation(() => new Promise<void>(resolve => { finish = resolve; })); open(); await screen.findByText('maria@example.test'); edit('Nome alterado'); fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    expect(screen.getByRole('button', { name: 'Salvando…' })).toBeDisabled(); expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled(); expect(auth.updateDisplayName).toHaveBeenCalledOnce(); finish(); expect(await screen.findByRole('status')).toHaveTextContent('salvas');
  });
});
