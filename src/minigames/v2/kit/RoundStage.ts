// RoundStage: the shared minigame frame plus what a game needs to be played as a class round:
//   · a round clock (solo: starts after Begin; class round: the moment everybody agreed on, and it never pauses)
//   · a 3-2-1 count-in and live class standings
// Used by the festival's booths (src/festival/games) and the games a class can play anywhere (src/together/play).
import { clamp, el, sfx } from '../../shared/util';
import type { MgId } from '../../prefs';
import type { LiveRound } from './round';
import { Stage, type HowTo } from './Stage';
import '../round.css';

export interface RoundStageOptions {
  id: string;
  chapter: string;
  title: string;
  epigraph: string;
  how: HowTo[];
  tone?: 'amber' | 'silver';
  live?: LiveRound;
  /** seconds between Begin and the start of a solo round */
  lead?: number;
  /** heading over the standings */
  boardTitle?: string;
  /** standings for a game played side by side: show what the circle has made together */
  together?(rows: { score: number }[]): string;
}

export class RoundStage extends Stage {
  /** seconds since the round began (negative during the count-in) */
  time: number;
  /** the class round this game belongs to, if any */
  readonly round: LiveRound | null;
  private ready: HTMLDivElement;
  private num: HTMLDivElement;
  private board: HTMLDivElement;
  private count = 99;
  private boardT = 0;
  private reportT = 0;
  private told = -1;
  private closed = false;
  private offs: (() => void)[] = [];

  constructor(private ro2: RoundStageOptions) {
    super({ id: ro2.id as unknown as MgId, chapter: ro2.chapter, title: ro2.title, epigraph: ro2.epigraph, how: ro2.how, tone: ro2.tone });
    this.round = ro2.live ?? null;
    this.time = -(ro2.lead ?? 3.2);
    this.num = el('div', 'num');
    this.ready = el('div', 'ff-ready');
    this.ready.append(this.num);
    this.board = el('div', 'ff-board');
    this.root.append(this.board, this.ready);
    if (this.round) {
      this.root.classList.add('ff-live');
      this.board.classList.add('show');
      // the lobby already said how to play: straight to the count-in
      this.root.querySelector('.m2-intro')?.classList.add('gone');
      this.begin();
    }
  }

  /** a class round can't be paused: the menu opens, the round goes on */
  override setPaused(p: boolean) {
    super.setPaused(p);
    if (!p) return;
    const menu = this.root.querySelector('.m2-pause');
    menu?.querySelector('[data-a="classic"]')?.remove();
    const note = menu?.querySelector('.note');
    if (note) note.textContent = this.round ? 'The round goes on without you: your classmates are still playing.' : '';
    const skip = menu?.querySelector('[data-a="skip"]');
    if (skip) skip.textContent = this.round ? 'Leave the round' : 'Leave the game';
  }

  /** advance the round clock; returns the seconds of play that passed */
  tick(dt: number) {
    if (!this.started) return 0;
    let d = dt;
    if (this.round) {
      const t = -this.round.untilStart();
      d = clamp(t - this.time, 0, 0.25);
      this.time = Math.max(this.time, t);
    } else this.time += dt;
    // 3 · 2 · 1
    const n = Math.ceil(-this.time - 0.15);
    if (n !== this.count) {
      const was = this.count;
      this.count = n;
      const on = n >= 1 && n <= 3;
      this.ready.classList.toggle('show', on || (n > 3 && !!this.round));
      if (on) {
        this.num.textContent = String(n);
        this.num.classList.remove('pop');
        void this.num.offsetWidth;
        this.num.classList.add('pop');
        sfx('countdown_tick', { volume: 0.4 });
      } else if (n > 3) this.num.textContent = this.round ? String(n) : '';
      if (n <= 0 && was > 0 && was < 90) sfx('round_start', { volume: 0.35 });
    }
    return this.time > 0 ? Math.min(d, this.time) : 0;
  }

  /** class round: tell the others how it's going, and redraw the standings */
  standings(dt: number, score: number, done = false, unit = '') {
    const L = this.round;
    if (!L) return;
    // a couple of seconds apart, and only when there's something new to say
    const v = Math.round(score);
    if (!this.closed && (done || ((this.reportT -= dt) <= 0 && v !== this.told))) {
      this.reportT = 2;
      this.told = v;
      this.closed = done;
      L.report(v, done);
    }
    if ((this.boardT -= dt) > 0 && !done) return;
    this.boardT = 0.5;
    const rows = L.board().map((r) => (r.me ? { ...r, score: Math.max(r.score, Math.round(score)) } : r)).sort((a, b) => b.score - a.score);
    const made = this.ro2.together?.(rows);
    this.board.replaceChildren(
      el('div', 'bt', this.ro2.boardTitle ?? 'The circle'),
      ...(made ? [el('div', 'made', made)] : []),
      ...rows.slice(0, 8).map((r, i) => {
        const row = el('div', `row${r.me ? ' me' : ''}${r.online === false ? ' off' : ''}${r.team === undefined ? '' : ` t${r.team}`}`);
        const nm = el('span', 'nm'), rk = el('span', 'r'), sc = el('span', 'sc');
        rk.textContent = made ? '·' : String(i + 1);
        nm.textContent = r.name;
        sc.textContent = `${r.score}${unit}`;
        row.append(rk, nm, sc);
        return row;
      }),
    );
  }

  /** something to undo when the game closes */
  onClose(fn: () => void) {
    this.offs.push(fn);
  }

  override destroy() {
    super.destroy();
    for (const f of this.offs.splice(0)) {
      try {
        f();
      } catch (e) {
        console.warn('[minigames] game teardown', e);
      }
    }
  }
}
