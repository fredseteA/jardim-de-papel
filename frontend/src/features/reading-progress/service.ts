import { authenticatedRequest, AuthenticatedApiError } from '../../lib/api/authenticatedClient';
import type { ReaderMode } from '../reader/logic/readerCore';

/** Server contract of LEI-14 (docs/family-profiles-foundation.md). */
export type ServerProgress = {
  story_id: string;
  chapter_id: string;
  scene_id: string;
  mode: ReaderMode;
  percentage: number;
  completed: boolean;
  last_read_at: string;
};
export type ProgressPosition = { chapterId: string; pageId: string; mode: ReaderMode; completed: boolean };

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu;
export const isServerId = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);
const invalid = () => new AuthenticatedApiError('O serviço retornou um progresso inválido.', undefined, 'invalid_reading_progress');

function progressPath(profileId: string, storyId: string): string {
  if (!isServerId(profileId) || !isServerId(storyId)) throw invalid();
  return `/api/v1/reading-profiles/${encodeURIComponent(profileId)}/progress/${encodeURIComponent(storyId)}`;
}

/** Without `storyId` (list), any valid story ID is accepted. */
export function parseProgress(value: unknown, storyId?: string): ServerProgress {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const p = value as Record<string, unknown>;
  if (!isServerId(p.story_id) || (storyId !== undefined && p.story_id !== storyId) || !isServerId(p.chapter_id) || !isServerId(p.scene_id) ||
      (p.mode !== 'immersive' && p.mode !== 'traditional') || typeof p.completed !== 'boolean' ||
      typeof p.percentage !== 'number' || !Number.isInteger(p.percentage) || p.percentage < 0 || p.percentage > 100 ||
      typeof p.last_read_at !== 'string' || !Number.isFinite(Date.parse(p.last_read_at))) throw invalid();
  return { story_id: p.story_id, chapter_id: p.chapter_id, scene_id: p.scene_id, mode: p.mode, percentage: p.percentage, completed: p.completed, last_read_at: p.last_read_at };
}

/** "Continuar lendo": every published story of the profile, most recent first (server limit: 50). */
export async function getProfileProgressList(profileId: string, subject: string, signal?: AbortSignal): Promise<ServerProgress[]> {
  if (!isServerId(profileId)) throw invalid();
  const data: unknown = await authenticatedRequest(`/api/v1/reading-profiles/${encodeURIComponent(profileId)}/progress`, { signal }, subject);
  if (!Array.isArray(data)) throw invalid();
  const items = data.map(item => parseProgress(item));
  if (new Set(items.map(item => item.story_id)).size !== items.length) throw invalid();
  return items;
}

/** null when the profile has no saved progress in this story (204). */
export async function getProfileProgress(profileId: string, storyId: string, subject: string, signal?: AbortSignal): Promise<ServerProgress | null> {
  const data: unknown = await authenticatedRequest(progressPath(profileId, storyId), { signal }, subject);
  return data === null ? null : parseProgress(data, storyId);
}

export async function saveProfileProgress(profileId: string, storyId: string, position: ProgressPosition, subject: string, keepalive = false): Promise<ServerProgress> {
  const body = { chapter_id: position.chapterId, scene_id: position.pageId, mode: position.mode, completed: position.completed };
  const data: unknown = await authenticatedRequest(progressPath(profileId, storyId), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive }, subject);
  return parseProgress(data, storyId);
}

export async function clearProfileProgress(profileId: string, storyId: string, subject: string, keepalive = false): Promise<void> {
  await authenticatedRequest(progressPath(profileId, storyId), { method: 'DELETE', keepalive }, subject);
}
