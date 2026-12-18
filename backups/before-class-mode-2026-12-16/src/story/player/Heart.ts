// The narrator's heart: the core story mechanic.
// Rest 70 BPM. Sprinting / climbing / exertion raise it; resting lowers it (slowly).
// ≥130 → stress (red pulsing vignette, heavy heartbeat audio, slower movement).
// ≥165 → heart episode (kneel, gasp, forced recovery). Violet flowers lower it.
// After the tungsten flower (`cure()`), the limit disappears — the player can finally run.
import { audio } from '../../audio';
import { getEngine } from '../../core/engine';
import { clamp, damp, smoothstep } from '../../core/math';

export interface HeartInput {
  moving: boolean;
  sprinting: boolean;
  /** vertical climb rate in m/s (positive = going up) */
  climbRate: number;
  /** extra scripted exertion 0..1 (prying a door, carrying...) */
  exertion: number;
}

export const STRESS_BPM = 130;
export const EPISODE_BPM = 165;

export class Heart {
  bpm = 72;
  rest = 70;
  cured = false;
  /** HUD + effects visible */
  enabled = false;
  /** when false, bpm still moves but no episodes trigger (cutscenes) */
  episodesAllowed = true;
  inEpisode = false;
  /** seconds of violet medication left */
  medicated = 0;
  /** forced target (scripted spikes); null = simulated */
  forced: { bpm: number; rate: number } | null = null;
  /** called when an episode starts; story runtime handles the kneel/recovery */
  onEpisode: (() => void) | null = null;
  /** beat phase 0..1 (for the HUD) */
  phase = 0;
  /** true on frames where a beat lands */
  beat = false;
  private target = 70;
  private lastHeartbeatVol = -1;
  private lastHeartbeatBpm = 0;

  get stress() {
    return this.cured ? 0 : smoothstep(118, EPISODE_BPM, this.bpm);
  }
  /** movement speed multiplier (stress slows you down) */
  get speedMult() {
    if (this.cured || this.bpm < STRESS_BPM) return 1;
    return 1 - 0.38 * clamp((this.bpm - STRESS_BPM) / (EPISODE_BPM - STRESS_BPM));
  }

  update(dt: number, inp: HeartInput) {
    // --- target from activity
    let target = this.rest;
    if (inp.moving) target += 12;
    if (inp.sprinting) target += this.cured ? 16 : 118;
    target += Math.max(0, inp.climbRate) * (this.cured ? 5 : 52);
    target += inp.exertion * (this.cured ? 10 : 110);
    if (this.medicated > 0) {
      this.medicated -= dt;
      target = this.rest + (target - this.rest) * 0.55;
    }
    if (this.cured) target = Math.min(target, 98);
    this.target = target;

    if (this.forced) {
      this.bpm = damp(this.bpm, this.forced.bpm, this.forced.rate, dt);
    } else if (!this.inEpisode) {
      const rising = target > this.bpm;
      // rise fast, recover slowly (a weak heart lingers)
      const k = rising ? (inp.sprinting ? 0.2 : 0.32) : this.cured ? 0.5 : 0.13;
      this.bpm = damp(this.bpm, target, k, dt);
    }
    this.bpm = clamp(this.bpm, 50, 190);

    // --- beat phase
    const prev = this.phase;
    this.phase = (this.phase + (dt * this.bpm) / 60) % 1;
    this.beat = this.phase < prev;

    // --- episode
    if (!this.cured && this.enabled && this.episodesAllowed && !this.inEpisode && this.bpm >= EPISODE_BPM) {
      this.inEpisode = true;
      this.onEpisode?.();
    }

    this.applyEffects();
  }

  private applyEffects() {
    const post = getEngine().post;
    const s = this.enabled ? this.stress : 0;
    post.setStress(s, this.bpm);
    const vol = this.enabled ? (this.cured ? 0.12 * smoothstep(80, 100, this.bpm) : 0.95 * smoothstep(96, 150, this.bpm)) : 0;
    if (Math.abs(vol - this.lastHeartbeatVol) > 0.01 || (vol > 0 && Math.abs(this.bpm - this.lastHeartbeatBpm) > 0.75)) {
      audio.setHeartbeat(this.bpm, vol);
      this.lastHeartbeatVol = vol;
      this.lastHeartbeatBpm = this.bpm;
    }
  }

  /** violet flower: lowers bpm now and dampens exertion for a while */
  medicate(strength = 1) {
    this.bpm = Math.max(this.rest, this.bpm - 30 * strength);
    this.medicated = Math.max(this.medicated, 75 * strength);
  }

  /** the tungsten flower removes the cap */
  cure() {
    this.cured = true;
    this.inEpisode = false;
    this.forced = null;
  }

  /** drive bpm toward a value (scripted moments). null releases. */
  force(bpm: number | null, rate = 0.6) {
    this.forced = bpm === null ? null : { bpm, rate };
  }

  endEpisode(bpmAfter = 122) {
    this.inEpisode = false;
    this.bpm = Math.min(this.bpm, bpmAfter);
  }

  reset(bpm = 72) {
    this.bpm = bpm;
    this.inEpisode = false;
    this.forced = null;
    this.medicated = 0;
  }

  /** stop all audio/visual effects (unmount / disabled heart) */
  silence() {
    getEngine().post.setStress(0, 70);
    audio.setHeartbeat(70, 0);
    this.lastHeartbeatVol = 0;
  }
}
