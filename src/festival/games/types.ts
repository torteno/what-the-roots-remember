// Shared shapes for the three festival games (solo and Class Mode).
import type { LiveRound } from '../../minigames/v2/kit/round';
export type { BoardRow, GameResult, LiveRound } from '../../minigames/v2/kit/round';

export type GameId = 'drums' | 'toss' | 'tug';

export interface GameOpts {
  live?: LiveRound;
  /** solo tug-of-vine: you accepted the pinch of silver */
  silver?: boolean;
  /** a drum voice (low / mid / high) */
  drum?(kind: 'low' | 'mid' | 'high', v?: number): void;
}
