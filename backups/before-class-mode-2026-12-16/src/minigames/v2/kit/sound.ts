// Live synthesized voices for the v2 minigames (on the shared AudioContext; silent if audio is locked/absent).
import { audio } from '../../../audio';
import { save } from '../../../core/save';

const vol = () => {
  try {
    return (save.settings.masterVolume ?? 1) * (save.settings.sfxVolume ?? 1);
  } catch {
    return 1;
  }
};

/** A sustained tone with an optional octave/fifth shimmer, smooth frequency + gain changes. */
export class Voice {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private osc: OscillatorNode | null = null;
  private sh: OscillatorNode | null = null;
  private shG: GainNode | null = null;
  private lp: BiquadFilterNode | null = null;
  private pan: StereoPannerNode | null = null;

  constructor(type: OscillatorType = 'sine', freq = 220, opts: { shimmer?: number; cutoff?: number; pan?: number } = {}) {
    try {
      const ctx = audio.ctx;
      if (!ctx || ctx.state !== 'running') return;
      this.ctx = ctx;
      this.out = ctx.createGain();
      this.out.gain.value = 0;
      this.lp = ctx.createBiquadFilter();
      this.lp.type = 'lowpass';
      this.lp.frequency.value = opts.cutoff ?? 1800;
      this.osc = ctx.createOscillator();
      this.osc.type = type;
      this.osc.frequency.value = freq;
      this.sh = ctx.createOscillator();
      this.sh.type = 'sine';
      this.sh.frequency.value = freq * (opts.shimmer ?? 2);
      this.shG = ctx.createGain();
      this.shG.gain.value = 0;
      this.osc.connect(this.out);
      this.sh.connect(this.shG).connect(this.out);
      let node: AudioNode = this.out.connect(this.lp);
      if (ctx.createStereoPanner) {
        this.pan = ctx.createStereoPanner();
        this.pan.pan.value = opts.pan ?? 0;
        node = node.connect(this.pan);
      }
      node.connect(ctx.destination);
      this.osc.start();
      this.sh.start();
    } catch {
      this.ctx = null;
    }
  }
  get ok() {
    return !!this.ctx;
  }
  freq(f: number, glide = 0.03) {
    if (!this.ctx || !this.osc || !this.sh) return;
    const t = this.ctx.currentTime;
    this.osc.frequency.setTargetAtTime(f, t, glide);
    this.sh.frequency.setTargetAtTime(f * 2, t, glide);
  }
  /** g: 0..1 relative level (scaled by the player's volume settings), shimmer 0..1 */
  level(g: number, shimmer = 0, glide = 0.06) {
    if (!this.ctx || !this.out || !this.shG) return;
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(Math.max(0, g) * 0.06 * vol(), t, glide);
    this.shG.gain.setTargetAtTime(Math.max(0, shimmer) * 0.5, t, glide);
  }
  cutoff(hz: number) {
    if (!this.ctx || !this.lp) return;
    this.lp.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.05);
  }
  stop(fade = 0.25) {
    if (!this.ctx || !this.out) return;
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, fade / 3);
    const o = this.osc, s = this.sh, g = this.out;
    setTimeout(() => {
      try {
        o?.stop();
        s?.stop();
        g.disconnect();
      } catch {
        /* ignore */
      }
    }, fade * 1000 + 300);
    this.ctx = null;
  }
}

/** pause/resume helper: silence voices while paused */
export function muteAll(voices: Voice[], muted: boolean, levels: number[]) {
  voices.forEach((v, i) => v.level(muted ? 0 : levels[i] ?? 0));
}
