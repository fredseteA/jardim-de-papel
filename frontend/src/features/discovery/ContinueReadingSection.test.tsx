import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type { StoryBookCardData } from '../../components/stories/StoryBookCard';
import { StoryBookCard } from '../../components/stories/StoryBookCard';
import { ContinueReadingSection } from './ContinueReadingSection';
import { CONTINUE_READING_LIMIT, remainingText } from './continueReading';

const book = (id: string, extra: Partial<StoryBookCardData> = {}): StoryBookCardData => ({ id, title: `História ${id}`, category: 'Contos', cover: `/capa-${id}.png`, href: `/historias/${id}`, ...extra });
const summary = (storyId: string, percentage: number, completed = false) => ({ storyId, percentage, completed, lastReadAt: '2026-12-01T10:00:00Z' });
const wrap = (node: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/']}>{node}</MemoryRouter></QueryClientProvider>);

describe('Continuar lendo (estilo streaming)', () => {
  it('fileira só com histórias começadas e não concluídas, na ordem recebida', () => {
    const books = [book('a'), book('b', { estimatedMinutes: 8 }), book('c'), book('breve', { href: undefined, isComingSoon: true })];
    wrap(<ContinueReadingSection books={books} progress={[summary('b', 40), summary('a', 100, true), summary('fora-do-catalogo', 20), summary('breve', 10), summary('c', 70)]} />);
    const section = screen.getByRole('region', { name: 'Continuar lendo' });
    const items = within(section).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    const links = within(section).getAllByRole('link');
    expect(links.map(link => link.getAttribute('href'))).toEqual(['/historias/b', '/historias/c']);
    expect(links[0]).toHaveAccessibleName('História b 40% lido · faltam cerca de 5 min');
    expect(links[1]).toHaveAccessibleName('História c 70% lido');
  });

  it('usa a imagem larga da história quando existe, senão a capa', () => {
    const { container } = wrap(<ContinueReadingSection books={[book('a', { backdrop: '/larga-a.png' }), book('b')]} progress={[summary('a', 10), summary('b', 20)]} />);
    expect([...container.querySelectorAll('img')].map(img => img.getAttribute('src'))).toEqual(['/larga-a.png', '/capa-b.png']);
  });

  it(`limita a ${CONTINUE_READING_LIMIT} histórias`, () => {
    const ids = Array.from({ length: CONTINUE_READING_LIMIT + 3 }, (_, index) => `h${index}`);
    wrap(<ContinueReadingSection books={ids.map(id => book(id))} progress={ids.map(id => summary(id, 10))} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(CONTINUE_READING_LIMIT);
  });

  it('não aparece quando não há nada para continuar', () => {
    const { container } = wrap(<ContinueReadingSection books={[book('a')]} progress={[summary('a', 100, true)]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('calcula o tempo restante pela duração editorial', () => {
    expect(remainingText(50, 6)).toBe('faltam cerca de 3 min');
    expect(remainingText(99, 6)).toBe('faltam cerca de 1 min');
    expect(remainingText(50)).toBeNull();
  });
});

describe('progresso nos cards de livro', () => {
  it('anuncia a história concluída depois do título', () => {
    wrap(<StoryBookCard book={book('a')} progress={{ percentage: 100, completed: true }} />);
    expect(screen.getByRole('link')).toHaveAccessibleName(/História a\s*História concluída/);
  });

  it('história em breve não mostra progresso', () => {
    wrap(<StoryBookCard book={{ ...book('a'), href: undefined, isComingSoon: true }} progress={{ percentage: 30, completed: false }} />);
    expect(screen.queryByText('30% lido')).not.toBeInTheDocument();
  });
});
