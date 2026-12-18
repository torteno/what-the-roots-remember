// AI villagers for Solo Grove. Each has a personality that drives infusions, council votes, the leap and the
// final "Was it worth it?" vote. Together they leave the tree on a knife-edge, so the human's choices decide it.
import type { House } from '../minigames/types';
import type { VoteChoice, VoteId, WorthChoice } from './protocol';

export interface BotView {
  integrity: number;
  legal: boolean;
  avail: boolean;
  /** human's infusions per day so far (followers copy it) */
  humanRate: number;
  day: number;
}

export interface BotPersona {
  key: string;
  name: string;
  title: string;
  house?: House;
  /** 0..1 skill: harvest speed multiplier around 1 */
  skill: number;
  /** expected infusions per game-second while able to infuse */
  greed(v: BotView): number;
  vote(id: VoteId, v: BotView): VoteChoice;
  leapChance: number;
  worth(stood: boolean): WorthChoice;
}

const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const chance = (p: number): VoteChoice => (Math.random() < p ? 'yes' : 'no');

// Greed is "infusions per second of eligible time". A non-stop infuser is ~0.1/s (one every 10 s).
export const PERSONAS: BotPersona[] = [
  {
    key: 'elder',
    name: 'Elder Maren',
    title: 'restrained elder',
    skill: 0.85,
    greed: () => 0,
    vote: () => 'no',
    leapChance: 0.45,
    worth: () => 'no',
  },
  {
    key: 'builder',
    name: 'Tobin',
    title: 'greedy builder',
    house: 'red',
    skill: 1.05,
    greed: (v) => (v.integrity > 8 ? 0.085 : 0.03),
    vote: (id) => (id === 'feed' ? chance(0.8) : 'yes'),
    leapChance: 0.8,
    worth: (stood) => (stood ? 'yes' : pick<WorthChoice>(['yes', 'unsure'])),
  },
  {
    key: 'child',
    name: 'Pip',
    title: 'reckless child',
    skill: 0.9,
    greed: () => 0.012 + Math.random() * 0.05,
    vote: () => chance(0.5),
    leapChance: 0.92,
    worth: () => pick<WorthChoice>(['yes', 'no', 'unsure']),
  },
  {
    key: 'healer',
    name: 'Ysolde',
    title: 'cautious healer',
    house: 'blue',
    skill: 1,
    greed: (v) => (v.integrity > 65 ? 0.035 : 0.004) * (v.legal ? 1 : 0.5),
    vote: (id, v) => (id === 'unseal' ? chance(0.4) : id === 'weave' ? 'no' : id === 'feed' ? (v.integrity > 70 ? 'yes' : 'no') : chance(0.3)),
    leapChance: 0.7,
    worth: (stood) => (stood ? 'unsure' : 'no'),
  },
  {
    key: 'trader',
    name: 'Cass',
    title: 'opportunist trader',
    skill: 1.1,
    greed: (v) => (v.integrity < 30 ? 0.01 : v.legal ? 0.07 : 0.02),
    vote: (id, v) => (id === 'unseal' ? 'yes' : id === 'feed' ? (v.integrity > 35 ? 'yes' : 'no') : chance(0.6)),
    leapChance: 0.85,
    worth: (stood) => (stood ? 'yes' : 'unsure'),
  },
  {
    key: 'follower',
    name: 'Wren',
    title: 'follows the crowd',
    skill: 0.95,
    // copies the human: if you infuse, so does Wren — your example spreads
    greed: (v) => Math.min(0.09, 0.006 + (v.humanRate / 40) * 0.9),
    vote: () => chance(0.5),
    leapChance: 0.75,
    worth: () => 'unsure',
  },
  {
    key: 'gatherer',
    name: 'Old Fen',
    title: 'quiet gatherer',
    house: 'violet',
    skill: 0.9,
    greed: (v) => (v.day >= 4 ? 0.02 : 0.004),
    vote: (id) => (id === 'champion' ? 'no' : chance(0.35)),
    leapChance: 0.55,
    worth: () => 'no',
  },
  {
    key: 'smith',
    name: 'Ivo',
    title: 'silver zealot',
    skill: 1,
    greed: () => 0.075,
    vote: () => 'yes',
    leapChance: 0.8,
    worth: () => 'yes',
  },
];

/** pick `n` (5..8) personas: always the elder + builder + follower, then a mix */
export function pickPersonas(n: number): BotPersona[] {
  n = Math.max(5, Math.min(8, n));
  const core = ['elder', 'builder', 'follower', 'child', 'healer'];
  const rest = PERSONAS.filter((p) => !core.includes(p.key)).sort(() => Math.random() - 0.5);
  const list = core.map((k) => PERSONAS.find((p) => p.key === k)!);
  while (list.length < n && rest.length) list.push(rest.shift()!);
  return list.slice(0, n);
}
