// Shared shapes for minigames that a class can play as a round (the festival's booths, and src/together/play).
export interface BoardRow {
  id: string;
  name: string;
  score: number;
  me?: boolean;
  /** tug-of-vine side */
  team?: 0 | 1;
  done?: boolean;
  online?: boolean;
}

/** a class round: everyone plays the same seed from the same moment */
export interface LiveRound {
  seed: number;
  /** seconds until the round starts (negative once it has) */
  untilStart(): number;
  /** tell the class how you're doing (throttled by the caller) */
  report(score: number, done: boolean, extra?: number): void;
  board(): BoardRow[];
  team?: 0 | 1;
  /** tug-of-vine: where the knot is, -1..1 (toward team 1 = positive) */
  rope?(): number;
}

export interface GameResult {
  score: number;
  /** 0..3 leaves */
  grade: number;
  skipped: boolean;
  /** for the host's reaction: e.g. longest run, council-basket throws, won / lost */
  detail: Record<string, number>;
}
