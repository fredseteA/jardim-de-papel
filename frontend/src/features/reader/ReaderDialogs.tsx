import { READER_TEXT_SIZE } from '../../lib/readerTextSettings';
import { useEffect, useRef } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { StoryChapter } from '../../types/story';
import type { ReaderSettings } from './logic/readerCore';
import styles from './ReaderDialogs.module.css';

type ReaderDialogsProps = {
  open: 'chapters' | 'settings' | null;
  chapters: readonly StoryChapter[];
  currentChapterId: string;
  settings: ReaderSettings;
  hasNarration: boolean;
  hasMusic: boolean;
  onSettingsChange: (settings: ReaderSettings) => void;
  onSelectChapter: (chapterId: string) => void;
  onRestart: () => void;
  onClose: () => void;
};

type Option<T extends string> = { value: T; label: string };
const THEMES: Option<ReaderSettings['theme']>[] = [{ value: 'light', label: 'Claro' }, { value: 'sepia', label: 'Sépia' }, { value: 'dark', label: 'Escuro' }];
const CONTRASTS: Option<ReaderSettings['contrast']>[] = [{ value: 'auto', label: 'Automático' }, { value: 'dark', label: 'Escuro' }, { value: 'light', label: 'Claro' }];
const ALIGNMENTS: Option<ReaderSettings['alignment']>[] = [{ value: 'left', label: 'À esquerda' }, { value: 'justify', label: 'Justificado' }];

/** A row of radio buttons styled as a segmented control (or as swatches). */
function Choice<T extends string>({ legend, name, options, value, onChange, variant = 'segmented' }: { legend: string; name: string; options: Option<T>[]; value: T; onChange: (value: T) => void; variant?: 'segmented' | 'swatches' }) {
  return <fieldset className={styles.field}>
    <legend>{legend}</legend>
    <div className={variant === 'swatches' ? styles.swatches : styles.segmented}>
      {options.map((option) => <label key={option.value} data-value={option.value}>
        <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
        {variant === 'swatches' && <span className={styles.swatch} aria-hidden="true">Aa</span>}
        <span>{option.label}</span>
      </label>)}
    </div>
  </fieldset>;
}

export function ReaderDialogs({ open, chapters, currentChapterId, settings, hasNarration, hasMusic, onSettingsChange, onSelectChapter, onRestart, onClose }: ReaderDialogsProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.querySelector<HTMLElement>('button')?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); return; }
      if (event.key !== 'Tab') return;
      const focusable = panelRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [href]');
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('keydown', onKeyDown); previous?.focus(); };
  }, [open]);

  if (!open) return null;
  const update = (patch: Partial<ReaderSettings>) => onSettingsChange({ ...settings, ...patch });
  const setFontSize = (size: number) => update({ fontSize: Math.min(READER_TEXT_SIZE.max, Math.max(READER_TEXT_SIZE.min, size)) });
  return <div className={styles.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={styles.panel} ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="reader-dialog-title" data-kind={open}>
      <span className={styles.grabber} aria-hidden="true" />
      <div className={styles.heading}>
        <h2 id="reader-dialog-title">{open === 'chapters' ? 'Capítulos' : 'Ajustes de leitura'}</h2>
        <button type="button" className={styles.close} onClick={onClose} aria-label="Fechar"><X size={20} aria-hidden="true" /></button>
      </div>
      {open === 'chapters' ? <ol className={styles.chapterList}>{[...chapters].sort((a, b) => a.order - b.order).filter((chapter) => chapter.pages.length > 0).map((chapter, index) => <li key={chapter.id}>
        <button type="button" aria-current={chapter.id === currentChapterId ? 'true' : undefined} onClick={() => onSelectChapter(chapter.id)}><span className={styles.chapterIndex} aria-hidden="true">{String(index + 1).padStart(2, '0')}</span><span className={styles.chapterText}><span>Capítulo {index + 1}</span><strong>{chapter.title}</strong></span></button>
      </li>)}</ol> : <div className={styles.settings}>
        <div className={styles.field}>
          <div className={styles.fieldHead}><span id="reader-size-label">Tamanho do texto</span><output htmlFor="reader-size">{settings.fontSize}px</output></div>
          <div className={styles.sizeRow}>
            <button type="button" className={styles.step} onClick={() => setFontSize(settings.fontSize - READER_TEXT_SIZE.step)} disabled={settings.fontSize <= READER_TEXT_SIZE.min} aria-label="Diminuir texto"><span aria-hidden="true">−</span><span aria-hidden="true" className={styles.stepSmall}>A</span></button>
            <input id="reader-size" aria-label="Tamanho do texto" type="range" min={READER_TEXT_SIZE.min} max={READER_TEXT_SIZE.max} step={READER_TEXT_SIZE.step} value={settings.fontSize} onChange={(event) => setFontSize(Number(event.target.value))} />
            <button type="button" className={styles.step} onClick={() => setFontSize(settings.fontSize + READER_TEXT_SIZE.step)} disabled={settings.fontSize >= READER_TEXT_SIZE.max} aria-label="Aumentar texto"><span aria-hidden="true">+</span><span aria-hidden="true" className={styles.stepLarge}>A</span></button>
          </div>
        </div>
        <Choice legend="Tema" name="reader-theme" variant="swatches" options={THEMES} value={settings.theme} onChange={(theme) => update({ theme })} />
        <div className={styles.field}>
          <div className={styles.fieldHead}><span>Espaçamento entre linhas</span><output htmlFor="reader-line-height">{settings.lineHeight.toFixed(1)}</output></div>
          <input id="reader-line-height" className={styles.range} aria-label="Espaçamento entre linhas" type="range" min="1.3" max="2.2" step="0.1" value={settings.lineHeight} onChange={(event) => update({ lineHeight: Number(event.target.value) })} />
        </div>
        <Choice legend="Alinhamento" name="reader-alignment" options={ALIGNMENTS} value={settings.alignment} onChange={(alignment) => update({ alignment })} />
        <Choice legend="Contraste do texto" name="reader-contrast" options={CONTRASTS} value={settings.contrast} onChange={(contrast) => update({ contrast })} />
        <label className={styles.switchRow}>
          <span><strong>Reduzir movimentos</strong><small>Desliga zoom, transições e animações.</small></span>
          <input type="checkbox" role="switch" checked={settings.reduceMotion} onChange={(event) => update({ reduceMotion: event.target.checked })} />
        </label>
        {(!hasNarration || !hasMusic) && <p className={styles.audioNote}>{!hasNarration && !hasMusic ? 'Narração e música ainda não estão disponíveis para esta história.' : !hasNarration ? 'Esta história ainda não tem narração.' : 'Esta história ainda não tem música.'}</p>}
        <button className={styles.restart} type="button" onClick={onRestart}><RotateCcw size={16} aria-hidden="true" />Recomeçar história</button>
      </div>}
    </div>
  </div>;
}
