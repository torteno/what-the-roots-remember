// CLASS CHAT & EMOTES — the two ends of the chat channel.
//   SocialLink   a student's device: sends lines and emotes, keeps the class's chat log, learns the teacher's setting.
//   SocialRelay  the projector: checks everything that arrives and passes it on to the class in batches.
// Both use the Class Mode transport factory (Supabase Realtime, or BroadcastChannel with ?transport=local) on the
// class's own chat channel (see protocol.ts). Neither touches the Story Together room itself.
import type { Bloom } from '../../together/blooms';
import { createTransport, type Transport, type TransportStatus } from '../../multiplayer/transport';
import { Listeners } from '../../multiplayer/transport/types';
import { chatProblem, cleanChat } from './filter';
import {
  Bucket,
  CLIENT_LIMITS,
  DEFAULT_STATE,
  HOST_LIMITS,
  isEmote,
  isSDown,
  isSUp,
  PHRASES,
  S_VERSION,
  socialKey,
  type EmoteId,
  type Reject,
  type SDown,
  type SItem,
  type SMsg,
  type SState,
  type SUp,
} from './protocol';

const MAX_LINES = 60;
const REPEAT_MS = 20_000;

/** a line in a device's chat log */
export interface ChatLine {
  /** stable key for the UI: 'm:<mid>' for others' lines, 'c:<client key>' for this device's own */
  key: string;
  mid?: string;
  c?: string;
  id: string;
  n: string;
  b: Bloom;
  m: string;
  q?: number;
  at: number;
  mine: boolean;
  st: 'pending' | 'ok' | 'failed';
}

export type LinkEvent =
  | { k: 'line'; line: ChatLine }
  | { k: 'update'; line: ChatLine }
  | { k: 'remove'; key: string }
  /** the log was rebuilt (history arrived): redraw it all */
  | { k: 'reset' }
  | { k: 'emote'; id: string; n: string; b: Bloom; e: EmoteId; mine: boolean }
  | { k: 'state'; s: SState }
  /** one of this device's lines was refused by the projector */
  | { k: 'refused'; why: Reject }
  | { k: 'net'; status: TransportStatus };

// ================================================================================================ student
export class SocialLink {
  readonly events = new Listeners<LinkEvent>();
  state: SState = { ...DEFAULT_STATE };
  /** the projector has told us its setting */
  known = false;
  lines: ChatLine[] = [];
  net: TransportStatus = 'connecting';
  private tr: Transport | null = null;
  private offs: (() => void)[] = [];
  private chatB = new Bucket(...CLIENT_LIMITS.chat);
  private emoB = new Bucket(...CLIENT_LIMITS.emote);
  private last = { text: '', at: 0 };
  private seq = 0;
  private hiTimer = 0;
  private timers = new Set<number>();
  private stopped = false;

  constructor(
    readonly code: string,
    readonly id: string,
    private me: () => { name: string; bloom: Bloom },
  ) {}

  async start() {
    const tr = await createTransport(socialKey(this.code), 'player', this.id);
    if (this.stopped) return tr.close();
    this.tr = tr;
    this.offs.push(
      tr.onMessage((m) => {
        if (isSDown(m)) this.onDown(m as SDown);
      }),
      tr.onStatus((s) => {
        this.net = s;
        this.events.emit({ k: 'net', status: s });
        if (s === 'online') this.hi();
      }),
    );
    await tr.connect(10000).catch((e) => console.warn('[social] connect', e));
    this.net = tr.status;
    this.hi();
    // ask for the setting and recent lines until the projector answers (it may not be open yet)
    this.hiTimer = window.setInterval(() => !this.known && this.hi(), 4000);
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    clearInterval(this.hiTimer);
    for (const t of this.timers) clearTimeout(t);
    this.offs.forEach((f) => f());
    this.offs = [];
    this.tr?.close();
    this.tr = null;
    this.events.clear();
  }

  private send(msg: SUp, important = false) {
    this.tr?.send(msg as never, important);
  }
  private hi() {
    this.send({ t: 'hi', id: this.id });
  }

  /** send a typed line (`text`) or a quick phrase (`q`). Returns why it wasn't sent, or null. */
  say(o: { text?: string; q?: number }): Reject | null {
    if (!this.tr) return 'away';
    if (this.state.chat === 'off') return 'off';
    let text: string;
    if (o.q !== undefined) {
      if (!PHRASES[o.q]) return 'empty';
      text = PHRASES[o.q];
    } else {
      if (this.state.chat === 'phrases') return 'phrases';
      text = cleanChat(o.text ?? '');
      const why = chatProblem(text);
      if (why) return why;
    }
    const now = Date.now();
    if (text.toLowerCase() === this.last.text && now - this.last.at < REPEAT_MS) return 'repeat';
    if (!this.chatB.take()) return 'fast';
    this.last = { text: text.toLowerCase(), at: now };
    const c = `${(++this.seq).toString(36)}${now.toString(36).slice(-4)}`;
    const me = this.me();
    const line: ChatLine = { key: `c:${c}`, c, id: this.id, n: me.name, b: me.bloom, m: text, q: o.q, at: now, mine: true, st: 'pending' };
    this.push(line);
    this.send({ t: 'say', id: this.id, c, ...(o.q !== undefined ? { q: o.q } : { m: text }) }, true);
    // no word from the projector for a while: say so (the line stays, dimmed, so it can be sent again)
    const t = window.setTimeout(() => {
      this.timers.delete(t);
      if (line.st === 'pending') {
        line.st = 'failed';
        this.events.emit({ k: 'update', line });
      }
    }, 9000);
    this.timers.add(t);
    return null;
  }

  /** play an emote for the class. Returns why it wasn't sent, or null. */
  emote(e: EmoteId): Reject | null {
    if (!this.tr) return 'away';
    if (!this.state.emotes) return 'off';
    if (!this.emoB.take()) return 'fast';
    this.send({ t: 'emo', id: this.id, e });
    const me = this.me();
    this.events.emit({ k: 'emote', id: this.id, n: me.name, b: me.bloom, e, mine: true });
    return null;
  }

  private push(line: ChatLine) {
    this.lines.push(line);
    if (this.lines.length > MAX_LINES) {
      const gone = this.lines.splice(0, this.lines.length - MAX_LINES);
      for (const g of gone) this.events.emit({ k: 'remove', key: g.key });
    }
    this.events.emit({ k: 'line', line });
  }

  private fromMsg(m: SMsg): ChatLine {
    return { key: `m:${m.mid}`, mid: m.mid, id: m.id, n: m.n, b: m.b, m: m.m, q: m.q, at: m.at, mine: m.id === this.id, st: 'ok' };
  }

  private applyState(s: SState) {
    const changed = !this.known || s.chat !== this.state.chat || s.emotes !== this.state.emotes;
    this.known = true;
    this.state = { chat: s.chat, emotes: !!s.emotes };
    if (changed) this.events.emit({ k: 'state', s: this.state });
  }

  private onDown(d: SDown) {
    this.applyState(d.s);
    if (d.t === 'sh') return this.mergeHistory(d.hist);
    for (const it of d.it) this.onItem(it);
  }

  private onItem(it: SItem) {
    switch (it.k) {
      case 'm': {
        const m = it.m;
        if (this.lines.some((l) => l.mid === m.mid)) return;
        const mine = m.id === this.id && m.c ? this.lines.find((l) => l.c === m.c) : undefined;
        if (mine) {
          mine.mid = m.mid;
          mine.st = 'ok';
          this.events.emit({ k: 'update', line: mine });
        } else this.push(this.fromMsg(m));
        return;
      }
      case 'e':
        if (it.id !== this.id && isEmote(it.e)) this.events.emit({ k: 'emote', id: it.id, n: it.n, b: it.b, e: it.e, mine: false });
        return;
      case 'x': {
        const i = this.lines.findIndex((l) => l.mid === it.mid);
        if (i >= 0) {
          const [l] = this.lines.splice(i, 1);
          this.events.emit({ k: 'remove', key: l.key });
        }
        return;
      }
      case 'no': {
        if (it.to !== this.id) return;
        const i = this.lines.findIndex((l) => l.c === it.c);
        if (i >= 0) {
          const [l] = this.lines.splice(i, 1);
          this.events.emit({ k: 'remove', key: l.key });
        }
        if (it.why !== 'empty') this.events.emit({ k: 'refused', why: it.why });
        return;
      }
    }
  }

  private mergeHistory(hist: SMsg[]) {
    if (!Array.isArray(hist)) return;
    const have = new Set(this.lines.map((l) => l.mid).filter(Boolean));
    let added = false;
    for (const m of hist) {
      if (!m || typeof m.mid !== 'string' || have.has(m.mid)) continue;
      const mine = m.id === this.id && m.c ? this.lines.find((l) => l.c === m.c) : undefined;
      if (mine) {
        mine.mid = m.mid;
        mine.st = 'ok';
      } else this.lines.push(this.fromMsg(m));
      added = true;
    }
    if (!added) return;
    // confirmed lines in the projector's order, this device's unconfirmed ones after them
    const ok = this.lines.filter((l) => l.st === 'ok').sort((a, b) => a.at - b.at);
    const rest = this.lines.filter((l) => l.st !== 'ok');
    this.lines = [...ok, ...rest].slice(-MAX_LINES);
    this.events.emit({ k: 'reset' });
  }
}

// ================================================================================================ projector
export interface RosterEntry {
  id: string;
  name: string;
  bloom: Bloom;
}

export type RelayEvent =
  | { k: 'msg'; m: SMsg }
  | { k: 'emote'; id: string; n: string; b: Bloom; e: EmoteId }
  | { k: 'del'; mid: string }
  | { k: 'state'; s: SState };

const HOST_KEY = 'wtr_social_host_v1';
const MODE_KEY = 'wtr_social_mode_v1';

/** the teacher's last chat setting (kept for the next class on this computer) */
export function savedMode(): SState {
  try {
    const s = JSON.parse(localStorage.getItem(MODE_KEY) || 'null');
    if (s && (s.chat === 'open' || s.chat === 'phrases' || s.chat === 'off')) return { chat: s.chat, emotes: s.emotes !== false };
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_STATE };
}

export class SocialRelay {
  readonly events = new Listeners<RelayEvent>();
  state: SState = savedMode();
  hist: SMsg[] = [];
  private tr: Transport | null = null;
  private offs: (() => void)[] = [];
  private q: SItem[] = [];
  private flushT = 0;
  private beatT = 0;
  private histT = 0;
  private lastHist = 0;
  private chatB = new Map<string, Bucket>();
  private emoB = new Map<string, Bucket>();
  private lastText = new Map<string, { t: string; at: number }>();
  private seq = 0;
  private stopped = false;

  constructor(
    readonly code: string,
    private roster: () => RosterEntry[],
  ) {
    // a refreshed projector keeps the room's chat
    try {
      const raw = JSON.parse(sessionStorage.getItem(HOST_KEY) || 'null');
      if (raw?.code === code && Array.isArray(raw.hist)) {
        this.hist = raw.hist.slice(-40);
        this.seq = Number(raw.seq) || this.hist.length;
      }
    } catch {
      /* ignore */
    }
  }

  async start() {
    const tr = await createTransport(socialKey(this.code), 'host', 'host');
    if (this.stopped) return tr.close();
    this.tr = tr;
    this.offs.push(
      tr.onMessage((m) => {
        if (isSUp(m)) this.onUp(m as SUp);
      }),
    );
    await tr.connect(8000).catch((e) => console.warn('[social] relay connect', e));
    this.beat();
    this.beatT = window.setInterval(() => this.beat(), 10_000);
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.flushT);
    clearTimeout(this.histT);
    clearInterval(this.beatT);
    this.offs.forEach((f) => f());
    this.offs = [];
    this.tr?.close();
    this.tr = null;
    this.events.clear();
  }

  setState(p: Partial<SState>) {
    this.state = { ...this.state, ...p };
    try {
      localStorage.setItem(MODE_KEY, JSON.stringify(this.state));
    } catch {
      /* ignore */
    }
    this.beat();
    this.events.emit({ k: 'state', s: this.state });
  }

  /** the teacher hides a line for everyone */
  remove(mid: string) {
    const before = this.hist.length;
    this.hist = this.hist.filter((m) => m.mid !== mid);
    if (this.hist.length === before) return;
    this.persist();
    this.queue({ k: 'x', mid });
    this.events.emit({ k: 'del', mid });
  }

  private broadcast(d: SDown) {
    this.tr?.broadcast(d as never);
  }
  private beat() {
    this.broadcast({ t: 'sb', v: S_VERSION, s: this.state, it: [] });
  }

  private persist() {
    try {
      sessionStorage.setItem(HOST_KEY, JSON.stringify({ code: this.code, seq: this.seq, hist: this.hist }));
    } catch {
      /* ignore */
    }
  }

  private bucket(map: Map<string, Bucket>, id: string, lim: readonly [number, number]) {
    let b = map.get(id);
    if (!b) map.set(id, (b = new Bucket(lim[0], lim[1])));
    return b;
  }

  private onUp(m: SUp) {
    if (m.t === 'hi') return this.histSoon();
    const p = this.roster().find((r) => r.id === m.id);
    if (m.t === 'emo') {
      if (!p || !this.state.emotes || !isEmote(m.e)) return;
      if (!this.bucket(this.emoB, m.id, HOST_LIMITS.emote).take()) return;
      this.queue({ k: 'e', id: p.id, n: p.name, b: p.bloom, e: m.e });
      this.events.emit({ k: 'emote', id: p.id, n: p.name, b: p.bloom, e: m.e });
      return;
    }
    // a chat line
    const c = typeof m.c === 'string' ? m.c.slice(0, 24) : '';
    const no = (why: Reject) => this.queue({ k: 'no', to: m.id, c, why });
    if (!p) return no('away');
    if (this.state.chat === 'off') return no('off');
    let text: string;
    let q: number | undefined;
    if (typeof m.q === 'number') {
      if (!Number.isInteger(m.q) || !PHRASES[m.q]) return no('empty');
      q = m.q;
      text = PHRASES[q];
    } else {
      if (this.state.chat === 'phrases') return no('phrases');
      text = cleanChat(String(m.m ?? ''));
      const why = chatProblem(text);
      if (why) return no(why);
    }
    const now = Date.now();
    const last = this.lastText.get(p.id);
    if (last && last.t === text.toLowerCase() && now - last.at < REPEAT_MS - 2000) return no('repeat');
    if (!this.bucket(this.chatB, p.id, HOST_LIMITS.chat).take()) return no('fast');
    this.lastText.set(p.id, { t: text.toLowerCase(), at: now });
    const msg: SMsg = { mid: `${(++this.seq).toString(36)}${Math.random().toString(36).slice(2, 5)}`, id: p.id, n: p.name, b: p.bloom, m: text, at: now, c };
    if (q !== undefined) msg.q = q;
    this.hist.push(msg);
    if (this.hist.length > 40) this.hist.splice(0, this.hist.length - 40);
    this.persist();
    this.queue({ k: 'm', m: msg });
    this.events.emit({ k: 'msg', m: msg });
  }

  private queue(it: SItem) {
    this.q.push(it);
    if (!this.flushT) this.flushT = window.setTimeout(() => this.flush(), this.roster().length <= 20 ? 400 : 850);
  }

  private flush() {
    this.flushT = 0;
    if (!this.q.length) return;
    const it = this.q.splice(0, 40);
    this.broadcast({ t: 'sb', v: S_VERSION, s: this.state, it });
    if (this.q.length) this.flushT = window.setTimeout(() => this.flush(), 400);
  }

  /** answer 'hi' with the recent lines — at most once every 1.5 s, however many devices ask */
  private histSoon() {
    if (this.histT) return;
    const wait = Math.max(0, this.lastHist + 1500 - Date.now());
    this.histT = window.setTimeout(() => {
      this.histT = 0;
      this.lastHist = Date.now();
      // emotes are moments, not history: only lines (with their senders' keys, so a device whose confirmation was
      // lost can still match its own line)
      this.broadcast({ t: 'sh', v: S_VERSION, s: this.state, hist: this.hist.slice(-30) });
    }, wait);
  }
}
