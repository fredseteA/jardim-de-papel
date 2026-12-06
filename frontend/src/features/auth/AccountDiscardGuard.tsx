import { useContext, useEffect, useRef } from 'react';
import { UNSAFE_DataRouterContext, useBlocker } from 'react-router-dom';
import styles from './AccountInformation.module.css';

export function DiscardNotice({ busy = false, onStay, onDiscard }: { busy?: boolean; onStay: () => void; onDiscard: () => void }) {
  const previousFocus = useRef(document.activeElement);
  useEffect(() => () => { if (previousFocus.current instanceof HTMLElement && previousFocus.current.isConnected) previousFocus.current.focus(); }, []);
  return <div className={styles.dialogShade}><section className={styles.dialog} role="alertdialog" aria-modal="true" aria-labelledby="discard-title" aria-describedby="discard-description" onKeyDown={e => { if (e.key === 'Escape') onStay(); if (e.key === 'Tab') { const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]; const first = buttons[0], last = buttons[buttons.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); } } }}><h3 id="discard-title">{busy ? 'Salvamento em andamento' : 'Descartar alterações?'}</h3><p id="discard-description">{busy ? 'Aguarde o resultado para sair desta tela.' : 'Você tem alterações que ainda não foram salvas.'}</p><div className={styles.actions}><button autoFocus type="button" onClick={onStay}>Continuar editando</button><button type="button" disabled={busy} onClick={onDiscard}>Descartar alterações</button></div></section></div>;
}
function RouteGuard({ active, busy }: { active: boolean; busy: boolean }) {
  const blocker = useBlocker(active || busy);
  return blocker.state === 'blocked' ? <DiscardNotice busy={busy} onStay={() => blocker.reset()} onDiscard={() => blocker.proceed()} /> : null;
}
export function AccountDiscardGuard({ dirty, busy }: { dirty: boolean; busy: boolean }) {
  const router = useContext(UNSAFE_DataRouterContext);
  useEffect(() => { const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; }; if (dirty || busy) window.addEventListener('beforeunload', unload); return () => window.removeEventListener('beforeunload', unload); }, [dirty, busy]);
  return router ? <RouteGuard active={dirty} busy={busy} /> : null;
}
