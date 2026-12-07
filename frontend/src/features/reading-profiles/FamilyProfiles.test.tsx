import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '../auth/AuthContext';
import { AuthenticatedApiError } from '../../lib/api/authenticatedClient';
import { DEFAULT_READER_SETTINGS } from '../reader/logic/readerCore';
import { FamilyProfiles } from './FamilyProfiles';
import { ParentalConfirmDialog } from './ParentalConfirmDialog';
import { ReadingProfileContext, type ReadingProfileState } from './ReadingProfileContext';
import { preferencesFromReader, type ReadingProfile } from './types';

const api = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), archive: vi.fn(), restore: vi.fn(), archived: vi.fn(), avatars: vi.fn(), confirm: vi.fn() }));
vi.mock('../discovery/HomeHeader', () => ({ HomeHeader: () => <span>Jardim de Papel</span> }));
vi.mock('./service', async original => ({ ...await original<typeof import('./service')>(),
  createReadingProfile: api.create, updateReadingProfile: api.update, archiveReadingProfile: api.archive,
  restoreReadingProfile: api.restore, getArchivedReadingProfiles: api.archived, getProfileAvatars: api.avatars }));
vi.mock('./parental', async original => ({ ...await original<typeof import('./parental')>(), confirmGuardian: api.confirm }));

const make = (id: string, name: string, extra: Partial<ReadingProfile> = {}): ReadingProfile => ({ id: `00000000-0000-4000-8000-00000000000${id}`, display_name: name, profile_type: 'child', avatar_key: 'fox', preferences: preferencesFromReader(DEFAULT_READER_SETTINGS), archived_at: null, created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-01T12:00:00Z', ...extra });
const bia = make('1', 'Bia'), leo = make('2', 'Léo', { archived_at: '2026-12-02T12:00:00Z' });
const required = () => new AuthenticatedApiError('x', 403, 'parental_verification_required');
let auth: AuthState, reading: ReadingProfileState;

beforeEach(() => {
  vi.resetAllMocks();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  auth = { status: 'authenticated', session: { user: { id: 'parent' } } as AuthState['session'], account: { id: 'account', role: 'reader', display_name: 'Maria' }, accountStatus: 'ready', error: null, retry: vi.fn(), updateDisplayName: vi.fn(), bootstrap: vi.fn(), signOut: vi.fn() };
  reading = { status: 'ready', profiles: [bia], activeProfile: null, error: null, refresh: vi.fn().mockResolvedValue(undefined), selectProfile: vi.fn().mockResolvedValue(undefined) };
  api.avatars.mockResolvedValue([{ key: 'book', label: 'Livro' }, { key: 'fox', label: 'Raposa' }, { key: 'owl', label: 'Coruja' }]);
  api.archived.mockResolvedValue([leo]);
});
const tree = () => <AuthContext.Provider value={auth}><ReadingProfileContext.Provider value={reading}><MemoryRouter><FamilyProfiles /></MemoryRouter></ReadingProfileContext.Provider></AuthContext.Provider>;

describe('página de perfis da família', () => {
  it('lista ativos e arquivados com ações nomeadas e aviso de uso acompanhado', async () => {
    render(tree());
    expect(screen.getByRole('heading', { level: 1, name: 'Perfis da família' })).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('Uso acompanhado');
    const card = screen.getByRole('heading', { name: 'Bia' }).closest('li')!;
    expect(await within(card).findByText('Criança · Raposa')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Editar Bia' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Restaurar Léo' })).toBeInTheDocument();
  });

  it('pede a senha quando o servidor exige e repete a criação depois da confirmação', async () => {
    api.create.mockRejectedValueOnce(required()).mockResolvedValueOnce(make('3', 'Ana Maria'));
    api.confirm.mockResolvedValueOnce({ scopes: ['profiles:create'], expires_at: '2026-12-06T12:05:00Z' });
    render(tree());
    fireEvent.click(screen.getByRole('button', { name: 'Novo perfil' }));
    const name = screen.getByLabelText('Nome do leitor');
    expect(name).toHaveFocus();
    fireEvent.change(name, { target: { value: '  Ana   Maria ' } });
    fireEvent.click(await screen.findByLabelText('Coruja'));
    fireEvent.click(screen.getByRole('button', { name: 'Criar perfil' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirme que é o responsável' });
    const password = within(dialog).getByLabelText('Senha atual');
    expect(password).toHaveFocus(); expect(password).toHaveAttribute('type', 'password'); expect(password).toHaveAttribute('autocomplete', 'current-password');
    fireEvent.change(password, { target: { value: 'JardimLocal2026' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar' }));
    expect(await screen.findByText('Perfil de Ana Maria criado.')).toHaveAttribute('role', 'status');
    expect(api.confirm).toHaveBeenCalledWith('JardimLocal2026', 'parent');
    expect(api.create).toHaveBeenCalledTimes(2);
    expect(api.create).toHaveBeenLastCalledWith({ display_name: 'Ana Maria', profile_type: 'child', avatar_key: 'owl' }, 'parent');
    expect(reading.refresh).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('senha errada mostra erro genérico, limpa o campo e mantém o modal aberto', async () => {
    api.archive.mockRejectedValueOnce(required());
    api.confirm.mockRejectedValueOnce(new AuthenticatedApiError('x', 403, 'parental_password_invalid'));
    render(tree());
    fireEvent.click(screen.getByRole('button', { name: 'Arquivar Bia' }));
    const dialog = await screen.findByRole('dialog');
    const password = within(dialog).getByLabelText('Senha atual');
    fireEvent.change(password, { target: { value: 'errada' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Verifique a senha');
    expect(password).toHaveValue(''); expect(password).toHaveAttribute('aria-invalid', 'true'); expect(password).toHaveFocus();
    expect(api.archive).toHaveBeenCalledOnce();
  });

  it('cancelar a confirmação não altera nada e devolve o foco', async () => {
    api.archive.mockRejectedValueOnce(required());
    render(tree());
    const trigger = screen.getByRole('button', { name: 'Arquivar Bia' });
    trigger.focus(); fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog');
    fireEvent(dialog, new Event('cancel', { cancelable: true })); // Esc
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.archive).toHaveBeenCalledOnce(); expect(reading.refresh).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('devolve o foco mesmo quando o diálogo fecha antes de a tela ser liberada', async () => {
    // Worst ordering: the opener is still disabled (busy) when the dialog unmounts and is enabled just after.
    const opener = document.createElement('button');
    opener.textContent = 'Arquivar';
    document.body.append(opener);
    opener.focus();
    const view = render(<ParentalConfirmDialog subject="parent" onConfirmed={vi.fn()} onCancel={vi.fn()} />);
    opener.disabled = true;
    view.unmount();
    await Promise.resolve();
    opener.disabled = false;
    await waitFor(() => expect(opener).toHaveFocus());
    opener.remove();
  });

  it('edita só o que mudou, restaura arquivados e explica conflito de adulto', async () => {
    api.update.mockResolvedValueOnce({ ...bia, display_name: 'Beatriz' });
    api.restore.mockRejectedValueOnce(new AuthenticatedApiError('x', 409, 'reading_profile_conflict'));
    render(tree());
    fireEvent.click(screen.getByRole('button', { name: 'Editar Bia' }));
    expect(screen.queryByText('Quem vai ler')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nome do leitor'), { target: { value: 'Beatriz' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await screen.findByText('Perfil atualizado.');
    expect(api.update).toHaveBeenCalledWith(bia.id, { display_name: 'Beatriz' }, 'parent');
    fireEvent.click(await screen.findByRole('button', { name: 'Restaurar Léo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Já existe um perfil adulto ativo');
  });

  it('valida o nome antes de chamar a API', () => {
    render(tree());
    fireEvent.click(screen.getByRole('button', { name: 'Novo perfil' }));
    fireEvent.click(screen.getByRole('button', { name: 'Criar perfil' }));
    expect(screen.getByLabelText('Nome do leitor')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/pelo menos 2 caracteres/)).toBeInTheDocument();
    expect(api.create).not.toHaveBeenCalled();
  });

  it('seleciona o perfil de leitura sem pedir senha', async () => {
    render(tree());
    fireEvent.click(screen.getByRole('button', { name: 'Ler com o perfil Bia' }));
    await screen.findByText('Bia está lendo agora.');
    expect(reading.selectProfile).toHaveBeenCalledWith(bia.id); expect(api.confirm).not.toHaveBeenCalled();
  });

  it('mostra estados de flag desligada, visitante e erro de carregamento', async () => {
    reading = { ...reading, status: 'disabled', profiles: [] };
    const view = render(tree());
    expect(screen.getByText('Os perfis de leitura ainda não estão disponíveis.')).toBeInTheDocument();
    auth = { ...auth, status: 'unauthenticated', session: null, account: null };
    view.rerender(tree());
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login?next=%2Fperfil%2Fperfis');
    auth = { ...auth, status: 'authenticated', session: { user: { id: 'parent' } } as AuthState['session'], account: { id: 'account', role: 'reader', display_name: 'Maria' } };
    reading = { ...reading, status: 'error', error: 'Não foi possível carregar os perfis.' };
    view.rerender(tree());
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(reading.refresh).toHaveBeenCalled();
    await act(async () => undefined);
  });
});
