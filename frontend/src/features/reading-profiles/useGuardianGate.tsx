import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ParentalConfirmDialog } from './ParentalConfirmDialog';
import { needsParentalConfirmation } from './parental';

/** Runs an action; if the server asks for guardian confirmation, opens the dialog and retries once.
 * Resolves `undefined` when the guardian cancels. The decision is always the server's. */
export function useGuardianGate(subject: string | null): { guarded: <T>(action: () => Promise<T>) => Promise<T | undefined>; dialog: ReactNode } {
  const [pending, setPending] = useState<((confirmed: boolean) => void) | null>(null);
  const guarded = useCallback(async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
    try { return await action(); }
    catch (error) {
      if (!needsParentalConfirmation(error)) throw error;
      const confirmed = await new Promise<boolean>(resolve => setPending(() => resolve));
      setPending(null);
      return confirmed ? await action() : undefined;
    }
  }, []);
  // Leaving the page or switching accounts cancels a pending confirmation.
  useEffect(() => () => pending?.(false), [pending, subject]);
  const dialog = pending && subject ? <ParentalConfirmDialog key={subject} subject={subject} onConfirmed={() => pending(true)} onCancel={() => pending(false)} /> : null;
  return { guarded, dialog };
}
