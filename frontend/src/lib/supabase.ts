import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

function createAuthClient(): SupabaseClient | null {
  if (!url || !key) return null;
  try { return createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } }); }
  catch { return null; }
}

/** Singleton shared with admin; no second auth session is created. */
export const supabase = createAuthClient();
