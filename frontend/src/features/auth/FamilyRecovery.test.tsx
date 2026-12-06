import { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FamilyForgotPassword, FamilyResetPassword } from './FamilyAuthPages';
import { FAMILY_RECOVERY_KEY } from './privateState';

const sdk = vi.hoisted(() => ({ getUser: vi.fn(), setSession: vi.fn(), updateUser: vi.fn(), signOut: vi.fn(), resetPasswordForEmail: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ supabase: { auth: sdk } }));
vi.mock('../discovery/HomeHeader', () => ({ HomeHeader: () => <span>Jardim de Papel</span> }));
beforeEach(() => {
  vi.resetAllMocks(); sessionStorage.clear(); window.history.replaceState({}, '', '/redefinir-senha');
  sdk.getUser.mockResolvedValue({ data: { user: { id: 'parent', email_confirmed_at: 'test-date' } }, error: null });
  sdk.setSession.mockResolvedValue({ error: null }); sdk.updateUser.mockResolvedValue({ error: null });
  sdk.signOut.mockResolvedValue({ error: null }); sdk.resetPasswordForEmail.mockResolvedValue({ error: null });
});
afterEach(() => vi.restoreAllMocks());
function open(valid = false) {
  if (valid) window.history.replaceState({}, '', '/redefinir-senha#type=recovery&access_token=test-only&refresh_token=test-only');
  return render(<StrictMode><MemoryRouter><FamilyResetPassword /></MemoryRouter></StrictMode>);
}
async function fill(confirmation = 'SenhaForte123') {
  fireEvent.change(await screen.findByLabelText('Nova senha', { exact: true }), { target: { value: 'SenhaForte123' } });
  fireEvent.change(screen.getByLabelText('Confirmar senha', { exact: true }), { target: { value: confirmation } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Salvar nova senha' })); });
}

describe('recuperação familiar por e-mail', () => {
  it('mostra resposta neutra e usa a URL de retorno canônica', async () => {
    render(<MemoryRouter><FamilyForgotPassword /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('E-mail', { exact: true }), { target: { value: 'family@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar link de recuperação' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Se houver uma conta');
    expect(sdk.resetPasswordForEmail).toHaveBeenCalledWith('family@example.test', { redirectTo: `${location.origin}/redefinir-senha` });
  });
  it('recusa acesso direto mesmo com uma sessão autenticada comum', async () => {
    open(); expect(await screen.findByRole('alert')).toHaveTextContent('link não pôde');
    expect(screen.queryByLabelText('Nova senha')).not.toBeInTheDocument(); expect(sdk.updateUser).not.toHaveBeenCalled();
  });
  it('recusa link expirado sem exibir os detalhes do retorno', async () => {
    window.history.replaceState({}, '', '/redefinir-senha#error=expired&error_description=private-token');open();
    expect(await screen.findByRole('alert')).toHaveTextContent('expirado');expect(screen.queryByText('private-token')).not.toBeInTheDocument();expect(location.hash).toBe('');
  });
  it('valida senhas diferentes e permite nova tentativa', async () => {
    open(true);await fill('OutraSenha123');expect(await screen.findByRole('alert')).toHaveTextContent('iguais');expect(sdk.updateUser).not.toHaveBeenCalled();
    await fill();expect(await screen.findByRole('status')).toHaveTextContent('Senha alterada');
  });
  it('conclui uma única vez em StrictMode, limpa o comprovante e oferece login', async () => {
    open(true);await fill();expect(await screen.findByRole('status')).toHaveTextContent('sessão de recuperação foi encerrada');
    expect(sdk.setSession).toHaveBeenCalledOnce();expect(sdk.updateUser).toHaveBeenCalledExactlyOnceWith({ password: 'SenhaForte123' });
    expect(sdk.signOut).toHaveBeenCalledWith({ scope: 'local' });expect(sessionStorage.getItem(FAMILY_RECOVERY_KEY)).toBeNull();
    expect(screen.getByRole('link', { name: 'Voltar ao login' })).toHaveAttribute('href', '/login');expect(screen.queryByLabelText('Nova senha')).not.toBeInTheDocument();
  });
  it('mantém feedback claro e libera o envio depois de falha real', async () => {
    sdk.updateUser.mockResolvedValueOnce({ error: { message: 'private-details' } });open(true);await fill();
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível atualizar');expect(screen.getByRole('button', { name: 'Salvar nova senha' })).toBeEnabled();expect(sdk.signOut).not.toHaveBeenCalled();
  });
  it('recusa mudança de conta depois de abrir o formulário', async () => {
    open(true);await screen.findByLabelText('Nova senha', { exact: true });sdk.getUser.mockResolvedValue({ data: { user: { id: 'other' } }, error: null });
    await fill();expect(await screen.findByRole('alert')).toHaveTextContent('link não pôde');expect(sdk.updateUser).not.toHaveBeenCalled();
  });
});
