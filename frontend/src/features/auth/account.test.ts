import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { updateAccountName } from './account';

const sdk = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ supabase: { auth: sdk } }));
const account = (display_name = 'Ana Maria de Oliveira') => ({ id: 'application-account', display_name, role: 'reader' });
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
beforeEach(() => {
  vi.resetAllMocks(); vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test');
  sdk.getSession.mockResolvedValue({ data: { session: { user: { id: 'parent' }, access_token: 'test-token' } }, error: null });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('atualização e reconciliação da conta', () => {
  it('envia somente o nome normalizado e usa o dado retornado pelo servidor', async () => {
    const fetcher = vi.fn().mockResolvedValue(response(account())); vi.stubGlobal('fetch', fetcher);
    expect(await updateAccountName(' Ana  Maria de Oliveira ', 'parent')).toEqual(account());
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ display_name: 'Ana Maria de Oliveira' });
    expect(fetcher.mock.calls[0][1].cache).toBe('no-store');
  });
  it('confirma resposta perdida após commit por GET, sem repetir o PATCH', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new TypeError('private-network-details')).mockResolvedValueOnce(response(account())); vi.stubGlobal('fetch', fetcher);
    expect(await updateAccountName('Ana Maria de Oliveira', 'parent')).toEqual(account());
    expect(fetcher.mock.calls.map(call => call[1].method ?? 'GET')).toEqual(['PATCH', 'GET']);
  });
  it('confere uma resposta de sucesso truncada antes de informar o resultado', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('{')).mockResolvedValueOnce(response(account())));
    expect(await updateAccountName('Ana Maria de Oliveira', 'parent')).toEqual(account());
  });
  it.each(['different', 'offline'])('mantém resultado desconhecido quando não pode confirmar: %s', async scenario => {
    const fetcher = vi.fn().mockRejectedValueOnce(new TypeError('lost'));
    if (scenario === 'different') fetcher.mockResolvedValueOnce(response(account('Nome anterior')));
    else fetcher.mockRejectedValueOnce(new TypeError('offline'));
    vi.stubGlobal('fetch', fetcher);
    await expect(updateAccountName('Ana Maria de Oliveira', 'parent')).rejects.toMatchObject({ code: 'account_update_unknown', message: expect.stringContaining('Não foi possível confirmar') });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it.each([401, 422, 503])('não apresenta erro HTTP %s como sucesso', async status => {
    const fetcher = vi.fn().mockResolvedValue(response({ detail: 'private-details' }, status)); vi.stubGlobal('fetch', fetcher);
    await expect(updateAccountName('Ana Maria de Oliveira', 'parent')).rejects.toMatchObject({ status });
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it('não consulta dados da conta nova para reconciliar uma escrita anterior', async () => {
    const fetcher = vi.fn().mockImplementationOnce(async () => {
      sdk.getSession.mockResolvedValue({ data: { session: { user: { id: 'other' }, access_token: 'other-test-token' } }, error: null });
      throw new TypeError('lost');
    }); vi.stubGlobal('fetch', fetcher);
    await expect(updateAccountName('Ana Maria de Oliveira', 'parent')).rejects.toMatchObject({ code: 'account_update_unknown' });
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
