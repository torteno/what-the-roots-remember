// FestStage: the shared minigame frame (intro card, HUD, coach line, pause, graded result), laid over the living
// grove instead of a painted backdrop. Adds what the festival games need on top of it:
//   · a round clock (solo: starts after Begin; class round: the moment everybody agreed on, and it never pauses)
//   · a 3-2-1 count-in, live class standings, world → screen projection, and a director camera held for the game
import * as THREE from 'three';
import { getEngine } from '../../core/engine';
import { clamp } from '../../core/math';
import { Stage, type HowTo } from '../../minigames/v2/kit/Stage';
import { el, sfx } from '../../minigames/shared/util';
import type { MgId } from '../../minigames/prefs';
import type { Festival } from '../festival';
import type { GameId, LiveRound } from './types';

export interface FestStageOptions {
  id: GameId;
  title: string;
  epigraph: string;
  how: HowTo[];
  tone?: 'amber' | 'silver';
  live?: LiveRound;
  /** seconds between Begin and the start of a solo round */
  lead?: number;
}

export interface Pt {
  x: number;
  y: number;
  /** pixels per metre at that depth */
  s: number;
  /** in front of the camera */
  ok: boolean;
}

export class FestStage extends Stage {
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
  private lead: number;
  private v = new THREE.Vector3();
  private offs: (() => void)[] = [];

  constructor(
    readonly f: Festival,
    o: FestStageOptions,
  ) {
    super({ id: o.id as unknown as MgId, chapter: 'The Silver Festival', title: o.title, epigraph: o.epigraph, how: o.how, tone: o.tone });
    this.round = o.live ?? null;
    f.stage = this;
    this.lead = o.lead ?? 3.2;
    this.time = -this.lead;
    this.root.classList.add('ff-stage', `ff-${o.id}`);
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

  /** a class round can't be paused: the menu opens, the music plays on */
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
    this.board.replaceChildren(
      el('div', 'bt', 'The circle'),
      ...rows.slice(0, 8).map((r, i) => {
        const row = el('div', `row${r.me ? ' me' : ''}${r.online === false ? ' off' : ''}${r.team === undefined ? '' : ` t${r.team}`}`);
        const nm = el('span', 'nm'), rk = el('span', 'r'), sc = el('span', 'sc');
        rk.textContent = String(i + 1);
        nm.textContent = r.name;
        sc.textContent = `${r.score}${unit}`;
        row.append(rk, nm, sc);
        return row;
      }),
    );
  }

  /** world point → canvas CSS pixels */
  project(p: THREE.Vector3): Pt {
    const cam = getEngine().camera as THREE.PerspectiveCamera;
    this.v.copy(p).applyMatrix4(cam.matrixWorldInverse);
    const depth = -this.v.z;
    const s = this.h / (2 * Math.tan((cam.fov * Math.PI) / 360)) / Math.max(0.05, depth);
    this.v.applyMatrix4(cam.projectionMatrix);
    return { x: (this.v.x * 0.5 + 0.5) * this.w, y: (0.5 - this.v.y * 0.5) * this.h, s, ok: depth > 0.05 };
  }
  /** the ray through a canvas point */
  ray(x: number, y: number) {
    const cam = getEngine().camera as THREE.PerspectiveCamera;
    const o = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
    const d = new THREE.Vector3((x / this.w) * 2 - 1, 1 - (y / this.h) * 2, 0.5).unproject(cam).sub(o).normalize();
    return new THREE.Ray(o, d);
  }

  /** hold a camera for the length of the game (no collision pull-in: these spots were chosen by hand) */
  camera(track: (pos: THREE.Vector3, look: THREE.Vector3) => void, fov: number, tallFov = fov) {
    const d = this.f.s.dir;
    d.take();
    d.track = (p, l) => {
      d.fov = this.portrait ? tallFov : fov; // an upright phone needs a wider lens to keep the sides in
      track(p, l);
    };
    getEngine().post.snap();
  }
  /** something to undo when the game closes */
  onClose(fn: () => void) {
    this.offs.push(fn);
  }
  /** run after the characters have been posed this frame, before the camera */
  each(fn: (dt: number) => void, prio = 7) {
    this.offs.push(getEngine().onUpdate((dt) => fn(dt), prio));
  }

  override destroy() {
    if (this.f.stage === this) this.f.stage = null;
    super.destroy();
    for (const f of this.offs.splice(0)) {
      try {
        f();
      } catch (e) {
        console.warn('[festival] game teardown', e);
      }
    }
  }
}

/** The band and the game on one clock: beats since the round began, smoothed, with the band re-cued at the start
 *  and after a pause. Falls back to the game's own time when there is no audio. */
export class BeatClock {
  beat = -99;
  private cued = false;
  private was = 0;
  private stuck = 0;
  private dead = false;
  private frozen: number | null = null;

  constructor(
    private st: FestStage,
    private f: Festival,
  ) {}
  get bpm() {
    return 108;
  }

  update(dt: number) {
    const st = this.st, m = this.f.music;
    if (!st.started) return;
    if (!this.cued) {
      this.cued = true;
      m.setMode('dance');
      m.setMuted(false);
      m.setLevel(0.85, 1, 0.1);
      m.seek(0, Math.max(0.05, -st.time));
      this.beat = (st.time * this.bpm) / 60;
      st.onClose(() => {
        m.setMuted(false);
        m.setLevel(0.9, 1);
      });
    }
    if (!st.round && st.paused) {
      if (this.frozen === null) {
        this.frozen = this.beat;
        m.setMuted(true);
      }
      return;
    }
    if (this.frozen !== null) {
      // pick the tune up a bar earlier, so there's time to find the beat again
      this.beat = Math.max(this.frozen - 4, Math.min(this.frozen, 0));
      m.seek(this.beat);
      m.setMuted(false);
      this.frozen = null;
      return;
    }
    this.beat += (dt * this.bpm) / 60;
    const heard = m.beat() - (m.latency * this.bpm) / 60;
    if (heard === this.was) this.stuck += dt;
    else this.stuck = 0;
    this.was = heard;
    if (this.stuck > 0.6) this.dead = true;
    if (!this.dead) {
      const err = heard - this.beat;
      this.beat += Math.abs(err) > 0.4 ? err : err * Math.min(1, dt * 6);
    }
  }
}
