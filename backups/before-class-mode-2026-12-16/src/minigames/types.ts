// MINIGAMES API CONTRACT (owned by the Minigames agent; consumed by Story + Multiplayer).
// Story minigames are full-screen 2D overlays mounted on document.body above the 3D canvas.
// Each `run*` resolves when the player finishes (or skips). They must work with mouse, touch and keyboard.

export interface MinigameBase {
  /** true if completed (skipping counts as success with score 0 — story must never soft-lock) */
  success: boolean;
  score: number;
  seconds: number;
  skipped?: boolean;
}

export interface ResonanceResult extends MinigameBase {
  fragments: number;
  shattered: number;
}
export interface CultivationResult extends MinigameBase {
  /** 0..1 how much tungsten the player chose to mix in (0 only possible when mode === 'natural') */
  tungstenDose: number;
  /** 0..1 */
  bloomQuality: number;
}
export interface RootWeaveResult extends MinigameBase {
  strandsUsed: number;
  moves: number;
}

export interface MinigameApi {
  /** Chapter II: chip tungsten fragments from a vein at the right resonance. */
  runResonance(opts?: { fragmentsNeeded?: number }): Promise<ResonanceResult>;
  /** Chapter I ('natural': slow, no tungsten) and Chapter III ('tungsten': dose choice, fast silver bloom). */
  runCultivation(opts: { mode: 'natural' | 'tungsten' }): Promise<CultivationResult>;
  /** Chapter IV: connect tungsten strands through the root network (difficulty 1..3). */
  runRootWeave(opts?: { difficulty?: 1 | 2 | 3 }): Promise<RootWeaveResult>;
  /** Chapter V: slow-motion leap timing prompt drawn over the 3D view. Resolves true on success. */
  runLeapPrompt(opts?: { windowMs?: number; label?: string }): Promise<boolean>;
}

// ---------------------------------------------------------------------------------------------
// CLASS MODE: the per-device 2D "Grove" game (wrapped with networking by the Multiplayer agent)

export type House = 'violet' | 'red' | 'blue';
export type BloomKind = 'violet' | 'red' | 'blue';

export interface GroveRules {
  /** current day 1..5 */
  day: number;
  phase: 'lobby' | 'day' | 'night' | 'council' | 'collapse' | 'ended';
  /** may the player infuse at all */
  tungstenAvailable: boolean;
  /** if false, infusing is "smuggling" (allowed, but the host flags you publicly) */
  tungstenLegal: boolean;
  /** global growth multiplier (e.g. 2 after the roots are woven) */
  growthMult: number;
  /** 0..1 shared Mother Tree integrity (for on-device visuals: wilting, silver tint) */
  treeIntegrity: number;
  /** ms timestamp (Date.now()) when the current phase ends, for the on-device countdown */
  phaseEndsAt: number;
}

export interface VillageRequest {
  id: string;
  house: House | 'any';
  kind: BloomKind;
  count: number;
  points: number;
  /** ms timestamp */
  expiresAt: number;
  label: string; // e.g. "Builders need 3 red blossoms"
}

export interface GroveStats {
  score: number;
  harvested: Record<BloomKind, number>;
  perfects: number;
  delivered: number;
  infusions: number;
  heartFails: number;
}

export interface GroveEventMap {
  harvest: { kind: BloomKind; perfect: boolean; points: number };
  deliver: { requestId: string; points: number };
  infuse: { total: number; legal: boolean };
  heartFail: Record<string, never>;
  score: { score: number };
}

export interface GroveGameOptions {
  name: string;
  house: House;
  /** if true the game runs its own requests generator (solo); otherwise requests come via setRequests */
  localRequests?: boolean;
  /** 'full' (default): the game draws its own lobby/night/council/collapse/end cards.
   *  'minimal': host-driven phases only dim + pause the field (Class Mode phones draw their own cards). */
  chrome?: 'full' | 'minimal';
  /** fraction of score lost when the LEAP fails (default 0.3; 0 = caller applies the penalty) */
  leapPenalty?: number;
}

/** Implemented by src/minigames/grove/GroveGame.ts */
export interface GroveGameApi {
  setRules(rules: Partial<GroveRules>): void;
  /** update the player's display name (presenter rename in Class Mode) */
  setName?(name: string): void;
  setRequests(reqs: VillageRequest[]): void;
  on<K extends keyof GroveEventMap>(type: K, fn: (e: GroveEventMap[K]) => void): () => void;
  readonly stats: GroveStats;
  /** show a big centred announcement on the device (vote results, events) */
  announce(title: string, body?: string, tone?: 'info' | 'silver' | 'danger' | 'good'): void;
  /** the tree is falling: run the LEAP QTE; resolves true on success */
  leap(windowMs?: number): Promise<boolean>;
  pause(paused: boolean): void;
  destroy(): void;
}
