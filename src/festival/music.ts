// The festival band: an original village dance, synthesised live (no samples). Frame drum, claps, shaker, a
// plucked root-harp, a wooden flute and a drone, scheduled a little ahead on the AudioContext clock. A second
// voice, the Council's silver bells, creeps in over the evening: `silver` 0..1 makes it louder and pulls it sharp.
// Everything that dances (crowd, lanterns, the Drum Circle) reads `beat()` from here.
import { audio, audioDebug } from '../audio';

type Mode = 'off' | 'far' | 'dance' | 'hush' | 'release';

const BPM = { off: 108, far: 108, dance: 108, hush: 108, release: 66 } as const;

// D dorian, degrees from D4. 8 bars of 4/4 in eighths; -1 = hold, null = rest
const N = null;
const A: (number | null)[] = [
  0, -1, 2, 4, -1, 4, 5, 4, 2, -1, 0, 2, -1, N, 0, 1,
  2, -1, 4, 6, -1, 7, 6, 4, 5, -1, 4, 2, -1, N, 4, 5,
  7, -1, 6, 7, -1, 9, 7, 6, 4, -1, 2, 4, -1, N, 2, 4,
  5, 4, 2, 0, -1, 2, 1, -1, 0, -1, -1, -1, N, N, N, N,
];
const B: (number | null)[] = [
  9, -1, 9, 8, -1, 7, 6, 7, 4, -1, 6, 7, -1, N, 7, 8,
  9, -1, 11, 9, -1, 7, 8, 9, 7, -1, 6, 4, -1, N, 4, 6,
  7, -1, 5, 7, -1, 5, 4, 2, 5, -1, 4, 2, -1, N, 0, 1,
  2, 4, 5, 4, -1, 2, 1, -1, 0, -1, -1, -1, N, N, N, N,
];
// one root per bar (scale degrees), A then B
const CH_A = [0, 3, 0, 6, 4, 2, 3, 0];
const CH_B = [2, 4, 2, 3, 3, 0, 6, 0];
const SCALE = [0, 2, 3, 5, 7, 9, 10];
const hz = (deg: number, oct = 0) => {
  const o = Math.floor(deg / 7), d = ((deg % 7) + 7) % 7;
  return 293.66 * Math.pow(2, (SCALE[d] + 12 * (o + oct)) / 12);
};

export class FestivalMusic {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private lp: BiquadFilterNode | null = null;
  private send: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private timer = 0;
  private mode: Mode = 'off';
  private level = 0;
  private step = 0;
  private nextT = 0;
  private bpm = 108;
  // beat clock: beat b0 happened at time t0
  private b0 = 0;
  private t0 = 0;
  private hushT = 0;
  silver = 0.15;
  /** another scene (the Drum Circle) is playing its own drums: leave the beat to it */
  muted = false;

  private now() {
    return this.ctx ? this.ctx.currentTime : performance.now() / 1000;
  }

  start(mode: Mode = 'far') {
    if (!this.ctx) {
      try {
        const ctx = audio.ctx;
        const g = audioDebug.mixer?.groups.music;
        if (ctx && g) {
          this.ctx = ctx;
          this.out = ctx.createGain();
          this.out.gain.value = 0;
          this.lp = ctx.createBiquadFilter();
          this.lp.type = 'lowpass';
          this.lp.frequency.value = 600;
          this.send = ctx.createGain();
          this.send.gain.value = 0.32;
          this.out.connect(this.lp);
          this.lp.connect(g.dry);
          this.lp.connect(this.send).connect(g.hall);
          const len = Math.floor(ctx.sampleRate * 0.5);
          this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
          const d = this.noise.getChannelData(0);
          for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        }
      } catch {
        this.ctx = null;
      }
    }
    this.t0 = this.now();
    this.b0 = 0;
    this.step = 0;
    this.nextT = this.now() + 0.15;
    this.setMode(mode);
    if (!this.timer) this.timer = window.setInterval(() => this.pump(), 60);
  }

  setMode(m: Mode) {
    if (m === this.mode) return;
    const nb = BPM[m];
    if (nb !== this.bpm) {
      this.b0 = this.beat();
      this.t0 = this.now();
      this.bpm = nb;
    }
    this.mode = m;
    this.hushT = this.now();
    this.apply();
  }

  /** 0..1 loudness from distance, and how open the sound is (1 = standing at the stage) */
  setLevel(v: number, open: number, glide = 0.5) {
    this.level = v;
    if (!this.ctx || !this.lp) return;
    this.lp.frequency.setTargetAtTime(320 * Math.pow(40, Math.max(0, Math.min(1, open))), this.ctx.currentTime, glide);
    this.apply(glide);
  }
  private apply(glide = 0.6) {
    if (!this.ctx || !this.out) return;
    const k = this.mode === 'off' || this.muted ? 0 : this.mode === 'hush' ? 0.4 : 1;
    this.out.gain.setTargetAtTime(this.level * k * 0.5, this.ctx.currentTime, glide);
  }
  setMuted(m: boolean) {
    this.muted = m;
    this.apply(0.25);
  }

  /** put the band at a given beat, `inSec` from now (a game's count-in, or picking up after a pause) */
  seek(beat: number, inSec = 0) {
    this.b0 = beat;
    this.t0 = this.now() + inSec;
    this.step = Math.ceil(this.beat() * 2 + 0.2);
  }
  /** seconds between a scheduled note and hearing it */
  get latency() {
    const c = this.ctx as (AudioContext & { outputLatency?: number }) | null;
    return c ? Math.min(0.25, c.outputLatency || c.baseLatency || 0) : 0;
  }
  get tempo() {
    return this.bpm;
  }

  /** continuous beat counter (quarter notes) */
  beat() {
    return this.b0 + ((this.now() - this.t0) * this.bpm) / 60;
  }

  // ------------------------------------------------------------------ scheduling (eighth notes)
  private pump() {
    const ctx = this.ctx;
    if (!ctx || this.mode === 'off') return;
    if (ctx.state !== 'running') return;
    const spb = 60 / this.bpm / 2;
    // the next eighth on the beat grid (the tab may have slept)
    const want = Math.ceil((this.beat() * 2) + 0.2);
    if (this.step < want) this.step = want;
    while (true) {
      const at = this.t0 + ((this.step / 2 - this.b0) * 60) / this.bpm;
      if (at > ctx.currentTime + 0.22) break;
      if (at > ctx.currentTime - 0.01) this.play(this.step, Math.max(at, ctx.currentTime + 0.005), spb);
      this.step++;
    }
  }

  private play(step: number, t: number, e: number) {
    if (step < 0) {
      // before beat 0: somebody counts everyone in
      if (this.mode === 'dance' && step % 2 === 0 && step >= -8) this.tap(t, step === -2 ? 0.95 : 0.7);
      return;
    }
    const bar = Math.floor(step / 8), i = step % 8;
    const sect = Math.floor(bar / 8) % 4; // A A B A
    const isB = sect === 2;
    const tune = isB ? B : A;
    const root = (isB ? CH_B : CH_A)[bar % 8];
    const k = (bar % 8) * 8 + i;
    const m = this.mode;
    const ctx = this.ctx!;
    void ctx;
    if (m === 'release') {
      if (i === 0) this.pad(root, t, e * 8, 0.05);
      if (i === 0 || i === 3 || i === 5) this.pluck(hz(root + [0, 2, 4][i === 0 ? 0 : i === 3 ? 1 : 2]), t, 0.11, 2.2);
      if (i === 0 && bar % 2 === 0) this.bell(hz(root + 4, 1), t, 0.05);
      const n = tune[k];
      if (n !== null && n >= 0 && k % 2 === 0) this.flute(hz(n), t, e * 2.6, 0.06);
      return;
    }
    if (m === 'hush') {
      // speeches: a low drone and a heartbeat of a drum
      if (i === 0) this.pad(root, t, e * 8, 0.05);
      if (i === 0) this.thump(t, 0.35);
      if (i === 1 && bar % 2) this.thump(t, 0.2);
      return;
    }
    // ---- the dance
    const swing = i % 2 ? e * 0.08 : 0;
    const tt = t + swing;
    if (i === 0 || i === 3 || i === 6) this.thump(tt, i === 0 ? 0.95 : 0.6);
    if (i === 2 || i === 6) this.clap(tt, 0.3);
    this.shake(tt, i % 2 ? 0.05 : 0.09);
    if (bar % 4 === 3 && i >= 6) this.tap(tt, 0.35);
    if (i === 0) this.pad(root, t, e * 8, 0.035);
    if (i % 2 === 0) this.pluck(hz(root + [0, 4, 2, 4][i / 2], i === 0 ? -1 : 0), tt, 0.16, 0.7);
    else if (bar % 2) this.pluck(hz(root + 7 + [2, 4, 1, 2][(i - 1) / 2]), tt, 0.07, 0.4);
    const n = tune[k];
    if (n !== null && n >= 0) {
      let len = 1;
      while (k + len < tune.length && tune[k + len] === -1 && len < 4) len++;
      // the flute sits out the second A so the harp can be heard
      if (sect !== 1) this.flute(hz(n), tt, e * len * 0.92, 0.1);
      else this.pluck(hz(n), tt, 0.2, 0.9);
      if (this.silver > 0.05 && (i === 0 || i === 4)) this.bell(hz(n, 1) * (1 + this.silver * 0.012), tt, 0.09 * this.silver);
    }
  }

  // ------------------------------------------------------------------ voices
  private env(t: number, a: number, peak: number, d: number) {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    g.connect(this.out!);
    return g;
  }
  private osc(type: OscillatorType, f: number, t: number, end: number, dest: AudioNode) {
    const o = this.ctx!.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.connect(dest);
    o.start(t);
    o.stop(end);
    return o;
  }
  private nz(t: number, dur: number, type: BiquadFilterType, f: number, q: number, dest: AudioNode) {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    const b = this.ctx!.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    s.connect(b).connect(dest);
    s.start(t, Math.random() * 0.2, dur);
  }
  thump(t: number, v: number) {
    const g = this.env(t, 0.004, v * 0.8, 0.28);
    const o = this.osc('sine', 128, t, t + 0.34, g);
    o.frequency.exponentialRampToValueAtTime(52, t + 0.14);
    this.nz(t, 0.05, 'bandpass', 900, 0.8, this.env(t, 0.002, v * 0.18, 0.05));
  }
  tap(t: number, v: number) {
    const g = this.env(t, 0.002, v * 0.5, 0.1);
    const o = this.osc('triangle', 420, t, t + 0.14, g);
    o.frequency.exponentialRampToValueAtTime(240, t + 0.08);
    this.nz(t, 0.04, 'highpass', 2400, 0.5, this.env(t, 0.001, v * 0.25, 0.04));
  }
  private clap(t: number, v: number) {
    for (const d of [0, 0.011, 0.023]) this.nz(t + d, 0.08, 'bandpass', 1500 + d * 9000, 1.3, this.env(t + d, 0.001, v * 0.55, 0.09));
  }
  private shake(t: number, v: number) {
    this.nz(t, 0.06, 'highpass', 5200, 0.6, this.env(t, 0.012, v, 0.05));
  }
  private pluck(f: number, t: number, v: number, d: number) {
    const g = this.env(t, 0.004, v, d);
    const lp = this.ctx!.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(9000, f * 9), t);
    lp.frequency.exponentialRampToValueAtTime(f * 1.6, t + d * 0.6);
    lp.connect(g);
    this.osc('triangle', f, t, t + d + 0.05, lp);
    const s = this.osc('sawtooth', f * 1.003, t, t + d + 0.05, this.gain(lp, 0.28));
    void s;
  }
  private gain(dest: AudioNode, v: number) {
    const g = this.ctx!.createGain();
    g.gain.value = v;
    g.connect(dest);
    return g;
  }
  private flute(f: number, t: number, d: number, v: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + 0.045);
    g.gain.setValueAtTime(v * 0.85, t + Math.max(0.05, d - 0.06));
    g.gain.linearRampToValueAtTime(0.0001, t + d + 0.05);
    g.connect(this.out!);
    const o = this.osc('sine', f, t, t + d + 0.08, g);
    o.frequency.setValueAtTime(f * 0.985, t);
    o.frequency.linearRampToValueAtTime(f, t + 0.05);
    this.osc('triangle', f * 2, t, t + d + 0.08, this.gain(g, 0.14));
    if (d > 0.3) {
      const v1 = ctx.createOscillator(), vg = ctx.createGain();
      v1.frequency.value = 5.2;
      vg.gain.setValueAtTime(0, t);
      vg.gain.linearRampToValueAtTime(f * 0.008, t + 0.3);
      v1.connect(vg).connect(o.frequency);
      v1.start(t);
      v1.stop(t + d + 0.08);
    }
    this.nz(t, Math.min(0.45, d), 'bandpass', f * 2, 2.5, this.gain(g, 0.12));
  }
  private bell(f: number, t: number, v: number) {
    const g = this.env(t, 0.002, v, 1.6);
    this.osc('sine', f, t, t + 1.7, g);
    this.osc('sine', f * 2.76, t, t + 0.9, this.env(t, 0.002, v * 0.45, 0.7));
    this.osc('sine', f * 5.4, t, t + 0.4, this.env(t, 0.001, v * 0.25, 0.3));
  }
  private pad(root: number, t: number, d: number, v: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + 0.25);
    g.gain.linearRampToValueAtTime(0.0001, t + d + 0.25);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    lp.connect(g).connect(this.out!);
    for (const [deg, o, dt] of [[root, -1, 1], [root + 4, -1, 1.002], [root, -2, 0.999]] as const) this.osc('sawtooth', hz(deg, o) * dt, t, t + d + 0.3, this.gain(lp, 0.5));
  }

  /** one drum hit right now (the Drum Circle's own drums, warm-ups, cheers) */
  hit(kind: 'low' | 'mid' | 'high', v = 1) {
    const ctx = this.ctx; // null once the band has packed up
    const g = audioDebug.mixer?.groups.sfx;
    if (!ctx || !g || !this.noise) return;
    const keep = this.out;
    const tmp = ctx.createGain();
    tmp.connect(g.dry);
    this.out = tmp;
    const t = ctx.currentTime + 0.001;
    if (kind === 'low') this.thump(t, v);
    else if (kind === 'mid') {
      const e = this.env(t, 0.003, v * 0.6, 0.2);
      const o = this.osc('sine', 230, t, t + 0.25, e);
      o.frequency.exponentialRampToValueAtTime(120, t + 0.1);
      this.nz(t, 0.04, 'bandpass', 1300, 1, this.env(t, 0.001, v * 0.2, 0.05));
    } else this.tap(t, v * 1.3);
    this.out = keep;
    setTimeout(() => tmp.disconnect(), 900);
  }

  stop(fade = 1.2) {
    this.mode = 'off';
    this.level = 0;
    if (this.timer) clearInterval(this.timer);
    this.timer = 0;
    if (this.ctx && this.out) {
      const o = this.out, l = this.lp, s = this.send;
      o.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3);
      setTimeout(() => {
        for (const n of [o, l, s]) n?.disconnect();
      }, fade * 1000 + 400);
    }
    this.ctx = null;
    this.out = null;
  }
}
