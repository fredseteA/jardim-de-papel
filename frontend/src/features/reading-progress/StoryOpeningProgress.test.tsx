import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';
import type { Story } from '../../types/story';
import { AuthContext, type AuthState } from '../auth/AuthContext';
import { ReadingProfileContext, type ReadingProfileState } from '../reading-profiles/ReadingProfileContext';
import type { ReadingProfile } from '../reading-profiles/types';
import { writeProgress } from '../reader/logic/readerCore';
import { StoryOpening } from '../story-opening/StoryOpening';
import { resetProfileProgressStores } from './progressStore';

const http = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../lib/api/authenticatedClient', async original => ({ ...await original<typeof import('../../lib/api/authenticatedClient')>(), authenticatedRequest: http.request }));

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [STORY, CH1, S1, S2, ANA] = [1, 2, 3, 4, 7].map(uid);
const story: Story = {
  id: STORY, slug: 'teste', title: 'Teste', description: '', synopsis: '', collectionId: 'c', collectionDescription: '', ageRange: '', language: 'pt-BR', status: 'published',
  chapters: [{ id: CH1, slug: 'um', title: 'Um', order: 1, pages: [{ id: S1, order: 1, text: 'a' }, { id: S2, order: 2, text: 'b' }] }],
};
const auth = { status: 'authenticated', accountStatus: 'ready', session: { user: { id: 'parent' } } as Session } as AuthState;
const profile = { id: ANA, display_name: 'Ana' } as ReadingProfile;
const profiles = (state: Partial<ReadingProfileState>) => ({ status: 'ready', profiles: [profile], activeProfile: profile, error: null, refresh: vi.fn(), selectProfile: vi.fn(), ...state }) as ReadingProfileState;

function open(state: ReadingProfileState) {
  return render(<AuthContext.Provider value={auth}><ReadingProfileContext.Provider value={state}><MemoryRouter initialEntries={['/historias/teste']}><Routes>
    <Route path="/historias/:slug" element={<StoryOpening story={story} />} />
    <Route path="/historias/:slug/ler" element={<p>Leitor aberto</p>} />
  </Routes></MemoryRouter></ReadingProfileContext.Provider></AuthContext.Provider>);
}

beforeEach(() => { localStorage.clear(); http.request.mockReset(); resetProfileProgressStores(); });

describe('abertura da história com perfil ativo', () => {
  it('espera o servidor e retoma de onde o perfil parou', async () => {
    let answer!: (value: unknown) => void;
    http.request.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
    open(profiles({}));
    const busy = screen.getByRole('button', { name: 'Buscando onde você parou…' });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute('aria-busy', 'true');
    answer({ story_id: STORY, chapter_id: CH1, scene_id: S1, mode: 'immersive', percentage: 50, completed: false, last_read_at: '2026-12-01T10:00:00Z' });
    expect(await screen.findByRole('button', { name: 'Continuar a aventura' })).toBeEnabled();
    expect(http.request).toHaveBeenCalledWith(`/api/v1/reading-profiles/${ANA}/progress/${STORY}`, expect.anything(), 'parent');
  });

  it('recomeçar apaga o progresso do perfil no servidor', async () => {
    http.request.mockResolvedValueOnce({ story_id: STORY, chapter_id: CH1, scene_id: S1, mode: 'immersive', percentage: 50, completed: false, last_read_at: '2026-12-01T10:00:00Z' }).mockResolvedValue(null);
    open(profiles({}));
    fireEvent.click(await screen.findByRole('button', { name: 'Recomeçar história' }));
    expect(screen.getByText('Leitor aberto')).toBeInTheDocument();
    await waitFor(() => expect(http.request.mock.calls[1]?.[1].method).toBe('DELETE'));
  });

  it('o progresso do aparelho não aparece para o perfil', async () => {
    writeProgress(story, 1, 'immersive', false);
    http.request.mockResolvedValueOnce(null);
    open(profiles({}));
    expect(await screen.findByRole('button', { name: 'Começar a aventura' })).toBeEnabled();
  });

  it('sem perfil escolhido, continua usando o progresso do aparelho', () => {
    writeProgress(story, 1, 'immersive', false);
    open(profiles({ activeProfile: null }));
    expect(screen.getByRole('button', { name: 'Continuar a aventura' })).toBeEnabled();
    expect(http.request).not.toHaveBeenCalled();
  });

  it('LEI-07: primeira abertura não mostra resumo de leitura', async () => {
    http.request.mockResolvedValueOnce(null);
    open(profiles({}));
    const cta = await screen.findByRole('button', { name: 'Começar a aventura' });
    expect(cta).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText(/Você parou/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Recomeçar história' })).not.toBeInTheDocument();
  });

  it('LEI-07: ao voltar, mostra onde o perfil parou e liga o resumo ao botão', async () => {
    http.request.mockResolvedValueOnce({ story_id: STORY, chapter_id: CH1, scene_id: S1, mode: 'immersive', percentage: 50, completed: false, last_read_at: '2026-12-01T10:00:00Z' });
    open(profiles({}));
    const cta = await screen.findByRole('button', { name: 'Continuar a aventura' });
    expect(screen.getByText('Você parou no capítulo 1 de 1 · 50%')).toBeInTheDocument();
    expect(cta).toHaveAccessibleDescription('Você parou no capítulo 1 de 1 · 50%');
  });

  it('LEI-07: história concluída oferece ler novamente', async () => {
    http.request.mockResolvedValueOnce({ story_id: STORY, chapter_id: CH1, scene_id: S2, mode: 'immersive', percentage: 100, completed: true, last_read_at: '2026-12-01T10:00:00Z' });
    open(profiles({}));
    expect(await screen.findByRole('button', { name: 'Ler novamente' })).toHaveAccessibleDescription('Você já terminou esta história.');
    expect(screen.queryByRole('button', { name: 'Recomeçar história' })).not.toBeInTheDocument();
  });

  it('LEI-07: sem perfil, o resumo usa o progresso do aparelho', () => {
    writeProgress(story, 1, 'traditional', false);
    open(profiles({ status: 'disabled', activeProfile: null }));
    expect(screen.getByText('Você parou no capítulo 1 de 1 · 100%')).toBeInTheDocument();
  });

  it('enquanto os perfis carregam, não mostra um rótulo que pode estar errado', () => {
    open(profiles({ status: 'loading', activeProfile: null }));
    expect(screen.getByRole('button', { name: 'Buscando onde você parou…' })).toBeDisabled();
  });
});
