import { createContext, useContext } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { FamilyAccount } from './account';

export type AuthState = {
  status: 'loading' | 'authenticated' | 'unauthenticated' | 'error';
  session: Session | null;
  account: FamilyAccount | null;
  accountStatus: 'idle' | 'loading' | 'ready' | 'not-provisioned' | 'error';
  error: string | null;
  retry: () => Promise<void>;
  bootstrap: (displayName: string) => Promise<void>;
  updateDisplayName: (displayName: string) => Promise<void>;
  signOut: () => Promise<void>;
};
export const AuthContext = createContext<AuthState | null>(null);
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('AuthProvider ausente');
  return value;
}
