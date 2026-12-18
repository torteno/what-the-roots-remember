// FestStage: the shared round frame (intro card, HUD, coach line, pause, round clock, class standings, graded result:
// src/minigames/v2/kit/RoundStage), laid over the living grove instead of a painted backdrop. Adds what the festival
// games need on top of it: world → screen projection, and a director camera held for the game.
import * as THREE from 'three';
import { getEngine } from '../../core/engine';
import { RoundStage } from '../../minigames/v2/kit/RoundStage';
import type { HowTo } from '../../minigames/v2/kit/Stage';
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

export class FestStage extends RoundStage {
  private v = new THREE.Vector3();

  constructor(
    readonly f: Festival,
    o: FestStageOptions,
  ) {
    super({ ...o, chapter: 'The Silver Festival' });
    f.stage = this;
    this.root.classList.add('ff-stage', `ff-${o.id}`);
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
  /** run after the characters have been posed this frame, before the camera */
  each(fn: (dt: number) => void, prio = 7) {
    this.onClose(getEngine().onUpdate((dt) => fn(dt), prio));
  }

  override destroy() {
    if (this.f.stage === this) this.f.stage = null;
    super.destroy();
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
