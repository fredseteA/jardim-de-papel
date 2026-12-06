import type { Session } from '@supabase/supabase-js';

/** Lifecycle hint only, never authorization. SDK/backend validate the token. */
export function sessionScope(session: Session): string {
  try {
    const part = session.access_token.split('.')[1];
    const claims: unknown = JSON.parse(atob(part.replace(/-/gu, '+').replace(/_/gu, '/')));
    if (claims && typeof claims === 'object' && 'session_id' in claims && typeof claims.session_id === 'string') return `${session.user.id}:${claims.session_id}`;
  } catch { /* Older/test sessions without this claim still use the identity. */ }
  return session.user.id;
}
