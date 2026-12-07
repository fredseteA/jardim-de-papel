import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoryBookCardData } from '../../components/stories/StoryBookCard';
import type { StoryDTO } from '../../lib/api/types';
import { getStoriesByIds } from '../../lib/api/services';
import { ContinueReadingSection } from './ContinueReadingSection';
import { missingStoryIds, useContinueReadingBooks } from './useContinueReadingBooks';

vi.mock('../../lib/api/services', () => ({ getStoriesByIds: vi.fn() }));
const fetchByIds = vi.mocked(getStoriesByIds);

const A = '11111111-1111-4111-8111-111111111111';
const OLD = '22222222-2222-4222-8222-222222222222';
const DONE = '33333333-3333-4333-8333-333333333333';
const book = (id: string): StoryBookCardData => ({ id, title: `História ${id.slice(0, 1)}`, category: 'Contos', cover: '/capa.png', href: `/historias/${id}` });
const summary = (storyId: string, percentage: number, completed = false) => ({ storyId, percentage, completed, lastReadAt: '2026-12-01T10:00:00Z' });
const dto = (id: string, title: string) => ({ id, slug: `antiga-${id.slice(0, 1)}`, title, collections: [], cover_asset: null, hero_asset: null, estimated_reading_minutes: 5 }) as unknown as StoryDTO;

function Row({ books, progress }: { books: StoryBookCardData[]; progress: ReturnType<typeof summary>[] }) {
  return <ContinueReadingSection books={useContinueReadingBooks(books, progress)} progress={progress} />;
}
const wrap = (node: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);

describe('Continuar lendo além das histórias carregadas na Home', () => {
  // Braces matter: a function returned from beforeEach runs as teardown.
  beforeEach(() => { fetchByIds.mockReset(); });

  it('só procura histórias em andamento que faltam, com id válido', () => {
    expect(missingStoryIds([book(A)], [summary(A, 30), summary(OLD, 40), summary(DONE, 100, true), summary('story-demo-local', 10)])).toEqual([OLD]);
  });

  it('não chama a API quando nada falta', () => {
    wrap(<Row books={[book(A)]} progress={[summary(A, 30)]} />);
    expect(fetchByIds).not.toHaveBeenCalled();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('busca a história de fora e mantém a ordem da leitura mais recente', async () => {
    fetchByIds.mockResolvedValue({ items: [dto(OLD, 'História antiga')], limit: 1, offset: 0 });
    wrap(<Row books={[book(A)]} progress={[summary(OLD, 40), summary(A, 30)]} />);
    expect(await screen.findByRole('link', { name: /História antiga/ })).toBeInTheDocument();
    expect(fetchByIds).toHaveBeenCalledTimes(1);
    expect(fetchByIds.mock.calls[0][0]).toEqual([OLD]);
    const links = within(screen.getByRole('region', { name: 'Continuar lendo' })).getAllByRole('link');
    expect(links.map(link => link.getAttribute('href'))).toEqual(['/historias/antiga-2', `/historias/${A}`]);
  });

  it('se a busca extra falhar, mostra o que já tem sem erro', async () => {
    fetchByIds.mockRejectedValue(new Error('offline'));
    wrap(<Row books={[book(A)]} progress={[summary(OLD, 40), summary(A, 30)]} />);
    await vi.waitFor(() => expect(fetchByIds).toHaveBeenCalledTimes(1));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
