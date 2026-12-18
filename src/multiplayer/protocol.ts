// CLASS MODE NETWORK PROTOCOL — "The Grove".
//
// Topology (host-authoritative):
//   • DOWNLINK  channel `wtr-grove-<CODE>`      host → every device. Broadcast event 'm' + Presence (roster).
//                                               Host + all players subscribe. config: { broadcast: { self: false } }.
//   • UPLINK    channel `wtr-grove-<CODE>-up`   players → host. ONLY the host subscribes; players post to it
//                                               without joining (Realtime REST broadcast, `channel.httpSend`).
//
// Why two channels: a Supabase broadcast is delivered to *every* subscriber of a channel. If 35 phones reported on
// the shared channel, each report would fan out to 35 other phones (35 × 35 / 2.5 s ≈ 490 msgs/s) — 5× over the
// free tier. With a host-only uplink each report is delivered exactly once.
//
// Message budget (Supabase free tier ≈ 100 messages/s per project, counting inbound + every delivery), 35 players:
//   snapshot  host → 35 phones every SNAP_INTERVAL(35) = 1.5 s ............  1 + 35 deliveries / 1.5 s ≈ 24 /s
//   reports   35 phones → host every REPORT_INTERVAL(35) = 3 s ............  35 × (1 in + 1 out) / 3 s ≈ 23 /s
//   infusions (immediate, ~1 per player per 15 s at the greediest) ........  35 × 2 / 15 s           ≈  5 /s
//   votes     (immediate, once per council, spread over ~10 s) ............  35 × 2 / 10 s           ≈  7 /s (bursts)
//   phase-change snapshots (≤ 1 per 5 s) ..................................  36 / 5 s                ≈  7 /s
//   presence  (join / leave diffs; lobby only) ............................  n² / 2 ≈ 630 total over ~60 s ≈ 10 /s
//   ───────────────────────────────────────────────────────────────────────────────────────────────────────
//   steady-state ≈ 50–60 msgs/s, short peaks ≈ 70 — under the 100/s ceiling with margin.
//   With ≤ 20 players the intervals drop to 1 s / 2 s (snapshot / report) for snappier updates.
//
// Clients never trust their own clock for phase timing: snapshots carry the host's `now` and `endsAt`
// (Date.now() domain), clients estimate the offset and interpolate the countdown locally.
import type { BloomKind, House, VillageRequest } from '../minigames/types';

export const PROTOCOL_VERSION = 1;
export const DOWN_EVENT = 'm';
export const UP_EVENT = 'u';
export const downTopic = (code: string) => `wtr-grove-${code}`;
export const upTopic = (code: string) => `wtr-grove-${code}-up`;

/** host snapshot cadence, scaled with class size to respect the message budget above */
export const snapInterval = (players: number) => (players <= 20 ? 1000 : 1500);
/** player report cadence */
export const reportInterval = (players: number) => (players <= 20 ? 2000 : 3000);

export type Phase = 'lobby' | 'intro' | 'day' | 'council' | 'night' | 'collapse' | 'ended';
export type VoteId = 'unseal' | 'weave' | 'champion' | 'feed';
export type VoteChoice = 'yes' | 'no';
export type WorthChoice = 'yes' | 'no' | 'unsure';
export type Tone = 'info' | 'silver' | 'danger' | 'good';

/** compact roster row: [id, name, house, totalScore, tungsten, flags, online(1|0)]
 *  flags: 'S' smuggled tungsten · 'C' Silver Champion · 'L' leapt · 'F' fell (failed leap) · 'B' bot */
export type RosterRow = [string, string, House, number, number, string, 0 | 1];

export interface VoteSnap {
  id: VoteId;
  /** night number 1..4 */
  night: number;
  q: string;
  /** what YES / NO mean (shown under the buttons) */
  yesText: string;
  noText: string;
  yes: number;
  no: number;
  /** eligible voters (online players) */
  of: number;
  open: boolean;
  result?: VoteChoice;
  /** headline when resolved */
  headline?: string;
  sub?: string;
}

export interface FinalSnap {
  stood: boolean;
  integrity: number;
  /** per player id: [base, bonus, leapPenalty, harmonyBonus, final, rank] */
  scores: Record<string, [number, number, number, number, number, number]>;
  houses: Record<House, number>;
  totalTungsten: number;
  totalGiven: number;
  worthOpen: boolean;
  worth: Record<WorthChoice, number>;
}

export interface Snapshot {
  v: number;
  code: string;
  seq: number;
  /** host Date.now() at send time (clock sync) */
  now: number;
  phase: Phase;
  day: number;
  days: number;
  /** host-clock ms timestamp when the phase ends (0 = untimed) */
  endsAt: number;
  paused: boolean;
  /** integrity 0..100 as the PHONES should display it (propaganda may lie) */
  integ: number;
  avail: boolean;
  legal: boolean;
  growth: number;
  propaganda: boolean;
  champion: string | null;
  vote: VoteSnap | null;
  req: VillageRequest[];
  roster: RosterRow[];
  houses: Record<House, number>;
  /** latest few public feed lines (plain text) */
  feed: string[];
  final: FinalSnap | null;
  /** ids removed by the host */
  kicked: string[];
}

export interface AnnounceMsg {
  t: 'ann';
  title: string;
  body?: string;
  tone?: Tone;
  /** only for this player id (otherwise everyone) */
  to?: string;
}

/** host → players */
export type DownMsg =
  | { t: 'snap'; s: Snapshot }
  | AnnounceMsg
  | { t: 'kick'; id: string }
  | { t: 'collapse'; windowMs: number; endsAt: number; now: number }
  | { t: 'bye' };

export interface StatsReport {
  /** device score (current session) */
  s: number;
  /** infusions this session */
  i: number;
  /** harvested violet, red, blue */
  h: [number, number, number];
  /** requests delivered */
  d: number;
  p: number;
  hf: number;
}

/** players → host */
export type UpMsg =
  | { t: 'join'; id: string; sid: string; name: string; v: number }
  | ({ t: 'rep'; id: string; sid: string; vote?: [VoteId, VoteChoice]; leap?: 0 | 1; worth?: WorthChoice } & StatsReport)
  | { t: 'inf'; id: string; sid: string; total: number; legal: boolean }
  | { t: 'vote'; id: string; vid: VoteId; c: VoteChoice }
  | { t: 'leap'; id: string; ok: 0 | 1 }
  | { t: 'worth'; id: string; c: WorthChoice }
  | { t: 'leave'; id: string };

export type AnyMsg = DownMsg | UpMsg;

export const HOUSES: House[] = ['violet', 'red', 'blue'];
export const HOUSE_INFO: Record<House, { name: string; short: string; motto: string; color: string; bloom: BloomKind }> = {
  violet: { name: 'House of the Violet Heart', short: 'Violet Heart', motto: 'Healers of failing hearts', color: '#b79cff', bloom: 'violet' },
  red: { name: 'House of the Red Span', short: 'Red Span', motto: 'Builders of bridges and platforms', color: '#ff7a6b', bloom: 'red' },
  blue: { name: 'House of the Blue Mend', short: 'Blue Mend', motto: 'Healers who close wounds', color: '#6fb6ff', bloom: 'blue' },
};

export function isUpMsg(m: any): m is UpMsg {
  return !!m && typeof m === 'object' && typeof m.t === 'string' && typeof m.id === 'string' && m.id.length <= 40;
}
export function isDownMsg(m: any): m is DownMsg {
  return !!m && typeof m === 'object' && typeof m.t === 'string';
}
