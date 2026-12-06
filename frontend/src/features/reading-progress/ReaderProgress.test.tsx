import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { Story } from '../../types/story';
import { readProgress } from '../reader/logic/readerCore';
import { StoryReader } from '../reader/StoryReader';
import type { ProgressStore } from './progressStore';

const story: Story = {
  id: 'story-store', slug: 'loja', title: 'Loja', description: '', synopsis: '', collectionId: 'c', collectionDescription: '', ageRange: '', language: 'pt-BR', status: 'published',
  chapters: [{ id: 'ch', slug: 'ch', title: 'Capítulo', order: 1, pages: [
    { id: 'p1', order: 1, text: 'Primeira.', presentation: { textEffect: 'none' } },
    { id: 'p2', order: 2, text: 'Segunda.', presentation: { textEffect: 'none' } },
    { id: 'p3', order: 3, text: 'Terceira.', presentation: { textEffect: 'none' } },
  ] }],
};
const store = (): ProgressStore => ({ key: 'teste', remote: true, cached: vi.fn(() => null), load: vi.fn(), save: vi.fn(), clear: vi.fn(), flush: vi.fn(), summaries: vi.fn() });

describe('leitor com progresso do perfil', () => {
  it('começa na posição carregada, salva pelo store e envia o pendente ao sair', () => {
    const progressStore = store();
    const view = render(<MemoryRouter><StoryReader story={story} progressStore={progressStore} initialProgress={{ version: 1, storyId: story.id, chapterId: 'ch', pageId: 'p2', mode: 'immersive', percentage: 67, lastReadAt: '2026-12-01T10:00:00Z', completed: false }} /></MemoryRouter>);
    expect(screen.getByText('2/3')).toBeInTheDocument();
    expect(progressStore.cached).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Próxima cena' }));
    expect(progressStore.save).toHaveBeenLastCalledWith(story, 2, 'immersive', false);
    expect(readProgress(story)).toBeNull();
    window.dispatchEvent(new Event('pagehide'));
    expect(progressStore.flush).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(progressStore.flush).toHaveBeenCalledTimes(2);
  });
});
