import { authenticatedRequest, AuthenticatedApiError } from '../../lib/api/authenticatedClient';
import { READER_TEXT_SIZE } from '../../lib/readerTextSettings';
import type { ProfileAvatar, ReadingPreferences, ReadingProfile } from './types';

export const isProfileId = (value: string): boolean => /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu.test(value);
const isKey = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-z0-9-]{0,31}$/u.test(value);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const date = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const invalid = () => new AuthenticatedApiError('O serviço retornou um perfil inválido.', undefined, 'invalid_reading_profile');

export function parsePreferences(value: unknown): ReadingPreferences {
  const fields = ['version', 'font_size', 'line_height', 'theme', 'alignment', 'contrast', 'reduce_motion'];
  if (!record(value) || Object.keys(value).some(key => !fields.includes(key)) || value.version !== 1 ||
      typeof value.font_size !== 'number' || !Number.isInteger(value.font_size) || value.font_size < READER_TEXT_SIZE.min || value.font_size > READER_TEXT_SIZE.max ||
      typeof value.line_height !== 'number' || !Number.isFinite(value.line_height) || value.line_height < 1.3 || value.line_height > 2.2 ||
      !['light', 'sepia', 'dark'].includes(String(value.theme)) || !['left', 'justify'].includes(String(value.alignment)) ||
      !['auto', 'dark', 'light'].includes(String(value.contrast)) || typeof value.reduce_motion !== 'boolean') throw invalid();
  return value as ReadingPreferences;
}

export function parseProfile(value: unknown): ReadingProfile {
  if (!record(value) || typeof value.id !== 'string' || !isProfileId(value.id) ||
      typeof value.display_name !== 'string' || !value.display_name.trim() || [...value.display_name].length > 80 ||
      (value.profile_type !== 'adult' && value.profile_type !== 'child') || !isKey(value.avatar_key) ||
      (value.archived_at !== null && !date(value.archived_at)) || !date(value.created_at) || !date(value.updated_at)) throw invalid();
  return { id: value.id, display_name: value.display_name, profile_type: value.profile_type,
    avatar_key: value.avatar_key, preferences: parsePreferences(value.preferences),
    archived_at: value.archived_at, created_at: value.created_at, updated_at: value.updated_at };
}

export async function getReadingProfiles(subject: string, signal?: AbortSignal): Promise<ReadingProfile[]> {
  const data: unknown = await authenticatedRequest('/api/v1/reading-profiles', { signal }, subject);
  if (!Array.isArray(data)) throw invalid();
  const profiles = data.map(parseProfile);
  if (profiles.some(profile => profile.archived_at !== null) || new Set(profiles.map(p => p.id)).size !== profiles.length) throw invalid();
  return profiles;
}
export async function getReadingProfile(id: string, subject: string, signal?: AbortSignal): Promise<ReadingProfile> {
  if (!isProfileId(id)) throw invalid();
  const profile = parseProfile(await authenticatedRequest(`/api/v1/reading-profiles/${encodeURIComponent(id)}`, { signal }, subject));
  if (profile.id !== id || profile.archived_at !== null) throw invalid();
  return profile;
}
export async function getArchivedReadingProfiles(subject: string, signal?: AbortSignal): Promise<ReadingProfile[]> {
  const data: unknown = await authenticatedRequest('/api/v1/reading-profiles?status=archived', { signal }, subject);
  if (!Array.isArray(data)) throw invalid();
  const profiles = data.map(parseProfile);
  if (profiles.some(profile => profile.archived_at === null)) throw invalid();
  return profiles;
}

export type ProfileDraft = { display_name: string; profile_type: ReadingProfile['profile_type']; avatar_key: string };
export type ProfileChanges = Partial<Pick<ProfileDraft, 'display_name' | 'avatar_key'>>;

/** Same rules as the backend (AccountName): trimmed, single spaces, 2–80 code points. */
export function normalizeProfileName(value: string): string {
  if (/\p{C}/u.test(value)) throw new Error('O nome não pode conter caracteres de controle.');
  const name = value.trim().replace(/\s+/gu, ' ');
  if ([...name].length < 2) throw new Error('Informe um nome com pelo menos 2 caracteres.');
  if ([...name].length > 80) throw new Error('O nome deve ter até 80 caracteres.');
  return name;
}

const json = (method: string, body?: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const write = async (path: string, init: RequestInit, subject: string, expectedId?: string) => {
  const profile = parseProfile(await authenticatedRequest(path, init, subject));
  if (expectedId && profile.id !== expectedId) throw invalid();
  return profile;
};
const profilePath = (id: string, action = '') => {
  if (!isProfileId(id)) throw invalid();
  return `/api/v1/reading-profiles/${encodeURIComponent(id)}${action}`;
};

export function createReadingProfile(draft: ProfileDraft, subject: string): Promise<ReadingProfile> {
  return write('/api/v1/reading-profiles', json('POST', { ...draft, display_name: normalizeProfileName(draft.display_name) }), subject);
}
export function updateReadingProfile(id: string, changes: ProfileChanges, subject: string): Promise<ReadingProfile> {
  const body = { ...changes, ...(changes.display_name === undefined ? {} : { display_name: normalizeProfileName(changes.display_name) }) };
  return write(profilePath(id), json('PATCH', body), subject, id);
}
export function archiveReadingProfile(id: string, subject: string): Promise<ReadingProfile> {
  return write(profilePath(id, '/archive'), json('POST'), subject, id);
}
export function restoreReadingProfile(id: string, subject: string): Promise<ReadingProfile> {
  return write(profilePath(id, '/restore'), json('POST'), subject, id);
}

export async function getProfileAvatars(subject: string, signal?: AbortSignal): Promise<ProfileAvatar[]> {
  const data: unknown = await authenticatedRequest('/api/v1/reading-profiles/avatars', { signal }, subject);
  if (!Array.isArray(data)) throw invalid();
  return data.map((value: unknown) => {
    if (!record(value) || !isKey(value.key) || typeof value.label !== 'string' || !value.label.trim()) throw invalid();
    return { key: value.key, label: value.label };
  });
}
