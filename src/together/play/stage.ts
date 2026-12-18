// The frame for a game a class can play anywhere: the shared round frame (src/minigames/v2/kit/RoundStage) on a
// painted backdrop of its own, so it runs the same in the story, on the class room screen and in the lobby.
import { FloatTexts, Particles } from '../../minigames/shared/fx';
import { clamp, el } from '../../minigames/shared/util';
import type { GameResult, LiveRound } from '../../minigames/v2/kit/round';
import { RoundStage } from '../../minigames/v2/kit/RoundStage';
import type { HowTo, ResultCard2 } from '../../minigames/v2/kit/Stage';
import type { PlayGame } from '../fest';

export interface PlayOpts {
  live?: LiveRound;
}

export interface PlayStageOptions {
  id: PlayGame;
  title: string;
  place: string;
  epigraph: string;
  how: HowTo[];
  seconds: number;
  tone?: 'amber' | 'silver';
  live?: LiveRound;
  together?(rows: { score: number }[]): string;
  /** what the number in the corner is called */
  unit: string;
}

export class PlayStage extends RoundStage {
  readonly fx = new Particles();
  readonly floats = new FloatTexts();
  readonly seed: number;
  over = false;
  private timeEl: HTMLElement;
  private scoreEl: HTMLElement;
  private timeChip: HTMLElement;
  private shown = '';

  constructor(readonly p: PlayStageOptions) {
    super({ id: p.id, chapter: p.place, title: p.title, epigraph: p.epigraph, how: p.how, tone: p.tone, live: p.live, lead: 2.6, together: p.together });
    this.root.classList.add('tp-stage', `tp-${p.id}`);
    this.seed = (p.live?.seed ?? Math.floor(Math.random() * 1e6)) % 99991;
    const score = el('div', 'm2-chip'), time = el('div', 'm2-chip');
    score.innerHTML = `<span class="l">${p.unit}</span><b>0</b>`;
    time.innerHTML = '<span class="l">Time</span><b></b>';
    this.hud.append(score, time);
    this.scoreEl = score.querySelector('b')!;
    this.timeEl = time.querySelector('b')!;
    this.timeChip = time;
  }

  /** seconds of play left */
  get left() {
    return Math.max(0, this.p.seconds - Math.max(0, this.time));
  }
  /** the round is on: counted in, not over, not paused */
  get playing() {
    return this.started && !this.over && !this.paused && this.time > 0;
  }

  /** chips, standings, effects: once a frame */
  show(dt: number, score: string | number, live = Number(score)) {
    const k = `${score}|${Math.ceil(this.left)}`;
    if (k !== this.shown) {
      this.shown = k;
      this.scoreEl.textContent = String(score);
      this.timeEl.textContent = `${Math.ceil(this.left)} s`;
      this.timeChip.classList.toggle('warn', this.left <= 10 && this.time > 0);
    }
    this.fx.scale = clamp(this.h / 800, 0.6, 1.4);
    if (!this.over) this.standings(dt, live);
  }

  /** the end: last score to the class, the result card, then the answer for whoever opened the game */
  async end(score: number, grade: number, card: Omit<ResultCard2, 'grade'>, skipped: boolean, detail: Record<string, number> = {}): Promise<GameResult> {
    this.over = true;
    this.coach('');
    this.standings(9, score, true);
    if (skipped) {
      this.destroy();
      return { score, grade: 0, skipped: true, detail };
    }
    await new Promise((r) => setTimeout(r, 900));
    await this.finish({ ...card, grade }, this.round ? 8000 : 15000);
    return { score, grade, skipped: false, detail };
  }
}
