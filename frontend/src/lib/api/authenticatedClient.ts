import { supabase } from '../supabase';

export class AuthenticatedApiError extends Error {
  constructor(message: string, readonly status?: number, readonly code?: string) { super(message); }
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => { signal.removeEventListener('abort', abort); reject(new DOMException('Operação cancelada', 'AbortError')); };
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    void promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

/** Private calls only. Tokens remain owned by the shared SDK, never persisted here. */
export async function authenticatedRequest<T>(path: string, init: RequestInit = {}, expectedSubject?: string): Promise<T> {
  const base = import.meta.env.VITE_API_BASE_URL;
  if (!base || !supabase) throw new AuthenticatedApiError('A conexão da conta não está configurada.');
  if (!path.startsWith('/api/v1/') || path.includes('://')) throw new AuthenticatedApiError('Destino da conta inválido.');
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (init.signal?.aborted) abort(); else init.signal?.addEventListener('abort', abort, { once: true });
  const timeout = window.setTimeout(abort, 20_000);
  let sent = false;
  try {
    const { data, error } = await abortable(supabase.auth.getSession(), controller.signal);
    controller.signal.throwIfAborted();
    if (error && error.status !== 401 && error.name !== 'AuthSessionMissingError') throw new AuthenticatedApiError('Não foi possível verificar sua sessão. Tente novamente.');
    if (error || !data.session) throw new AuthenticatedApiError('Sua sessão expirou. Entre novamente.', 401);
    if (expectedSubject && data.session.user.id !== expectedSubject) throw new AuthenticatedApiError('O acesso mudou. Abra novamente as informações da conta.');
    const headers = new Headers(init.headers);
    headers.set('Accept', 'application/json'); headers.set('Authorization', `Bearer ${data.session.access_token}`);
    sent = true;
    const response = await fetch(`${base.replace(/\/+$/, '')}${path}`, { ...init, headers, signal: controller.signal, credentials: 'omit', cache: 'no-store' });
    const body: unknown = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      const detail = body && typeof body === 'object' && 'detail' in body ? body.detail : null;
      const code = detail && typeof detail === 'object' && 'code' in detail && typeof detail.code === 'string' ? detail.code : undefined;
      throw new AuthenticatedApiError(response.status === 401 ? 'Sua sessão expirou. Entre novamente.' : response.status === 404 && code === 'account_not_provisioned' ? 'Sua conta ainda não foi preparada.' : code === 'account_schema_not_ready' ? 'Seu acesso está ativo, mas a preparação da conta depende de uma atualização do serviço. Tente novamente mais tarde.' : init.method === 'PATCH' ? 'Não foi possível salvar as informações da conta agora. Tente novamente.' : 'Não foi possível preparar sua conta agora. Tente novamente.', response.status, code);
    }
    if (response.status !== 204 && !body) throw new AuthenticatedApiError('O serviço retornou uma resposta inválida.', undefined, 'account_request_uncertain');
    return body as T;
  } catch (error) {
    if (init.signal?.aborted) throw error;
    if (error instanceof AuthenticatedApiError) throw error;
    throw new AuthenticatedApiError('Não foi possível conectar à sua conta. Tente novamente.', undefined, sent ? 'account_request_uncertain' : undefined);
  } finally { window.clearTimeout(timeout); init.signal?.removeEventListener('abort', abort); }
}
