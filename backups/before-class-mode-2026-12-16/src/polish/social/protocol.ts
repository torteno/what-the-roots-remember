// CLASS CHAT & EMOTES — network protocol (Story Together).
//
// Rides on the Class Mode transports (src/multiplayer/transport) on channels of its own:
// createTransport(socialKey(code), …) gives `wtr-grove-social-<CODE>` (downlink) and `-up` (uplink), so it can never
// disturb the Story Together room on `wtr-grove-story-<CODE>`. The projector is the relay and the moderator: students
// send to it, it checks every message (in the roster? too fast? the filter, the teacher's chat setting) and broadcasts
// what passes, in small batches. Names and lantern colours come from the projector's roster, never from the sender.
//
// Message budget (Supabase free tier ≈ 100 msgs/s, every delivery counts), 35 students, on top of Story Together's
// steady ≈ 50/s:
//   uplink    one message per chat line or emote. The per-student limits below hold a sustained flood to ≈ 12/s.
//   downlink  one batch per 0.4–0.9 s, and only when something happened: ≈ 0 while the class is quiet, ≤ 40–45/s at the
//             very busiest. Plus a state beat every 10 s (≈ 3.5/s) so late or lossy devices learn the chat setting.
import type { Bloom } from '../../together/blooms';

export const S_VERSION = 1;
/** the transport "code" for a class's chat channel */
export const socialKey = (code: string) => `social-${code}`;

/** what the teacher allows: typed messages + quick phrases, quick phrases only, or no chat */
export type ChatMode = 'open' | 'phrases' | 'off';
export interface SState {
  chat: ChatMode;
  emotes: boolean;
}
export const DEFAULT_STATE: SState = { chat: 'open', emotes: true };

export const EMOTES = [
  { id: 'wave', label: 'Hello!' },
  { id: 'here', label: 'Over here!' },
  { id: 'follow', label: 'Follow me' },
  { id: 'wait', label: 'Wait for me' },
  { id: 'thanks', label: 'Thank you' },
  { id: 'cheer', label: 'Yes!' },
  { id: 'laugh', label: 'Ha ha' },
  { id: 'sad', label: 'Oh no…' },
] as const;
export type EmoteId = (typeof EMOTES)[number]['id'];
export const isEmote = (e: unknown): e is EmoteId => EMOTES.some((x) => x.id === e);
export const emoteLabel = (e: EmoteId) => EMOTES.find((x) => x.id === e)?.label ?? '';

/** quick phrases: the only chat when the teacher picks "Phrases", and one tap away otherwise */
export const PHRASES = [
  'Hi everyone!',
  'Where is everyone?',
  'On my way',
  'Come and help!',
  'Wait for me',
  'Thank you!',
  'Well done!',
  'Good luck!',
  'I’m stuck',
  'That was beautiful',
] as const;
/** "I'm stuck" is highlighted on the projector so the teacher can go and help */
export const STUCK_PHRASE = 8;

export const MAX_CHAT = 90;

/** a chat line as the class sees it */
export interface SMsg {
  /** message id (host-assigned) */
  mid: string;
  /** sender's player id */
  id: string;
  /** sender's name and lantern, from the projector's roster */
  n: string;
  b: Bloom;
  /** the text (for a quick phrase, PHRASES[q]) */
  m: string;
  q?: number;
  /** host clock, ms */
  at: number;
  /** the sender's own key for it, so their device can confirm its pending copy */
  c?: string;
}

export type Reject = 'off' | 'phrases' | 'rude' | 'link' | 'digits' | 'fast' | 'repeat' | 'empty' | 'away';

export type SItem =
  | { k: 'm'; m: SMsg }
  | { k: 'e'; id: string; n: string; b: Bloom; e: EmoteId }
  /** the teacher hid a message */
  | { k: 'x'; mid: string }
  /** a message from `to` was not passed on */
  | { k: 'no'; to: string; c: string; why: Reject };

/** host → students */
export type SDown =
  | { t: 'sb'; v: number; s: SState; it: SItem[] }
  /** recent history (an answer to 'hi'; everyone may merge it) */
  | { t: 'sh'; v: number; s: SState; hist: SMsg[] };

/** students → host */
export type SUp =
  | { t: 'say'; id: string; c: string; m?: string; q?: number }
  | { t: 'emo'; id: string; e: EmoteId }
  | { t: 'hi'; id: string };

export function isSUp(m: any): m is SUp {
  return !!m && typeof m === 'object' && (m.t === 'say' || m.t === 'emo' || m.t === 'hi') && typeof m.id === 'string' && m.id.length <= 40;
}
export function isSDown(m: any): m is SDown {
  return !!m && typeof m === 'object' && (m.t === 'sb' || m.t === 'sh') && m.v === S_VERSION && !!m.s;
}

// ------------------------------------------------------------------------------------------------ limits
/** token bucket: `cap` at once, refilled at `perSec` */
export class Bucket {
  private tokens: number;
  private last = Date.now();
  constructor(
    private cap: number,
    private perSec: number,
  ) {
    this.tokens = cap;
  }
  private fill() {
    const now = Date.now();
    this.tokens = Math.min(this.cap, this.tokens + ((now - this.last) / 1000) * this.perSec);
    this.last = now;
  }
  take() {
    this.fill();
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/** a device's own limits (a little stricter than the projector's, so honest devices never see a refusal) */
export const CLIENT_LIMITS = { chat: [4, 1 / 3] as const, emote: [5, 1 / 1.1] as const };
export const HOST_LIMITS = { chat: [5, 1 / 2.5] as const, emote: [6, 1] as const };
