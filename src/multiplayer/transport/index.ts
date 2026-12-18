// Transport factory: Supabase Realtime in production, BroadcastChannel when forced local or unconfigured.
import { USE_SUPABASE } from '../flags';
import { LocalTransport } from './local';
import type { Role, Transport } from './types';
export type { Transport, TransportStatus, PresenceMeta, Role } from './types';
export { createLoopbackPair } from './local';

export const TRANSPORT_KIND: 'supabase' | 'local' = USE_SUPABASE ? 'supabase' : 'local';

export async function createTransport(code: string, role: Role, presenceKey: string): Promise<Transport> {
  if (USE_SUPABASE) {
    const { SupabaseTransport } = await import('./supabase');
    return new SupabaseTransport(code, role, presenceKey);
  }
  return new LocalTransport(code, role);
}
