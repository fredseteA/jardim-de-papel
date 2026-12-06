import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => { vi.resetModules(); vi.unstubAllEnvs(); vi.doUnmock('@supabase/supabase-js'); });
describe('cliente Supabase compartilhado', () => {
  it('cria uma única sessão para imports públicos e administrativos', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'test-public-key');
    const client = { auth: {} };
    const createClient = vi.fn(() => client);
    vi.doMock('@supabase/supabase-js', () => ({ createClient }));
    const shared = await import('./supabase');
    const legacy = await import('../features/admin/auth');
    expect(shared.supabase).toBe(legacy.supabase);
    expect(createClient).toHaveBeenCalledExactlyOnceWith('https://example.supabase.co', 'test-public-key', { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
  });
});
