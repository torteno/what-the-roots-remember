// The booths: a word from whoever runs the game, a choice of who to play with, then the game, then their verdict.
import type { Npc } from '../../story/npcs';
import { recordChoice } from '../../story/state';
import type { Festival } from '../festival';
import { playDrums } from './drums';
import { playToss } from './toss';
import { playTug } from './tug';
import type { GameId, GameOpts, GameResult } from './types';

const PLAY: Record<GameId, (f: Festival, o: GameOpts) => Promise<GameResult>> = { drums: playDrums, toss: playToss, tug: playTug };

const HELLO: Record<GameId, string[]> = {
  drums: ['My father taught me on these. Three drums, one heart, he’d say.', 'The new ones have silver in the skins. They sound… very good. They sound the same every time.'],
  toss: ['You have to get the lantern in the basket! That one’s the Council’s basket. It’s worth loads.', 'It moves. Tobin says it doesn’t but it does.'],
  tug: ['Three against three. You’re on the left.', 'I used to be bad at this, if you can believe it.'],
};
const AGAIN: Record<GameId, string[]> = {
  drums: ['Again? Good. My hands don’t get sore any more. I keep checking.', 'Sit down. The drums are still warm.'],
  toss: ['Again! Again!', 'You can’t throw from past the stones. That’s the only rule. Wren made it up.'],
  tug: ['Back for more?', 'I could do this all night. I think I might have to.'],
};
const VERDICT: Record<GameId, [string, string, string, string]> = {
  drums: ['You’ll find it. It took me ten winters. It took the drums one night.', 'Not bad! You were listening. Most people don’t.', 'That’s it. That’s how it used to sound.', 'Did you feel that? Right before the end? That was ours. Nobody else was playing that.'],
  toss: ['The wind cheats. It’s not your fault.', 'That was pretty good for a grown-up!', 'Whoa.', 'Can you teach me? Not the Council one. The hard ones.'],
  tug: ['Up you get. No shame in it. You’re only tired. I remember tired.', 'Close! You had me, for a moment. Before the pinch.', 'Ha! Good. Good! …You’re sweating. I’d forgotten people did that.', 'Nobody’s ever pulled me over before. Not since. Do it again some time?'],
};

/** The end of a conversation asks for the mouse back, and that request can land after the game has let it go (which
 *  would leave a mouse player with no cursor). Keep it free for as long as the booth needs it. */
async function withPointer<T>(fn: () => Promise<T>): Promise<T> {
  const free = () => {
    if (document.pointerLockElement) document.exitPointerLock();
  };
  free();
  document.addEventListener('pointerlockchange', free);
  try {
    return await fn();
  } finally {
    document.removeEventListener('pointerlockchange', free);
  }
}

export async function playBooth(f: Festival, id: GameId, host: Npc, first: boolean): Promise<GameResult | null> {
  const s = f.s;
  const opts: GameOpts = {};
  let go = true, together = false;
  await s.talk(host, async () => {
    if (first) for (const t of HELLO[id]) await s.say(host, t);
    else await s.say(host, AGAIN[id][Math.floor(Math.random() * AGAIN[id].length)]);
    if (id === 'toss' && first) await s.say(f.cast.tobin, 'It doesn’t move! It’s just good at it!');
    s.holdFraming = true;
    const here = f.net?.others() ?? 0, wait = f.net?.waiting(id) ?? [];
    type Way = 'solo' | 'class' | 'no';
    const menu: { way: Way; text: string; note?: string }[] = [{ way: 'solo', text: 'Let’s play.' }, { way: 'no', text: 'Not now.' }];
    const mates = { way: 'class' as Way, text: wait.length ? `Join ${wait.slice(0, 2).join(' and ')}${wait.length > 2 ? ' and the others' : ''}.` : 'Play with classmates.', note: wait.length ? '(waiting now)' : `(${here} here)` };
    if (here || wait.length) menu[0].text = 'Play alone.';
    if (wait.length) menu.unshift(mates);
    else if (here) menu.splice(1, 0, mates);
    const way = menu[await s.choose(menu.map(({ text, note }) => ({ text, note })))]?.way ?? 'no';
    if (way === 'no') {
      go = false;
      return;
    }
    together = way === 'class';
    if (id === 'tug' && !together) {
      // the Crier leans in with an offer
      s.holdFraming = false;
      await s.say('The Crier', 'Psst. Cultivator. A pinch before the bout? Tamsin has one. Everybody has one.');
      s.holdFraming = true;
      const p = await s.choose([{ text: 'Go on, then.', note: '(take the silver)', tone: 'silver' }, { text: 'I’ll pull on my own.', note: '(play fair)' }]);
      opts.silver = p === 0;
      recordChoice('fest_tug', p === 0 ? 'silver' : 'fair');
    }
  }, { approach: false });
  if (!go) return null;

  let res: GameResult | null = null;
  if (together && f.net) {
    const r = await s.minigame(() => withPointer(() => f.net!.lobby(id, (round) => PLAY[id](f, { live: round }))));
    res = r === 'solo' ? await s.minigame(() => withPointer(() => PLAY[id](f, opts))) : r;
  } else res = await s.minigame(() => withPointer(() => PLAY[id](f, opts)));
  s.dir.track = null;
  s.dir.release(0.9);
  if (!res || res.skipped) return null;
  f.grove.setEffigy(1.5);
  const silverWin = id === 'tug' && res.detail.silver && res.detail.won;
  await s.talk(host, async () => {
    if (silverWin) {
      await s.say(host, 'There! See? Easy.');
      await s.say(host, '…It’s always easy.');
    } else await s.say(host, VERDICT[id][res!.grade]);
  }, { approach: false });
  return res;
}
