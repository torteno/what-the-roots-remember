// What each class game is called and says about itself. Small on purpose: the projector, the panel and the lobby read
// this without loading the games themselves.
import type { PlayGame, RoundGame } from '../fest';

export interface GameInfo {
  title: string;
  /** one line under the title */
  line: string;
  /** said on the circle's card, before a round */
  how: string;
  /** what a score is */
  suffix?: string;
  /** made together, rather than won */
  coop?: boolean;
  seconds: number;
  /** a small drawing for the tile (24 × 24) */
  art: string;
}

const svg = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const GAME_INFO: Record<RoundGame, GameInfo> = {
  cairn: {
    title: 'Stack the Cairn', line: 'Balance stones. Every one joins the class cairn.', coop: true, seconds: 60,
    how: 'Everyone stacks their own pile from the same stones. What’s still standing after a minute is added up, and goes on the class cairn.',
    art: svg('<ellipse cx="12" cy="19" rx="8" ry="2.6"/><ellipse cx="12.6" cy="14" rx="5.8" ry="2.4"/><ellipse cx="11.4" cy="9.4" rx="4" ry="2.1"/><ellipse cx="12.4" cy="5.6" rx="2.3" ry="1.6"/>'),
  },
  skip: {
    title: 'Skipping Stones', line: 'Hold, let go, then tap as it kisses the water.', seconds: 60,
    how: 'A minute at the river. The same water and the same lanterns for everybody. Most skips wins.',
    art: svg('<path d="M3 9c2.6-4.6 4.6-4.6 6.4 0M9.4 9c1.6-3.2 3.2-3.2 4.6 0"/><ellipse cx="18" cy="6.4" rx="2.6" ry="1.1"/><path d="M2.5 14.5h7M12 14.5h9.5M5 18.5h11M18.5 18.5h2"/>'),
  },
  echo: {
    title: 'Echo Stones', line: 'The cave sings a phrase. Sing it back, together.', coop: true, seconds: 70,
    how: 'The same phrases for everybody, one note longer each time. Every note you answer counts for the whole circle.',
    art: svg('<path d="M5 20 4 12l2.4-6L9 12l-.6 8M15 20l-.8-9L17 4l3 7-1 9M9 20l.4-6L12 10l2.4 4 .4 6M2.5 20h19"/>'),
  },
  flies: {
    title: 'Firefly Lanterns', line: 'Lead them gently. Chasing never works.', seconds: 60,
    how: 'The same meadow and the same gusts for everybody. Fill the lantern that is open; a big group counts for more.',
    art: svg('<path d="M8 7h8v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2zM9.5 7V5.5a2.5 2.5 0 0 1 5 0V7M7 19h10"/><circle cx="11" cy="14" r=".6" fill="currentColor"/><circle cx="13.4" cy="11" r=".6" fill="currentColor"/><circle cx="4" cy="11" r=".6" fill="currentColor"/><circle cx="20" cy="8.5" r=".6" fill="currentColor"/>'),
  },
  breath: {
    title: 'One Breath', line: 'Breathe with the Mother Tree. Nothing to win.', coop: true, suffix: '%', seconds: 62,
    how: 'Hold to breathe in, let go to breathe out. The closer you keep to the tree, and to each other, the higher the light climbs.',
    art: svg('<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="6" opacity=".7"/><circle cx="12" cy="12" r="9.2" opacity=".4"/>'),
  },
  drums: { title: 'Drum Circle', line: 'At the Silver Festival.', how: '', seconds: 50, art: svg('<ellipse cx="12" cy="7" rx="7" ry="2.6"/><path d="M5 7v9c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V7M5 8l4.6 10M19 8l-4.6 10"/>') },
  toss: { title: 'Lantern Toss', line: 'At the Silver Festival.', how: '', seconds: 45, art: svg('<path d="M8 8h8l1 8H7zM10 8V6h4v2"/>') },
  tug: { title: 'Tug-of-Vine', line: 'At the Silver Festival.', how: '', seconds: 40, art: svg('<path d="M2 12c3-3 5 3 8 0s5 3 8 0 3 0 4 0M12 8v8"/>') },
};

export const PLAY_GAMES: PlayGame[] = ['cairn', 'skip', 'echo', 'flies', 'breath'];
export const isPlayGame = (g: RoundGame): g is PlayGame => (PLAY_GAMES as RoundGame[]).includes(g);
