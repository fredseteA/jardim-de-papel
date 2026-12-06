import { createContext, useContext } from 'react';
import type { ReadingProfile } from './types';

export type ReadingProfileState = {
  status: 'disabled' | 'idle' | 'unauthenticated' | 'loading' | 'ready' | 'error';
  profiles: readonly ReadingProfile[];
  activeProfile: ReadingProfile | null;
  error: string | null;
  refresh: () => Promise<void>;
  selectProfile: (id: string | null) => Promise<void>;
};
export const ReadingProfileContext = createContext<ReadingProfileState | null>(null);
export function useReadingProfile() {
  const context = useContext(ReadingProfileContext);
  if (!context) throw new Error('ReadingProfileProvider ausente');
  return context;
}
