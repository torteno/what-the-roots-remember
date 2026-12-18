// STORY TOGETHER — network protocol. The class plays the real story, each student on their own device; the
// projector hosts the room. Host-authoritative, like The Grove, and it reuses the Grove's transports
// (src/multiplayer/transport) on its own channels: createTransport(roomKey(code), …) gives the topics
// `wtr-grove-story-<CODE>` (downlink) and `wtr-grove-story-<CODE>-up` (uplink), so a Story room and a Grove room
// can never hear each other.
//
// Message budget (Supabase free tier ≈ 100 msgs/s, inbound + every delivery), 35 students:
//   reports   35 devices → host every 3 s ..............................  35 × 2 / 3 s    ≈ 23 /s
//   snapshot  host → 35 devices every 1.5 s ............................  36 / 1.5 s      ≈ 24 /s
//   moments   (gathering joins, greetings, choices — a few per minute each)  ≈ 5–10 /s bursts
//   ───────────────────────────────────────────────────────────────────────────────────────────
//   steady ≈ 50 /s. With ≤ 20 students the intervals drop to 2 s / 1 s.
import type { Bloom } from './blooms';
import type { AddUp, CommonsSnap } from './commons';
import type { DecisionResult, DecisionSnap, Outcome } from './decision';
import type { FestSnap, FestUp } from './fest';
export type { Bloom } from './blooms';
export type { DecisionResult, DecisionSnap, Outcome, Voice } from './decision';

export const T_VERSION = 1;
/** the transport "code" for a Story room (keeps its channels apart from a Grove with the same letters) */
export const roomKey = (code: string) => `story-${code}`;

export const snapEvery = (n: number) => (n <= 20 ? 1000 : 1500);
export const reportEvery = (n: number) => (n <= 20 ? 2000 : 3000);

export type TPhase = 'lobby' | 'story' | 'reveal';

/** chapter value for students who haven't started yet / who have reached the end of their story */
export const CH_LOBBY = -1;
export const CH_DONE = 6;

/** where a student is: 0 the outdoor world · 1 inside the caves · 2 hidden (home, a solo scene, a menu) */
export type Space = 0 | 1 | 2;

/**
 * Roster row: [id, name, bloom, chapter, space, x, y, z, flags, online]
 * flags: 'F' finished · 'L' the tree fell (ending) · 'R' restraint ending · 'W' in the class room screen (not in the story)
 *        'D' at the roots, waiting for the class to decide
 */
export type TRow = [string, string, Bloom, number, Space, number, number, number, string, 0 | 1];

export type GatherKind = 'beam';
export interface GatherSnap {
  /** circle key (unique per circle) */
  k: string;
  g: GatherKind;
  /** member ids in arrival order */
  m: string[];
  /** host-clock ms when the circle lifts on its own */
  ends: number;
}

export interface TallySnap {
  [choiceId: string]: Record<string, number>;
}

export interface RevealData {
  players: number;
  finished: number;
  lifts: number;
  hands: number;
  bestHands: number;
  marks: number;
  shared: number;
  lights: number;
  ration: { took: number; left: number };
  press: { press: number; step_back: number };
  worth: { yes: number; no: number; unsure: number };
  /** how each finished story ended: the Mother Tree felled, or left standing */
  endings: { fall: number; restraint: number };
  /** who settled the ending, and what the class decided (TOpts.outcome = 'class') */
  outcome?: Outcome;
  decision?: DecisionResult | null;
  /** the reason most students picked at the roots, and how many did: [reason id, students] */
  why?: [string, number] | null;
  /** things made together: hidden bells found, ribbons tied, constellations drawn, stones on the cairn, class rounds */
  bells?: number;
  ribbons?: number;
  sky?: number;
  stones?: number;
  rounds?: number;
  /** best round scores: [game, name, score] */
  best?: [string, string, number][];
}

export interface TOpts {
  /** classmates' lanterns + the shared moments (off = everyone plays the original story; projector still follows) */
  moments: boolean;
  /** names float above classmates' lanterns */
  names: boolean;
  /** everyone watches the opening cinematic when the story begins */
  opening: boolean;
  /** who settles Chapter IV's question: the whole class, or each student for themselves */
  outcome: Outcome;
}
/** the options that are simple on/off switches */
export type TToggle = 'moments' | 'names' | 'opening';
export const DEFAULT_OPTS: TOpts = { moments: true, names: true, opening: true, outcome: 'class' };

export interface TSnap {
  v: number;
  code: string;
  seq: number;
  /** host Date.now() at send time (clock sync) */
  now: number;
  phase: TPhase;
  opts: TOpts;
  roster: TRow[];
  gath: GatherSnap[];
  /** class minigames: circles gathering or playing (absent when there are none) */
  fest?: FestSnap[];
  /** the class decision in Chapter IV (absent when each student decides for themselves) */
  dec?: DecisionSnap;
  /** bells, ribbons, stars and stones (absent until the first one) */
  com?: CommonsSnap;
  tally: TallySnap;
  /** names of everyone who scratched a mark beneath the warning carvings (Chapter II) */
  marks: string[];
  /** names of everyone who left a light by the fallen tree (Epilogue), in slot order */
  lights: string[];
  lifts: number;
  hands: number;
  shared: number;
  feed: string[];
  /** host-clock ms when the class reveal began (0 = not yet) */
  reveal: number;
  revealData: RevealData | null;
  /** ids removed by the host */
  kicked: string[];
}

export type GreetKind = 'wave' | 'silver';

/** host → students */
export type TDown =
  | { t: 'snap'; s: TSnap }
  /** a gathering circle has resolved: everyone in `ids` plays the outcome */
  | { t: 'gres'; k: string; g: GatherKind; ids: string[]; names: string[] }
  | { t: 'greet'; from: string; name: string; to: string; kind: GreetKind }
  | { t: 'kick'; id: string }
  | { t: 'bye' };

/** students → host */
export type TUp =
  | { t: 'join'; id: string; name: string; bloom: Bloom; v: number }
  | { t: 'rep'; id: string; ch: number; st: string; sp: Space; x: number; y: number; z: number; f: string }
  | { t: 'choice'; id: string; k: string; v: string }
  | { t: 'gjoin'; id: string; g: GatherKind }
  | { t: 'gleave'; id: string; g: GatherKind }
  | { t: 'glift'; id: string; g: GatherKind }
  | { t: 'mark'; id: string }
  | { t: 'light'; id: string }
  | { t: 'greet'; id: string; to: string; kind: GreetKind }
  | FestUp
  | AddUp
  | { t: 'probe' }
  | { t: 'leave'; id: string };

export function isTUp(m: any): m is TUp {
  return !!m && typeof m === 'object' && typeof m.t === 'string' && (m.t === 'probe' || (typeof m.id === 'string' && m.id.length <= 40));
}
export function isTDown(m: any): m is TDown {
  return !!m && typeof m === 'object' && typeof m.t === 'string';
}

/** choices the host tallies (story:choice ids from src/story) */
export const TALLIED = ['ration', 'press_flower', 'worth_it', 'elder_source', 'tg_mark', 'tg_why'] as const;
