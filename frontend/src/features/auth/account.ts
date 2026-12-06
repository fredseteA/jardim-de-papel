import { authenticatedRequest, AuthenticatedApiError } from '../../lib/api/authenticatedClient';
import { normalizeAccountName } from './accountNames';

export type FamilyAccount = { id: string; display_name: string | null; role: 'reader' | 'admin' };
function parseAccount(value: unknown): FamilyAccount {
  if (!value || typeof value !== 'object' || !('id' in value) || typeof value.id !== 'string' || !('role' in value) || !['reader', 'admin'].includes(String(value.role)) || !('display_name' in value) || (value.display_name !== null && typeof value.display_name !== 'string')) throw new AuthenticatedApiError('O serviço retornou uma conta inválida.', undefined, 'invalid_account_response');
  return value as FamilyAccount;
}
export async function getAccount(signal?: AbortSignal, expectedSubject?: string) { return parseAccount(await authenticatedRequest<unknown>('/api/v1/account/me', { signal }, expectedSubject)); }
export async function bootstrapAccount(displayName: string, signal?: AbortSignal) {
  const name = normalizeAccountName(displayName);
  return parseAccount(await authenticatedRequest<unknown>('/api/v1/account/bootstrap', { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ display_name: name }) }));
}

export async function updateAccountName(displayName: string, expectedSubject: string) {
  const name = normalizeAccountName(displayName);
  try {
    return parseAccount(await authenticatedRequest<unknown>('/api/v1/account/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ display_name: name }) }, expectedSubject));
  } catch (error) {
    if (!(error instanceof AuthenticatedApiError) || !['account_request_uncertain', 'invalid_account_response'].includes(error.code ?? '')) throw error;
    // Never resend a potentially committed write. Confirm through a fresh,
    // authenticated read, constrained to the original identity.
    try {
      const confirmed = await getAccount(undefined, expectedSubject);
      if (confirmed.display_name === name) return confirmed;
    } catch (verificationError) {
      if (verificationError instanceof AuthenticatedApiError && verificationError.status === 401) throw verificationError;
    }
    throw new AuthenticatedApiError('Não foi possível confirmar o salvamento. Seu texto foi mantido. Confira a conexão e consulte novamente os dados antes de tentar salvar.', undefined, 'account_update_unknown');
  }
}
