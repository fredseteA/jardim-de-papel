import { ArrowLeft, BookOpen, Clock3, Heart, UsersRound } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { Story, StoryIllustration } from '../../types/story';
import { getEstimatedReadingMinutes } from '../../lib/readingTime';
import { useFavorites } from '../profile/useFavorites';
import { useProgressStore, useStoredProgress } from '../reading-progress/useProgressStore';
import { getSceneIndex, getScenes, type ReaderProgress } from '../reader/logic/readerCore';
import styles from './StoryOpening.module.css';

function PreviewGallery({ images }: { images: readonly StoryIllustration[] }) {
  if (!images.length) return null;
  return <section className={styles.previews} aria-label="Prévia da história">
    <div className={styles.previewGrid}>{images.map((image, index) => <div className={styles.preview} key={`${image.src}-${index}`}>
      <img src={image.src} alt={image.alt} loading="lazy" decoding="async" className={image.spritePosition ? styles.sprite : undefined} data-position={image.spritePosition} />
    </div>)}</div>
    {images.some((image) => image.demonstrative) && <p className={styles.previewNote}>Imagens de prévia demonstrativas</p>}
  </section>;
}

function StoryTitle({ title }: { title: string }) {
  return <div className={styles.titleOrnament}>
    <img src="/assets/decorations/story-title-ornament.png" alt="" aria-hidden="true" />
    <h1 aria-label={title}><span aria-hidden="true">{title.split(' ').map((word, wordIndex) => {
      const characters = Array.from(word);
      const lastIndex = Math.max(characters.length - 1, 1);
      return <span className={styles.titleWord} key={`${wordIndex}-${word}`}>{characters.map((character, characterIndex) => {
        const position = (characterIndex / lastIndex) * 2 - 1;
        return <span key={characterIndex} style={{ transform: `translateY(${position * position * 3}px)` }}>{character}</span>;
      })}</span>;
    })}</span></h1>
  </div>;
}

/** LEI-07: a returning reader sees where they stopped before continuing. */
function ResumeSummary({ story, progress }: { story: Story; progress: ReaderProgress }) {
  if (progress.completed) return <p id="resume-status" className={styles.resume}>Você já terminou esta história.</p>;
  const scenes = getScenes(story);
  const scene = scenes[getSceneIndex(scenes, progress.chapterId, progress.pageId)];
  const chapters = new Set(scenes.map(item => item.chapter.id)).size;
  return <div id="resume-status" className={styles.resume}>
    <p>Você parou no capítulo {scene.chapterIndex + 1} de {chapters} · {progress.percentage}%</p>
    <span className={styles.resumeTrack} aria-hidden="true"><span style={{ width: `${progress.percentage}%` }} /></span>
  </div>;
}

export function StoryOpening({ story }: { story: Story }) {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = typeof (location.state as { returnTo?: unknown } | null)?.returnTo === 'string' && (location.state as { returnTo: string }).returnTo.startsWith('/') && !(location.state as { returnTo: string }).returnTo.startsWith('//') ? (location.state as { returnTo: string }).returnTo : '/biblioteca';
  const { favoriteIds, toggleFavorite } = useFavorites();
  const isFavorite = favoriteIds.includes(story.id);
  const cover = story.coverImage?.mobile ?? story.coverImage?.desktop;
  const pageCount = story.chapters.reduce((count, chapter) => count + chapter.pages.length, 0);
  const estimatedMinutes = getEstimatedReadingMinutes(story);
  const store = useProgressStore();
  const { loading, progress } = useStoredProgress(story, store);
  const startReading = (restart = false) => {
    if (store && (restart || progress?.completed)) store.clear(story.id);
    navigate(`/historias/${story.slug}/ler`, { state: { returnTo, suggestOrientation: true } });
  };
  const goBack = () => {
    navigate(returnTo, { replace: true });
  };

  return <article className={styles.page}>
    <div className={styles.layout}>
      <div className={styles.hero}>
        {cover && <img className={styles.heroImage} src={cover.src} alt={cover.alt} />}
        <div className={styles.actions}>
          <button className={styles.iconButton} type="button" onClick={goBack} aria-label="Voltar"><ArrowLeft size={21} aria-hidden="true" /></button>
          <button className={styles.iconButton} type="button" onClick={() => toggleFavorite(story.id)} aria-pressed={isFavorite} aria-label={isFavorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}><Heart size={21} fill={isFavorite ? 'currentColor' : 'none'} aria-hidden="true" /></button>
        </div>
      </div>
      <div className={styles.content}>
        <StoryTitle title={story.title} />
        <div className={styles.details}>
          <div className={styles.meta}>
            {story.collectionDescription && <span><BookOpen size={16} aria-hidden="true" />{story.collectionDescription}</span>}
            {story.ageRange && <span><UsersRound size={16} aria-hidden="true" />{story.ageRange}</span>}
            {estimatedMinutes && <span><Clock3 size={16} aria-hidden="true" />{estimatedMinutes} min</span>}
          </div>
          {story.synopsis && <p className={styles.synopsis}>{story.synopsis}</p>}
          <PreviewGallery images={story.presentationMedia?.previewImages ?? []} />
          <div className={styles.ctaWrap}>
            {!loading && progress && pageCount > 0 && <ResumeSummary story={story} progress={progress} />}
            <button className={styles.cta} type="button" disabled={pageCount === 0 || loading} aria-busy={loading || undefined} aria-describedby={pageCount === 0 ? 'reader-status' : !loading && progress ? 'resume-status' : undefined} onClick={() => startReading()}>
              {loading ? 'Buscando onde você parou…' : progress?.completed ? 'Ler novamente' : progress ? 'Continuar a aventura' : 'Começar a aventura'}
            </button>
            {!loading && progress && !progress.completed && <button className={styles.restart} type="button" onClick={() => startReading(true)}>Recomeçar história</button>}
            {pageCount === 0 && <p id="reader-status" className={styles.readerNote}><Clock3 size={16} aria-hidden="true" /> Leitor em preparação</p>}
          </div>
        </div>
      </div>
    </div>
  </article>;
}
