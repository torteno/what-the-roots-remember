// PlayerClient — the phone/laptop side of the protocol (no DOM, no three.js).
// Joins (or re-joins with the same id after a refresh), mirrors the host snapshot, sends periodic stat reports and
// immediate infuse / vote / leap / worth messages. Pending choices are repeated inside reports until the host
// acknowledges them through a snapshot, so a dropped message never loses a vote.
import type { House, VillageRequest } from '../minigames/types';
import {
  reportInterval,
  type AnnounceMsg,
  type DownMsg,
  type Phase,
  type RosterRow,
  type Snapshot,
  type StatsReport,
  type UpMsg,
  type VoteChoice,
  type VoteId,
  type WorthChoice,
} from './protocol';
import { FORCE_LOCAL } from './flags';
import { randomId } from './names';
import { Listeners, type Transport, type TransportStatus } from './transport/types';

export type ClientStatus = 'connecting' | 'searching' | 'joined' | 'lost' | 'kicked' | 'closed';

export type ClientEvent =
  | { k: 'snap'; s: Snapshot; prev: Snapshot | null }
  | { k: 'phase'; phase: Phase; prev: Phase | null; day: number }
  | { k: 'announce'; a: AnnounceMsg }
  | { k: 'collapse'; windowMs: number }
  | { k: 'status'; status: ClientStatus }
  | { k: 'net'; status: TransportStatus };

const ID_KEY = 'wtr_grove_pid';
const PID_OVERRIDE = (new URLSearchParams(location.search).get('pid') || '').replace(/[^\w-]/g, '').slice(0, 20);
const roomKey = (code: string) => `wtr_grove_room_${code}${PID_OVERRIDE ? '_' + PID_OVERRIDE : ''}`;
/** local (BroadcastChannel) groves run several players in tabs of ONE browser → per-tab identity */
const store = (): Storage => (FORCE_LOCAL ? sessionStorage : localStorage);

export function playerId(): string {
  if (PID_OVERRIDE) return PID_OVERRIDE;
  try {
    let id = store().getItem(ID_KEY);
    if (!id) {
      id = randomId(10);
      store().setItem(ID_KEY, id);
    }
    return id;
  } catch {
    return randomId(10);
  }
}
/** remembered name for a room the device already joined (refresh → auto re-join) */
export function rememberedRoom(code: string): { name: string; at: number } | null {
  try {
    const r = JSON.parse(store().getItem(roomKey(code)) || 'null');
    if (r && typeof r.name === 'string' && Date.now() - r.at < 4 * 3600_000) return r;
  } catch {}
  return null;
}
function rememberRoom(code: string, name: string) {
  try {
    store().setItem(roomKey(code), JSON.stringify({ name, at: Date.now() }));
    localStorage.setItem('wtr_grove_name', name);
  } catch {}
}
export function forgetRoom(code: string) {
  try {
    store().removeItem(roomKey(code));
  } catch {}
}
export function lastName(): string {
  try {
    return localStorage.getItem('wtr_grove_name') || '';
  } catch {
    return '';
  }
}

export class PlayerClient {
  readonly events = new Listeners<ClientEvent>();
  readonly sid = randomId(8);
  status: ClientStatus = 'connecting';
  snap: Snapshot | null = null;
  private offsetSamples: number[] = [];
  private offset = 0;
  private stats: StatsReport = { s: 0, i: 0, h: [0, 0, 0], d: 0, p: 0, hf: 0 };
  private pendingVote: [VoteId, VoteChoice] | null = null;
  private pendingLeap: 0 | 1 | null = null;
  private pendingWorth: WorthChoice | null = null;
  readonly myVotes: Partial<Record<VoteId, VoteChoice>> = {};
  myWorth: WorthChoice | null = null;
  myLeap: boolean | null = null;
  private repTimer = 0;
  private watchdog = 0;
  private lastSnapAt = 0;
  private lastJoinAt = 0;
  private offs: (() => void)[] = [];
  private closed = false;

  constructor(
    private transport: Transport,
    readonly code: string,
    readonly id: string,
    public name: string,
  ) {}

  async start() {
    this.offs.push(this.transport.onMessage((m) => this.onMessage(m as DownMsg)));
    this.offs.push(this.transport.onStatus((st) => this.onNet(st)));
    await this.transport.connect();
    this.transport.setPresence({ id: this.id, name: this.name });
    this.sendJoin();
    this.setStatus('searching');
    this.scheduleReport();
    this.watchdog = window.setInterval(() => this.checkHost(), 1000);
    document.addEventListener('visibilitychange', this.onVisible);
    window.addEventListener('pagehide', this.onHide);
  }

  private onVisible = () => {
    if (document.visibilityState !== 'visible' || this.closed) return;
    // phone woke up: the socket may be stale — refresh everything we know
    this.transport.reconnect();
    this.sendJoin();
    this.sendReport();
  };
  private onHide = () => {
    // best effort; presence timeout covers the rest
    if (!this.closed) this.transport.send({ t: 'leave', id: this.id });
  };

  // ------------------------------------------------------------------------------------------------ incoming
  private onMessage(m: DownMsg) {
    if (!m || typeof m !== 'object' || this.closed) return;
    switch (m.t) {
      case 'snap':
        if (m.s?.code === this.code) this.onSnap(m.s);
        break;
      case 'ann':
        if (!m.to || m.to === this.id) this.events.emit({ k: 'announce', a: m });
        break;
      case 'kick':
        if (m.id === this.id) this.kicked();
        break;
      case 'collapse':
        this.sampleClock(m.now);
        this.events.emit({ k: 'collapse', windowMs: m.windowMs });
        break;
      case 'bye':
        this.setStatus('lost');
        break;
    }
  }

  private onSnap(s: Snapshot) {
    if (this.snap && s.seq <= this.snap.seq && s.now <= this.snap.now) return; // stale / duplicate
    this.sampleClock(s.now);
    this.lastSnapAt = Date.now();
    if (s.kicked?.includes(this.id)) return this.kicked();
    const prev = this.snap;
    this.snap = s;
    const me = this.me;
    if (!me) {
      // the host doesn't know us (yet): (re)send join, at most every 2 s
      if (Date.now() - this.lastJoinAt > 2000) this.sendJoin();
      if (this.status !== 'searching') this.setStatus('searching');
    } else {
      if (this.status !== 'joined') {
        rememberRoom(this.code, me[1]);
        this.name = me[1];
        this.setStatus('joined');
      }
    }
    // acknowledge pending choices
    if (this.pendingVote && (!s.vote || !s.vote.open || s.vote.id !== this.pendingVote[0])) this.pendingVote = null;
    if (this.pendingWorth && s.final && !s.final.worthOpen) this.pendingWorth = null;
    if (this.pendingLeap !== null && me && /[LF]/.test(me[5])) this.pendingLeap = null;
    this.events.emit({ k: 'snap', s, prev });
    if (!prev || prev.phase !== s.phase || prev.day !== s.day) {
      this.events.emit({ k: 'phase', phase: s.phase, prev: prev?.phase ?? null, day: s.day });
      // report straight away on phase changes so the host's tallies/finals are fresh
      if (prev) this.sendReport();
    }
  }

  private sampleClock(hostNow: number) {
    // sample = hostClock - localClock - latency; the largest recent sample has the least latency
    this.offsetSamples.push(hostNow - Date.now());
    if (this.offsetSamples.length > 8) this.offsetSamples.shift();
    this.offset = Math.max(...this.offsetSamples);
  }

  private checkHost() {
    if (this.closed || this.status === 'kicked') return;
    const quiet = Date.now() - this.lastSnapAt;
    if (this.lastSnapAt && quiet > 7000 && this.status === 'joined') this.setStatus('lost');
    else if (this.status === 'lost' && quiet < 3000) this.setStatus(this.me ? 'joined' : 'searching');
    if (this.status === 'searching' && Date.now() - this.lastJoinAt > 3000) this.sendJoin();
  }

  private onNet(st: TransportStatus) {
    this.events.emit({ k: 'net', status: st });
    if (st === 'online' && !this.closed) {
      this.transport.setPresence({ id: this.id, name: this.name });
      this.sendJoin();
    }
  }

  private kicked() {
    if (this.status === 'kicked') return;
    this.setStatus('kicked');
    this.stop();
  }

  private setStatus(s: ClientStatus) {
    if (this.status === s) return;
    this.status = s;
    this.events.emit({ k: 'status', status: s });
  }

  // ------------------------------------------------------------------------------------------------ queries
  get me(): RosterRow | null {
    return this.snap?.roster.find((r) => r[0] === this.id) ?? null;
  }
  get house(): House | null {
    return this.me?.[2] ?? null;
  }
  get rank(): number {
    const i = this.snap?.roster.findIndex((r) => r[0] === this.id) ?? -1;
    return i + 1;
  }
  /** convert a host-clock timestamp to the local clock */
  toLocal(hostMs: number) {
    return hostMs ? hostMs - this.offset : 0;
  }
  /** ms left in the current phase */
  timeLeft() {
    const s = this.snap;
    if (!s || !s.endsAt) return 0;
    return Math.max(0, this.toLocal(s.endsAt) - Date.now());
  }
  myRequests(): VillageRequest[] {
    const s = this.snap;
    const h = this.house;
    if (!s || !h) return [];
    return s.req.filter((r) => r.house === h || r.house === 'any').map((r) => ({ ...r, expiresAt: this.toLocal(r.expiresAt) }));
  }

  // ------------------------------------------------------------------------------------------------ outgoing
  private sendJoin() {
    this.lastJoinAt = Date.now();
    this.transport.send({ t: 'join', id: this.id, sid: this.sid, name: this.name, v: 1 }, true);
  }

  updateStats(st: StatsReport) {
    this.stats = st;
  }

  private scheduleReport() {
    clearTimeout(this.repTimer);
    const n = this.snap?.roster.length ?? 10;
    this.repTimer = window.setTimeout(() => {
      this.sendReport();
      this.scheduleReport();
    }, reportInterval(n) * (0.85 + Math.random() * 0.3));
  }

  sendReport() {
    if (this.closed || !this.snap) return;
    const m: UpMsg = { t: 'rep', id: this.id, sid: this.sid, ...this.stats };
    if (this.pendingVote) m.vote = this.pendingVote;
    if (this.pendingLeap !== null) m.leap = this.pendingLeap;
    if (this.pendingWorth) m.worth = this.pendingWorth;
    this.transport.send(m);
  }

  infuse(total: number, legal: boolean) {
    this.stats = { ...this.stats, i: Math.max(this.stats.i, total) };
    this.transport.send({ t: 'inf', id: this.id, sid: this.sid, total, legal }, true);
  }

  vote(vid: VoteId, c: VoteChoice) {
    if (this.myVotes[vid]) return;
    this.myVotes[vid] = c;
    this.pendingVote = [vid, c];
    this.transport.send({ t: 'vote', id: this.id, vid, c }, true);
  }

  leap(ok: boolean) {
    if (this.myLeap !== null) return;
    this.myLeap = ok;
    this.pendingLeap = ok ? 1 : 0;
    this.transport.send({ t: 'leap', id: this.id, ok: ok ? 1 : 0 }, true);
  }

  worth(c: WorthChoice) {
    if (this.myWorth) return;
    this.myWorth = c;
    this.pendingWorth = c;
    this.transport.send({ t: 'worth', id: this.id, c }, true);
  }

  stop() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.repTimer);
    clearInterval(this.watchdog);
    document.removeEventListener('visibilitychange', this.onVisible);
    window.removeEventListener('pagehide', this.onHide);
    if (this.status !== 'kicked') this.transport.send({ t: 'leave', id: this.id });
    this.offs.forEach((f) => f());
    setTimeout(() => this.transport.close(), 150);
  }
}
