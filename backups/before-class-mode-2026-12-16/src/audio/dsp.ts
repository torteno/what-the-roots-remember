// Low-level DSP helpers shared by every audio module: maths, seeded RNG, envelopes, noise + instrument
// buffer rendering (Karplus-Strong harp, kalimba tines, FM bells, marimba) and convolution impulse responses.

export const TAU = Math.PI * 2;
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
export const db = (d: number) => Math.pow(10, d / 20);
export const smooth01 = (x: number) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

/** mulberry32 — small, fast, seedable. */
export class Rng {
  private s: number;
  constructor(seed = (Math.random() * 4294967296) >>> 0) {
    this.s = seed >>> 0;
  }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) {
    return a + (b - a) * this.next();
  }
  int(a: number, b: number) {
    return Math.floor(a + (b - a + 1) * this.next());
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length) % arr.length];
  }
  chance(p: number) {
    return this.next() < p;
  }
  sign() {
    return this.next() < 0.5 ? -1 : 1;
  }
  /** roughly gaussian, mean 0, sd ~1 */
  gauss() {
    return (this.next() + this.next() + this.next() + this.next() - 2) * 1.73;
  }
}

// ---------------------------------------------------------------- envelopes (AudioParam automation)

/** linear attack → exponential decay to -60 dB over `d` seconds. Returns end time. */
export function perc(p: AudioParam, t: number, peak: number, a: number, d: number): number {
  const e = t + a + d;
  if (peak <= 0) {
    p.setValueAtTime(0, t);
    return e;
  }
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + Math.max(0.0008, a));
  p.exponentialRampToValueAtTime(peak * 0.001, e);
  p.linearRampToValueAtTime(0, e + 0.01);
  return e + 0.01;
}

/** attack (linear) / hold / release (exponential-ish). Returns end time. */
export function ahr(p: AudioParam, t: number, peak: number, a: number, h: number, r: number): number {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + Math.max(0.001, a));
  p.setValueAtTime(peak, t + a + h);
  if (peak > 0) p.exponentialRampToValueAtTime(peak * 0.002, t + a + h + r);
  p.linearRampToValueAtTime(0, t + a + h + r + 0.01);
  return t + a + h + r + 0.01;
}

/** piecewise-linear points: [[dt, value], ...] relative to t. */
export function pts(p: AudioParam, t: number, points: [number, number][]) {
  if (!points.length) return t;
  p.setValueAtTime(points[0][1], t + points[0][0]);
  for (let i = 1; i < points.length; i++) p.linearRampToValueAtTime(points[i][1], t + points[i][0]);
  return t + points[points.length - 1][0];
}

/** exponential frequency glide through points [[dt, hz], ...]. */
export function xpts(p: AudioParam, t: number, points: [number, number][]) {
  p.setValueAtTime(Math.max(1e-4, points[0][1]), t + points[0][0]);
  for (let i = 1; i < points.length; i++) p.exponentialRampToValueAtTime(Math.max(1e-4, points[i][1]), t + points[i][0]);
  return t + points[points.length - 1][0];
}

// ---------------------------------------------------------------- waveshaper curves
const curveCache = new Map<string, Float32Array>();
export function curve(kind: 'soft' | 'hard' | 'crush' | 'fold', amt = 1): Float32Array {
  const key = kind + amt;
  let c = curveCache.get(key);
  if (c) return c;
  const n = 2048;
  c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    if (kind === 'soft') c[i] = Math.tanh(x * (1 + amt * 3)) / Math.tanh(1 + amt * 3);
    else if (kind === 'hard') c[i] = clamp(x * (1 + amt * 6), -1, 1) * 0.9;
    else if (kind === 'fold') c[i] = Math.sin(x * Math.PI * (0.5 + amt));
    else {
      const steps = Math.max(2, Math.round(16 / (1 + amt * 6)));
      c[i] = Math.round(x * steps) / steps;
    }
  }
  curveCache.set(key, c);
  return c;
}

// ---------------------------------------------------------------- buffers
export type NoiseColor = 'white' | 'pink' | 'brown';

function fillNoise(out: Float32Array, color: NoiseColor, rnd: () => number) {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
  for (let i = 0; i < out.length; i++) {
    const w = rnd() * 2 - 1;
    if (color === 'white') out[i] = w;
    else if (color === 'pink') {
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      out[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
      b6 = w * 0.115926;
    } else {
      br = (br + 0.02 * w) / 1.02;
      out[i] = br;
    }
  }
  // remove DC + normalise to RMS 0.25
  let mean = 0;
  for (let i = 0; i < out.length; i++) mean += out[i];
  mean /= out.length;
  let sq = 0;
  for (let i = 0; i < out.length; i++) {
    out[i] -= mean;
    sq += out[i] * out[i];
  }
  const k = 0.25 / Math.sqrt(sq / out.length || 1);
  for (let i = 0; i < out.length; i++) out[i] *= k;
}

/** Seamlessly looping noise buffer (tail cross-faded into head). */
export function noiseBuffer(sr: number, seconds: number, channels: number, color: NoiseColor, rng: Rng): AudioBuffer {
  const len = Math.floor(sr * seconds);
  const fade = Math.floor(sr * 0.08);
  const buf = new AudioBuffer({ length: len, numberOfChannels: channels, sampleRate: sr });
  const rnd = () => rng.next();
  for (let ch = 0; ch < channels; ch++) {
    const tmp = new Float32Array(len + fade);
    fillNoise(tmp, color, rnd);
    for (let i = 0; i < fade; i++) {
      const w = i / fade;
      tmp[i] = tmp[i] * Math.sqrt(w) + tmp[len + i] * Math.sqrt(1 - w);
    }
    buf.copyToChannel(tmp.subarray(0, len) as Float32Array<ArrayBuffer>, ch);
  }
  return buf;
}

function toBuffer(data: Float32Array, sr: number, peak = 0.8): AudioBuffer {
  let m = 0;
  for (let i = 0; i < data.length; i++) m = Math.max(m, Math.abs(data[i]));
  const k = m > 0 ? peak / m : 1;
  const fadeN = Math.min(data.length, Math.floor(sr * 0.04));
  for (let i = 0; i < data.length; i++) data[i] *= k;
  for (let i = 0; i < fadeN; i++) data[data.length - 1 - i] *= i / fadeN;
  const buf = new AudioBuffer({ length: data.length, numberOfChannels: 1, sampleRate: sr });
  buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  return buf;
}

export type NoteKind = 'harp' | 'muted' | 'tine' | 'bell' | 'glass' | 'marimba' | 'gong' | 'metal';
export interface NoteBuf {
  buf: AudioBuffer;
  rate: number;
}

const NOTE_SR = 32000;

/** Karplus-Strong plucked string. */
function renderPluck(f: number, dur: number, t60: number, bright: number, rng: Rng): { data: Float32Array; rate: number } {
  const sr = NOTE_SR;
  const n = Math.floor(sr * dur);
  const out = new Float32Array(n);
  const P = Math.max(4, Math.round(sr / f - 0.5));
  const d = new Float32Array(P);
  let lp = 0;
  const a = 0.18 + 0.75 * bright;
  for (let i = 0; i < P; i++) {
    lp += a * (rng.next() * 2 - 1 - lp);
    d[i] = lp;
  }
  // pluck position comb
  const pp = Math.max(1, Math.round(P * 0.13));
  const e = new Float32Array(P);
  for (let i = 0; i < P; i++) e[i] = d[i] - 0.85 * d[(i + pp) % P];
  let mean = 0;
  for (let i = 0; i < P; i++) mean += e[i];
  mean /= P;
  for (let i = 0; i < P; i++) d[i] = e[i] - mean;
  const g = Math.pow(10, -3 / (t60 * f));
  let idx = 0;
  // simple soundboard resonance (2-pole) for body
  const bf = 190 / sr, br = 0.995;
  const c1 = 2 * br * Math.cos(TAU * bf), c2 = -br * br;
  let y1 = 0, y2 = 0;
  for (let i = 0; i < n; i++) {
    const cur = d[idx];
    const nxt = d[(idx + 1) % P];
    d[idx] = g * 0.5 * (cur + nxt);
    idx = (idx + 1) % P;
    const body = cur * 0.02 + c1 * y1 + c2 * y2;
    y2 = y1;
    y1 = body;
    out[i] = cur + body * 0.25;
  }
  // short attack ramp to avoid click
  const ar = Math.floor(sr * 0.002);
  for (let i = 0; i < ar; i++) out[i] *= i / ar;
  return { data: out, rate: f / (sr / (P + 0.5)) };
}

function renderTine(f: number, rng: Rng): Float32Array {
  const sr = NOTE_SR;
  const dur = 2.4;
  const n = Math.floor(sr * dur);
  const out = new Float32Array(n);
  const midi = 69 + 12 * Math.log2(f / 440);
  const tau = clamp(1.5 - (midi - 60) * 0.045, 0.3, 1.6);
  const ph = rng.next() * TAU;
  const f2 = f * 5.93, f3 = f * 2.01;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const atk = Math.min(1, t / 0.0015);
    let y = Math.sin(TAU * f * t) * Math.exp(-t / tau);
    if (f2 < sr / 2) y += 0.28 * Math.sin(TAU * f2 * t + ph) * Math.exp(-t / 0.05);
    y += 0.07 * Math.sin(TAU * f3 * t) * Math.exp(-t / (tau * 0.4));
    out[i] = y * atk;
  }
  // tiny mallet click
  const cl = Math.floor(sr * 0.004);
  for (let i = 0; i < cl; i++) out[i] += (rng.next() * 2 - 1) * 0.25 * (1 - i / cl);
  return out;
}

function renderFM(f: number, ratio: number, index: number, tau: number, tauI: number, dur: number, detune = 0): Float32Array {
  const sr = NOTE_SR;
  const n = Math.floor(sr * dur);
  const out = new Float32Array(n);
  const fm = f * ratio;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const I = index * Math.exp(-t / tauI);
    const env = Math.exp(-t / tau) * Math.min(1, t / 0.002);
    let y = Math.sin(TAU * f * t + I * Math.sin(TAU * fm * t));
    if (detune) y = 0.6 * y + 0.4 * Math.sin(TAU * f * (1 + detune) * t + I * 0.8 * Math.sin(TAU * fm * (1 + detune) * t));
    out[i] = y * env;
  }
  return out;
}

function renderMarimba(f: number, rng: Rng): Float32Array {
  const sr = NOTE_SR;
  const n = Math.floor(sr * 1.0);
  const out = new Float32Array(n);
  const tau = clamp(0.5 - (f - 200) / 4000, 0.12, 0.5);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let y = Math.sin(TAU * f * t) * Math.exp(-t / tau);
    if (f * 3.93 < sr / 2) y += 0.3 * Math.sin(TAU * f * 3.93 * t) * Math.exp(-t / 0.04);
    if (f * 9.2 < sr / 2) y += 0.08 * Math.sin(TAU * f * 9.2 * t) * Math.exp(-t / 0.012);
    out[i] = y * Math.min(1, t / 0.001);
  }
  const cl = Math.floor(sr * 0.003);
  for (let i = 0; i < cl; i++) out[i] += (rng.next() * 2 - 1) * 0.2 * (1 - i / cl);
  return out;
}

/** Free-bar metal (inharmonic partials with beating pairs): cold, glassy, slightly unsettling. */
function renderMetal(f: number, rng: Rng): Float32Array {
  const sr = NOTE_SR;
  const dur = 3.2;
  const n = Math.floor(sr * dur);
  const out = new Float32Array(n);
  const ratios = [1, 2.756, 5.404, 8.933, 13.34];
  const amps = [1, 0.55, 0.32, 0.18, 0.1];
  const taus = [1.3, 0.8, 0.45, 0.25, 0.14];
  for (let k = 0; k < ratios.length; k++) {
    const fk = f * ratios[k];
    if (fk > sr * 0.45) continue;
    const beat = 0.6 + rng.next() * 2.2;
    const ph = rng.next() * TAU;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const e = Math.exp(-t / taus[k]);
      if (e < 1e-4) break;
      out[i] += amps[k] * e * (Math.sin(TAU * fk * t + ph) + 0.5 * Math.sin(TAU * (fk + beat) * t));
    }
  }
  for (let i = 0; i < 64; i++) out[i] *= i / 64;
  return out;
}

// ---------------------------------------------------------------- impulse responses
export interface IRSpec {
  dur: number;
  t60: number;
  pre: number;
  damp0: number; // lowpass Hz at start
  damp1: number; // lowpass Hz at end
  early?: [number, number, number][]; // [time, gain, channel(-1 both,0 L,1 R)]
  attack?: number;
}

export function makeIR(sr: number, s: IRSpec, rng: Rng): AudioBuffer {
  const len = Math.floor(sr * s.dur);
  const buf = new AudioBuffer({ length: len, numberOfChannels: 2, sampleRate: sr });
  const pre = Math.floor(s.pre * sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = new Float32Array(len);
    let lp = 0;
    const atk = Math.max(1, Math.floor((s.attack ?? 0.012) * sr));
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr;
      const fc = s.damp0 * Math.pow(s.damp1 / s.damp0, Math.min(1, t / s.t60));
      const a = 1 - Math.exp((-TAU * fc) / sr);
      lp += a * (rng.next() * 2 - 1 - lp);
      const env = Math.exp((-6.9 * t) / s.t60) * Math.min(1, (i - pre) / atk);
      d[i] = lp * env;
    }
    if (s.early) {
      for (const [et, eg, ec] of s.early) {
        if (ec >= 0 && ec !== ch) continue;
        const i0 = Math.floor(et * sr);
        const w = Math.floor(sr * 0.012);
        let l2 = 0;
        for (let i = 0; i < w && i0 + i < len; i++) {
          l2 += 0.35 * (rng.next() * 2 - 1 - l2);
          d[i0 + i] += l2 * eg * 3 * (1 - i / w);
        }
      }
    }
    // fade tail
    const fade = Math.floor(sr * 0.1);
    for (let i = 0; i < fade; i++) d[len - 1 - i] *= i / fade;
    buf.copyToChannel(d as Float32Array<ArrayBuffer>, ch);
  }
  return buf;
}

export const IRS: Record<'hall' | 'forest' | 'cave' | 'canyon', (rng: Rng) => IRSpec> = {
  hall: () => ({ dur: 3.8, t60: 3.3, pre: 0.02, damp0: 7500, damp1: 1800, attack: 0.03 }),
  forest: (rng) => ({
    dur: 2.4,
    t60: 1.9,
    pre: 0.008,
    damp0: 6000,
    damp1: 1500,
    early: Array.from({ length: 9 }, () => [rng.range(0.015, 0.14), rng.range(0.15, 0.4), rng.int(-1, 1)] as [number, number, number]),
  }),
  cave: (rng) => ({
    dur: 6,
    t60: 5.2,
    pre: 0.012,
    damp0: 2600,
    damp1: 500,
    attack: 0.02,
    early: Array.from({ length: 16 }, () => [rng.range(0.01, 0.09), rng.range(0.2, 0.5), rng.int(-1, 1)] as [number, number, number]),
  }),
  canyon: () => ({
    dur: 5,
    t60: 3.6,
    pre: 0.03,
    damp0: 4200,
    damp1: 900,
    attack: 0.05,
    early: [
      [0.21, 0.9, 0], [0.27, 0.85, 1], [0.47, 0.6, 1], [0.55, 0.55, 0], [0.86, 0.4, 0], [0.97, 0.35, 1],
      [1.3, 0.25, 1], [1.42, 0.22, 0], [1.85, 0.14, -1],
    ],
  }),
};

// ---------------------------------------------------------------- resource bank
export class Bank {
  readonly rng = new Rng(0x5eed);
  private noises = new Map<string, AudioBuffer>();
  private notes = new Map<string, NoteBuf>();
  private irs = new Map<string, AudioBuffer>();
  constructor(readonly sr: number) {}

  noise(color: NoiseColor, stereo = false): AudioBuffer {
    const key = color + (stereo ? 's' : 'm');
    let b = this.noises.get(key);
    if (!b) {
      b = noiseBuffer(this.sr, stereo ? 9 : 3, stereo ? 2 : 1, color, this.rng);
      this.noises.set(key, b);
    }
    return b;
  }

  note(kind: NoteKind, midi: number): NoteBuf {
    const m = Math.round(midi);
    const key = kind + m;
    let nb = this.notes.get(key);
    if (nb) return nb;
    const f = mtof(m);
    const rng = new Rng(m * 7919 + kind.length * 131);
    let data: Float32Array;
    let rate = 1;
    switch (kind) {
      case 'harp': {
        const r = renderPluck(f, clamp(3.4 - (m - 48) * 0.04, 1.4, 3.4), clamp(3.2 - (m - 48) * 0.05, 1.1, 3.2), 0.45, rng);
        data = r.data;
        rate = r.rate;
        break;
      }
      case 'muted': {
        const r = renderPluck(f, 0.7, 0.32, 0.25, rng);
        data = r.data;
        rate = r.rate;
        break;
      }
      case 'tine':
        data = renderTine(f, rng);
        break;
      case 'bell':
        data = renderFM(f, 1.4, 5, 1.6, 0.7, 4);
        break;
      case 'gong':
        data = renderFM(f, 1.414, 7, 2.6, 1.2, 5.5, 0.003);
        break;
      case 'glass':
        data = renderFM(f, 3.52, 2.2, 1.3, 0.45, 3.2, 0.0045);
        break;
      case 'marimba':
        data = renderMarimba(f, rng);
        break;
      case 'metal':
        data = renderMetal(f, rng);
        break;
    }
    nb = { buf: toBuffer(data, NOTE_SR), rate };
    this.notes.set(key, nb);
    return nb;
  }

  ir(name: keyof typeof IRS): AudioBuffer {
    let b = this.irs.get(name);
    if (!b) {
      const rng = new Rng(name.length * 977);
      b = makeIR(this.sr, IRS[name](rng), rng);
      this.irs.set(name, b);
    }
    return b;
  }
}
