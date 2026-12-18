// STORY TOGETHER — a student's connection to the class room. One per page; it outlives screens (the join screen,
// the opening cinematic, the story, the credits) so the class never loses the student between them.
import { app } from '../app';
import { bus } from '../core/events';
import { FORCE_LOCAL } from '../multiplayer/flags';
import { playerId } from '../multiplayer/PlayerClient';
import { createTransport, type Transport, type TransportStatus } from '../multiplayer/transport';
import { Listeners } from '../multiplayer/transport/types';
import type { Bloom } from './blooms';
import type { AddUp, SkyRow } from './commons';
import type { FestUp } from './fest';
import {
  CH_DONE,
  CH_LOBBY,
  DEFAULT_OPTS,
  isTDown,
  reportEvery,
  roomKey,
  T_VERSION,
  type GatherKind,
  type GreetKind,
  type Space,
  type TDown,
  type TSnap,
  type TUp,
} from './protocol';

export type ClientStatus = 'connecting' | 'joined' | 'kicked' | 'closed';

export type ClientEvent =
  | { k: 'snap'; s: TSnap }
  | { k: 'status'; status: ClientStatus }
  | { k: 'net'; status: TransportStatus }
  | { k: 'gres'; key: string; g: GatherKind; ids: string[]; names: string[] }
  | { k: 'greet'; from: string; name: string; kind: GreetKind }
  | { k: 'phase'; phase: TSnap['phase'] }
  | { k: 'bye' };

export interface ReportState {
  ch: number;
  st: string;
  sp: Space;
  x: number;
  y: number;
  z: number;
  /** on the class room screen (not in the story) */
  room?: boolean;
  /** at the roots, waiting for the class to decide */
  deciding?: boolean;
}

interface RoomMemory {
  code: string;
  name: string;
  bloom: Bloom;
  at: number;
  /** this device has started the story in this room */
  started: boolean;
  /** reached the end of the story (and answered "Was it worth it?") */
  finished: boolean;
  ending: 'fall' | 'restraint' | null;
  /** shared moments this student has already done (per room) */
  done: string[];
}

const MEM_KEY = 'wtr_together_room_v1';
const store = (): Storage => (FORCE_LOCAL ? sessionStorage : localStorage);
/** choices the host wants to hear about (tallies + the projector feed) */
const SEND_CHOICES = new Set(['ration', 'press_flower', 'worth_it', 'elder_source', 'leap_attempts', 'tg_mark']);

export function rememberedTogether(code?: string): RoomMemory | null {
  try {
    const r = JSON.parse(store().getItem(MEM_KEY) || 'null') as RoomMemory | null;
    if (!r || typeof r.code !== 'string' || typeof r.name !== 'string') return null;
    if (Date.now() - r.at > 6 * 3600e3) return null;
    if (code && r.code !== code) return null;
    // older saves may lack the later fields
    const defaults: Pick<RoomMemory, 'done' | 'started' | 'finished' | 'ending'> = { done: [], started: false, finished: false, ending: null };
    return Object.assign(defaults, r);
  } catch {
    return null;
  }
}
export function forgetTogether() {
  try {
    store().removeItem(MEM_KEY);
  } catch {
    /* ignore */
  }
}

let current: TogetherClient | null = null;
/** the live Story Together session on this page, if any */
export const together = {
  get client() {
    return current;
  },
};

export class TogetherClient {
  readonly id = playerId();
  readonly events = new Listeners<ClientEvent>();
  status: ClientStatus = 'connecting';
  snap: TSnap | null = null;
  /** everybody's constellations (they arrive a few at a time) */
  readonly sky = new Map<string, SkyRow>();
  /** host clock − local clock (ms) */
  offset = 0;
  mem: RoomMemory;
  /** the student chose to leave the class (stop routing them back to the room) */
  left = false;
  private transport: Transport | null = null;
  private offs: (() => void)[] = [];
  private reportTimer = 0;
  private joinTimer = 0;
  private reporter: (() => ReportState | null) | null = null;
  private lastReport = 0;
  private gotSnap = false;
  /** performance.now() of the last word from the class room */
  snapAt = performance.now();
  private stopped = false;

  constructor(
    readonly code: string,
    name: string,
    bloom: Bloom,
  ) {
    const prev = rememberedTogether(code);
    this.mem = prev ? { ...prev, name, bloom, at: Date.now() } : { code, name, bloom, at: Date.now(), started: false, finished: false, ending: null, done: [] };
    this.save();
  }

  get name() {
    return this.mem.name;
  }
  get bloom() {
    return this.mem.bloom;
  }
  get phase() {
    return this.snap?.phase ?? 'lobby';
  }
  get opts() {
    return this.snap?.opts ?? DEFAULT_OPTS;
  }
  hostNow() {
    return Date.now() + this.offset;
  }
  /** my roster row */
  me() {
    return this.snap?.roster.find((r) => r[0] === this.id) ?? null;
  }

  async start() {
    current?.stop(false);
    current = this;
    installRouting();
    const transport = await createTransport(roomKey(this.code), 'player', this.id);
    this.transport = transport;
    this.offs.push(
      transport.onMessage((m) => {
        if (isTDown(m)) this.onMessage(m as TDown);
      }),
      transport.onStatus((s) => {
        this.events.emit({ k: 'net', status: s });
        if (s === 'online') this.join();
      }),
      bus.on('story:choice', ({ id, value }) => {
        if (SEND_CHOICES.has(id)) this.send({ t: 'choice', id: this.id, k: id, v: value }, true);
        if (id === 'worth_it') this.markFinished();
      }),
    );
    await transport.connect(10000).catch((e) => console.warn('[together] connect', e));
    transport.setPresence({ id: this.id, name: this.name });
    this.join();
    // keep knocking until the host has us in its roster (it may not have opened the room yet)
    this.joinTimer = window.setInterval(() => {
      if (!this.me() || !this.gotSnap) this.join();
    }, 3500);
    this.scheduleReport();
  }

  stop(leave = true) {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.reportTimer);
    clearInterval(this.joinTimer);
    if (leave) {
      this.left = true;
      this.send({ t: 'leave', id: this.id }, true);
    }
    this.offs.forEach((f) => f());
    this.offs = [];
    // give the farewell a moment to leave before closing the channel
    const t = this.transport;
    this.transport = null;
    setTimeout(() => t?.close(), leave ? 600 : 0);
    this.status = 'closed';
    this.events.emit({ k: 'status', status: 'closed' });
    this.events.clear();
    if (current === this) current = null;
  }

  /** leave for good: the host drops us, this device forgets the room */
  leave() {
    this.stop(true);
    forgetTogether();
  }

  // ------------------------------------------------------------------ outgoing
  private send(msg: TUp, important = false) {
    this.transport?.send(msg as never, important);
  }
  private join() {
    this.send({ t: 'join', id: this.id, name: this.name, bloom: this.bloom, v: T_VERSION }, true);
  }
  gatherJoin(g: GatherKind) {
    this.send({ t: 'gjoin', id: this.id, g }, true);
  }
  gatherLeave(g: GatherKind) {
    this.send({ t: 'gleave', id: this.id, g }, true);
  }
  gatherLift(g: GatherKind) {
    this.send({ t: 'glift', id: this.id, g }, true);
  }
  mark() {
    this.send({ t: 'mark', id: this.id }, true);
  }
  light() {
    this.send({ t: 'light', id: this.id }, true);
  }
  greet(to: string, kind: GreetKind) {
    this.send({ t: 'greet', id: this.id, to, kind }, true);
  }

  /** the festival booths (Chapter III) */
  fest(m: Omit<FestUp, 't' | 'id'>) {
    this.send({ t: 'fest', id: this.id, ...m }, m.a !== 'score' || !!m.d);
  }

  /** something small for the whole class: a bell found, a ribbon tied, stars drawn, stones stacked */
  add(w: AddUp['w'], o: Pick<AddUp, 'i' | 'd'> = {}) {
    this.send({ t: 'add', id: this.id, w, ...o }, true);
  }

  /** where the student is now; the story layer installs a reporter while the story runs */
  setReporter(fn: (() => ReportState | null) | null) {
    this.reporter = fn;
    this.reportNow();
  }

  reportNow() {
    clearTimeout(this.reportTimer);
    this.report();
    this.scheduleReport();
  }

  private scheduleReport() {
    if (this.stopped) return;
    const n = this.snap?.roster.length ?? 1;
    this.reportTimer = window.setTimeout(() => {
      this.report();
      this.scheduleReport();
    }, reportEvery(n));
  }

  private report() {
    if (!this.transport) return;
    const st = this.reporter?.() ?? null;
    const f = (this.mem.finished ? 'F' + (this.mem.ending === 'restraint' ? 'R' : this.mem.ending === 'fall' ? 'L' : '') : '') + (st?.room ? 'W' : '') + (st?.deciding ? 'D' : '');
    const base: ReportState = st ?? { ch: this.mem.started ? this.savedChapter() : CH_LOBBY, st: '', sp: 2, x: 0, y: 0, z: 0 };
    if (this.mem.finished) base.ch = CH_DONE;
    this.lastReport = Date.now();
    this.send({ t: 'rep', id: this.id, ch: base.ch, st: base.st, sp: base.sp, x: base.x, y: base.y, z: base.z, f });
  }

  /** the chapter the story will resume at on this device */
  savedChapter() {
    try {
      const raw = JSON.parse(localStorage.getItem('wtr_story_state_v1') || '{}');
      const c = Number(raw.chapter);
      return Number.isFinite(c) ? Math.max(0, Math.min(5, Math.round(c))) : 0;
    } catch {
      return 0;
    }
  }

  /** a choice that only exists in Story Together (not a story choice) */
  choice(k: string, v: string) {
    this.send({ t: 'choice', id: this.id, k, v }, true);
  }

  // ------------------------------------------------------------------ memory
  save() {
    this.mem.at = Date.now();
    try {
      store().setItem(MEM_KEY, JSON.stringify(this.mem));
    } catch {
      /* ignore */
    }
  }
  markStarted() {
    if (this.mem.started) return;
    this.mem.started = true;
    this.save();
  }
  markFinished() {
    if (this.mem.finished) return;
    this.mem.finished = true;
    // the runtime records the ending before the reflection asks "Was it worth it?"
    try {
      const raw = JSON.parse(localStorage.getItem('wtr_story_state_v1') || '{}');
      if (raw.ending === 'fall' || raw.ending === 'restraint') this.mem.ending = raw.ending;
    } catch {
      /* ignore */
    }
    this.save();
    this.reportNow();
  }
  hasDone(moment: string) {
    return this.mem.done.includes(moment);
  }
  markDone(moment: string) {
    if (!this.mem.done.includes(moment)) this.mem.done.push(moment);
    this.save();
  }

  // ------------------------------------------------------------------ incoming
  private onMessage(m: TDown) {
    switch (m.t) {
      case 'snap': {
        const s = m.s;
        if (!s || s.code !== this.code) return;
        if (this.snap && s.seq <= this.snap.seq && s.now <= this.snap.now) return;
        const sample = s.now - Date.now();
        this.offset = this.gotSnap ? this.offset * 0.8 + sample * 0.2 : sample;
        const prevPhase = this.snap?.phase;
        this.snap = s;
        this.gotSnap = true;
        this.snapAt = performance.now();
        for (const r of s.com?.s ?? []) this.sky.set(r[0], r);
        if (s.kicked.includes(this.id)) {
          if (this.status !== 'kicked') {
            this.status = 'kicked';
            this.events.emit({ k: 'status', status: 'kicked' });
          }
          return;
        }
        if (this.status !== 'joined' && this.me()) {
          this.status = 'joined';
          this.events.emit({ k: 'status', status: 'joined' });
        }
        this.events.emit({ k: 'snap', s });
        if (prevPhase !== s.phase) this.events.emit({ k: 'phase', phase: s.phase });
        return;
      }
      case 'gres':
        if (m.ids.includes(this.id)) this.events.emit({ k: 'gres', key: m.k, g: m.g, ids: m.ids, names: m.names });
        return;
      case 'greet':
        if (m.to === this.id) this.events.emit({ k: 'greet', from: m.from, name: m.name, kind: m.kind });
        return;
      case 'kick':
        if (m.id === this.id && this.status !== 'kicked') {
          this.status = 'kicked';
          this.events.emit({ k: 'status', status: 'kicked' });
        }
        return;
      case 'bye':
        this.events.emit({ k: 'bye' });
        return;
    }
  }
}

// ------------------------------------------------------------------------------------------------ routing
// While a student is in a class, the end of the credits (or "Quit" in the pause menu) brings them back to the
// class room instead of the main menu. Wraps app.go once; a pass-through when there's no live class.
let routingInstalled = false;
function installRouting() {
  if (routingInstalled) return;
  routingInstalled = true;
  const go = app.go.bind(app);
  (app as { go: typeof app.go }).go = (id, params) => {
    const c = current;
    if (id === 'menu' && c && !c.left && c.status !== 'kicked' && c.status !== 'closed') {
      return go('join', { together: true, code: c.code, view: 'room' });
    }
    return go(id, params);
  };
}
