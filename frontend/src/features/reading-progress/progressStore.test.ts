import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Story } from '../../types/story';
import { AuthenticatedApiError } from '../../lib/api/authenticatedClient';
import { readProgress, writeProgress } from '../reader/logic/readerCore';
import { deviceProgressStore, profileProgressStore, resetProfileProgressStores, SAVE_DELAY_MS } from './progressStore';
import { parseProgress } from './service';

const http = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../lib/api/authenticatedClient', async original => ({ ...await original<typeof import('../../lib/api/authenticatedClient')>(), authenticatedRequest: http.request }));

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [STORY, CH1, CH2, S1, S2, S3, ANA, BIA] = [1, 2, 3, 4, 5, 6, 7, 8].map(uid);
const story: Story = {
  id: STORY, slug: 'teste', title: 'Teste', description: '', synopsis: '', collectionId: 'c', collectionDescription: '', ageRange: '', language: 'pt-BR', status: 'published',
  chapters: [
    { id: CH1, slug: 'um', title: 'Um', order: 1, pages: [{ id: S1, order: 1, text: 'a' }, { id: S2, order: 2, text: 'b' }] },
    { id: CH2, slug: 'dois', title: 'Dois', order: 2, pages: [{ id: S3, order: 1, text: 'c' }] },
  ],
};
const server = (scene = S2, chapter = CH1, completed = false) => ({ story_id: STORY, chapter_id: chapter, scene_id: scene, mode: 'traditional', percentage: 67, completed, last_read_at: '2026-12-01T10:00:00Z' });
const path = (profile = ANA) => `/api/v1/reading-profiles/${profile}/progress/${STORY}`;
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(() => { localStorage.clear(); http.request.mockReset(); resetProfileProgressStores(); });
afterEach(() => { vi.useRealTimers(); });

describe('contrato do progresso por perfil', () => {
  it.each([{ story_id: uid(99) }, { scene_id: 'cena' }, { mode: 'outro' }, { percentage: 101 }, { completed: 'true' }, { last_read_at: 'ontem' }])('recusa resposta inválida %j', change => {
    expect(() => parseProgress({ ...server(), ...change }, STORY)).toThrow('progresso inválido');
  });
});

describe('progresso do perfil', () => {
  it('carrega do servidor numa cópia privada do perfil, sem tocar no progresso do aparelho', async () => {
    http.request.mockResolvedValueOnce(server());
    const progress = await profileProgressStore('parent', ANA).load(story);
    expect(http.request).toHaveBeenCalledWith(path(), { signal: undefined }, 'parent');
    expect(progress).toMatchObject({ chapterId: CH1, pageId: S2, mode: 'traditional', completed: false, percentage: 67 });
    expect(readProgress(story)).toBeNull();
    expect(profileProgressStore('parent', BIA).cached(story)).toBeNull();
    expect(profileProgressStore('parent', ANA).cached(story)).toMatchObject({ pageId: S2 });
  });

  it('204 significa sem progresso e apaga a cópia antiga', async () => {
    const store = profileProgressStore('parent', ANA);
    http.request.mockResolvedValueOnce(server()).mockResolvedValueOnce(null);
    await store.load(story);
    await expect(store.load(story)).resolves.toBeNull();
    expect(store.cached(story)).toBeNull();
  });

  it('com o servidor fora do ar, usa a cópia privada do perfil', async () => {
    const store = profileProgressStore('parent', ANA);
    http.request.mockResolvedValueOnce(server()).mockRejectedValueOnce(new AuthenticatedApiError('fora', 503));
    await store.load(story);
    await expect(store.load(story)).resolves.toMatchObject({ pageId: S2 });
  });

  it('agrupa mudanças rápidas num só envio, com a última posição', async () => {
    vi.useFakeTimers();
    http.request.mockResolvedValue(server(S3, CH2));
    const store = profileProgressStore('parent', ANA);
    store.save(story, 0, 'immersive', false); store.save(story, 1, 'immersive', false); store.save(story, 2, 'traditional', false);
    expect(http.request).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(http.request).toHaveBeenCalledTimes(1);
    const [url, init] = http.request.mock.calls[0];
    expect(url).toBe(path());
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toEqual({ chapter_id: CH2, scene_id: S3, mode: 'traditional', completed: false });
  });

  it('concluir a história é enviado na hora', async () => {
    http.request.mockResolvedValue(server(S3, CH2, true));
    profileProgressStore('parent', ANA).save(story, 2, 'immersive', true);
    await settle();
    expect(JSON.parse(http.request.mock.calls[0][1].body)).toMatchObject({ completed: true });
  });

  it('ao sair, o que está esperando é enviado com keepalive', async () => {
    vi.useFakeTimers();
    http.request.mockResolvedValue(server(S1));
    const store = profileProgressStore('parent', ANA);
    store.save(story, 0, 'immersive', false);
    store.flush();
    await settle();
    expect(http.request).toHaveBeenCalledTimes(1);
    expect(http.request.mock.calls[0][1].keepalive).toBe(true);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(http.request).toHaveBeenCalledTimes(1);
  });

  it('uma gravação que falhou é reenviada na próxima abertura, sem ser sobrescrita pelo servidor', async () => {
    const store = profileProgressStore('parent', ANA);
    http.request.mockRejectedValueOnce(new AuthenticatedApiError('sem rede'));
    store.save(story, 2, 'immersive', true);
    await settle();
    http.request.mockResolvedValue(server(S3, CH2, true));
    await expect(store.load(story)).resolves.toMatchObject({ pageId: S3, completed: true });
    await settle();
    expect(http.request).toHaveBeenCalledTimes(2);
    expect(http.request.mock.calls[1][1].method).toBe('PUT');
    await store.load(story);
    expect(http.request.mock.calls[2][1]).toEqual({ signal: undefined });
  });

  it('recusa definitiva do servidor não fica sendo reenviada', async () => {
    const store = profileProgressStore('parent', ANA);
    http.request.mockRejectedValueOnce(new AuthenticatedApiError('inválida', 422));
    store.save(story, 2, 'immersive', true);
    await settle();
    http.request.mockResolvedValueOnce(null);
    await expect(store.load(story)).resolves.toBeNull();
    expect(http.request.mock.calls[1][1]).toEqual({ signal: undefined });
  });

  it('recomeçar apaga no servidor, e a abertura seguinte não traz o progresso antigo', async () => {
    const store = profileProgressStore('parent', ANA);
    http.request.mockResolvedValueOnce(server());
    await store.load(story);
    let finishDelete!: () => void;
    http.request.mockImplementationOnce(() => new Promise(resolve => { finishDelete = () => resolve(null); }));
    store.clear(STORY);
    await settle();
    expect(http.request.mock.calls[1][1].method).toBe('DELETE');
    await expect(store.load(story)).resolves.toBeNull();
    finishDelete(); await settle();
    expect(http.request).toHaveBeenCalledTimes(2);
  });

  it('história fora da API (demonstrativa) continua no progresso do aparelho', async () => {
    const local = { ...story, id: 'story-demo' };
    const store = profileProgressStore('parent', ANA);
    store.save(local, 1, 'immersive', false);
    await settle();
    expect(http.request).not.toHaveBeenCalled();
    expect(readProgress(local)).toMatchObject({ pageId: S2 });
  });

  it('Continuar lendo: lista do servidor, com a mudança ainda não confirmada por cima', async () => {
    const OTHER = uid(20);
    http.request.mockImplementation((url: string) => url.endsWith('/progress')
      ? Promise.resolve([{ ...server(S3, CH2, true), story_id: OTHER, last_read_at: '2026-12-02T10:00:00Z' }, server()])
      : Promise.reject(new AuthenticatedApiError('sem rede')));
    const store = profileProgressStore('parent', ANA);
    store.save(story, 0, 'immersive', false);
    store.flush();
    await settle();
    const items = await store.summaries();
    expect(http.request).toHaveBeenCalledWith(`/api/v1/reading-profiles/${ANA}/progress`, { signal: undefined }, 'parent');
    expect(items.map(item => item.storyId)).toEqual([STORY, OTHER]); // A local save is the newest.
    expect(items[0]).toMatchObject({ percentage: 33, completed: false });
    expect(items[1]).toMatchObject({ percentage: 67, completed: true });
  });

  it('Continuar lendo: sem servidor, usa as cópias privadas do perfil', async () => {
    http.request.mockResolvedValueOnce(server());
    await profileProgressStore('parent', ANA).load(story);
    http.request.mockRejectedValueOnce(new AuthenticatedApiError('fora', 503));
    await expect(profileProgressStore('parent', ANA).summaries()).resolves.toEqual([{ storyId: STORY, percentage: 67, completed: false, lastReadAt: '2026-12-01T10:00:00Z' }]);
    http.request.mockRejectedValueOnce(new AuthenticatedApiError('fora', 503));
    await expect(profileProgressStore('parent', BIA).summaries()).resolves.toEqual([]);
  });

  it('Continuar lendo: recusa lista inválida ou repetida e cai na cópia local', async () => {
    http.request.mockResolvedValueOnce([server(), server()]);
    await expect(profileProgressStore('parent', ANA).summaries()).resolves.toEqual([]);
  });

  it('Continuar lendo sem perfil: lê o progresso do aparelho, ignorando registros quebrados', async () => {
    writeProgress(story, 1, 'immersive', false);
    localStorage.setItem('jardim-de-papel:reader-progress:quebrado', '{');
    localStorage.setItem('jardim-de-papel:reader-progress:outro', JSON.stringify({ version: 1, storyId: 'diferente', percentage: 10, completed: false, lastReadAt: '2026-12-01T10:00:00Z' }));
    const items = await deviceProgressStore.summaries();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ storyId: STORY, percentage: 67, completed: false });
  });

  it('o progresso do aparelho não muda', () => {
    writeProgress(story, 1, 'immersive', false);
    expect(deviceProgressStore.cached(story)).toMatchObject({ pageId: S2 });
    deviceProgressStore.clear(STORY);
    expect(readProgress(story)).toBeNull();
  });
});
