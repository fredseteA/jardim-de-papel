import { authenticatedRequest, AuthenticatedApiError } from '../../lib/api/authenticatedClient';

/** Server-held guardian confirmation (FAM-02). Nothing here is stored in the browser. */
export const PROFILE_SCOPES = ['profiles:create', 'profiles:update', 'profiles:archive', 'profiles:restore'] as const;
export type ParentalScope = typeof PROFILE_SCOPES[number];
export type ParentalGrant = { scopes: ParentalScope[]; expires_at: string };

const featureEnabled = import.meta.env.VITE_READING_PROFILES_ENABLED === 'true';
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isScopes = (value: unknown): value is ParentalScope[] => Array.isArray(value) && value.length > 0 && value.every(scope => (PROFILE_SCOPES as readonly unknown[]).includes(scope));
const date = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const invalid = () => new AuthenticatedApiError('O serviço retornou uma confirmação inválida.', undefined, 'invalid_parental_response');

export const needsParentalConfirmation = (error: unknown): boolean =>
  error instanceof AuthenticatedApiError && error.status === 403 && error.code === 'parental_verification_required';

/** Generic messages: never say whether an account exists or reveal the password. */
export function parentalErrorMessage(error: unknown): string {
  if (!(error instanceof AuthenticatedApiError)) return 'Não foi possível confirmar agora. Tente novamente.';
  if (error.status === 401) return 'Sua sessão expirou. Entre novamente.';
  switch (error.code) {
    case 'parental_password_invalid': return 'Não foi possível confirmar. Verifique a senha e tente novamente.';
    case 'parental_attempts_exceeded': return 'Muitas tentativas. Aguarde alguns minutos antes de tentar de novo.';
    case 'parental_challenge_invalid': return 'A confirmação expirou. Tente novamente.';
    default: return 'Não foi possível confirmar agora. Tente novamente em instantes.';
  }
}

/** Creates a single-use challenge and proves it right away; the password lives only in this call. */
export async function confirmGuardian(password: string, subject: string, scopes: readonly ParentalScope[] = PROFILE_SCOPES): Promise<ParentalGrant> {
  const challenge: unknown = await authenticatedRequest('/api/v1/account/parental/challenges', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scopes }),
  }, subject);
  if (!record(challenge) || typeof challenge.id !== 'string' || !/^[\da-f-]{36}$/iu.test(challenge.id)) throw invalid();
  const grant: unknown = await authenticatedRequest(`/api/v1/account/parental/challenges/${encodeURIComponent(challenge.id)}/verify`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }),
  }, subject);
  if (!record(grant) || !isScopes(grant.scopes) || !date(grant.expires_at)) throw invalid();
  return { scopes: grant.scopes, expires_at: grant.expires_at };
}

export async function revokeGuardianConfirmation(subject?: string, signal?: AbortSignal): Promise<void> {
  await authenticatedRequest('/api/v1/account/parental/authorization', { method: 'DELETE', signal }, subject);
}

/** Called before signOut while the session still exists. Never blocks or fails a logout. */
export async function revokeBeforeSignOut(enabled = featureEnabled, timeoutMs = 4000): Promise<void> {
  if (!enabled) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try { await revokeGuardianConfirmation(undefined, controller.signal); }
  catch { /* The grant still expires on its own in at most 5 minutes. */ }
  finally { clearTimeout(timer); }
}
