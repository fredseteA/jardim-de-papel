import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type TouchEvent } from 'react';
import { ArrowLeft, BookOpenText, ChevronLeft, ChevronRight, List, Settings2, Sparkles, Eye, EyeOff, Maximize2, Minimize2, X } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { Story } from '../../types/story';
import { SceneRenderer } from './SceneRenderer';
import { useReaderFullscreen } from './useReaderFullscreen';
import { ReaderDialogs } from './ReaderDialogs';
import { ReaderAudio } from './ReaderAudio';
import { TraditionalReader } from './TraditionalReader';
import { getStoryPages } from './logic/navigation';
import { getSceneIndex, getScenes, nextScene, previousScene, readReaderSettings, writeReaderSettings, type ReaderMode, type ReaderProgress, type ReaderScene, type ReaderSettings } from './logic/readerCore';
import { deviceProgressStore, type ProgressStore } from '../reading-progress/progressStore';
import styles from './StoryReader.module.css';

/** Immersive controls step aside after this long without interaction; any key, mouse move or tap brings them back. */
export const CONTROLS_IDLE_MS = 5_000;
const SWIPE_MIN_PX = 60;

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(media.matches);
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);
  return reduced;
}

const artOf = (item: ReaderScene | undefined) => item?.page.illustration?.src ?? item?.page.animation?.poster?.src;
const cssUrl = (src: string | undefined) => src ? `url(${JSON.stringify(src)})` : 'none';

/** One segment per chapter, sized by its scenes, so the reader sees where chapters begin and end. */
function ChapterProgress({ scenes, index }: { scenes: readonly ReaderScene[]; index: number }) {
  const chapters: { id: string; first: number; count: number }[] = [];
  scenes.forEach((item, position) => {
    const last = chapters[chapters.length - 1];
    if (last?.id === item.chapter.id) last.count++; else chapters.push({ id: item.chapter.id, first: position, count: 1 });
  });
  const current = scenes[index];
  return <div className={styles.progressTrack} role="progressbar" aria-label="Progresso da história" aria-valuemin={0} aria-valuemax={scenes.length} aria-valuenow={index + 1} aria-valuetext={current ? `Cena ${index + 1} de ${scenes.length}, capítulo ${current.chapterIndex + 1}` : undefined}>
    {chapters.map(chapter => <span key={chapter.id} className={styles.segment} style={{ flexGrow: chapter.count }}>
      <span style={{ width: `${Math.min(100, Math.max(0, (index - chapter.first + 1) / chapter.count * 100))}%` }} />
    </span>)}
  </div>;
}

/** `initialProgress` comes already loaded by the page; without it, the store's local copy is used. */
export function StoryReader({ story, progressStore = deviceProgressStore, initialProgress: loadedProgress }: { story: Story; progressStore?: ProgressStore; initialProgress?: ReaderProgress | null }) {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = typeof (location.state as { returnTo?: unknown } | null)?.returnTo === 'string' && (location.state as { returnTo: string }).returnTo.startsWith('/') && !(location.state as { returnTo: string }).returnTo.startsWith('//') ? (location.state as { returnTo: string }).returnTo : '/biblioteca';
  const scenes = useMemo(() => getScenes(story), [story]);
  const pages = useMemo(() => getStoryPages(story), [story]);
  const [initialProgress] = useState(() => loadedProgress === undefined ? progressStore.cached(story) : loadedProgress);
  const [index, setIndex] = useState(() => initialProgress ? getSceneIndex(scenes, initialProgress.chapterId, initialProgress.pageId) : 0);
  const [direction, setDirection] = useState<'forward' | 'back' | 'none'>('none');
  const [mode, setMode] = useState<ReaderMode>(() => initialProgress?.mode ?? 'immersive');
  const [completed, setCompleted] = useState(() => initialProgress?.completed ?? false);
  const [settings, setSettings] = useState<ReaderSettings>(() => readReaderSettings());
  const [dialog, setDialog] = useState<'chapters' | 'settings' | null>(null);
  const [pendingChapter, setPendingChapter] = useState<number | null>(null);
  const [revealedPage, setRevealedPage] = useState<string | null>(null);
  const [navigationVersion, setNavigationVersion] = useState(0);
  const [narrationPlaying, setNarrationPlaying] = useState(false);
  const systemReducedMotion = useReducedMotion();
  const reducedMotion = systemReducedMotion || settings.reduceMotion;
  const [controlsHidden, setControlsHidden] = useState(false);
  const [activity, setActivity] = useState(0);
  const fullscreen=useReaderFullscreen();
  const chromeRef = useRef<HTMLDivElement>(null);
  const momentAction = useRef<HTMLButtonElement>(null);
  const indexRef = useRef(index); indexRef.current = index;
  const touch = useRef<{ x: number; y: number; at: number } | null>(null);
  const scene = scenes[index];
  const revealed = !!scene && (reducedMotion || scene.page.presentation?.textEffect === 'none' || revealedPage === scene.page.id);

  useEffect(() => {
    if (scene) progressStore.save(story, index, mode, completed);
  }, [progressStore, story, scene, index, mode, completed]);
  // Debounced server saves go out when leaving the reader or hiding the page.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') progressStore.flush(); };
    const onPageHide = () => progressStore.flush();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => { document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', onPageHide); progressStore.flush(); };
  }, [progressStore]);
  useEffect(() => { writeReaderSettings(settings); }, [settings]);
  useEffect(() => {
    if (!scene || revealed) return;
    const wordCount = scene.page.text.trim().split(/\s+/u).filter(Boolean).length;
    const delay = scene.page.presentation?.textEffect === 'fade' || scene.page.presentation?.textEffect === 'rise' ? 700 : Math.min(wordCount * 35, 750) + 350;
    const timer = window.setTimeout(() => setRevealedPage(scene.page.id), delay);
    return () => window.clearTimeout(timer);
  }, [scene, revealed]);
  useEffect(() => {
    const nextPage = scenes[index + 1]?.page;
    const next = nextPage?.illustration?.src ?? nextPage?.animation?.poster?.src;
    if (!next) return;
    const image = new Image();
    image.src = next;
    // Files are already local after preparation; warm decoding of only the next
    // illustration instead of retaining every decoded scene in mobile memory.
    void image.decode?.().catch(() => {});
    return () => { image.onload = null; image.onerror = null; };
  }, [scenes, index]);

  const goTo = useCallback((target: number) => {
    setNarrationPlaying(false);
    setDirection(target === indexRef.current ? 'none' : target > indexRef.current ? 'forward' : 'back');
    setIndex(target);
    setNavigationVersion((value) => value + 1);
  }, []);
  const advance = useCallback(() => {
    if (!scene || completed || pendingChapter !== null) return;
    if (mode === 'immersive' && !revealed) { setRevealedPage(scene.page.id); return; }
    const result = nextScene(scenes, index);
    if (result.type === 'complete') { setCompleted(true); }
    else if (result.type === 'chapter') { setPendingChapter(result.index); }
    else goTo(result.index);
  }, [scene, completed, pendingChapter, mode, revealed, scenes, index, goTo]);
  const back = useCallback(() => goTo(previousScene(scenes, indexRef.current)), [goTo, scenes]);
  useEffect(() => {
    if (mode !== 'immersive' || dialog || completed || pendingChapter !== null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest('button, input, select, textarea, a, [role="region"]')) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); advance(); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); back(); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [advance, back, completed, dialog, mode, pendingChapter]);

  // Controls step aside while reading, never while one of them has focus or a dialog is open.
  useEffect(() => {
    if (mode !== 'immersive' || controlsHidden || dialog || completed || pendingChapter !== null) return;
    const timer = window.setTimeout(() => {
      if (chromeRef.current?.contains(document.activeElement)) return;
      setControlsHidden(true);
    }, CONTROLS_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [mode, controlsHidden, dialog, completed, pendingChapter, activity, index]);
  useEffect(() => {
    if (mode !== 'immersive') return;
    const wake = () => { setControlsHidden(false); setActivity(value => value + 1); };
    const onMouse = (event: PointerEvent) => { if (event.pointerType === 'mouse') wake(); };
    window.addEventListener('keydown', wake);
    window.addEventListener('pointermove', onMouse);
    return () => { window.removeEventListener('keydown', wake); window.removeEventListener('pointermove', onMouse); };
  }, [mode]);
  // Chapter and ending moments take focus, so keyboard and screen reader users land on them.
  useEffect(() => { if (pendingChapter !== null || completed) momentAction.current?.focus(); }, [pendingChapter, completed]);

  const onTouchStart = (event: TouchEvent) => {
    const point = event.touches[0];
    touch.current = event.touches.length === 1 && point ? { x: point.clientX, y: point.clientY, at: Date.now() } : null;
  };
  // Horizontal swipe turns the page; vertical movement stays scrolling.
  const onTouchEnd = (event: TouchEvent) => {
    const start = touch.current; touch.current = null;
    const point = event.changedTouches[0];
    if (!start || !point || mode !== 'immersive' || Date.now() - start.at > 700) return;
    const dx = point.clientX - start.x, dy = point.clientY - start.y;
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0) advance(); else back();
  };

  const restart = () => {
    progressStore.clear(story.id);
    setDialog(null);
    setPendingChapter(null);
    setCompleted(false);
    setRevealedPage(null);
    goTo(0);
  };
  const switchMode = () => {
    setMode((previous) => previous === 'immersive' ? 'traditional' : 'immersive');
    setControlsHidden(false);
    setNavigationVersion((value) => value + 1);
  };
  const selectChapter = (chapterId: string) => {
    const target = scenes.findIndex((item) => item.chapter.id === chapterId);
    if (target >= 0) { goTo(target); }
    setDialog(null);
  };

  if (!scene) return <div className={styles.empty}><h1>História indisponível</h1><p>Esta história ainda não possui cenas para leitura.</p><Link to={`/historias/${story.slug}`}>Voltar à história</Link></div>;
  const chapterCount = new Set(scenes.map((item) => item.chapter.id)).size;
  const nextChapter = pendingChapter === null ? null : scenes[pendingChapter];
  const hidden = mode === 'immersive' && controlsHidden;
  const hasAudio = !!scene.page.narration?.src || !!scene.page.music?.src || !!story.audio?.backgroundMusic?.src;
  const cover = story.coverImage?.mobile ?? story.coverImage?.desktop;

  return <div className={styles.reader} data-mode={mode} data-theme={settings.theme} data-reduced-motion={reducedMotion} data-controls={hidden ? 'hidden' : 'visible'} style={{ '--reader-art': cssUrl(artOf(scene)) } as CSSProperties}>
    {mode === 'immersive' && <div className={styles.backdrop} aria-hidden="true" />}
    <div ref={chromeRef} className={styles.chrome}>
      <header data-reader-chrome="header" className={styles.header}>
        <button type="button" className={styles.roundButton} aria-label="Voltar à apresentação da história" onClick={() => navigate(`/historias/${story.slug}`, { replace: true, state: { returnTo } })}><ArrowLeft size={20} aria-hidden="true" /></button>
        <div className={styles.headerTitle}><span>{story.title}</span><small>Capítulo {scene.chapterIndex + 1} de {chapterCount} · Cena {scene.pageIndex + 1} de {scene.chapter.pages.length}</small></div>
        <div className={styles.headerActions}>{mode === 'immersive' && <button type="button" className={styles.roundButton} aria-label={controlsHidden ? 'Mostrar controles' : 'Recolher controles'} aria-expanded={!controlsHidden} onClick={() => setControlsHidden((value) => !value)}>{controlsHidden ? <Eye size={18} aria-hidden="true" /> : <EyeOff size={18} aria-hidden="true" />}</button>}<button type="button" className={styles.roundButton} aria-label={fullscreen.active ? 'Sair da tela cheia' : 'Entrar em tela cheia'} aria-pressed={fullscreen.active} aria-busy={fullscreen.busy} disabled={fullscreen.busy} onClick={() => void fullscreen.toggle()}>{fullscreen.active ? <Minimize2 size={18} aria-hidden="true" /> : <Maximize2 size={18} aria-hidden="true" />}</button><button type="button" className={styles.roundButton} aria-label="Ajustes de leitura" onClick={() => setDialog('settings')}><Settings2 size={19} aria-hidden="true" /></button></div>
      </header>
    </div>
    {fullscreen.message && <div className={styles.displayNotice} role="status"><span>{fullscreen.message}</span><button type="button" aria-label="Fechar aviso de tela cheia" onClick={fullscreen.clearMessage}><X size={17} aria-hidden="true" /></button></div>}
    {/* A tap anywhere on the page brings hidden controls back (the art itself toggles them). */}
    {mode === 'immersive' && <div className={styles.stage} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onClick={() => { if (controlsHidden) setControlsHidden(false); }}>
      <SceneRenderer key={scene.page.id} page={scene.page} sceneIndex={index} revealed={revealed} reducedMotion={reducedMotion} narrationPlaying={narrationPlaying} hasAudio={hasAudio} fontSize={settings.fontSize} lineHeight={settings.lineHeight} contrast={settings.contrast} theme={settings.theme} alignment={settings.alignment} enterDirection={direction} chapterHeading={scene.pageIndex === 0 ? { label: `Capítulo ${scene.chapterIndex + 1}`, title: scene.chapter.title } : undefined} onToggleControls={() => setControlsHidden((value) => !value)} onReveal={() => setRevealedPage(scene.page.id)} />
    </div>}
    {mode === 'traditional' && <div className={styles.traditional}><TraditionalReader pages={pages} currentPageId={scene.page.id} navigationVersion={navigationVersion} fontSize={settings.fontSize} lineHeight={settings.lineHeight} theme={settings.theme} textAlign={settings.alignment} onVisiblePageChange={(pageId) => { const target = scenes.findIndex((item) => item.page.id === pageId); if (target >= 0 && target !== index) { setNarrationPlaying(false); setIndex(target); } }} /></div>}
    <footer data-reader-chrome="footer" className={styles.footer} data-has-audio={hasAudio} data-hidden={hidden} inert={hidden}>
      <div className={styles.audioSlot}><ReaderAudio pageId={scene.page.id} narration={scene.page.narration} music={scene.page.music ?? story.audio?.backgroundMusic} paused={completed || pendingChapter !== null} finished={completed} onNarrationPlayingChange={setNarrationPlaying} /></div>
      <div className={styles.actions}>
        <button type="button" className={styles.control} aria-label="Cena anterior" disabled={index === 0} onClick={back}><ChevronLeft size={22} aria-hidden="true" /></button>
        <button type="button" className={styles.control} aria-label="Abrir capítulos" onClick={() => setDialog('chapters')}><List size={21} aria-hidden="true" /></button>
        <button type="button" className={styles.control} aria-label={mode === 'immersive' ? 'Mudar para leitura tradicional' : 'Mudar para leitura imersiva'} onClick={switchMode}>{mode === 'immersive' ? <BookOpenText size={21} aria-hidden="true" /> : <Sparkles size={21} aria-hidden="true" />}</button>
        <button type="button" className={`${styles.control} ${styles.primary}`} aria-label={index === scenes.length - 1 ? 'Concluir história' : 'Próxima cena'} onClick={() => { advance(); }}><ChevronRight size={24} aria-hidden="true" /></button>
      </div>
      <div className={styles.progressRow}><ChapterProgress scenes={scenes} index={index} /><span>{index + 1}/{scenes.length}</span></div>
    </footer>
    <ReaderDialogs open={dialog} chapters={story.chapters} currentChapterId={scene.chapter.id} settings={settings} hasNarration={scenes.some((item) => !!item.page.narration?.src)} hasMusic={!!story.audio?.backgroundMusic?.src || scenes.some((item) => !!item.page.music?.src)} onSettingsChange={setSettings} onSelectChapter={selectChapter} onRestart={restart} onClose={() => setDialog(null)} />
    {nextChapter && <div className={styles.moment} role="dialog" aria-modal="true" aria-labelledby="next-chapter-title" style={{ '--moment-art': cssUrl(artOf(nextChapter)) } as CSSProperties}>
      <div className={styles.momentCard}>
        <span className={styles.eyebrow}>Próximo capítulo</span>
        <p className={styles.chapterNumber}>Capítulo {nextChapter.chapterIndex + 1} de {chapterCount}</p>
        <h2 id="next-chapter-title">{nextChapter.chapter.title}</h2>
        <span className={styles.ornament} aria-hidden="true" />
        <button ref={momentAction} type="button" className={styles.momentPrimary} onClick={() => { goTo(pendingChapter!); setPendingChapter(null); }}>Continuar a história</button>
        <button type="button" className={styles.momentSecondary} onClick={() => setPendingChapter(null)}>Voltar à cena</button>
      </div>
    </div>}
    {completed && <div className={styles.moment} data-ending="true" role="dialog" aria-modal="true" aria-labelledby="finished-title" style={{ '--moment-art': cssUrl(cover?.src ?? artOf(scene)) } as CSSProperties}>
      <div className={styles.momentCard}>
        <span className={styles.fim} aria-hidden="true">Fim</span>
        <span className={styles.eyebrow}>História concluída</span>
        <h1 id="finished-title">E assim termina esta aventura.</h1>
        <p>Que tal guardar esta história no coração?</p>
        <span className={styles.ornament} aria-hidden="true" />
        <button ref={momentAction} type="button" className={styles.momentPrimary} onClick={restart}>Ler novamente</button>
        <Link className={styles.momentSecondary} to="/biblioteca">Voltar à biblioteca</Link>
      </div>
    </div>}
  </div>;
}
