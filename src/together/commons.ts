// THINGS THE CLASS MAKES TOGETHER, one small optional act at a time. None of them needs anybody else to be there at
// the same moment, and nothing in the story waits for them:
//   bells    wind-bells hidden around the village: whoever finds one rings it for everybody
//   ribbons  tied to the Mother Tree's rails on the way up (Chapter V), for whoever climbs after you
//   sky      a constellation each, drawn star by star, that hangs in everybody's night sky
//   stones   the class cairn at the offering shrine grows with every stone anybody stacks
// The host keeps them; they ride in the regular snapshot (the sky a few rows at a time, so it never gets big).
import type { Bloom } from './blooms';

/** [who, name, bloom, drawing] */
export type SkyRow = [string, string, Bloom, string];

export interface CommonsState {
  /** bell index → who found it */
  bells: Record<string, string>;
  /** [name, bloom, deck 0..2] in the order they were tied */
  ribbons: [string, Bloom, number][];
  sky: SkyRow[];
  stones: number;
  /** class rounds finished with two or more players */
  rounds: number;
  /** best score in each round game: [name, score] */
  best: Record<string, [string, number]>;
}

export interface CommonsSnap {
  b: [number, string][];
  r: [string, Bloom, number][];
  /** how many constellations there are, and a few of them (they take turns) */
  sn: number;
  s: SkyRow[];
  st: number;
}

export interface AddUp {
  t: 'add';
  id: string;
  w: 'bell' | 'ribbon' | 'sky' | 'stones';
  i?: number;
  d?: string;
}

export const freshCommons = (): CommonsState => ({ bells: {}, ribbons: [], sky: [], stones: 0, rounds: 0, best: {} });

// ------------------------------------------------------------------------------------------------ the bells
/** how many wind-bells are hidden in each chapter that has some (their places: story/places.ts) */
export const BELLS: Record<number, { from: number; n: number }> = { 0: { from: 0, n: 7 }, 2: { from: 10, n: 6 }, 3: { from: 20, n: 6 } };
export const BELL_TOTAL = Object.values(BELLS).reduce((a, b) => a + b.n, 0);
export const isBell = (i: number) => Object.values(BELLS).some((b) => i >= b.from && i < b.from + b.n);

// ------------------------------------------------------------------------------------------------ the sky
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** names to choose from (a fixed list: nothing typed ends up in front of the class) */
export const SKY_NAMES = [
  'The Open Hand', 'The Slow Seed', 'The Lantern', 'The Violet', 'The Leaning Tree', 'The Elder’s Chair', 'The Weaver’s Boy', 'The River Stone',
  'The Small Bridge', 'The Sleeping Fox', 'The Moth', 'The Kite', 'The Half Petal', 'The Doorway', 'The Beating Heart', 'The Long Root',
  'The Paper Boat', 'The Bell', 'The Two Friends', 'The Crown', 'The Wave', 'The Key', 'The Owl', 'The Question',
];
export const SKY_MIN = 3;
export const SKY_MAX = 8;

export interface Drawing {
  name: number;
  /** 0..1 across and down the sky */
  pts: [number, number][];
}
export function packSky(d: Drawing): string {
  const q = (v: number) => ABC[Math.max(0, Math.min(63, Math.round(v * 63)))];
  return ABC[d.name % SKY_NAMES.length] + d.pts.slice(0, SKY_MAX).map(([x, y]) => q(x) + q(y)).join('');
}
export function unpackSky(s: string): Drawing | null {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]+$/.test(s) || s.length % 2 !== 1) return null;
  const n = (s.length - 1) / 2;
  if (n < SKY_MIN || n > SKY_MAX) return null;
  const name = ABC.indexOf(s[0]);
  if (name < 0 || name >= SKY_NAMES.length) return null;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) pts.push([ABC.indexOf(s[1 + i * 2]) / 63, ABC.indexOf(s[2 + i * 2]) / 63]);
  return { name, pts };
}

// ------------------------------------------------------------------------------------------------ the host's side
type Feed = (text: string, tone: 'info' | 'silver' | 'good' | 'warm') => void;
const SKY_ROWS = 3;
const STONES_AT_ONCE = 30;

export class Commons {
  /** newly drawn constellations go out first */
  private fresh: string[] = [];
  private turn = 0;
  private stonesAt = new Map<string, number>();

  constructor(
    readonly st: CommonsState,
    private feed: Feed,
  ) {}

  /** true when something changed */
  add(who: { id: string; name: string; bloom: Bloom }, m: AddUp, now = Date.now()): boolean {
    const st = this.st, i = Math.round(Number(m.i));
    if (m.w === 'bell') {
      if (!isBell(i) || st.bells[i]) return false;
      st.bells[i] = who.name;
      const n = Object.keys(st.bells).length;
      this.feed(n === BELL_TOTAL ? `${who.name} rang the last hidden bell. The class has found all ${n}.` : `${who.name} found a hidden wind-bell. That makes ${n}.`, n === BELL_TOTAL ? 'good' : 'silver');
      return true;
    }
    if (m.w === 'ribbon') {
      const deck = Math.max(0, Math.min(2, i || 0));
      if (st.ribbons.filter((r) => r[0] === who.name).length >= 3 || st.ribbons.some((r) => r[0] === who.name && r[2] === deck)) return false;
      st.ribbons.push([who.name, who.bloom, deck]);
      this.feed(`${who.name} tied a ribbon to the Mother Tree’s ${['lower', 'middle', 'highest'][deck]} rail.`, 'warm');
      return true;
    }
    if (m.w === 'sky') {
      const d = unpackSky(String(m.d ?? ''));
      if (!d) return false;
      const row: SkyRow = [who.id, who.name, who.bloom, String(m.d)];
      const at = st.sky.findIndex((r) => r[0] === who.id);
      if (at >= 0) st.sky[at] = row;
      else {
        st.sky.push(row);
        this.feed(`${who.name} drew “${SKY_NAMES[d.name]}” among the stars.`, 'silver');
      }
      this.fresh = [who.id, ...this.fresh.filter((x) => x !== who.id)].slice(0, 12);
      return true;
    }
    if (m.w === 'stones') {
      if (!(i > 0) || now - (this.stonesAt.get(who.id) ?? 0) < 15_000) return false;
      this.stonesAt.set(who.id, now);
      const was = st.stones;
      st.stones += Math.min(STONES_AT_ONCE, i);
      const mark = [25, 50, 100, 200, 400].find((k) => was < k && st.stones >= k);
      if (mark) this.feed(`The class cairn has passed ${mark} stones.`, 'good');
      return true;
    }
    return false;
  }

  /** a class round has ended: rows are the players who stayed, best first */
  round(game: string, rows: { n: string; v: number }[]) {
    this.st.rounds++;
    const top = rows[0];
    if (top && top.v > (this.st.best[game]?.[1] ?? 0)) this.st.best[game] = [top.n, top.v];
  }

  snap(): CommonsSnap | undefined {
    const st = this.st;
    const b = Object.entries(st.bells).map(([i, n]): [number, string] => [+i, n]);
    if (!b.length && !st.ribbons.length && !st.sky.length && !st.stones) return undefined;
    const s: SkyRow[] = [];
    for (const id of this.fresh.splice(0, 2)) {
      const r = st.sky.find((x) => x[0] === id);
      if (r) s.push(r);
    }
    for (let k = 0; k < st.sky.length && s.length < SKY_ROWS; k++) {
      const r = st.sky[this.turn++ % st.sky.length];
      if (!s.includes(r)) s.push(r);
    }
    return { b, r: st.ribbons.slice(-60), sn: st.sky.length, s, st: st.stones };
  }
}
