// Lazy Supabase client singleton shared by the realtime transport and the leaderboard persistence.
// supabase-js is imported dynamically so neither the phone bundle nor offline play pays for it unless needed.
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config';
import { USE_SUPABASE } from './flags';

let _client: Promise<SupabaseClient | null> | null = null;

/** Returns the shared client, or null when Supabase is not configured / forced off (?transport=local). */
export function getSupabase(): Promise<SupabaseClient | null> {
  if (!USE_SUPABASE) return Promise.resolve(null);
  if (!_client) {
    _client = import('@supabase/supabase-js')
      .then(({ createClient }) =>
        createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          realtime: {
            // Phones sleep, school Wi-Fi drops: retry quickly at first, then back off (max 8 s).
            reconnectAfterMs: (tries: number) => [500, 1000, 2000, 4000][tries - 1] ?? 8000,
            heartbeatIntervalMs: 15000,
          },
        }),
      )
      .catch((err) => {
        console.warn('[mp] supabase-js failed to load', err);
        return null;
      });
  }
  return _client;
}
