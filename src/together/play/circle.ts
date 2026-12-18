// A circle of up to eight students gathering for a round, and the round itself once it's on. Used by the games that
// can be played anywhere (games.ts) and by the booths of the Silver Festival (src/festival/net.ts).
import { audio } from '../../audio';
import type { BoardRow, GameResult, LiveRound } from '../../minigames/v2/kit/round';
import { h } from '../../ui/dom';
import { BLOOM_INFO } from '../blooms';
import { teamOf, type FestSnap, type RoundGame } from '../fest';
import type { TogetherClient } from '../TogetherClient';
import '../../minigames/v2/round.css';

export const SEATS = 8;

export const nameIn = (c: TogetherClient, id: string) => c.snap?.roster.find((r) => r[0] === id)?.[1] ?? 'Someone';
export const colorIn = (c: TogetherClient, id: string) => {
  const b = c.snap?.roster.find((r) => r[0] === id)?.[2];
  return b ? BLOOM_INFO[b].css : '#f3c477';
};

export interface CircleOptions {
  g: RoundGame;
  title: string;
  /** what everybody will be doing, in a sentence or two */
  how: string;
  connected(): boolean;
  /** said while nobody else has sat down yet */
  alone(): string;
  /** hands back a way to close the card from outside (and null once it has closed) */
  hold?(close: (() => void) | null): void;
}

/** The lobby card: seats, Start now / Play alone / Step away. Resolves with the round, or how they left. */
export function gatherCircle(c: TogetherClient, o: CircleOptions): Promise<FestSnap | 'solo' | 'left'> {
  return new Promise((resolve) => {
    const seats = h('div.seats'), st = h('div.st', { role: 'status', 'aria-live': 'polite' });
    const go = h('button.btn.primary', { type: 'button', onclick: () => c.fest({ a: 'go' }) }, 'Start now') as HTMLButtonElement;
    const solo = h('button.btn', { type: 'button', onclick: () => end('solo') }, 'Play alone') as HTMLButtonElement;
    const leave = h('button.btn.ghost', { type: 'button', onclick: () => end('left') }, 'Step away') as HTMLButtonElement;
    const card = h('div.ff-lobby', { role: 'dialog', 'aria-modal': 'true', 'aria-label': `${o.title}, with your class` }, h('div.card.panel', h('div.k', 'With your class'), h('h2', o.title), h('p', o.how), seats, st, h('div.btns', leave, solo, go)));
    document.body.append(card);
    requestAnimationFrame(() => card.classList.add('show'));
    let n = 0, ended = false, shown = '', knocked = performance.now();
    const mine = () => (c.snap?.fest ?? []).find((r) => r.g === o.g && r.m.includes(c.id) && (r.on ? c.hostNow() < r.at - 300 : true)) ?? null;

    const end = (v: FestSnap | 'solo' | 'left') => {
      if (ended) return;
      ended = true;
      clearInterval(timer);
      off();
      window.removeEventListener('keydown', onKey, true);
      if (typeof v === 'string') c.fest({ a: 'leave' });
      card.classList.remove('show');
      setTimeout(() => card.remove(), 420);
      o.hold?.(null);
      resolve(v);
    };
    o.hold?.(() => end('left'));
    const draw = () => {
      if (ended) return;
      const on = o.connected();
      if (!on) st.textContent = 'The class room has gone quiet. You can still play alone.';
      const r = mine();
      if (r?.on) return end(r);
      // the knock may have been lost on the way: try again
      if (!r && performance.now() - knocked > 2500) {
        knocked = performance.now();
        c.fest({ a: 'join', g: o.g });
      }
      const m = r?.m ?? [c.id];
      if (m.length > n && n > 0) audio.sfx('sparkle', { volume: 0.45, pitch: 0.9 + n * 0.06 });
      n = m.length;
      const key = m.map((x) => x + nameIn(c, x)).join();
      if (key !== shown) {
        shown = key;
        seats.replaceChildren(...Array.from({ length: SEATS }, (_, i) => {
          const p = m[i];
          return p ? h('div.seat.on', { style: `--bc:${colorIn(c, p)}` }, h('i'), h('span', p === c.id ? 'You' : nameIn(c, p))) : h('div.seat', h('span', '·'));
        }));
      }
      go.disabled = n < 2;
      solo.style.display = n < 2 ? '' : 'none';
      if (!on) return;
      const left = r?.at ? Math.max(0, Math.ceil((r.at - c.hostNow()) / 1000)) : 0;
      st.textContent = n < 2 ? o.alone() : `Starting in ${left} s. There’s still room.`;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyQ' || e.code === 'Escape') end('left');
      else if ((e.code === 'Enter' || e.code === 'Space') && !(document.activeElement instanceof HTMLButtonElement && card.contains(document.activeElement))) {
        if (n >= 2) c.fest({ a: 'go' });
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    const off = c.events.on((e) => {
      if (e.k === 'snap' || e.k === 'status') draw();
    });
    const timer = window.setInterval(draw, 250);
    c.fest({ a: 'join', g: o.g });
    draw();
  });
}

/** Play a round that has started, keeping score with the others. */
export async function playRound(c: TogetherClient, r: FestSnap, play: (round: LiveRound) => Promise<GameResult>): Promise<GameResult> {
  // pin the start to this device's own clock, so later clock corrections can't nudge a round that's running
  const start = performance.now() + (r.at - c.hostNow());
  const teams = r.g === 'tug';
  let last = r, over = false;
  const board = (): BoardRow[] => {
    last = (c.snap?.fest ?? []).find((x) => x.k === r.k) ?? last;
    return last.m.map((m, i) => ({
      id: m, name: nameIn(c, m), score: last.sc[i] ?? 0, me: m === c.id, done: last.dn[i] === '1', online: last.dn[i] !== 'x',
      ...(teams ? { team: teamOf(r, m) } : {}),
    }));
  };
  const res = await play({
    seed: r.seed,
    untilStart: () => (start - performance.now()) / 1000,
    report: (score, done) => {
      if (over) return;
      over = done;
      c.fest({ a: 'score', k: r.k, v: score, d: done ? 1 : 0 });
    },
    board,
    team: teams ? teamOf(r, c.id) : undefined,
  });
  if (res.skipped) c.fest({ a: 'leave' });
  return res;
}
