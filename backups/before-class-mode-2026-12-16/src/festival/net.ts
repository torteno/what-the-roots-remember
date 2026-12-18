// Class Mode at the festival: finding the others, gathering at a booth, and keeping score together. Talks to the
// class room through the live TogetherClient (src/together); with no class, the festival never creates one of these.
import type { FestSnap } from '../together/fest';
import { teamOf } from '../together/fest';
import type { StoryLayer } from '../together/story/layer';
import type { TogetherClient } from '../together/TogetherClient';
import { BLOOM_INFO } from '../together/blooms';
import { audio } from '../audio';
import { esc, h } from '../ui/dom';
import type { Festival } from './festival';
import type { BoardRow, GameId, GameResult, LiveRound } from './games/types';

const TITLE: Record<GameId, string> = { drums: 'Drum Circle', toss: 'Lantern Toss', tug: 'Tug-of-Vine' };
const HOWTO: Record<GameId, string> = {
  drums: 'Everyone plays the same song at the same moment. Strike each drum as its ember lands. Best time wins.',
  toss: 'The same baskets and the same wind for everybody. Forty-five seconds. Most points wins.',
  tug: 'You’ll be dealt into two sides. Heave on the beat: the side that pulls better together takes the vine.',
};
const SEATS = 8;

export class FestNet {
  private offs: (() => void)[] = [];
  private card: HTMLElement | null = null;
  private close: (() => void) | null = null;
  private told = new Set<string>();

  /** the class this device is in, if it's connected and its shared moments are switched on */
  static connect(f: Festival): FestNet | null {
    const t = (window as unknown as { __together?: { client: TogetherClient; layer: StoryLayer } }).__together;
    return t && t.client.status === 'joined' && t.client.opts.moments ? new FestNet(f, t.client, t.layer) : null;
  }

  private constructor(
    private f: Festival,
    private c: TogetherClient,
    private layer: StoryLayer,
  ) {
    this.offs.push(c.events.on((e) => e.k === 'snap' && this.invite()));
  }

  private get rounds(): FestSnap[] {
    return this.c.snap?.fest ?? [];
  }
  private name(id: string) {
    return this.c.snap?.roster.find((r) => r[0] === id)?.[1] ?? 'Someone';
  }
  private css(id: string) {
    const b = this.c.snap?.roster.find((r) => r[0] === id)?.[2];
    return b ? BLOOM_INFO[b].css : '#f3c477';
  }
  private get connected() {
    return this.c.status === 'joined' && this.c.opts.moments;
  }

  /** classmates in the grove right now */
  others() {
    if (!this.connected || !this.c.snap) return 0;
    const g = this.f.site.c;
    return this.c.snap.roster.filter((r) => r[0] !== this.c.id && r[9] === 1 && r[3] === 2 && r[4] === 0 && !r[8].includes('W') && Math.hypot(r[5] - g.x, r[7] - g.z) < 60).length;
  }
  /** names already waiting at a booth */
  waiting(id: GameId): string[] {
    if (!this.connected) return [];
    return this.rounds.filter((r) => r.g === id && !r.on && r.m.length < SEATS).flatMap((r) => r.m).filter((x) => x !== this.c.id).map((x) => this.name(x));
  }

  /** somebody has sat down at a booth: let this player know, once */
  private invite() {
    const s = this.f.s;
    if (!this.f.arrived || s.minigameActive || s.dir.inCutscene || s.dlg.active) return;
    for (const r of this.rounds) {
      if (r.on || this.told.has(r.k) || r.m.includes(this.c.id) || !r.m.length) continue;
      this.told.add(r.k);
      this.layer.notice(`<b>${esc(this.name(r.m[0]))}</b> wants players for <b>${TITLE[r.g]}</b>. Go to the booth to join in.`, { kind: 'warm', ms: 11000 });
      audio.sfx('sparkle', { volume: 0.35 });
    }
  }

  /** The circle at a booth, then the round. null = stepped away; 'solo' = tired of waiting, play alone. */
  async lobby(id: GameId, play: (round: LiveRound) => Promise<GameResult>): Promise<GameResult | null | 'solo'> {
    const c = this.c;
    const r = await this.gather(id);
    if (typeof r === 'string') return r === 'solo' ? 'solo' : null;

    // pin the start to this device's own clock, so later clock corrections can't nudge a round that's running
    const start = performance.now() + (r.at - c.hostNow());
    let last = r, over = false;
    const board = (): BoardRow[] => {
      last = this.rounds.find((x) => x.k === r.k) ?? last;
      return last.m.map((m, i) => ({
        id: m, name: this.name(m), score: last.sc[i] ?? 0, me: m === c.id, done: last.dn[i] === '1', online: last.dn[i] !== 'x',
        ...(id === 'tug' ? { team: teamOf(r, m) } : {}),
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
      team: id === 'tug' ? teamOf(r, c.id) : undefined,
    });
    if (res.skipped) c.fest({ a: 'leave' });
    return res;
  }

  private gather(id: GameId): Promise<FestSnap | 'solo' | 'left'> {
    const c = this.c;
    return new Promise((resolve) => {
      const seats = h('div.seats'), st = h('div.st', { role: 'status', 'aria-live': 'polite' });
      const go = h('button.btn.primary', { type: 'button', onclick: () => c.fest({ a: 'go' }) }, 'Start now') as HTMLButtonElement;
      const solo = h('button.btn', { type: 'button', onclick: () => end('solo') }, 'Play alone') as HTMLButtonElement;
      const leave = h('button.btn.ghost', { type: 'button', onclick: () => end('left') }, 'Step away') as HTMLButtonElement;
      const card = h('div.ff-lobby', { role: 'dialog', 'aria-modal': 'true', 'aria-label': `${TITLE[id]}, with your class` }, h('div.card.panel', h('div.k', 'With your class'), h('h2', TITLE[id]), h('p', HOWTO[id]), seats, st, h('div.btns', leave, solo, go)));
      this.card = card;
      document.body.append(card);
      requestAnimationFrame(() => card.classList.add('show'));
      let n = 0, ended = false, shown = '', knocked = performance.now();
      const mine = () => this.rounds.find((r) => r.g === id && r.m.includes(c.id) && (r.on ? c.hostNow() < r.at - 300 : true)) ?? null;

      const end = (v: FestSnap | 'solo' | 'left') => {
        if (ended) return;
        ended = true;
        clearInterval(timer);
        off();
        window.removeEventListener('keydown', onKey, true);
        if (typeof v === 'string') c.fest({ a: 'leave' });
        card.classList.remove('show');
        setTimeout(() => card.remove(), 420);
        if (this.card === card) this.card = this.close = null;
        resolve(v);
      };
      this.close = () => end('left');
      const draw = () => {
        if (ended) return;
        if (!this.connected) st.textContent = 'The class room has gone quiet. You can still play alone.';
        const r = mine();
        if (r?.on) return end(r);
        // the knock may have been lost on the way: try again
        if (!r && performance.now() - knocked > 2500) {
          knocked = performance.now();
          c.fest({ a: 'join', g: id });
        }
        const m = r?.m ?? [c.id];
        if (m.length > n && n > 0) audio.sfx('sparkle', { volume: 0.45, pitch: 0.9 + n * 0.06 });
        n = m.length;
        const key = m.map((x) => x + this.name(x)).join();
        if (key !== shown) {
          shown = key;
          seats.replaceChildren(...Array.from({ length: SEATS }, (_, i) => {
            const p = m[i];
            return p ? h('div.seat.on', { style: `--bc:${this.css(p)}` }, h('i'), h('span', p === c.id ? 'You' : this.name(p))) : h('div.seat', h('span', '·'));
          }));
        }
        go.disabled = n < 2;
        solo.style.display = n < 2 ? '' : 'none';
        if (!this.connected) return;
        const left = r?.at ? Math.max(0, Math.ceil((r.at - c.hostNow()) / 1000)) : 0;
        const about = this.others();
        st.textContent = n < 2 ? (about ? `Calling to ${about === 1 ? 'your classmate' : `${about} classmates`} in the grove…` : 'Nobody else from your class is in the grove yet.') : `Starting in ${left} s. There’s still room.`;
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
      c.fest({ a: 'join', g: id });
      draw();
    });
  }

  dispose() {
    this.close?.();
    this.card?.remove();
    for (const o of this.offs.splice(0)) o();
  }
}
