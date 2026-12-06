import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthenticatedApiError } from '../../lib/api/authenticatedClient';
import { confirmGuardian, needsParentalConfirmation, parentalErrorMessage, PROFILE_SCOPES, revokeBeforeSignOut } from './parental';

const http = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../lib/api/authenticatedClient', async original => ({ ...await original<typeof import('../../lib/api/authenticatedClient')>(), authenticatedRequest: http.request }));
const challenge = { id: '00000000-0000-4000-8000-0000000000aa', scopes: [...PROFILE_SCOPES], expires_at: '2026-12-06T12:02:00Z' };
beforeEach(() => vi.clearAllMocks());

describe('confirmação do responsável', () => {
  it('cria o desafio e prova a senha no servidor, sem guardar nada no navegador', async () => {
    const setter = vi.spyOn(Storage.prototype, 'setItem');
    http.request.mockResolvedValueOnce(challenge).mockResolvedValueOnce({ scopes: [...PROFILE_SCOPES], expires_at: '2026-12-06T12:05:00Z' });
    await expect(confirmGuardian('senha-de-teste', 'parent')).resolves.toEqual({ scopes: [...PROFILE_SCOPES], expires_at: '2026-12-06T12:05:00Z' });
    const [first, second] = http.request.mock.calls;
    expect(first[0]).toBe('/api/v1/account/parental/challenges');
    expect(JSON.parse(first[1].body)).toEqual({ scopes: [...PROFILE_SCOPES] });
    expect(second[0]).toBe(`/api/v1/account/parental/challenges/${challenge.id}/verify`);
    expect(JSON.parse(second[1].body)).toEqual({ password: 'senha-de-teste' });
    expect(first[2]).toBe('parent'); expect(second[2]).toBe('parent');
    expect(setter).not.toHaveBeenCalled(); setter.mockRestore();
  });
  it.each([{ id: '../evil' }, null, { id: 1 }])('recusa desafio inválido %j antes de enviar a senha', async value => {
    http.request.mockResolvedValueOnce(value);
    await expect(confirmGuardian('senha', 'parent')).rejects.toThrow('confirmação inválida');
    expect(http.request).toHaveBeenCalledOnce();
  });
  it('recusa concessão com escopo desconhecido', async () => {
    http.request.mockResolvedValueOnce(challenge).mockResolvedValueOnce({ scopes: ['account:update'], expires_at: '2026-12-06T12:05:00Z' });
    await expect(confirmGuardian('senha', 'parent')).rejects.toThrow();
  });
  it('traduz respostas sem revelar detalhes', () => {
    const error = (status: number, code?: string) => new AuthenticatedApiError('x', status, code);
    expect(parentalErrorMessage(error(403, 'parental_password_invalid'))).toMatch(/Verifique a senha/);
    expect(parentalErrorMessage(error(429, 'parental_attempts_exceeded'))).toMatch(/Muitas tentativas/);
    expect(parentalErrorMessage(error(503, 'parental_verification_unavailable'))).toMatch(/em instantes/);
    expect(parentalErrorMessage(error(401))).toMatch(/sessão expirou/);
    expect(needsParentalConfirmation(error(403, 'parental_verification_required'))).toBe(true);
    expect(needsParentalConfirmation(error(403, 'parental_password_invalid'))).toBe(false);
  });
  it('revoga antes do logout somente com a flag ligada e nunca impede o logout', async () => {
    await revokeBeforeSignOut(false); expect(http.request).not.toHaveBeenCalled();
    http.request.mockRejectedValueOnce(new Error('offline'));
    await expect(revokeBeforeSignOut(true)).resolves.toBeUndefined();
    expect(http.request).toHaveBeenCalledWith('/api/v1/account/parental/authorization', expect.objectContaining({ method: 'DELETE' }), undefined);
  });
  it('não espera indefinidamente por uma revogação lenta', async () => {
    vi.useFakeTimers();
    http.request.mockImplementationOnce((_path: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted')))));
    const done = revokeBeforeSignOut(true, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(done).resolves.toBeUndefined();
    vi.useRealTimers();
  });
});
