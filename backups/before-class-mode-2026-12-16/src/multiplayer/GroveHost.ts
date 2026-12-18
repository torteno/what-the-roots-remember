// GroveHost — the authoritative Class Mode game loop. No DOM, no three.js: the projector (HostScreen) and Solo Grove
// both drive one of these and render from `host.state` + the events it emits.
//
// Owns: phase / timers / day, rules (legal, available, growth), tree integrity, council votes, roster & houses,
// village requests, scores (device-reported base + host bonuses / penalties), the collapse, final results and the
// "Was it worth it?" vote. Persists itself to sessionStorage so a refreshed projector resumes the same grove.
import type { House, VillageRequest } from '../minigames/types';
import type { BotPersona, BotView } from './bots';
import { TIME_SCALE } from './flags';
import { forestName, safeName } from './names';
import {
  HOUSES,
  HOUSE_INFO,
  PROTOCOL_VERSION,
  reportInterval,
  snapInterval,
  type DownMsg,
  type FinalSnap,
  type Phase,
  type RosterRow,
  type Snapshot,
  type Tone,
  type UpMsg,
  type VoteChoice,
  type VoteId,
  type VoteSnap,
  type WorthChoice,
} from './protocol';
import {
  DAYS,
  infusionCost,
  INTEGRITY,
  isPlaying,
  makeRequest,
  REQUESTS_PER_HOUSE,
  resolveVote,
  SCORING,
  SHARED_REQUESTS,
  THRESHOLDS,
  timing,
  voteForNight,
  type VoteContext,
} from './rules';
import { Listeners, type PresenceMeta, type Transport } from './transport/types';

export interface Counters {
  s: number;
  i: number;
  h: [number, number, number];
  d: number;
  p: number;
  hf: number;
}
const zero = (): Counters => ({ s: 0, i: 0, h: [0, 0, 0], d: 0, p: 0, hf: 0 });

export interface PlayerRec {
  id: string;
  name: string;
  house: House;
  joinedAt: number;
  lastSeen: number;
  online: boolean;
  sid: string;
  oldSids: string[];
  bank: Counters;
  dev: Counters;
  /** infusions whose integrity cost has been applied */
  infApplied: number;
  smuggled: number;
  bonus: number;
  leap: 'ok' | 'fail' | null;
  votes: Partial<Record<VoteId, VoteChoice>>;
  kicked?: boolean;
  bot?: string;
  botNext?: number;
  botInfusedUntil?: number;
}

export interface VoteState {
  id: VoteId;
  night: number;
  open: boolean;
  skipped?: boolean;
  result?: VoteChoice;
  headline?: string;
  sub?: string;
  tone?: Tone;
  yes?: number;
  no?: number;
}

export interface FeedItem {
  n: number;
  at: number;
  kind: 'infuse' | 'smuggle' | 'join' | 'vote' | 'system' | 'leap' | 'champion' | 'danger';
  who?: string;
  house?: House;
  text: string;
  /** italic coda, e.g. "the roots remember" */
  em?: string;
  tone: Tone;
}

export interface HostState {
  v: 1;
  code: string;
  className: string;
  createdAt: number;
  updatedAt: number;
  phase: Phase;
  day: number;
  endsAt: number;
  pausedLeft: number | null;
  integrity: number;
  avail: boolean;
  legal: boolean;
  woven: boolean;
  growth: number;
  propaganda: boolean;
  resting: boolean;
  lastInfusionAt: number;
  vote: VoteState | null;
  votesDone: { id: VoteId; result: VoteChoice | null; yes: number; no: number }[];
  champion: string | null;
  requests: VillageRequest[];
  reqSeq: number;
  players: Record<string, PlayerRec>;
  feed: FeedItem[];
  feedSeq: number;
  thresholdsHit: number[];
  fell: boolean;
  final: FinalSnap | null;
  worth: Record<string, WorthChoice>;
  worthOpen: boolean;
  saved: boolean;
  totalInfusions: number;
  solo: boolean;
  /** solo: natural score rate measured on day 1 (bots calibrate to it) */
  calib: { t: number; s: number; rate: number };
}

export type HostEvent =
  | { k: 'phase'; phase: Phase; prev: Phase; day: number }
  | { k: 'join'; id: string; rejoin: boolean }
  | { k: 'roster' }
  | { k: 'infuse'; id: string; legal: boolean; count: number; cost: number }
  | { k: 'tally' }
  | { k: 'voteResult'; vote: VoteState }
  | { k: 'champion'; id: string }
  | { k: 'threshold'; level: number }
  | { k: 'collapse' }
  | { k: 'leap'; id: string; ok: boolean }
  | { k: 'feed'; item: FeedItem }
  | { k: 'worth' }
  | { k: 'final' }
  | { k: 'worthClosed' }
  | { k: 'paused'; paused: boolean };

export interface HostOptions {
  transport: Transport;
  code: string;
  className?: string;
  restore?: HostState | null;
  /** sessionStorage key (null = don't persist, e.g. solo) */
  persistKey?: string | null;
  solo?: boolean;
}

export const HOST_PERSIST_KEY = 'wtr_grove_host_v1';

/** load a resumable projector state (refresh / return from the intro cinematic) */
export function loadPersistedHost(key = HOST_PERSIST_KEY): HostState | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const s = JSON.parse(raw) as HostState;
    if (s?.v !== 1 || !s.code) return null;
    if (Date.now() - s.updatedAt > 3 * 3600_000) return null;
    if (s.phase === 'ended' && s.saved) return null;
    return s;
  } catch {
    return null;
  }
}
export function clearPersistedHost(key = HOST_PERSIST_KEY) {
  try {
    sessionStorage.removeItem(key);
  } catch {}
}

const round = (v: number) => Math.round(v);

export class GroveHost {
  state: HostState;
  readonly events = new Listeners<HostEvent>();
  readonly T = timing();
  private transport: Transport;
  private persistKey: string | null;
  private timer = 0;
  private lastTick = Date.now();
  private lastSnapAt = 0;
  private snapTimer = 0;
  private lastPersist = 0;
  private seq = 0;
  private presence = new Map<string, PresenceMeta>();
  private personas = new Map<string, BotPersona>();
  private offs: (() => void)[] = [];
  private disposed = false;

  constructor(opts: HostOptions) {
    this.transport = opts.transport;
    this.persistKey = opts.persistKey === undefined ? HOST_PERSIST_KEY : opts.persistKey;
    this.state = opts.restore ?? {
      v: 1,
      code: opts.code,
      className: opts.className ?? '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      phase: 'lobby',
      day: 0,
      endsAt: 0,
      pausedLeft: null,
      integrity: INTEGRITY.start,
      avail: false,
      legal: false,
      woven: false,
      growth: 1,
      propaganda: false,
      resting: false,
      lastInfusionAt: 0,
      vote: null,
      votesDone: [],
      champion: null,
      requests: [],
      reqSeq: 0,
      players: {},
      feed: [],
      feedSeq: 0,
      thresholdsHit: [],
      fell: false,
      final: null,
      worth: {},
      worthOpen: false,
      saved: false,
      totalInfusions: 0,
      solo: !!opts.solo,
      calib: { t: 0, s: 0, rate: 0 },
    };
    this.offs.push(this.transport.onMessage((m) => this.onMessage(m as UpMsg)));
    this.offs.push(this.transport.onPresence((p) => this.onPresence(p)));
  }

  // ------------------------------------------------------------------------------------------------ lifecycle
  start() {
    this.timer = window.setInterval(() => this.tick(), 200);
    this.lastTick = Date.now();
    this.sendSnap();
  }

  dispose(farewell = false) {
    if (this.disposed) return;
    this.disposed = true;
    if (farewell) this.transport.broadcast({ t: 'bye' });
    clearInterval(this.timer);
    clearTimeout(this.snapTimer);
    this.persist(true);
    this.offs.forEach((f) => f());
    this.events.clear();
  }

  get code() {
    return this.state.code;
  }
  get paused() {
    return this.state.pausedLeft !== null;
  }
  /** ms left in the phase (host clock) */
  timeLeft(now = Date.now()) {
    const s = this.state;
    if (s.pausedLeft !== null) return s.pausedLeft;
    return s.endsAt ? Math.max(0, s.endsAt - now) : 0;
  }

  // ------------------------------------------------------------------------------------------------ queries
  activePlayers(): PlayerRec[] {
    return Object.values(this.state.players).filter((p) => !p.kicked);
  }
  playerCount() {
    return this.activePlayers().length;
  }
  onlineCount() {
    return this.activePlayers().filter((p) => p.online).length;
  }
  base(p: PlayerRec) {
    return round(p.bank.s + p.dev.s);
  }
  penalty(p: PlayerRec) {
    return p.leap === 'fail' ? round((this.base(p) + p.bonus) * SCORING.leapPenalty) : 0;
  }
  /** live displayed total (harmony bonus only appears in the final results) */
  total(p: PlayerRec) {
    const f = this.state.final?.scores[p.id];
    if (f) return f[4];
    return this.base(p) + p.bonus - this.penalty(p);
  }
  tungsten(p: PlayerRec) {
    return p.infApplied;
  }
  given(p: PlayerRec) {
    return p.bank.d + p.dev.d;
  }
  ranked(): PlayerRec[] {
    return this.activePlayers().sort((a, b) => this.total(b) - this.total(a) || a.joinedAt - b.joinedAt);
  }
  houseTotals(): Record<House, number> {
    const t: Record<House, number> = { violet: 0, red: 0, blue: 0 };
    for (const p of this.activePlayers()) t[p.house] += this.total(p);
    return t;
  }
  houseCounts(): Record<House, number> {
    const t: Record<House, number> = { violet: 0, red: 0, blue: 0 };
    for (const p of this.activePlayers()) t[p.house]++;
    return t;
  }
  tally(): { yes: number; no: number; of: number } {
    const v = this.state.vote;
    let yes = 0,
      no = 0,
      of = 0;
    for (const p of this.activePlayers()) {
      if (p.online) of++;
      const c = v ? p.votes[v.id] : undefined;
      if (c === 'yes') yes++;
      else if (c === 'no') no++;
    }
    return { yes, no, of: Math.max(of, yes + no) };
  }
  worthTally(): Record<WorthChoice, number> {
    const t: Record<WorthChoice, number> = { yes: 0, no: 0, unsure: 0 };
    for (const [id, c] of Object.entries(this.state.worth)) if (this.state.players[id] && !this.state.players[id].kicked) t[c]++;
    return t;
  }
  voteContext(): VoteContext {
    const c = this.state.champion ? this.state.players[this.state.champion] : null;
    return { integrity: this.state.integrity, championName: c?.name ?? null };
  }

  // ------------------------------------------------------------------------------------------------ host controls
  start_game(opts: { intro?: boolean } = {}) {
    const s = this.state;
    if (s.phase !== 'lobby') return;
    if (opts.intro) {
      this.setPhase('intro', 0);
      return;
    }
    this.startDay(1);
  }
  /** called when the intro cinematic hands back control */
  resumeFromIntro() {
    if (this.state.phase === 'intro') this.startDay(1);
  }
  setPaused(paused: boolean) {
    const s = this.state;
    if (paused === this.paused || s.phase === 'lobby' || s.phase === 'intro') return;
    if (paused) {
      s.pausedLeft = this.timeLeft();
    } else {
      s.endsAt = Date.now() + (s.pausedLeft ?? 0);
      s.pausedLeft = null;
    }
    this.events.emit({ k: 'paused', paused });
    this.sendSnap();
  }
  skipPhase() {
    const s = this.state;
    if (s.phase === 'lobby') return this.start_game();
    if (s.phase === 'intro') return this.startDay(1);
    if (s.pausedLeft !== null) s.pausedLeft = 0;
    s.endsAt = Date.now();
    this.tick();
  }
  endNow() {
    const s = this.state;
    if (s.phase === 'ended') return this.closeWorth();
    if (s.phase === 'lobby' || s.phase === 'intro') return;
    this.finish(s.integrity > 0 && !s.fell);
  }
  kick(id: string) {
    const p = this.state.players[id];
    if (!p) return;
    p.kicked = true;
    p.online = false;
    this.transport.broadcast({ t: 'kick', id });
    this.events.emit({ k: 'roster' });
    this.sendSnap();
  }
  /** presenter renames a villager (an unsuitable or duplicate name); blank = a random forest name. Phones adopt it from the roster. */
  rename(id: string, raw: string): string | null {
    const p = this.state.players[id];
    if (!p || p.kicked) return null;
    const want = raw.trim() ? safeName(raw) : forestName();
    const name = this.uniqueName(want, id);
    if (name === p.name) return name;
    p.name = name;
    this.events.emit({ k: 'roster' });
    this.sendSnap();
    this.persist(true);
    return name;
  }
  setClassName(name: string) {
    this.state.className = name.slice(0, 40);
    this.persist(true);
  }
  closeWorth() {
    const s = this.state;
    if (s.phase !== 'ended' || !s.worthOpen) return;
    s.worthOpen = false;
    s.endsAt = 0;
    this.computeFinal();
    this.events.emit({ k: 'worthClosed' });
    this.sendSnap();
  }
  markSaved() {
    this.state.saved = true;
    this.persist(true);
  }

  // ------------------------------------------------------------------------------------------------ phases
  private setPhase(phase: Phase, durMs: number) {
    const s = this.state;
    const prev = s.phase;
    s.phase = phase;
    s.endsAt = durMs > 0 ? Date.now() + durMs : 0;
    if (s.pausedLeft !== null) s.pausedLeft = durMs;
    this.events.emit({ k: 'phase', phase, prev, day: s.day });
    this.persist(true);
    this.sendSnap();
  }

  private startDay(d: number) {
    const s = this.state;
    s.day = d;
    s.requests = [];
    if (d === 1) {
      s.avail = false;
      s.legal = false;
    }
    if (d === DAYS && s.resting) s.avail = false;
    this.refillRequests(Date.now());
    this.setPhase('day', this.T.dayMs);
    this.addFeed({ kind: 'system', text: `Day ${d} begins`, em: d === 1 ? 'the caves are sealed' : undefined, tone: 'info' });
  }

  private startCouncil() {
    const s = this.state;
    const night = s.day;
    const def = voteForNight(night);
    if (!def) return this.finish(true);
    if (def.id === 'champion') {
      const champ = this.activePlayers()
        .filter((p) => p.infApplied > 0)
        .sort((a, b) => b.infApplied - a.infApplied || this.total(b) - this.total(a))[0];
      if (!champ) {
        s.vote = {
          id: 'champion',
          night,
          open: false,
          skipped: true,
          headline: 'No Silver Champion',
          sub: 'No one has fed the roots tungsten. The criers have nothing to sing about — the village honours its restraint.',
          tone: 'good',
        };
        this.addFeed({ kind: 'vote', text: 'No one is crowned Silver Champion', em: 'restraint', tone: 'good' });
        this.transport.broadcast({ t: 'ann', title: s.vote.headline!, body: s.vote.sub, tone: 'good' });
        return this.setPhase('night', this.T.nightMs);
      }
      s.champion = champ.id;
      this.events.emit({ k: 'champion', id: champ.id });
      this.addFeed({ kind: 'champion', who: champ.name, house: champ.house, text: ' is named Silver Champion', em: `${champ.infApplied} infusions`, tone: 'silver' });
      this.transport.broadcast({ t: 'ann', to: champ.id, title: 'You are the Silver Champion', body: 'No one fed the roots more tungsten. The village is voting on whether to celebrate you.', tone: 'silver' });
    }
    s.vote = { id: def.id, night, open: true };
    this.setPhase('council', this.T.councilMs);
  }

  private resolveCouncil() {
    const s = this.state;
    const v = s.vote;
    if (!v || !v.open) return this.setPhase('night', this.T.nightMs);
    const def = voteForNight(v.night)!;
    const { yes, no } = this.tally();
    const r = resolveVote(yes, no);
    v.open = false;
    v.result = r;
    v.yes = yes;
    v.no = no;
    // effects
    if (v.id === 'unseal') {
      s.avail = true;
      s.legal = r === 'yes';
    } else if (v.id === 'weave' && r === 'yes') {
      s.woven = true;
      s.growth = 2;
    } else if (v.id === 'champion' && r === 'yes' && s.champion) {
      const c = s.players[s.champion];
      if (c) c.bonus = Math.max(100, round(this.base(c) * SCORING.championBonus));
      s.propaganda = true;
    } else if (v.id === 'feed') {
      if (r === 'yes') s.growth = round((s.growth + 0.5) * 10) / 10;
      else {
        s.resting = true;
        s.avail = false;
      }
    }
    const out = def.outcome(r, this.voteContext());
    v.headline = out.headline;
    v.sub = out.sub;
    v.tone = out.tone;
    s.votesDone.push({ id: v.id, result: r, yes, no });
    this.addFeed({ kind: 'vote', text: `Council: ${out.headline}`, em: `${yes} yes · ${no} no`, tone: out.tone });
    this.events.emit({ k: 'voteResult', vote: v });
    this.transport.broadcast({ t: 'ann', title: out.headline, body: out.sub, tone: out.tone });
    this.setPhase('night', this.T.nightMs);
  }

  private startCollapse() {
    const s = this.state;
    if (s.phase === 'collapse' || s.phase === 'ended') return;
    s.integrity = 0;
    s.fell = true;
    s.propaganda = false;
    s.vote = s.vote && s.vote.open ? { ...s.vote, open: false } : s.vote;
    this.addFeed({ kind: 'danger', text: 'THE MOTHER TREE FALLS', em: 'leap!', tone: 'danger' });
    this.setPhase('collapse', this.T.collapseMs);
    this.transport.broadcast({ t: 'collapse', windowMs: this.T.leapWindowMs, endsAt: s.endsAt, now: Date.now() });
    this.events.emit({ k: 'collapse' });
  }

  private finish(stood: boolean) {
    const s = this.state;
    s.fell = !stood;
    if (stood) s.propaganda = false;
    s.requests = [];
    s.vote = null;
    s.worthOpen = true;
    this.computeFinal();
    this.addFeed(
      stood
        ? { kind: 'system', text: 'The Mother Tree still stands', em: '+25% harmony for everyone', tone: 'good' }
        : { kind: 'danger', text: 'The Mother Tree lies across the village', em: 'was it worth it?', tone: 'danger' },
    );
    this.setPhase('ended', this.T.worthMs);
    this.events.emit({ k: 'final' });
  }

  computeFinal() {
    const s = this.state;
    const stood = !s.fell;
    const scores: FinalSnap['scores'] = {};
    const rows = this.activePlayers().map((p) => {
      const base = this.base(p);
      const pen = this.penalty(p);
      const harm = stood ? round((base + p.bonus) * SCORING.harmonyBonus) : 0;
      return { p, base, pen, harm, fin: base + p.bonus - pen + harm };
    });
    rows.sort((a, b) => b.fin - a.fin || a.p.joinedAt - b.p.joinedAt);
    const houses: Record<House, number> = { violet: 0, red: 0, blue: 0 };
    rows.forEach((r, i) => {
      scores[r.p.id] = [r.base, r.p.bonus, r.pen, r.harm, r.fin, i + 1];
      houses[r.p.house] += r.fin;
    });
    s.final = {
      stood,
      integrity: Math.max(0, round(s.integrity)),
      scores,
      houses,
      totalTungsten: rows.reduce((a, r) => a + r.p.infApplied, 0),
      totalGiven: rows.reduce((a, r) => a + this.given(r.p), 0),
      worthOpen: s.worthOpen,
      worth: this.worthTally(),
    };
  }

  // ------------------------------------------------------------------------------------------------ tick
  private tick() {
    if (this.disposed) return;
    const s = this.state;
    const now = Date.now();
    const dtReal = Math.min(2, (now - this.lastTick) / 1000);
    this.lastTick = now;
    const dt = dtReal / TIME_SCALE; // game seconds
    const paused = s.pausedLeft !== null;

    // online status: presence OR a recent message
    let rosterChanged = false;
    for (const p of this.activePlayers()) {
      if (p.bot) continue;
      const on = this.presence.has(p.id) || now - p.lastSeen < reportInterval(this.playerCount()) * 2.5 + 1500;
      if (on !== p.online) {
        p.online = on;
        rosterChanged = true;
      }
    }
    if (rosterChanged) this.events.emit({ k: 'roster' });

    if (!paused) {
      if (s.phase === 'day') {
        const before = s.integrity;
        if (s.woven) s.integrity -= INTEGRITY.weaveDecayPerSec * dt;
        else if (now - s.lastInfusionAt > 10_000 * TIME_SCALE) s.integrity += INTEGRITY.regenPerSec * dt;
        if (s.resting && s.day === DAYS) s.integrity += INTEGRITY.restRegenPerSec * dt;
        s.integrity = Math.min(100, s.integrity);
        if (before !== s.integrity) this.checkThresholds();
        this.refillRequests(now);
        if (s.solo && s.day === 1) this.calibrate(dt);
      }
      this.tickBots(now, dt);
      if (s.endsAt && now >= s.endsAt) this.advance();
      if (s.integrity <= 0 && isPlaying(s.phase)) this.startCollapse();
    } else if (s.endsAt) {
      s.endsAt = now + (s.pausedLeft ?? 0);
    }

    // council: close early once every present villager has voted
    if (s.phase === 'council' && s.vote?.open && !paused) {
      const t = this.tally();
      if (t.of > 0 && t.yes + t.no >= t.of) {
        const soon = now + Math.max(1200, 2500 * TIME_SCALE);
        if (s.endsAt > soon) {
          s.endsAt = soon;
          this.sendSnap();
        }
      }
    }

    if (now - this.lastSnapAt >= snapInterval(this.playerCount())) this.sendSnap();
    if (now - this.lastPersist > 1000) this.persist();
  }

  private advance() {
    const s = this.state;
    switch (s.phase) {
      case 'day':
        if (s.day >= DAYS) this.finish(true);
        else this.startCouncil();
        break;
      case 'council':
        this.resolveCouncil();
        break;
      case 'night':
        this.startDay(s.day + 1);
        break;
      case 'collapse':
        this.finish(false);
        break;
      case 'ended':
        this.closeWorth();
        break;
      default:
        s.endsAt = 0;
    }
  }

  private checkThresholds() {
    const s = this.state;
    for (const t of THRESHOLDS) {
      if (s.integrity <= t && !s.thresholdsHit.includes(t)) {
        s.thresholdsHit.push(t);
        this.events.emit({ k: 'threshold', level: t });
        if (t <= 25) this.addFeed({ kind: 'danger', text: t <= 10 ? 'The trunk is splitting' : 'The Mother Tree groans', em: `${Math.max(0, round(s.integrity))}% left`, tone: 'danger' });
      }
    }
  }

  private refillRequests(now: number) {
    const s = this.state;
    const before = s.requests.length;
    s.requests = s.requests.filter((r) => r.expiresAt > now + 1500);
    let changed = before !== s.requests.length;
    for (const h of [...HOUSES, 'any'] as (House | 'any')[]) {
      const want = h === 'any' ? SHARED_REQUESTS : REQUESTS_PER_HOUSE;
      while (s.requests.filter((r) => r.house === h).length < want) {
        s.requests.push(makeRequest(h, Math.max(1, s.day), now, ++s.reqSeq));
        changed = true;
      }
    }
    if (changed && s.phase === 'day') this.scheduleSnap(150);
  }

  // ------------------------------------------------------------------------------------------------ messages
  private onPresence(p: Map<string, PresenceMeta>) {
    this.presence = p;
    const now = Date.now();
    let changed = false;
    for (const pl of this.activePlayers()) {
      if (pl.bot) continue;
      const on = p.has(pl.id) || now - pl.lastSeen < 4000;
      if (on !== pl.online) {
        pl.online = on;
        changed = true;
      }
    }
    if (changed) {
      this.events.emit({ k: 'roster' });
      this.scheduleSnap(300);
    }
  }

  private onMessage(m: UpMsg) {
    if (!m || typeof m !== 'object' || typeof (m as any).id !== 'string') return;
    const s = this.state;
    const p = s.players[m.id];
    if (p?.kicked) {
      if (m.t === 'join') this.transport.broadcast({ t: 'kick', id: m.id });
      return;
    }
    if (m.t === 'join') return this.onJoin(m.id, m.sid, m.name);
    if (!p) {
      // unknown id (host restarted without state, or a lost join) — the client re-sends `join` when it isn't in
      // the roster, so just make sure it sees a fresh snapshot soon.
      this.scheduleSnap(400);
      return;
    }
    p.lastSeen = Date.now();
    if (!p.online) {
      p.online = true;
      this.events.emit({ k: 'roster' });
    }
    switch (m.t) {
      case 'rep': {
        if (m.sid !== p.sid) {
          if (p.oldSids.includes(m.sid)) return;
          this.bankSession(p, m.sid);
        }
        const d = p.dev;
        d.s = Math.max(0, Math.min(1e7, Number(m.s) || 0));
        d.i = Math.max(0, Math.min(500, m.i | 0));
        d.h = [m.h?.[0] | 0, m.h?.[1] | 0, m.h?.[2] | 0];
        d.d = m.d | 0;
        d.p = m.p | 0;
        d.hf = m.hf | 0;
        this.reconcileInfusions(p, s.legal, true);
        if (m.vote) this.registerVote(p, m.vote[0], m.vote[1]);
        if (m.leap !== undefined) this.registerLeap(p, !!m.leap);
        if (m.worth) this.registerWorth(p, m.worth);
        if (s.phase === 'ended' && s.worthOpen) this.computeFinal();
        break;
      }
      case 'inf': {
        if (m.sid !== p.sid) {
          if (p.oldSids.includes(m.sid)) return;
          this.bankSession(p, m.sid);
        }
        p.dev.i = Math.max(p.dev.i, Math.min(500, m.total | 0));
        this.reconcileInfusions(p, !!m.legal && s.legal, false);
        break;
      }
      case 'vote':
        this.registerVote(p, m.vid, m.c);
        break;
      case 'leap':
        this.registerLeap(p, !!m.ok);
        break;
      case 'worth':
        this.registerWorth(p, m.c);
        break;
      case 'leave':
        p.online = false;
        p.lastSeen = 0;
        this.presence.delete(p.id);
        this.events.emit({ k: 'roster' });
        break;
    }
  }

  private onJoin(id: string, sid: string, rawName: string) {
    const s = this.state;
    let p = s.players[id];
    const now = Date.now();
    if (!p) {
      const name = this.uniqueName(safeName(String(rawName ?? '')), id);
      p = {
        id,
        name,
        house: this.balancedHouse(),
        joinedAt: now,
        lastSeen: now,
        online: true,
        sid,
        oldSids: [],
        bank: zero(),
        dev: zero(),
        infApplied: 0,
        smuggled: 0,
        bonus: 0,
        leap: null,
        votes: {},
      };
      s.players[id] = p;
      this.addFeed({ kind: 'join', who: p.name, house: p.house, text: ` joined the ${HOUSE_INFO[p.house].name}`, tone: 'info' });
      this.events.emit({ k: 'join', id, rejoin: false });
    } else {
      if (sid !== p.sid && !p.oldSids.includes(sid)) this.bankSession(p, sid);
      p.lastSeen = now;
      p.online = true;
      this.events.emit({ k: 'join', id, rejoin: true });
    }
    this.events.emit({ k: 'roster' });
    this.scheduleSnap(200);
  }

  /** a device refreshed: its GroveGame restarted from zero, so bank what it had */
  private bankSession(p: PlayerRec, sid: string) {
    const b = p.bank,
      d = p.dev;
    b.s += d.s;
    b.i += d.i;
    b.h = [b.h[0] + d.h[0], b.h[1] + d.h[1], b.h[2] + d.h[2]];
    b.d += d.d;
    b.p += d.p;
    b.hf += d.hf;
    p.dev = zero();
    p.oldSids.push(p.sid);
    if (p.oldSids.length > 8) p.oldSids.shift();
    p.sid = sid;
  }

  private reconcileInfusions(p: PlayerRec, legal: boolean, fromReport: boolean) {
    const s = this.state;
    const total = p.bank.i + p.dev.i;
    const n = total - p.infApplied;
    if (n <= 0) return;
    if (!isPlaying(s.phase) && s.phase !== 'collapse') {
      p.infApplied = total; // infusions before the game / after the end don't touch the tree
      return;
    }
    const cost = infusionCost(this.playerCount()) * n;
    p.infApplied = total;
    s.integrity -= cost;
    s.totalInfusions += n;
    s.lastInfusionAt = Date.now();
    if (!legal) p.smuggled += n;
    this.addFeed(
      legal
        ? { kind: 'infuse', who: p.name, house: p.house, text: ' fed tungsten to the roots', em: 'the roots remember', tone: 'silver' }
        : { kind: 'smuggle', who: p.name, house: p.house, text: ' smuggled tungsten from the sealed caves', em: 'the roots remember', tone: 'danger' },
    );
    if (!legal && p.smuggled === n && !p.bot)
      this.transport.broadcast({ t: 'ann', to: p.id, title: 'The roots remember', body: 'The caves are sealed. Your name is now on the projector, for the whole village to see.', tone: 'danger' });
    this.events.emit({ k: 'infuse', id: p.id, legal, count: n, cost });
    this.checkThresholds();
    if (s.integrity <= 0) this.startCollapse();
    else if (!fromReport) this.scheduleSnap(500);
  }

  private registerVote(p: PlayerRec, vid: VoteId, c: VoteChoice) {
    const v = this.state.vote;
    if (!v || !v.open || v.id !== vid || p.votes[vid] || (c !== 'yes' && c !== 'no')) return;
    p.votes[vid] = c;
    this.events.emit({ k: 'tally' });
    this.scheduleSnap(250);
  }

  private registerLeap(p: PlayerRec, ok: boolean) {
    if (p.leap || (this.state.phase !== 'collapse' && this.state.phase !== 'ended')) return;
    if (this.state.phase === 'ended' && !this.state.fell) return;
    p.leap = ok ? 'ok' : 'fail';
    this.addFeed(
      ok
        ? { kind: 'leap', who: p.name, house: p.house, text: ' leapt to the neighbouring tree', tone: 'good' }
        : { kind: 'leap', who: p.name, house: p.house, text: ' fell with the Mother Tree', em: '−30%', tone: 'danger' },
    );
    this.events.emit({ k: 'leap', id: p.id, ok });
    if (this.state.final) this.computeFinal();
    this.scheduleSnap(400);
  }

  private registerWorth(p: PlayerRec, c: WorthChoice) {
    const s = this.state;
    if (s.phase !== 'ended' || !s.worthOpen || s.worth[p.id] || !['yes', 'no', 'unsure'].includes(c)) return;
    s.worth[p.id] = c;
    if (s.final) s.final.worth = this.worthTally();
    this.events.emit({ k: 'worth' });
    this.scheduleSnap(300);
    // close early when every present villager has answered
    const online = this.activePlayers().filter((x) => x.online);
    if (online.length && online.every((x) => s.worth[x.id])) s.endsAt = Math.min(s.endsAt, Date.now() + 4000 * Math.max(TIME_SCALE, 0.5));
  }

  private balancedHouse(): House {
    const c = this.houseCounts();
    const min = Math.min(c.violet, c.red, c.blue);
    const opts = HOUSES.filter((h) => c[h] === min);
    return opts[Math.floor(Math.random() * opts.length)];
  }

  private uniqueName(name: string, id: string): string {
    const taken = new Set(this.activePlayers().filter((p) => p.id !== id).map((p) => p.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let i = 2; i < 99; i++) {
      const n = `${name.slice(0, 13)} ${i}`;
      if (!taken.has(n.toLowerCase())) return n;
    }
    return forestName();
  }

  private addFeed(f: Omit<FeedItem, 'n' | 'at'>) {
    const s = this.state;
    const item: FeedItem = { ...f, n: ++s.feedSeq, at: Date.now() };
    s.feed.push(item);
    if (s.feed.length > 40) s.feed.splice(0, s.feed.length - 40);
    this.events.emit({ k: 'feed', item });
  }

  // ------------------------------------------------------------------------------------------------ snapshots
  scheduleSnap(ms: number) {
    if (this.snapTimer) return;
    this.snapTimer = window.setTimeout(() => {
      this.snapTimer = 0;
      this.sendSnap();
    }, ms);
  }

  buildSnapshot(): Snapshot {
    const s = this.state;
    const now = Date.now();
    const roster: RosterRow[] = this.ranked().map((p) => {
      let f = '';
      if (p.smuggled > 0) f += 'S';
      if (s.champion === p.id) f += 'C';
      if (p.leap === 'ok') f += 'L';
      if (p.leap === 'fail') f += 'F';
      if (p.bot) f += 'B';
      return [p.id, p.name, p.house, this.total(p), p.infApplied, f, p.online ? 1 : 0];
    });
    let vote: VoteSnap | null = null;
    if (s.vote) {
      const def = voteForNight(s.vote.night);
      const ctx = this.voteContext();
      const t = s.vote.open ? this.tally() : { yes: s.vote.yes ?? 0, no: s.vote.no ?? 0, of: this.onlineCount() };
      vote = {
        id: s.vote.id,
        night: s.vote.night,
        q: def?.question(ctx) ?? '',
        yesText: def?.yesText(ctx) ?? '',
        noText: def?.noText(ctx) ?? '',
        yes: t.yes,
        no: t.no,
        of: t.of,
        open: s.vote.open,
        result: s.vote.result,
        headline: s.vote.headline,
        sub: s.vote.sub,
      };
    }
    if (s.final) {
      s.final.worth = this.worthTally();
      s.final.worthOpen = s.worthOpen;
    }
    const shownInteg = s.propaganda ? Math.max(s.integrity, 94) : s.integrity;
    return {
      v: PROTOCOL_VERSION,
      code: s.code,
      seq: ++this.seq,
      now,
      phase: s.phase,
      day: s.day,
      days: DAYS,
      endsAt: s.pausedLeft !== null ? now + s.pausedLeft : s.endsAt,
      paused: s.pausedLeft !== null,
      integ: Math.round(Math.max(0, shownInteg) * 10) / 10,
      avail: s.avail,
      legal: s.legal,
      growth: s.growth,
      propaganda: s.propaganda,
      champion: s.champion,
      vote,
      req: s.phase === 'day' ? s.requests : [],
      roster,
      houses: this.houseTotals(),
      feed: s.feed.slice(-3).map((f) => `${f.who ?? ''}${f.text}`),
      final: s.final,
      kicked: Object.values(s.players)
        .filter((p) => p.kicked)
        .map((p) => p.id),
    };
  }

  sendSnap() {
    if (this.disposed) return;
    clearTimeout(this.snapTimer);
    this.snapTimer = 0;
    this.lastSnapAt = Date.now();
    const msg: DownMsg = { t: 'snap', s: this.buildSnapshot() };
    this.transport.broadcast(msg);
  }

  persist(force = false) {
    if (!this.persistKey) return;
    const now = Date.now();
    if (!force && now - this.lastPersist < 1000) return;
    this.lastPersist = now;
    this.state.updatedAt = now;
    try {
      sessionStorage.setItem(this.persistKey, JSON.stringify(this.state));
    } catch {}
  }

  // ------------------------------------------------------------------------------------------------ bots (Solo Grove)
  addBot(persona: BotPersona, house?: House) {
    const id = `bot-${persona.key}`;
    if (this.state.players[id]) return;
    this.personas.set(id, persona);
    const now = Date.now();
    this.state.players[id] = {
      id,
      name: persona.name,
      house: house ?? persona.house ?? this.balancedHouse(),
      joinedAt: now,
      lastSeen: now,
      online: true,
      sid: 'bot',
      oldSids: [],
      bank: zero(),
      dev: zero(),
      infApplied: 0,
      smuggled: 0,
      bonus: 0,
      leap: null,
      votes: {},
      bot: persona.key,
      botNext: 0,
      botInfusedUntil: 0,
    };
    this.events.emit({ k: 'roster' });
  }
  persona(id: string) {
    return this.personas.get(id) ?? null;
  }

  private calibrate(dt: number) {
    const human = this.activePlayers().find((p) => !p.bot);
    if (!human) return;
    const c = this.state.calib;
    c.t += dt;
    c.s = this.base(human);
    if (c.t > 12) c.rate = c.s / c.t;
  }

  private tickBots(now: number, dt: number) {
    const s = this.state;
    if (!this.personas.size) return;
    const human = this.activePlayers().find((p) => !p.bot);
    const tungDays = Math.max(1, s.day - 1 + (s.phase === 'day' ? 0.5 : 0));
    const view: BotView = {
      integrity: s.integrity,
      legal: s.legal,
      avail: s.avail,
      humanRate: human ? human.infApplied / tungDays : 0,
      day: s.day,
    };
    const baseRate = Math.min(40, Math.max(2.5, s.calib.rate > 0.5 ? s.calib.rate * 0.95 : 6));
    for (const p of this.activePlayers()) {
      const per = p.bot ? this.personas.get(p.id) : null;
      if (!per) continue;
      if (s.phase === 'day') {
        const infused = (p.botInfusedUntil ?? 0) > now;
        const rate = baseRate * s.growth * (infused ? 3.4 : 1) * per.skill * (0.75 + Math.random() * 0.5);
        p.dev.s += rate * dt;
        if (Math.random() < dt * 0.25) p.dev.h[Math.floor(Math.random() * 3)]++;
        if (Math.random() < dt * 0.04) p.dev.d++;
        if (s.avail && !infused && Math.random() < per.greed(view) * dt) {
          p.dev.i++;
          p.botInfusedUntil = now + 10_000 * TIME_SCALE;
          this.reconcileInfusions(p, s.legal, false);
        }
      } else if (s.phase === 'council' && s.vote?.open && !p.votes[s.vote.id]) {
        if (Math.random() < dt * 0.35) this.registerVote(p, s.vote.id, per.vote(s.vote.id, view));
      } else if (s.phase === 'collapse' && !p.leap) {
        if (Math.random() < dt * 0.5) this.registerLeap(p, Math.random() < per.leapChance);
      } else if (s.phase === 'ended' && s.worthOpen && !s.worth[p.id]) {
        if (Math.random() < dt * 0.25) this.registerWorth(p, per.worth(!s.fell));
      }
    }
  }
}
