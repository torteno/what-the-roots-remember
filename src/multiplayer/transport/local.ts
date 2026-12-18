// LocalTransport — BroadcastChannel between tabs/windows/iframes of ONE browser profile.
// Mirrors the Supabase topology (downlink, host-only uplink, presence) so the host/player code paths are identical.
// Messages are JSON round-tripped to behave like the network (catches non-serialisable payloads early).
// Optional `?netloss=0.1` drops 10% of non-important messages to exercise the recovery logic.
import { downTopic, upTopic, type AnyMsg, type DownMsg, type UpMsg } from '../protocol';
import { Listeners, type PresenceMeta, type Role, type Transport, type TransportStatus } from './types';

const LOSS = Math.min(0.9, Math.max(0, Number(new URLSearchParams(location.search).get('netloss')) || 0));
const PING_MS = 2000;
const STALE_MS = 6500;

interface PresencePing {
  t: 'ping' | 'gone';
  id: string;
  meta?: PresenceMeta;
}

export class LocalTransport implements Transport {
  readonly kind = 'local' as const;
  status: TransportStatus = 'connecting';
  private down: BroadcastChannel | null = null;
  private up: BroadcastChannel | null = null;
  private pres: BroadcastChannel | null = null;
  private msgL = new Listeners<AnyMsg>();
  private presL = new Listeners<Map<string, PresenceMeta>>();
  private statusL = new Listeners<TransportStatus>();
  private meta: PresenceMeta | null = null;
  private seen = new Map<string, { meta: PresenceMeta; at: number }>();
  private timer = 0;
  private closed = false;

  constructor(readonly code: string, readonly role: Role) {}

  async connect() {
    this.open();
  }

  private open() {
    this.closeChannels();
    this.down = new BroadcastChannel(downTopic(this.code));
    this.up = new BroadcastChannel(upTopic(this.code));
    this.pres = new BroadcastChannel(downTopic(this.code) + '-presence');
    if (this.role === 'player') {
      this.down.onmessage = (e) => this.deliver(e.data);
    } else {
      this.up.onmessage = (e) => this.deliver(e.data);
      this.pres.onmessage = (e) => this.onPing(e.data as PresencePing);
    }
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.tick(), PING_MS / 2);
    this.setStatus('online');
    if (this.meta) this.ping();
  }

  private deliver(raw: unknown) {
    if (typeof raw !== 'string') return;
    try {
      this.msgL.emit(JSON.parse(raw));
    } catch (e) {
      console.warn('[mp-local] bad message', e);
    }
  }

  private setStatus(s: TransportStatus) {
    if (this.status === s) return;
    this.status = s;
    this.statusL.emit(s);
  }

  private tick() {
    if (this.role === 'player') {
      if (this.meta) this.ping();
      return;
    }
    const now = Date.now();
    let changed = false;
    for (const [id, v] of this.seen) {
      if (now - v.at > STALE_MS) {
        this.seen.delete(id);
        changed = true;
      }
    }
    if (changed) this.emitPresence();
  }

  private ping() {
    if (!this.pres || !this.meta) return;
    const p: PresencePing = { t: 'ping', id: this.meta.id, meta: this.meta };
    this.pres.postMessage(p);
  }

  private onPing(p: PresencePing) {
    if (!p || typeof p.id !== 'string') return;
    if (p.t === 'gone') {
      if (this.seen.delete(p.id)) this.emitPresence();
      return;
    }
    const had = this.seen.has(p.id);
    this.seen.set(p.id, { meta: p.meta ?? { id: p.id }, at: Date.now() });
    if (!had) this.emitPresence();
  }

  private emitPresence() {
    const m = new Map<string, PresenceMeta>();
    for (const [id, v] of this.seen) m.set(id, v.meta);
    this.presL.emit(m);
  }

  broadcast(msg: DownMsg) {
    if (this.closed || !this.down) return;
    if (LOSS && msg.t === 'snap' && Math.random() < LOSS) return;
    this.down.postMessage(JSON.stringify(msg));
  }

  send(msg: UpMsg, important = false) {
    if (this.closed || !this.up) return;
    if (LOSS && !important && Math.random() < LOSS) return;
    this.up.postMessage(JSON.stringify(msg));
  }

  onMessage(fn: (msg: AnyMsg) => void) {
    return this.msgL.on(fn);
  }
  setPresence(meta: PresenceMeta) {
    this.meta = meta;
    this.ping();
  }
  onPresence(fn: (online: Map<string, PresenceMeta>) => void) {
    return this.presL.on(fn);
  }
  onStatus(fn: (s: TransportStatus) => void) {
    return this.statusL.on(fn);
  }
  reconnect() {
    if (!this.closed) this.open();
  }

  private closeChannels() {
    this.down?.close();
    this.up?.close();
    this.pres?.close();
    this.down = this.up = this.pres = null;
  }

  close() {
    if (this.closed) return;
    if (this.meta && this.pres) this.pres.postMessage({ t: 'gone', id: this.meta.id } satisfies PresencePing);
    this.closed = true;
    clearInterval(this.timer);
    this.closeChannels();
    this.setStatus('offline');
    this.msgL.clear();
    this.presL.clear();
    this.statusL.clear();
  }
}

/**
 * Loopback pair for Solo Grove: a host and a player transport wired together inside one page.
 * Delivery is async (macrotask) and JSON round-tripped, exactly like a real network minus latency.
 */
export function createLoopbackPair(code: string): { host: Transport; player: Transport } {
  const hostMsg = new Listeners<AnyMsg>();
  const playerMsg = new Listeners<AnyMsg>();
  const presL = new Listeners<Map<string, PresenceMeta>>();
  const online = new Map<string, PresenceMeta>();
  let closed = false;
  const post = (to: Listeners<AnyMsg>, msg: AnyMsg) => {
    if (closed) return;
    const raw = JSON.stringify(msg);
    setTimeout(() => !closed && to.emit(JSON.parse(raw)), 0);
  };
  const base = (role: Role): Transport => ({
    kind: 'loopback',
    role,
    code,
    status: 'online',
    async connect() {},
    broadcast: (m) => role === 'host' && post(playerMsg, m),
    send: (m) => role === 'player' && post(hostMsg, m),
    onMessage: (fn) => (role === 'host' ? hostMsg.on(fn) : playerMsg.on(fn)),
    setPresence(meta) {
      online.set(meta.id, meta);
      setTimeout(() => presL.emit(new Map(online)), 0);
    },
    onPresence: (fn) => presL.on(fn),
    onStatus: () => () => {},
    reconnect() {},
    close() {
      closed = true;
    },
  });
  return { host: base('host'), player: base('player') };
}
