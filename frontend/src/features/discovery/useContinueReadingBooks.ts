import { useQuery } from '@tanstack/react-query';
import type { StoryBookCardData } from '../../components/stories/StoryBookCard';
import { adaptBook } from '../../lib/api/adapters';
import { getStoriesByIds } from '../../lib/api/services';
import type { ProgressSummary } from '../reading-progress/progressStore';
import { CONTINUE_READING_LIMIT } from './continueReading';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Stories in progress that the page did not load (Home shows only the newest ones). */
export function missingStoryIds(books: readonly StoryBookCardData[], progress: readonly ProgressSummary[]): string[] {
  const known = new Set(books.map(book => book.id));
  return progress.filter(item => !item.completed).slice(0, CONTINUE_READING_LIMIT)
    .map(item => item.storyId).filter(id => !known.has(id) && UUID.test(id));
}

/**
 * The page's books plus any story in progress outside them, fetched in a single
 * request only when something is missing. While loading, or if it fails, the row
 * simply shows what the page already has: it is a complementary row.
 */
export function useContinueReadingBooks(books: readonly StoryBookCardData[], progress: readonly ProgressSummary[]): readonly StoryBookCardData[] {
  const missing = missingStoryIds(books, progress);
  const extra = useQuery({
    queryKey: ['stories', 'by-ids', [...missing].sort()],
    queryFn: ({ signal }) => getStoriesByIds(missing, signal),
    enabled: missing.length > 0,
    retry: false,
  });
  if (!missing.length || !extra.data) return books;
  return [...books, ...extra.data.items.map(adaptBook)];
}
