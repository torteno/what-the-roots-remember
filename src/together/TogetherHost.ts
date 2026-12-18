// STORY TOGETHER — the authoritative room on the projector. No DOM: HostProjector draws it.
// Students report where they are in the story; the host keeps the roster, runs the gathering circles (shared
// moments that need several people at once), tallies the class's choices, writes the feed, and runs the reveal.
// Persists itself to sessionStorage so a refreshed projector resumes the same room.
import type { Transport } from '../multiplayer/transport';
import { Listeners, type PresenceMeta } from '../multiplayer/transport/types';
import { safeName } from '../multiplayer/names';
import { isBloom, type Bloom } from './blooms';
import { Commons, freshCommons, type CommonsState } from './commons';
import { DecisionDesk, freshDecision, type DecisionResult, type DecisionState, type Voter } from './decision';
import { FestRounds, type FestSnap } from './fest';
import {
  CH_DONE,
  CH_LOBBY,
  DEFAULT_OPTS,
  isTUp,
  reportEvery,
  snapEvery,
  TALLIED,
  T_VERSION,
  type GatherKind,
  type RevealData,
  type Space,
  type TDown,
  type TOpts,
  type TPhase,
  type TRow,
  type TSnap,
  type TUp,
} from './protocol';

export const CHAPTER_SHORT = ['I', 'II', 'III', 'IV', 'V', 'Epilogue'];
export const CHAPTER_TITLES = ['The Morning Light', 'The Sealed Caves', 'Three Weeks', 'Be Careful What You Ask of It', 'The Fall', 'What the Roots Remember'];

export interface TPlayer {
  id: string;
  name: string;
  bloom: Bloom;
  ch: number;
  st: string;
  sp: Space;
  pos: [number, number, number];
  flags: string;
  joinedAt: number;
  lastSeen: number;
  online: boolean;
  choices: Record<string, string>;
  marked: boolean;
  lit: boolean;
  /** has lifted (or tried to lift) the beam */
  lifted: boolean;
}

interface Circle {
  k: string;
  g: GatherKind;
  m: string[];
  opened: number;
  ends: number;
}

export interface FeedLine {
  at: number;
  text: string;
  tone: 'info' | 'silver' | 'good' | 'warm';
}

export interface HostState {
  v: number;
  code: string;
  phase: TPhase;
  opts: TOpts;
  createdAt: number;
  startedAt: number;
  players: TPlayer[];
  kicked: string[];
  marks: string[];
  lights: string[];
  lifts: number;
  hands: number;
  shared: number;
  feed: FeedLine[];
  firsts: number[];
  reveal: number;
  revealData: RevealData | null;
  circleSeq: number;
  /** the most hands on the beam at once */
  bestHands?: number;
  /** (both absent in rooms saved by an older version) */
  decision?: DecisionState;
  commons?: CommonsState;
}

export type HostEvent =
  | { k: 'join'; id: string; name: string; bloom: Bloom; rejoin: boolean }
  | { k: 'feed'; line: FeedLine }
  | { k: 'lift'; ids: string[]; names: string[] }
  | { k: 'phase'; phase: TPhase }
  | { k: 'decision'; r: DecisionResult }
  | { k: 'roster' };

const PERSIST_KEY = 'wtr_together_host_v1';
const CIRCLE_MS = 25_000;
const CIRCLE_MAX = 8;
const OFFLINE_MS = 12_000;
const MAX_PLAYERS = 60;

export function loadPersistedTogether(): HostState | null {
  try {
    const raw = sessionStorage.getItem(PERSIST_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as HostState;
    if (s?.v !== T_VERSION || typeof s.code !== 'string') return null;
    // a room left for more than six hours is a different lesson
    if (Date.now() - (s.createdAt || 0) > 6 * 3600e3) return null;
    return s;
  } catch {
    return null;
  }
}
export function clearPersistedTogether() {
  try {
    sessionStorage.removeItem(PERSIST_KEY);
  } catch {
    /* ignore */
  }
}

export class TogetherHost {
  readonly state: HostState;
  readonly events = new Listeners<HostEvent>();
  private byId = new Map<string, TPlayer>();
  private circles = new Map<string, Circle>();
  private presence = new Map<string, PresenceMeta>();
  private timer = 0;
  private seq = 0;
  private lastSnapAt = 0;
  private dirty = true;
  private lastPersist = 0;
  private offs: (() => void)[] = [];
  private greetAt = new Map<string, number>();
  /** class minigames: the festival's booths and the games that can be played anywhere */
  private fest = new FestRounds(
    (id) => this.byId.get(id)?.name ?? 'Someone',
    (text, tone) => this.addFeed(text, tone),
    (g, rows) => this.commons.round(g, rows),
  );
  /** Chapter IV's question, when the class settles it together */
  readonly decision: DecisionDesk;
  /** bells, ribbons, stars and stones */
  readonly commons: Commons;

  constructor(
    private transport: Transport,
    code: string,
    restore: HostState | null,
    opts?: Partial<TOpts>,
  ) {
    if (restore && restore.code === code) {
      this.state = restore;
      // a room saved before these existed
      restore.opts = { ...DEFAULT_OPTS, ...restore.opts };
      for (const p of restore.players) {
        p.online = false;
        this.byId.set(p.id, p);
      }
    } else {
      this.state = {
        v: T_VERSION,
        code,
        phase: 'lobby',
        opts: { ...DEFAULT_OPTS, ...(opts ?? {}) },
        createdAt: Date.now(),
        startedAt: 0,
        players: [],
        kicked: [],
        marks: [],
        lights: [],
        lifts: 0,
        hands: 0,
        shared: 0,
        feed: [],
        firsts: [],
        reveal: 0,
        revealData: null,
        circleSeq: 0,
      };
    }
    const st = this.state;
    st.decision ??= freshDecision();
    st.commons = Object.assign(freshCommons(), st.commons);
    this.commons = new Commons(st.commons, (text, tone) => this.addFeed(text, tone));
    this.decision = new DecisionDesk(
      st.decision,
      () => this.voters(),
      () => st.opts.outcome === 'class' && st.phase !== 'lobby',
      (r) => this.onDecided(r),
    );
  }

  private voters(): Voter[] {
    return this.activePlayers().map((p) => ({
      voice: p.choices.press_flower,
      online: p.online,
      lastSeen: p.lastSeen,
      finished: p.ch >= CH_DONE,
      waiting: p.flags.includes('D'),
    }));
  }
  /** the class will settle the ending, and hasn't yet: nobody gets to see which way it's leaning */
  get undecided() {
    return this.state.opts.outcome === 'class' && !this.decision.result;
  }

  get code() {
    return this.state.code;
  }

  start() {
    this.offs.push(
      this.transport.onMessage((m) => {
        if (isTUp(m)) this.handle(m as TUp);
      }),
      this.transport.onPresence((map) => {
        this.presence = map;
        this.refreshOnline();
      }),
    );
    this.timer = window.setInterval(() => this.tick(), 200);
    this.sendSnap();
  }

  dispose(farewell = false) {
    clearInterval(this.timer);
    this.offs.forEach((f) => f());
    this.offs = [];
    if (farewell) this.send({ t: 'bye' });
    this.events.clear();
  }

  // ------------------------------------------------------------------ queries
  /** students the projector shows (kicked removed) */
  activePlayers(): TPlayer[] {
    return this.state.players.filter((p) => !this.state.kicked.includes(p.id));
  }
  onlineCount() {
    return this.activePlayers().filter((p) => p.online).length;
  }
  get(id: string) {
    return this.byId.get(id) ?? null;
  }
  /** every online student who started has reached the end */
  get everyoneFinished() {
    const ps = this.activePlayers().filter((p) => p.online || p.ch >= CH_DONE);
    return ps.length > 0 && ps.every((p) => p.ch >= CH_DONE);
  }
  tally(): Record<string, Record<string, number>> {
    const out: Record<string, Record<string, number>> = {};
    for (const k of TALLIED) out[k] = {};
    for (const p of this.activePlayers()) {
      for (const k of TALLIED) {
        const v = p.choices[k];
        if (v) out[k][v] = (out[k][v] ?? 0) + 1;
      }
    }
    return out;
  }
  /** class games: circles gathering, and rounds being played */
  rounds(): FestSnap[] {
    return this.fest.snap() ?? [];
  }
  openCircles(): Circle[] {
    return [...this.circles.values()];
  }

  // ------------------------------------------------------------------ presenter actions
  setOpts(o: Partial<TOpts>) {
    Object.assign(this.state.opts, o);
    this.dirty = true;
  }

  /** "last voices, please": the count closes soon after (or at once, the second time) */
  callDecision() {
    const was = this.decision.ends;
    this.decision.call();
    if (!was && this.decision.ends) this.addFeed('The class is about to decide. Last voices at the roots.', 'warm');
    this.dirty = true;
  }
  private onDecided(r: DecisionResult) {
    const all = r.p + r.b;
    if (r.tie) this.addFeed(`The class is split evenly, ${r.p} to ${r.b}. The flower needs more than half: the class steps back.`, 'good');
    else if (r.v === 'press') this.addFeed(`The class has decided, ${r.p} of ${all}: press the flower into the roots.`, 'silver');
    else this.addFeed(`The class has decided, ${r.b} of ${all}: step back from the roots.`, 'good');
    this.events.emit({ k: 'decision', r });
  }

  begin() {
    if (this.state.phase !== 'lobby') return;
    this.state.phase = 'story';
    this.state.startedAt = Date.now();
    this.addFeed('The story begins. The morning light arrives before the sun.', 'warm');
    this.events.emit({ k: 'phase', phase: 'story' });
    this.dirty = true;
    this.sendSnap();
  }

  startReveal() {
    if (this.state.phase === 'reveal') return;
    // voices given but never counted: the reveal is the count
    if (this.undecided) this.decision.close();
    this.state.phase = 'reveal';
    this.state.reveal = Date.now() + 1500;
    this.state.revealData = this.computeReveal();
    this.events.emit({ k: 'phase', phase: 'reveal' });
    this.dirty = true;
    this.sendSnap();
  }

  /** play the reveal again from the top, on every device (fresh numbers) */
  replayReveal() {
    if (this.state.phase !== 'reveal') return;
    this.state.reveal = Date.now() + 1200;
    this.state.revealData = this.computeReveal();
    this.dirty = true;
    this.sendSnap();
  }

  /** back from the reveal to the live room (e.g. the presenter revealed too early) */
  cancelReveal() {
    if (this.state.phase !== 'reveal') return;
    this.state.phase = 'story';
    this.state.reveal = 0;
    this.state.revealData = null;
    this.events.emit({ k: 'phase', phase: 'story' });
    this.dirty = true;
    this.sendSnap();
  }

  kick(id: string) {
    if (!this.state.kicked.includes(id)) this.state.kicked.push(id);
    for (const c of this.circles.values()) c.m = c.m.filter((m) => m !== id);
    this.fest.drop(id);
    this.send({ t: 'kick', id });
    this.events.emit({ k: 'roster' });
    this.dirty = true;
  }

  computeReveal(): RevealData {
    const ps = this.activePlayers();
    const t = this.tally();
    const n = (k: string, v: string) => t[k]?.[v] ?? 0;
    const c = this.commons.st;
    const why = Object.entries(t.tg_why ?? {}).sort((a, b) => b[1] - a[1])[0];
    return {
      players: ps.length,
      finished: ps.filter((p) => p.ch >= CH_DONE).length,
      lifts: this.state.lifts,
      hands: this.state.hands,
      bestHands: this.state.bestHands ?? 0,
      marks: this.state.marks.length,
      shared: this.state.shared,
      lights: this.state.lights.length,
      ration: { took: n('ration', 'took'), left: n('ration', 'left') },
      press: { press: n('press_flower', 'press'), step_back: n('press_flower', 'step_back') },
      worth: { yes: n('worth_it', 'yes'), no: n('worth_it', 'no'), unsure: n('worth_it', 'unsure') },
      endings: { fall: ps.filter((p) => p.flags.includes('L')).length, restraint: ps.filter((p) => p.flags.includes('R')).length },
      outcome: this.state.opts.outcome,
      decision: this.decision.result,
      why: why ? [why[0], why[1]] : null,
      bells: Object.keys(c.bells).length,
      ribbons: c.ribbons.length,
      sky: c.sky.length,
      stones: c.stones,
      rounds: c.rounds,
      best: Object.entries(c.best).map(([g, [name, v]]): [string, string, number] => [g, name, v]),
    };
  }

  // ------------------------------------------------------------------ messages
  private handle(m: TUp) {
    if (m.t === 'probe') {
      // someone typed this code: answer quickly so their device knows it's a Story room
      if (Date.now() - this.lastSnapAt > 400) this.sendSnap();
      else this.dirty = true;
      return;
    }
    if (this.state.kicked.includes(m.id)) {
      if (m.t === 'join') this.send({ t: 'kick', id: m.id });
      return;
    }
    if (m.t === 'join') return this.onJoin(m);
    const p = this.byId.get(m.id);
    if (!p) return; // not joined yet (its join will arrive; reports re-send soon)
    p.lastSeen = Date.now();
    if (!p.online) {
      p.online = true;
      this.events.emit({ k: 'roster' });
    }
    switch (m.t) {
      case 'rep':
        return this.onReport(p, m);
      case 'choice':
        return this.onChoice(p, String(m.k).slice(0, 24), String(m.v).slice(0, 16));
      case 'gjoin':
        return this.onGatherJoin(p, m.g);
      case 'gleave':
        return this.onGatherLeave(p, m.g);
      case 'glift':
        return this.onGatherLift(p, m.g);
      case 'mark':
        if (!p.marked) {
          p.marked = true;
          this.state.marks.push(p.name);
          this.addFeed(`${p.name} scratched a mark beneath the ancestors’ warning.`, 'silver');
          this.dirty = true;
        }
        return;
      case 'light':
        if (!p.lit) {
          p.lit = true;
          this.state.lights.push(p.name);
          this.addFeed(`${p.name} left a light burning by the fallen tree.`, 'warm');
          this.dirty = true;
        }
        return;
      case 'greet':
        return this.onGreet(p, m.to, m.kind);
      case 'fest':
        return this.fest.handle(p.id, m);
      case 'add':
        if (this.commons.add(p, m)) this.dirty = true;
        return;
      case 'leave':
        p.online = false;
        this.dropFromCircles(p.id);
        this.events.emit({ k: 'roster' });
        this.dirty = true;
        return;
    }
  }

  private onJoin(m: Extract<TUp, { t: 'join' }>) {
    const now = Date.now();
    let p = this.byId.get(m.id);
    const rejoin = !!p;
    const bloom: Bloom = isBloom(m.bloom) ? m.bloom : 'violet';
    if (!p) {
      if (this.state.players.length >= MAX_PLAYERS) return;
      p = {
        id: m.id,
        name: this.uniqueName(safeName(String(m.name ?? '')), m.id),
        bloom,
        ch: CH_LOBBY,
        st: '',
        sp: 2,
        pos: [0, 0, 0],
        flags: 'W',
        joinedAt: now,
        lastSeen: now,
        online: true,
        choices: {},
        marked: false,
        lit: false,
        lifted: false,
      };
      this.byId.set(p.id, p);
      this.state.players.push(p);
      if (this.state.phase === 'lobby') this.addFeed(`${p.name} joined the class.`, 'info', false);
      else this.addFeed(`${p.name} joined late and is starting the story.`, 'info');
    } else {
      p.bloom = bloom;
      const nm = safeName(String(m.name ?? ''));
      if (nm && nm !== p.name) p.name = this.uniqueName(nm, p.id);
      p.online = true;
      p.lastSeen = now;
    }
    this.events.emit({ k: 'join', id: p.id, name: p.name, bloom: p.bloom, rejoin });
    this.dirty = true;
    this.sendSnap();
  }

  private uniqueName(name: string, id: string) {
    const taken = new Set(this.state.players.filter((p) => p.id !== id).map((p) => p.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let i = 2; i < 99; i++) {
      const n = `${name.slice(0, 13)} ${i}`;
      if (!taken.has(n.toLowerCase())) return n;
    }
    return name;
  }

  private onReport(p: TPlayer, m: Extract<TUp, { t: 'rep' }>) {
    const ch = Math.max(CH_LOBBY, Math.min(CH_DONE, Math.round(Number(m.ch) || 0)));
    const prev = p.ch;
    p.ch = ch;
    p.st = String(m.st ?? '').slice(0, 20);
    p.sp = (m.sp === 0 || m.sp === 1 ? m.sp : 2) as Space;
    const r = (v: unknown) => Math.round((Number(v) || 0) * 10) / 10;
    p.pos = [r(m.x), r(m.y), r(m.z)];
    p.flags = String(m.f ?? '').replace(/[^FLRWD]/g, '').slice(0, 6);
    if (ch !== prev) {
      if (ch >= 1 && ch <= 5 && !this.state.firsts.includes(ch)) {
        this.state.firsts.push(ch);
        const what = ['', 'the first into the sealed caves', 'the first to grow a silver flower', 'the first to reach the Mother Tree’s roots', 'the first to climb the Mother Tree', 'the first to see what the roots remember'][ch];
        this.addFeed(`${p.name} is ${what}.`, ch >= 2 ? 'silver' : 'info');
      }
      if (ch >= CH_DONE && prev < CH_DONE) this.addFeed(`${p.name} reached the end of the story.`, 'good');
      this.events.emit({ k: 'roster' });
    }
    this.dirty = true;
  }

  private onChoice(p: TPlayer, k: string, v: string) {
    if (p.choices[k] === v) return;
    p.choices[k] = v;
    const n = p.name;
    const line: Record<string, Record<string, [string, FeedLine['tone']]>> = {
      ration: { took: [`${n} took the last violet ration.`, 'info'], left: [`${n} left the ration for the weaver’s boy.`, 'good'] },
      elder_source: { honest: [`${n} told the Elder the silver came from the sealed caves.`, 'info'], defiant: [`${n} stood up to the Elder.`, 'silver'], lie: [`${n} lied to the Elder.`, 'silver'] },
      press_flower: { press: [`${n} pressed the flower into the Mother Tree’s roots.`, 'silver'], step_back: [`${n} stepped back from the roots.`, 'good'] },
      leap_attempts: { _: [`${n} made the leap.`, 'warm'] },
    };
    // while the class is deciding, a voice is given in private
    if (k === 'press_flower' && this.state.opts.outcome === 'class') {
      this.addFeed(`${n} gave their voice at the roots.`, 'silver');
      return;
    }
    const l = line[k]?.[v] ?? (k === 'leap_attempts' ? line.leap_attempts._ : null);
    if (l) this.addFeed(l[0], l[1]);
    this.dirty = true;
  }

  private onGreet(p: TPlayer, to: string, kind: 'wave' | 'silver') {
    const q = this.byId.get(String(to));
    if (!q || q.id === p.id) return;
    // one greeting per pair every few seconds is plenty (and keeps the message budget sane)
    const key = `${p.id}>${q.id}`;
    const now = Date.now();
    if (now - (this.greetAt.get(key) ?? 0) < (kind === 'silver' ? 1500 : 4000)) return;
    this.greetAt.set(key, now);
    if (kind === 'silver') {
      this.state.shared++;
      this.addFeed(`${p.name} shared a silver bloom with ${q.name}.`, 'silver');
      this.dirty = true;
    }
    this.send({ t: 'greet', from: p.id, name: p.name, to: q.id, kind: kind === 'silver' ? 'silver' : 'wave' });
  }

  // ------------------------------------------------------------------ gathering circles
  private circleOf(id: string, g: GatherKind) {
    for (const c of this.circles.values()) if (c.g === g && c.m.includes(id)) return c;
    return null;
  }

  private onGatherJoin(p: TPlayer, g: GatherKind) {
    if (g !== 'beam' || this.circleOf(p.id, g)) return;
    let c = [...this.circles.values()].find((x) => x.g === g && x.m.length < CIRCLE_MAX);
    if (!c) {
      const now = Date.now();
      c = { k: `${g}${++this.state.circleSeq}`, g, m: [], opened: now, ends: now + CIRCLE_MS };
      this.circles.set(c.k, c);
      this.addFeed(`${p.name} put their hands to the fallen beam. Who will help?`, 'warm');
    }
    c.m.push(p.id);
    // more hands → a little more time for the next one to arrive
    if (c.m.length > 1) c.ends = Math.max(c.ends, Date.now() + 8000);
    if (c.m.length >= CIRCLE_MAX) this.resolveCircle(c);
    this.dirty = true;
  }

  private onGatherLeave(p: TPlayer, g: GatherKind) {
    const c = this.circleOf(p.id, g);
    if (!c) return;
    c.m = c.m.filter((x) => x !== p.id);
    if (!c.m.length) this.circles.delete(c.k);
    this.dirty = true;
  }

  private onGatherLift(p: TPlayer, g: GatherKind) {
    const c = this.circleOf(p.id, g);
    if (c) this.resolveCircle(c);
  }

  private dropFromCircles(id: string) {
    this.fest.drop(id);
    for (const c of [...this.circles.values()]) {
      if (!c.m.includes(id)) continue;
      c.m = c.m.filter((x) => x !== id);
      if (!c.m.length) this.circles.delete(c.k);
    }
  }

  private resolveCircle(c: Circle) {
    if (!this.circles.has(c.k)) return;
    this.circles.delete(c.k);
    const ps = c.m.map((id) => this.byId.get(id)).filter((p): p is TPlayer => !!p);
    if (!ps.length) return;
    const names = ps.map((p) => p.name);
    for (const p of ps) p.lifted = true;
    this.state.lifts++;
    this.state.hands += ps.length;
    this.state.bestHands = Math.max(this.state.bestHands ?? 0, ps.length);
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    if (ps.length === 1) this.addFeed(`${list} tried to lift the fallen beam alone. It did not move.`, 'info');
    else if (ps.length < 4) this.addFeed(`${list} heaved at the fallen beam. It held fast — almost.`, 'warm');
    else if (ps.length < 6) this.addFeed(`${list} heaved at the fallen beam. It shifted, and settled back.`, 'warm');
    else this.addFeed(`${list} lifted the fallen beam together — without a single flower.`, 'good');
    this.send({ t: 'gres', k: c.k, g: c.g, ids: ps.map((p) => p.id), names });
    this.events.emit({ k: 'lift', ids: ps.map((p) => p.id), names });
    this.dirty = true;
    this.sendSnap();
  }

  // ------------------------------------------------------------------ loop
  private refreshOnline() {
    const now = Date.now();
    let changed = false;
    for (const p of this.state.players) {
      const on = this.presence.has(p.id) || now - p.lastSeen < OFFLINE_MS;
      if (on !== p.online) {
        p.online = on;
        changed = true;
        if (!on) this.dropFromCircles(p.id);
      }
    }
    if (changed) {
      this.events.emit({ k: 'roster' });
      this.dirty = true;
    }
  }

  private tick() {
    const now = Date.now();
    this.refreshOnline();
    for (const c of [...this.circles.values()]) if (now >= c.ends) this.resolveCircle(c);
    const soon = this.decision.tick(now);
    const n = this.state.players.length;
    const every = this.state.phase === 'lobby' && n === 0 ? 2000 : snapEvery(n);
    if (now - this.lastSnapAt >= every || ((this.fest.tick(now) || soon) && now - this.lastSnapAt >= 250) || (this.dirty && now - this.lastSnapAt >= 300 && this.circles.size)) this.sendSnap();
    if (now - this.lastPersist > 2000) this.persist();
  }

  private send(msg: TDown) {
    this.transport.broadcast(msg as never);
  }

  snapshot(): TSnap {
    const s = this.state;
    const tally = this.tally();
    if (this.undecided) delete tally.press_flower;
    const roster: TRow[] = this.activePlayers().map((p) => [p.id, p.name, p.bloom, p.ch, p.sp, p.pos[0], p.pos[1], p.pos[2], p.flags, p.online ? 1 : 0]);
    return {
      v: T_VERSION,
      code: s.code,
      seq: ++this.seq,
      now: Date.now(),
      phase: s.phase,
      opts: { ...s.opts },
      roster,
      gath: [...this.circles.values()].map((c) => ({ k: c.k, g: c.g, m: [...c.m], ends: c.ends })),
      fest: this.fest.snap(),
      dec: this.decision.snap(),
      com: this.commons.snap(),
      tally,
      marks: s.marks.slice(-40),
      lights: s.lights.slice(0, 48),
      lifts: s.lifts,
      hands: s.hands,
      shared: s.shared,
      feed: s.feed.slice(-6).map((f) => f.text),
      reveal: s.reveal,
      revealData: s.revealData,
      kicked: s.kicked.slice(-20),
    };
  }

  sendSnap() {
    this.lastSnapAt = Date.now();
    this.dirty = false;
    this.fest.urgent = false;
    this.decision.urgent = false;
    this.send({ t: 'snap', s: this.snapshot() });
  }

  /** how often students report (they read it from the roster size) */
  get reportInterval() {
    return reportEvery(this.state.players.length);
  }

  private addFeed(text: string, tone: FeedLine['tone'], announce = true) {
    const line = { at: Date.now(), text, tone };
    this.state.feed.push(line);
    if (this.state.feed.length > 60) this.state.feed.splice(0, this.state.feed.length - 60);
    if (announce || this.state.phase !== 'lobby') this.events.emit({ k: 'feed', line });
    this.dirty = true;
  }

  persist() {
    this.lastPersist = Date.now();
    try {
      sessionStorage.setItem(PERSIST_KEY, JSON.stringify(this.state));
    } catch {
      /* ignore */
    }
  }
}
