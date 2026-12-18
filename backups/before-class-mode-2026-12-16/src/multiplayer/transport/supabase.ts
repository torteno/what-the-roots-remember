// SupabaseTransport — Supabase Realtime (supabase-js v2): Broadcast + Presence. No database tables needed.
//
//   downlink  `wtr-grove-<CODE>`     host sends, players subscribe. Players `track()` their presence here with
//                                    presence.enabled=false, so ONLY the host receives presence diffs (no n² fan-out).
//   uplink    `wtr-grove-<CODE>-up`  only the host subscribes; players POST to it with `channel.httpSend()` (REST
//                                    broadcast — no join needed), so each report is delivered once, to the host.
//
// Reconnects: realtime-js re-joins channels after socket drops (backoff configured in supa.ts). The subscribe
// callback fires SUBSCRIBED again after every re-join → we re-track presence and flush queued messages.
// A CLOSED channel that we didn't close ourselves is rebuilt from scratch after a short delay.
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { DOWN_EVENT, downTopic, UP_EVENT, upTopic, type AnyMsg, type DownMsg, type UpMsg } from '../protocol';
import { getSupabase } from '../supa';
import { Listeners, type PresenceMeta, type Role, type Transport, type TransportStatus } from './types';

interface Pending {
  msg: UpMsg;
  tries: number;
}

export class SupabaseTransport implements Transport {
  readonly kind = 'supabase' as const;
  status: TransportStatus = 'connecting';
  private client: SupabaseClient | null = null;
  private down: RealtimeChannel | null = null;
  private up: RealtimeChannel | null = null;
  private downJoined = false;
  private upJoined = false;
  private msgL = new Listeners<AnyMsg>();
  private presL = new Listeners<Map<string, PresenceMeta>>();
  private statusL = new Listeners<TransportStatus>();
  private meta: PresenceMeta | null = null;
  private closed = false;
  private generation = 0;
  private reopenTimer = 0;
  /** host: important downlink messages waiting for the channel to (re)join */
  private downQueue: DownMsg[] = [];
  private lastSnap: DownMsg | null = null;
  /** player: important uplink messages being retried */
  private upQueue: Pending[] = [];
  private upFlushTimer = 0;
  private restMode: 'http' | 'batch' = 'http';
  private onVisible = () => {
    if (document.visibilityState === 'visible' && this.status !== 'online') this.reconnect();
  };

  constructor(readonly code: string, readonly role: Role, private presenceKey: string) {}

  async connect(timeoutMs = 12000) {
    this.client = await getSupabase();
    if (!this.client) {
      this.setStatus('offline');
      throw new Error('Supabase is not configured');
    }
    document.addEventListener('visibilitychange', this.onVisible);
    void this.open();
    await new Promise<void>((resolve) => {
      if (this.status === 'online') return resolve();
      const off = this.onStatus((s) => {
        if (s === 'online') {
          off();
          clearTimeout(to);
          resolve();
        }
      });
      const to = setTimeout(() => {
        off();
        resolve();
      }, timeoutMs);
    });
  }

  private async open() {
    const client = this.client!;
    const gen = ++this.generation;
    this.downJoined = this.upJoined = false;
    if (this.status !== 'connecting') this.setStatus('reconnecting');
    // client.channel(topic) re-uses a channel with the same topic until it has fully closed, so wait for the old
    // ones to leave before building fresh ones.
    await this.teardownChannels();
    if (gen !== this.generation || this.closed) return;

    const isHost = this.role === 'host';
    const down = client.channel(downTopic(this.code), {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: this.presenceKey, enabled: isHost },
      },
    });
    if (!isHost) {
      down.on('broadcast', { event: DOWN_EVENT }, (m) => gen === this.generation && this.msgL.emit(m.payload as AnyMsg));
    } else {
      down.on('presence', { event: 'sync' }, () => gen === this.generation && this.emitPresence());
    }
    down.subscribe((status, err) => {
      if (gen !== this.generation) return;
      if (status === 'SUBSCRIBED') {
        this.downJoined = true;
        if (this.meta) down.track(this.meta).catch(() => {});
        this.flushDown();
        this.refreshStatus();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        // realtime-js schedules the re-join itself; just reflect it in the UI
        console.warn('[mp-supabase] downlink', status, err?.message ?? '');
        this.downJoined = false;
        this.refreshStatus();
      } else if (status === 'CLOSED') {
        this.downJoined = false;
        this.refreshStatus();
        this.scheduleReopen();
      }
    });
    this.down = down;

    const up = client.channel(upTopic(this.code), { config: { broadcast: { self: false, ack: false } } });
    if (isHost) {
      up.on('broadcast', { event: UP_EVENT }, (m) => gen === this.generation && this.msgL.emit(m.payload as AnyMsg));
      up.subscribe((status, err) => {
        if (gen !== this.generation) return;
        if (status === 'SUBSCRIBED') this.upJoined = true;
        else {
          if (status !== 'CLOSED') console.warn('[mp-supabase] uplink', status, err?.message ?? '');
          this.upJoined = false;
          if (status === 'CLOSED') this.scheduleReopen();
        }
        this.refreshStatus();
      });
    }
    // players never subscribe to the uplink: they httpSend into it
    this.up = up;
  }

  private refreshStatus() {
    const ok = this.role === 'host' ? this.downJoined && this.upJoined : this.downJoined;
    this.setStatus(ok ? 'online' : this.status === 'connecting' ? 'connecting' : 'reconnecting');
  }

  private scheduleReopen() {
    if (this.closed) return;
    clearTimeout(this.reopenTimer);
    this.reopenTimer = window.setTimeout(() => !this.closed && void this.open(), 2000);
  }

  private emitPresence() {
    if (!this.down) return;
    const state = this.down.presenceState<PresenceMeta>();
    const m = new Map<string, PresenceMeta>();
    for (const [key, list] of Object.entries(state)) {
      if (key === 'host' || !list?.length) continue;
      const p = list[list.length - 1];
      m.set(key, { id: p.id ?? key, name: p.name });
    }
    this.presL.emit(m);
  }

  private setStatus(s: TransportStatus) {
    if (this.status === s) return;
    this.status = s;
    this.statusL.emit(s);
  }

  // ---------------------------------------------------------------- downlink (host)
  broadcast(msg: DownMsg) {
    if (this.closed || this.role !== 'host') return;
    if (!this.down || !this.downJoined) {
      if (msg.t === 'snap') this.lastSnap = msg;
      else if (this.downQueue.length < 30) this.downQueue.push(msg);
      return;
    }
    this.down.send({ type: 'broadcast', event: DOWN_EVENT, payload: msg }).catch(() => {});
  }

  private flushDown() {
    if (this.role !== 'host' || !this.down) return;
    const q = this.downQueue.splice(0);
    for (const m of q) this.down.send({ type: 'broadcast', event: DOWN_EVENT, payload: m }).catch(() => {});
    if (this.lastSnap) {
      this.down.send({ type: 'broadcast', event: DOWN_EVENT, payload: this.lastSnap }).catch(() => {});
      this.lastSnap = null;
    }
  }

  // ---------------------------------------------------------------- uplink (players)
  send(msg: UpMsg, important = false) {
    if (this.closed || this.role !== 'player' || !this.up) return;
    if (important) {
      this.upQueue.push({ msg, tries: 0 });
      this.flushUp();
    } else {
      this.post(msg).catch(() => {});
    }
  }

  private async post(msg: UpMsg): Promise<void> {
    const up = this.up!;
    if (this.restMode === 'http') {
      try {
        const r = await up.httpSend(UP_EVENT, msg, { timeout: 8000 });
        if (r.success) return;
        throw new Error(r.error);
      } catch (e: any) {
        // Older self-hosted Realtime servers lack the httpSend endpoint (404): use the batch REST endpoint.
        if (String(e?.message ?? e).includes('404')) this.restMode = 'batch';
        else throw e;
      }
    }
    // batch REST fallback: send() on an un-joined channel posts to /api/broadcast
    const res = await up.send({ type: 'broadcast', event: UP_EVENT, payload: msg });
    if (res !== 'ok') throw new Error(String(res));
  }

  private flushing = false;
  private async flushUp() {
    if (this.flushing) return;
    this.flushing = true;
    try {
      while (this.upQueue.length && !this.closed) {
        const p = this.upQueue[0];
        try {
          await this.post(p.msg);
          this.upQueue.shift();
        } catch {
          p.tries++;
          if (p.tries >= 5) {
            this.upQueue.shift();
            continue;
          }
          clearTimeout(this.upFlushTimer);
          this.upFlushTimer = window.setTimeout(() => this.flushUp(), 600 * 2 ** p.tries);
          return;
        }
      }
    } finally {
      this.flushing = false;
    }
  }

  // ---------------------------------------------------------------- misc
  onMessage(fn: (msg: AnyMsg) => void) {
    return this.msgL.on(fn);
  }
  setPresence(meta: PresenceMeta) {
    this.meta = meta;
    if (this.down && this.downJoined) this.down.track(meta).catch(() => {});
  }
  onPresence(fn: (online: Map<string, PresenceMeta>) => void) {
    return this.presL.on(fn);
  }
  onStatus(fn: (s: TransportStatus) => void) {
    return this.statusL.on(fn);
  }
  reconnect() {
    if (this.closed || !this.client) return;
    void this.open();
  }

  private async teardownChannels() {
    const c = this.client;
    if (!c) return;
    const old = [this.down, this.up].filter((x): x is RealtimeChannel => !!x);
    this.down = this.up = null;
    await Promise.all(
      old.map((ch) => Promise.race([c.removeChannel(ch).catch(() => 'error'), new Promise((r) => setTimeout(r, 1500))])),
    );
    // belt and braces: make sure a stuck channel can't be handed back to us by client.channel()
    const rt = c.realtime as unknown as { channels: RealtimeChannel[] };
    if (Array.isArray(rt.channels)) rt.channels = rt.channels.filter((ch) => !old.includes(ch));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.generation++;
    clearTimeout(this.reopenTimer);
    clearTimeout(this.upFlushTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
    try {
      if (this.down && this.meta) this.down.untrack().catch(() => {});
    } catch {}
    void this.teardownChannels();
    this.setStatus('offline');
    this.msgL.clear();
    this.presL.clear();
    this.statusL.clear();
  }
}
