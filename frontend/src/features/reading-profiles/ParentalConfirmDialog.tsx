import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { LockKeyhole } from 'lucide-react';
import { confirmGuardian, parentalErrorMessage } from './parental';
import styles from './ParentalConfirmDialog.module.css';

type Props = { subject: string; onConfirmed: () => void; onCancel: () => void };

/** Asks for the guardian's current password. The value lives only in this component's state. */
export function ParentalConfirmDialog({ subject, onConfirmed, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const titleId = useId(), descriptionId = useId(), errorId = useId(), passwordId = useId();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const previous = document.activeElement;
    const node = dialog.current;
    node?.showModal(); field.current?.focus();
    return () => {
      node?.close();
      // The opener may still be disabled while the page finishes its pending action
      // (busy state): give focus back on the next frame, once it is enabled again,
      // and only if nothing else took focus meanwhile.
      requestAnimationFrame(() => {
        const free = document.activeElement === null || document.activeElement === document.body;
        if (free && previous instanceof HTMLElement && previous.isConnected && !previous.matches(':disabled')) previous.focus();
      });
    };
  }, []);

  const cancel = () => { if (inFlight.current) return; setPassword(''); onCancel(); };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (inFlight.current) return;
    if (!password) { setError('Informe a senha atual do responsável.'); field.current?.focus(); return; }
    inFlight.current = true; setBusy(true); setError('');
    try {
      await confirmGuardian(password, subject);
      setPassword('');
      onConfirmed();
    } catch (reason) {
      setPassword('');
      setError(parentalErrorMessage(reason));
      field.current?.focus();
    } finally { inFlight.current = false; setBusy(false); }
  };

  return <dialog ref={dialog} className={styles.dialog} aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId} onCancel={event => { event.preventDefault(); cancel(); }}>
    <form onSubmit={event => void submit(event)} aria-busy={busy} noValidate>
      <span className={styles.icon} aria-hidden="true"><LockKeyhole size={22} /></span>
      <h2 id={titleId}>Confirme que é o responsável</h2>
      <p id={descriptionId}>Para criar ou alterar perfis, digite a senha da sua conta. A confirmação vale por 5 minutos neste aparelho.</p>
      <label htmlFor={passwordId}>Senha atual</label>
      <input ref={field} id={passwordId} type="password" autoComplete="current-password" value={password} disabled={busy} maxLength={1024}
        aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} onChange={event => setPassword(event.target.value)} />
      {error && <p id={errorId} className={styles.error} role="alert">{error}</p>}
      {busy && <p className={styles.status} role="status">Confirmando…</p>}
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} disabled={busy} onClick={cancel}>Cancelar</button>
        <button type="submit" className={styles.primary} disabled={busy}>{busy ? 'Confirmando…' : 'Confirmar'}</button>
      </div>
    </form>
  </dialog>;
}
