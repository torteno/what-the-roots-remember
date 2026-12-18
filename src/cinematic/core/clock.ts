// Song clock: visuals are driven by the music handle's currentTime (not the wall clock), with smoothing,
// extrapolation for coarse media clocks, and a wall-clock fallback if audio is missing / blocked / stalls.
import type { MusicHandle } from '../../audio/types';

/** frame time beyond which a frame counts as a discontinuity (≈ 2 frames at 60 Hz) */
const JUMP_DT = 0.035;
/** largest drift corrected by easing; anything bigger is corrected by a clean jump */
const MAX_EASE = 0.05;

export class SongClock {
  /** current song time in seconds */
  t = 0;
  paused = false;
  mode: 'waiting' | 'music' | 'wall' = 'wall';
  /** true on a frame where time was discontinuous (stall, resync or seek): reset integrated/secondary state */
  jumped = false;
  /** true when the discontinuity is a seek or a resync > 1 s: one-shot events in between are skipped */
  skipEvents = false;
  private handle: MusicHandle | null = null;
  private lastMusic = -1;
  private sinceChange = 0;
  private waitLeft = 0;

  /** Hold time still until music arrives (max `maxWait` s, then free-run on the wall clock). */
  waitForMusic(maxWait: number) {
    this.mode = 'waiting';
    this.waitLeft = maxWait;
  }
  attach(handle: MusicHandle | null) {
    this.handle = handle;
    this.lastMusic = -1;
    this.sinceChange = 0;
    this.mode = handle ? 'music' : 'wall';
  }
  detach() {
    this.handle = null;
    if (this.mode !== 'waiting') this.mode = 'wall';
  }
  get music() {
    return this.handle;
  }
  set(t: number) {
    this.t = t;
    this.jumped = true;
    this.skipEvents = true;
  }

  /**
   * @param dt raw wall-clock seconds since the last frame (NOT clamped to the engine's 0.1 s), so a stalled
   *   frame advances time by exactly the stall — never a catch-up / fast-forward over the following frames.
   */
  update(dt: number): number {
    this.jumped = false;
    this.skipEvents = false;
    // a frame longer than ~2 frames is a discontinuity for anything integrated over time
    if (dt > JUMP_DT) this.jumped = true;
    if (this.paused) return this.t;
    if (this.mode === 'waiting') {
      this.waitLeft -= dt;
      if (this.waitLeft <= 0) this.mode = 'wall';
      return this.t;
    }
    const predicted = this.t + dt;
    const h = this.handle;
    if (this.mode === 'music' && h) {
      if (!h.playing) {
        // ended / failed: keep running on the wall clock
        this.t = predicted;
        return this.t;
      }
      const mt = h.currentTime;
      if (mt !== this.lastMusic) {
        this.lastMusic = mt;
        this.sinceChange = 0;
      } else this.sinceChange += dt;
      // media clocks can update coarsely (~4 Hz on some browsers): extrapolate between updates
      const est = this.sinceChange < 0.5 ? mt + this.sinceChange : predicted;
      const err = est - predicted;
      if (Math.abs(err) > MAX_EASE) {
        // clean jump to the music: no easing (easing a large error reads as fast-forward / slow-motion)
        this.t = est;
        this.jumped = true;
        if (Math.abs(err) > 1) this.skipEvents = true;
      } else this.t = predicted + err * Math.min(1, dt * 5);
      return this.t;
    }
    this.t = predicted;
    return this.t;
  }
}
