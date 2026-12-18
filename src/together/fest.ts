// Class minigames: the Silver Festival's booths (Chapter III) and the games that can be played anywhere (src/together/
// play). A circle gathers up to eight students, the host picks the seed and the moment it starts, everyone plays on
// their own screen, and the scores ride in the regular snapshot (so a round adds one small report per player every
// couple of seconds and no extra downlink messages).
export type FestGame = 'drums' | 'toss' | 'tug';
/** playable from anywhere: the world, the class room screen, the lobby */
export type PlayGame = 'cairn' | 'skip' | 'echo' | 'flies' | 'breath';
export type RoundGame = FestGame | PlayGame;

/** one booth's circle: gathering (on = 0) or playing (on = 1) */
export interface FestSnap {
  k: string;
  g: RoundGame;
  /** player ids in the order they joined; fixed once the round is on */
  m: string[];
  on: 0 | 1;
  /** host-clock ms: gathering = starts on its own then (0 = still waiting for a second player); on = round start */
  at: number;
  seed: number;
  /** scores, in the order of m */
  sc: number[];
  /** '1' = finished, 'x' = left, '0' = still playing, in the order of m */
  dn: string;
}

export interface FestUp {
  t: 'fest';
  id: string;
  a: 'join' | 'leave' | 'go' | 'score';
  g?: RoundGame;
  k?: string;
  v?: number;
  d?: 0 | 1;
}

/** how the sides are dealt for the Tug-of-Vine: same answer on every device */
export function teamOf(r: Pick<FestSnap, 'm' | 'seed'>, id: string): 0 | 1 {
  const key = (s: string) => {
    let h = r.seed | 0;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  };
  const order = [...r.m].sort((a, b) => key(a) - key(b) || (a < b ? -1 : 1));
  return (order.indexOf(id) % 2) as 0 | 1;
}

const MAX = 8;
const FALLS = new Set<RoundGame>(['cairn', 'breath']);
const GATHER_MS = 15_000; // from the second player's arrival
const LATE_MS = 6_000; // a newcomer always leaves at least this long
const LEAD_MS = 6_500; // from "go" to the first beat (long enough for every device to hear about it)
const CAP_MS = 90_000; // no round lasts longer than this
const AFTER_MS = 14_000; // the final standings stay up this long
const GAMES: RoundGame[] = ['drums', 'toss', 'tug', 'cairn', 'skip', 'echo', 'flies', 'breath'];
const TITLE: Record<RoundGame, string> = {
  drums: 'the Drum Circle', toss: 'Lantern Toss', tug: 'Tug-of-Vine',
  cairn: 'Stack the Cairn', skip: 'Skipping Stones', echo: 'Echo Stones', flies: 'Firefly Lanterns', breath: 'One Breath',
};
const BEGUN: Record<RoundGame, string> = {
  drums: 'sat down at the Drum Circle', toss: 'lined up for Lantern Toss', tug: 'took hold of the vine',
  cairn: 'started a cairn', skip: 'are skipping stones across the river', echo: 'are singing to the cave', flies: 'are calling the fireflies', breath: 'sat down to breathe with the tree',
};
/** played side by side rather than against each other: the circle's result is what they made together */
const TOGETHER: Partial<Record<RoundGame, (n: number, total: number) => string>> = {
  cairn: (_n, t) => `stacked ${t} stones between them`,
  echo: (_n, t) => `sang ${t} notes back to the cave`,
  breath: (n, t) => `breathed as one: ${Math.round(t / Math.max(1, n))}% in time`,
};

interface Round {
  k: string;
  g: RoundGame;
  m: string[];
  on: boolean;
  at: number;
  seed: number;
  sc: Map<string, number>;
  done: Set<string>;
  left: Set<string>;
  over: number;
}

const list = (n: string[]) => (n.length < 2 ? (n[0] ?? '') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`);

export class FestRounds {
  /** something changed that people are waiting to see */
  urgent = false;
  private rounds: Round[] = [];
  private seq = 0;

  constructor(
    private nameOf: (id: string) => string,
    private feed: (text: string, tone: 'info' | 'silver' | 'good' | 'warm') => void,
    /** a round with two or more players has ended (best first) */
    private ended?: (g: RoundGame, rows: { id: string; n: string; v: number }[]) => void,
  ) {}

  private of(id: string) {
    return this.rounds.find((r) => r.m.includes(id) && !r.left.has(id)) ?? null;
  }

  handle(id: string, m: FestUp, now = Date.now()) {
    // a device that blinked off the network mid-round picks its score back up
    if (m.a === 'score') for (const r of this.rounds) if (r.on && !r.over && r.k === m.k) r.left.delete(id);
    const cur = this.of(id);
    if (m.a === 'join') {
      if (!GAMES.includes(m.g as RoundGame)) return;
      if (cur && !cur.on && cur.g === m.g) return; // already in (a repeated knock)
      if (cur) this.drop(id);
      let r = this.rounds.find((x) => !x.on && x.g === m.g && x.m.length < MAX);
      if (!r) {
        r = { k: `f${++this.seq}`, g: m.g as RoundGame, m: [], on: false, at: 0, seed: 1 + Math.floor(Math.random() * 999_999), sc: new Map(), done: new Set(), left: new Set(), over: 0 };
        this.rounds.push(r);
        this.feed(`${this.nameOf(id)} wants players for ${TITLE[r.g]}.`, 'warm');
      }
      r.m.push(id);
      if (r.m.length === 2) r.at = now + GATHER_MS;
      else if (r.m.length > 2) r.at = Math.max(r.at, now + LATE_MS);
      if (r.m.length >= MAX) this.go(r, now);
      this.urgent = true;
    } else if (!cur) return;
    else if (m.a === 'leave') this.drop(id);
    else if (m.a === 'go') {
      if (!cur.on && cur.m.length >= 2) this.go(cur, now);
    } else if (m.a === 'score') {
      if (!cur.on || (m.k && m.k !== cur.k)) return;
      const v = Math.max(0, Math.min(99_999, Math.round(Number(m.v) || 0)));
      // (a cairn can fall and a breath can drift: those scores go down as well as up)
      cur.sc.set(id, FALLS.has(cur.g) ? v : Math.max(cur.sc.get(id) ?? 0, v));
      if (m.d) {
        if (!cur.done.has(id)) this.urgent = true;
        cur.done.add(id);
      }
    }
  }

  /** they left, dropped off the network, or were removed */
  drop(id: string) {
    for (const r of this.rounds) {
      if (!r.m.includes(id) || r.left.has(id)) continue;
      if (r.on) {
        // someone who already finished keeps their place in the standings
        if (!r.done.has(id)) r.left.add(id);
      } else {
        r.m = r.m.filter((x) => x !== id);
        if (r.m.length < 2) r.at = 0;
      }
      this.urgent = true;
    }
    this.rounds = this.rounds.filter((r) => r.m.length);
  }

  private go(r: Round, now: number) {
    r.on = true;
    r.at = now + LEAD_MS;
    this.urgent = true;
    this.feed(`${list(r.m.map(this.nameOf))} ${BEGUN[r.g]}.`, 'warm');
  }

  /** true when a snapshot should go out now rather than at the next regular one */
  tick(now: number) {
    for (const r of [...this.rounds]) {
      if (!r.on) {
        if (r.at && now >= r.at && r.m.length >= 2) this.go(r, now);
        continue;
      }
      if (!r.over && (r.m.every((id) => r.done.has(id) || r.left.has(id)) || now > r.at + CAP_MS)) {
        r.over = now;
        this.result(r);
        this.urgent = true;
      }
      if (r.over && now > r.over + AFTER_MS) this.rounds.splice(this.rounds.indexOf(r), 1);
    }
    return this.urgent;
  }

  private result(r: Round) {
    const rows = r.m.filter((id) => !r.left.has(id)).map((id) => ({ id, n: this.nameOf(id), v: r.sc.get(id) ?? 0 })).sort((a, b) => b.v - a.v);
    if (rows.length < 2) return;
    this.ended?.(r.g, rows);
    const made = TOGETHER[r.g];
    if (made) return this.feed(`${list(rows.map((x) => x.n))} ${made(rows.length, rows.reduce((a, x) => a + x.v, 0))}.`, 'good');
    if (r.g === 'tug') {
      const avg = (t: 0 | 1) => {
        const l = rows.filter((x) => teamOf(r, x.id) === t);
        return { n: l.map((x) => x.n), v: l.length ? l.reduce((a, x) => a + x.v, 0) / l.length : 0 };
      };
      const a = avg(0), b = avg(1), w = a.v >= b.v ? a : b;
      if (w.n.length) this.feed(`${list(w.n)} won the Tug-of-Vine.`, 'good');
    } else if (r.g === 'drums') this.feed(`${rows[0].n} kept the best time at the Drum Circle: ${rows[0].v}.`, 'good');
    else {
      const top = rows.filter((x) => x.v === rows[0].v);
      if (!top[0].v) return;
      this.feed(top.length > 1 ? `${list(top.map((x) => x.n))} tied at ${TITLE[r.g]} with ${top[0].v}.` : `${top[0].n} won ${TITLE[r.g]} with ${top[0].v}.`, 'good');
    }
  }

  snap(): FestSnap[] | undefined {
    if (!this.rounds.length) return undefined;
    return this.rounds.map((r) => ({
      k: r.k, g: r.g, m: [...r.m], on: r.on ? 1 : 0, at: r.at, seed: r.seed,
      sc: r.on ? r.m.map((id) => r.sc.get(id) ?? 0) : [],
      dn: r.on ? r.m.map((id) => (r.done.has(id) ? '1' : r.left.has(id) ? 'x' : '0')).join('') : '',
    }));
  }
}
