import type { ReaderSettings } from '../reader/logic/readerCore';

export type ReadingPreferences = {
  version: 1;
  font_size: number;
  line_height: number;
  theme: ReaderSettings['theme'];
  alignment: ReaderSettings['alignment'];
  contrast: ReaderSettings['contrast'];
  reduce_motion: boolean;
};
export type ReadingProfile = {
  id: string;
  display_name: string;
  profile_type: 'adult' | 'child';
  avatar_key: string;
  preferences: ReadingPreferences;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};
export type ProfileAvatar = { key: string; label: string };
export const DEFAULT_PROFILE_AVATAR = 'book';

/** Pure adapters for Block 2.6. They do not read or write device preferences. */
export const preferencesFromReader = (settings: ReaderSettings): ReadingPreferences => ({
  version: 1, font_size: settings.fontSize, line_height: settings.lineHeight,
  theme: settings.theme, alignment: settings.alignment, contrast: settings.contrast, reduce_motion: settings.reduceMotion,
});
export const readerSettingsFromPreferences = (preferences: ReadingPreferences): ReaderSettings => ({
  fontSize: preferences.font_size, lineHeight: preferences.line_height, theme: preferences.theme,
  alignment: preferences.alignment, contrast: preferences.contrast, reduceMotion: preferences.reduce_motion,
});
