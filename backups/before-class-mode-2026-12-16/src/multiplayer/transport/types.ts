// Transport abstraction for Class Mode. Three implementations share it:
//   SupabaseTransport  — production (Supabase Realtime broadcast + presence)
//   LocalTransport     — BroadcastChannel between tabs of one browser (demo / dev / e2e)
//   LoopbackTransport  — host and player inside one page (Solo Grove)
import type { AnyMsg, DownMsg, UpMsg } from '../protocol';

export type TransportStatus = 'connecting' | 'online' | 'reconnecting' | 'offline';
export type Role = 'host' | 'player';

export interface PresenceMeta {
  id: string;
  name?: string;
}

export interface Transport {
  readonly kind: 'supabase' | 'local' | 'loopback';
  readonly role: Role;
  readonly code: string;
  readonly status: TransportStatus;
  /** open the channels; resolves once online (or after `timeoutMs`, whatever the status) */
  connect(timeoutMs?: number): Promise<void>;
  /** host → every player (downlink) */
  broadcast(msg: DownMsg): void;
  /** player → host (uplink). `important` messages are retried if delivery fails. */
  send(msg: UpMsg, important?: boolean): void;
  /** host receives UpMsg, players receive DownMsg */
  onMessage(fn: (msg: AnyMsg) => void): () => void;
  /** player: announce yourself in the room roster (re-sent automatically after reconnects) */
  setPresence(meta: PresenceMeta): void;
  /** host: live set of present player ids */
  onPresence(fn: (online: Map<string, PresenceMeta>) => void): () => void;
  onStatus(fn: (s: TransportStatus) => void): () => void;
  /** force a reconnect (phone woke up, network changed) */
  reconnect(): void;
  close(): void;
}

/** tiny listener set helper */
export class Listeners<T> {
  private set = new Set<(v: T) => void>();
  on(fn: (v: T) => void) {
    this.set.add(fn);
    return () => {
      this.set.delete(fn);
    };
  }
  emit(v: T) {
    for (const fn of [...this.set]) {
      try {
        fn(v);
      } catch (e) {
        console.error('[mp] listener error', e);
      }
    }
  }
  clear() {
    this.set.clear();
  }
}
