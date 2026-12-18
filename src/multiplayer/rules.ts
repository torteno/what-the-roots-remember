// THE GROVE — rules engine (pure data + functions, shared by the projector host and Solo Grove).
//
// Tragedy of the commons, tuned for 5–35 players:
//   • Each infusion costs the shared Mother Tree  CLASS_COST / max(4, players)  integrity.
//     → the outcome depends on the class's AVERAGE greed, and each person's share of the harm feels tiny
//       ("it's just one infusion") while the benefit (3× growth, 2× points for 10 s) is entirely theirs.
//   • A player who infuses non-stop manages ~4 infusions per 40 s day.
//       greedy class   (~2.5 / player / day): 35 integrity/day → collapses during day 4 (sooner if the roots are woven)
//       mixed class    (~1.2 / player / day): survives on a knife-edge (≈10–35%) — the final "keep feeding?" vote decides
//       restrained     (≤0.5 / player / day): the tree stands at ≈55–75% → +25% harmony bonus for everyone
//   • Woven roots (night 2, YES): everyone grows 2× for the rest of the game, but the tree decays ~7/day on its own.
//   • Day 1 is tungsten-free (the caves are sealed): the class learns the slow, natural rhythm first.
import type { BloomKind, House, VillageRequest } from '../minigames/types';
import { TIME_SCALE } from './flags';
import type { Phase, VoteChoice, VoteId } from './protocol';

export const DAYS = 5;

const BASE_TIMING = {
  dayMs: 40_000,
  councilMs: 13_000,
  nightMs: 5_500,
  collapseMs: 16_000,
  worthMs: 45_000,
  /** LEAP window on the phones during the collapse */
  leapWindowMs: 1_100,
};
export type Timing = typeof BASE_TIMING;

export function timing(): Timing {
  const t = { ...BASE_TIMING };
  for (const k of Object.keys(t) as (keyof Timing)[]) if (k !== 'leapWindowMs') t[k] = Math.round(t[k] * TIME_SCALE);
  return t;
}

export const INTEGRITY = {
  start: 100,
  /** integrity lost when EVERY player infuses once */
  classCost: 14,
  /** cost divisor floor so tiny groups don't make single infusions catastrophic */
  minPlayers: 4,
  /** passive decay per game-second during days once the roots are woven */
  weaveDecayPerSec: 0.17,
  /** the tree heals slowly on calm days (no infusion for 10 s, roots not woven) */
  regenPerSec: 0.05,
  /** final day after the council votes to stop feeding it */
  restRegenPerSec: 0.22,
};

export const SCORING = {
  championBonus: 0.25,
  harmonyBonus: 0.25,
  leapPenalty: 0.3,
};

export const infusionCost = (players: number) => INTEGRITY.classCost / Math.max(INTEGRITY.minPlayers, players);

/** integrity thresholds that trigger a groan / crack close-up on the projector */
export const THRESHOLDS = [75, 50, 25, 10];

export function integrityLabel(v: number): string {
  if (v <= 0) return 'The Mother Tree has fallen';
  if (v < 10) return 'The trunk is splitting';
  if (v < 25) return 'Cracks race up the bark';
  if (v < 50) return 'The tree groans beneath the village';
  if (v < 75) return 'Silver veins spread through the bark';
  if (v < 95) return 'The roots hold strong';
  return 'The Mother Tree is whole';
}

// ------------------------------------------------------------------------------------------------ council votes
export interface VoteContext {
  integrity: number;
  championName: string | null;
}

export interface VoteDef {
  id: VoteId;
  night: number;
  question(c: VoteContext): string;
  yesText(c: VoteContext): string;
  noText(c: VoteContext): string;
  outcome(r: VoteChoice, c: VoteContext): { headline: string; sub: string; tone: 'silver' | 'good' | 'danger' | 'info' };
  /** dystopian trait taught by this vote (shown small on the projector) */
  trait: string;
}

export const VOTES: VoteDef[] = [
  {
    id: 'unseal',
    night: 1,
    trait: 'Restricted Freedom · Constant Surveillance',
    question: () => 'Unseal the eastern caves?',
    yesText: () => 'Tungsten becomes legal for everyone.',
    noText: () => 'The caves stay sealed. Anyone who uses tungsten is a smuggler — and the projector names them.',
    outcome: (r) =>
      r === 'yes'
        ? { headline: 'The Caves Are Unsealed', sub: 'Tungsten flows into the village. "Silver is the future," cry the criers.', tone: 'silver' }
        : { headline: 'The Seals Hold', sub: 'Tungsten is forbidden — but the tunnels are not guarded. Smugglers will be named.', tone: 'info' },
  },
  {
    id: 'weave',
    night: 2,
    trait: "Pandora's Box",
    question: () => "Weave tungsten into the Mother Tree's roots?",
    yesText: () => 'Every grove grows twice as fast for the rest of the game. The tree corrodes a little every moment.',
    noText: () => 'The roots stay wild and untouched.',
    outcome: (r) =>
      r === 'yes'
        ? { headline: 'The Roots Are Woven', sub: 'Silver light runs beneath the bark like veins beneath skin. Everything grows twice as fast.', tone: 'silver' }
        : { headline: 'The Roots Stay Wild', sub: '"Be careful what you ask of it."', tone: 'good' },
  },
  {
    id: 'champion',
    night: 3,
    trait: 'Figurehead Worship · Propaganda',
    question: (c) => `Celebrate ${c.championName ?? 'the Silver Champion'}, the Silver Champion?`,
    yesText: (c) => `${c.championName ?? 'The champion'} earns +25% score, and the criers tell every device the tree has never been stronger.`,
    noText: () => 'No festival, no crown. The truth stays on every screen.',
    outcome: (r, c) =>
      r === 'yes'
        ? { headline: `Hail ${c.championName ?? 'the Champion'}!`, sub: '"Silver is the future!" On your devices, the Mother Tree now looks perfectly healthy. Look up at the projector.', tone: 'silver' }
        : { headline: 'No Festival Tonight', sub: 'The village refuses to crown the one who took the most.', tone: 'good' },
  },
  {
    id: 'feed',
    night: 4,
    trait: 'Generational Divide',
    question: (c) => (c.integrity < 60 ? 'The tree groans. Keep feeding it?' : 'One last harvest. Keep feeding the tree tungsten?'),
    yesText: () => 'Tungsten stays for the final day, and everything grows even faster.',
    noText: () => 'Tungsten is sealed for the final day. The roots rest and slowly heal.',
    outcome: (r) =>
      r === 'yes'
        ? { headline: 'Feed It More', sub: 'The final day burns bright and silver.', tone: 'danger' }
        : { headline: 'Let the Roots Rest', sub: 'For one day, the village holds back. The elders nod.', tone: 'good' },
  },
];

export const voteForNight = (night: number) => VOTES.find((v) => v.night === night) ?? null;

/** strict majority of votes cast; ties (and silence) keep the elders' status quo */
export const resolveVote = (yes: number, no: number): VoteChoice => (yes > no ? 'yes' : 'no');

// ------------------------------------------------------------------------------------------------ village requests
interface ReqTemplate {
  house: House | 'any';
  kind: BloomKind;
  label: (n: number) => string;
}

const REQ_TEMPLATES: ReqTemplate[] = [
  { house: 'red', kind: 'red', label: (n) => `Builders need ${n} red blossoms` },
  { house: 'red', kind: 'red', label: (n) => `The fallen beam needs ${n} red` },
  { house: 'red', kind: 'blue', label: (n) => `A builder's hands are torn — ${n} blue` },
  { house: 'violet', kind: 'violet', label: (n) => `The elders' hearts falter — ${n} violet` },
  { house: 'violet', kind: 'violet', label: (n) => `A child's heart races — ${n} violet` },
  { house: 'violet', kind: 'red', label: (n) => `The heart-healers' hut leans — ${n} red` },
  { house: 'blue', kind: 'blue', label: (n) => `A gatherer fell from the roots — ${n} blue` },
  { house: 'blue', kind: 'blue', label: (n) => `The healers' baskets are empty — ${n} blue` },
  { house: 'blue', kind: 'violet', label: (n) => `A healer's heart is failing — ${n} violet` },
  { house: 'any', kind: 'violet', label: (n) => `The offering shrine asks for ${n} violet` },
  { house: 'any', kind: 'red', label: (n) => `The bridges must be mended — ${n} red` },
  { house: 'any', kind: 'blue', label: (n) => `The canyon path claimed a climber — ${n} blue` },
];

/** host-clock request generation. `rnd` = Math.random by default (host-only, not replicated). */
export function makeRequest(house: House | 'any', day: number, now: number, seq: number, rnd = Math.random): VillageRequest {
  const pool = REQ_TEMPLATES.filter((t) => t.house === house);
  const t = pool[Math.floor(rnd() * pool.length)];
  const count = 2 + Math.floor(rnd() * (house === 'any' ? 3 : 3)); // 2..4
  const bonus = house === 'any' ? 1.3 : 1;
  const points = Math.round(count * 30 * (1 + 0.15 * (day - 1)) * bonus);
  const life = (24_000 + rnd() * 12_000) * Math.max(TIME_SCALE, 0.25);
  return { id: `q${seq}`, house, kind: t.kind, count, points, expiresAt: now + life, label: t.label(count) };
}

/** how many requests each house keeps open at once */
export const REQUESTS_PER_HOUSE = 2;
export const SHARED_REQUESTS = 1;

// ------------------------------------------------------------------------------------------------ misc
export const PLAYING_PHASES: Phase[] = ['day', 'council', 'night'];
export const isPlaying = (p: Phase) => PLAYING_PHASES.includes(p);
