import { BookOpen } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import type { StoryBookCardData } from '../../components/stories/StoryBookCard';
import type { ProgressSummary } from '../reading-progress/progressStore';
import { CONTINUE_READING_LIMIT, remainingText } from './continueReading';
import styles from './ContinueReadingSection.module.css';

function ContinueCard({ book, progress, returnTo }: { book: StoryBookCardData; progress: ProgressSummary; returnTo: string }) {
  const percentage = Math.min(100, Math.max(0, progress.percentage));
  const remaining = remainingText(percentage, book.estimatedMinutes);
  const image = book.backdrop ?? book.cover;
  return <li className={styles.item}>
    <Link className={styles.card} to={book.href!} state={{ returnTo }}>
      <span className={styles.thumb}>
        {image && <img src={image} alt="" loading="lazy" decoding="async" style={book.backdrop ? undefined : { objectPosition: book.coverPosition ?? 'center 30%' }} />}
        <span className={styles.play} aria-hidden="true"><BookOpen size={16} /></span>
        <span className={styles.track} aria-hidden="true"><span style={{ width: `${percentage}%` }} /></span>
      </span>
      <span className={styles.info}>
        <span className={styles.title}>{book.title}</span>
        <span className={styles.meta}>{percentage}% lido{remaining && <> · {remaining}</>}</span>
      </span>
    </Link>
  </li>;
}

/**
 * Streaming-style row: stories started and not finished by the current reader
 * (profile or device), most recent first, scrolled sideways. Hidden when there
 * is nothing to continue. Only stories in `books` can be drawn (catalog data).
 */
export function ContinueReadingSection({ books, progress }: { books: readonly StoryBookCardData[]; progress: readonly ProgressSummary[] }) {
  const location = useLocation();
  const byId = new Map(books.filter(book => book.href && !book.isComingSoon).map(book => [book.id, book]));
  const started = progress.filter(item => !item.completed && byId.has(item.storyId)).slice(0, CONTINUE_READING_LIMIT);
  if (!started.length) return null;
  const returnTo = `${location.pathname}${location.search}`;
  return <section className={styles.section} aria-labelledby="continue-reading-title">
    <h2 id="continue-reading-title" className={styles.heading}>Continuar lendo</h2>
    {/* role keeps list semantics in Safari, which drops them with list-style: none. */}
    <ul className={styles.row} role="list">{started.map(item => <ContinueCard key={item.storyId} book={byId.get(item.storyId)!} progress={item} returnTo={returnTo} />)}</ul>
  </section>;
}
