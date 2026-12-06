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
export async function getProfileAvatars(subject: string, signal?: AbortSignal): Promise<ProfileAvatar[]> {
  const data: unknown = await authenticatedRequest('/api/v1/reading-profiles/avatars', { signal }, subject);
  if (!Array.isArray(data)) throw invalid();
  return data.map((value: unknown) => {
    if (!record(value) || !isKey(value.key) || typeof value.label !== 'string' || !value.label.trim()) throw invalid();
    return { key: value.key, label: value.label };
  });
}
