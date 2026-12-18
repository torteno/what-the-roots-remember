// Opening one of the games that can be played anywhere: the circle's card first (with whoever turns up, or alone), then
// the round. The same from a place in the story, the Together panel, the lobby and the class waiting room.
import { audio } from '../../audio';
import type { GameResult, LiveRound } from '../../minigames/v2/kit/round';
import { toast } from '../../ui/overlay';
import type { PlayGame } from '../fest';
import type { TogetherClient } from '../TogetherClient';
import { gatherCircle, playRound } from './circle';
import { GAME_INFO } from './info';

const LOAD: Record<PlayGame, () => Promise<(o: { live?: LiveRound }) => Promise<GameResult>>> = {
  cairn: () => import('./cairn').then((m) => m.playCairn),
  skip: () => import('./skip').then((m) => m.playSkip),
  echo: () => import('./echo').then((m) => m.playEcho),
  flies: () => import('./flies').then((m) => m.playFlies),
  breath: () => import('./breath').then((m) => m.playBreath),
};

/** classmates who could answer a call to play: connected, and not at the end of the class */
export const classmates = (c: TogetherClient) => c.snap?.roster.filter((r) => r[0] !== c.id && r[9] === 1).length ?? 0;

let playing = false;
/** a game or its card is open on this device */
export const isPlaying = () => playing;

/** null = they stepped away before it began */
export async function playWithClass(c: TogetherClient, g: PlayGame): Promise<GameResult | null> {
  if (playing) return null;
  playing = true;
  try {
    const ready = LOAD[g](); // (starts loading while the circle gathers)
    ready.catch(() => undefined);
    const info = GAME_INFO[g];
    let round: Awaited<ReturnType<typeof gatherCircle>> = 'solo';
    if (c.status === 'joined') {
      audio.sfx('ui_confirm', { volume: 0.5 });
      round = await gatherCircle(c, {
        g, title: info.title, how: info.how,
        connected: () => c.status === 'joined',
        alone: () => {
          const n = classmates(c);
          return n ? `Calling to ${n === 1 ? 'your classmate' : `${n} classmates`}, wherever they are in the story…` : 'Nobody else from your class is here yet.';
        },
      });
      if (round === 'left') return null;
    }
    const play = await ready;
    const res = typeof round === 'string' ? await play({}) : await playRound(c, round, (live) => play({ live }));
    if (g === 'cairn' && res.score > 0) c.add('stones', { i: res.score });
    return res;
  } catch (e) {
    console.warn('[together] game', g, e);
    toast('That game couldn’t open just now.', 'info', '', 4000);
    return null;
  } finally {
    playing = false;
  }
}
