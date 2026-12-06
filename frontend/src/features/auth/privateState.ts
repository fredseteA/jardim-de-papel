import type { QueryClient } from '@tanstack/react-query';

export const privateQueryKey = (subject: string, ...parts: readonly unknown[]) => ['private', subject, ...parts] as const;
const PREFIX = 'jardim-de-papel:family-private:';
export const FAMILY_RECOVERY_KEY = 'jardim-de-papel:family-recovery-subject';
export const FAMILY_CONFIRMATION_KEY = 'jardim-de-papel:family-confirmation-receipt';
/** Flow continuity only, not a credential or parental authorization. */
export function recoverySubject(): string | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(FAMILY_RECOVERY_KEY) ?? 'null');
    return value && typeof value === 'object' && 'subject' in value && typeof value.subject === 'string' &&
      'until' in value && typeof value.until === 'number' && Number.isFinite(value.until) &&
      value.until > Date.now() && value.until <= Date.now() + 15 * 60_000 ? value.subject : null;
  } catch { return null; }
}
export const privateStorageKey = (subject: string, feature: string, profileId?: string) => `${PREFIX}${encodeURIComponent(subject)}:${profileId ? `profile:${encodeURIComponent(profileId)}` : 'account'}:${encodeURIComponent(feature)}`;
export const activeProfileStorageKey = (subject: string) => privateStorageKey(subject, 'active-reading-profile');

/** Guest favorites, progress, reader preferences and SDK credentials are untouched. */
export function clearPrivateState(client: QueryClient, nextSubject?: string) {
  void client.cancelQueries({ queryKey: ['private'] });
  client.removeQueries({ queryKey: ['private'] });
  try {
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index); if (key?.startsWith(PREFIX)) localStorage.removeItem(key);
    }
  } catch { /* Storage may be restricted. In-memory queries are already cleared. */ }
  try {
    // A reload may retain only this same-account candidate in this tab. It is
    // never trusted until revalidated by the profile API. Logout removes it.
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(PREFIX) && (!nextSubject || key !== activeProfileStorageKey(nextSubject))) sessionStorage.removeItem(key);
    }
  } catch { /* Profile selection is optional when storage is unavailable. */ }
  // Preserve a callback receipt only when restoring that same identity. On
  // logout, rejection or account switch, proof from the previous user is gone.
  try {
    if (!nextSubject || recoverySubject() !== nextSubject) sessionStorage.removeItem(FAMILY_RECOVERY_KEY);
    const raw = sessionStorage.getItem(FAMILY_CONFIRMATION_KEY);
    const receipt: unknown = raw ? JSON.parse(raw) : null;
    if (!nextSubject || !receipt || typeof receipt !== 'object' || !('subject' in receipt) || receipt.subject !== nextSubject) sessionStorage.removeItem(FAMILY_CONFIRMATION_KEY);
  } catch { try { sessionStorage.removeItem(FAMILY_CONFIRMATION_KEY); } catch { /* Storage is unavailable. */ } }
}
