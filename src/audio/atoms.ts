// Sound atoms: small reusable building blocks (knocks, grains, creaks, birds, formant voices, heartbeats …)
// shared by the SFX recipes, the ambience beds and the score. Each returns an output node the caller routes.
import { ahr, clamp, curve, type NoiseColor, type NoteKind, perc, pts, xpts } from './dsp';
import type { Patch } from './patch';

/** short filtered noise impulse */
export function click(P: Patch, t: number, f: number, lvl: number, d = 0.006, type: BiquadFilterType = 'bandpass', Q = 1.2): GainNode {
  const n = P.noise('white', t, t + d + 0.03);
  const b = P.bq(type, f, Q);
  const g = P.g(0);
  perc(g.gain, t, lvl, 0.0005, d);
  P.c(n, b, g);
  return g;
}

/** filtered noise burst with attack/decay */
export function burst(P: Patch, t: number, o: { color?: NoiseColor; type?: BiquadFilterType; f: number; Q?: number; a: number; d: number; lvl: number; rate?: number }): GainNode {
  const n = P.noise(o.color ?? 'white', t, t + o.a + o.d + 0.05, o.rate ?? 1);
  const b = P.bq(o.type ?? 'lowpass', o.f, o.Q ?? 0.707);
  const g = P.g(0);
  perc(g.gain, t, o.lvl, o.a, o.d);
  P.c(n, b, g);
  return g;
}

/** pitched sine (or other) glide with percussive envelope: thuds, pops, zaps */
export function thud(P: Patch, t: number, f0: number, f1: number, d: number, lvl: number, type: OscillatorType = 'sine', a = 0.002): GainNode {
  const o = P.osc(type, f0, t, t + a + d + 0.05);
  xpts(o.frequency, t, [[0, f0], [Math.max(0.01, d * 0.6), f1]]);
  const g = P.g(0);
  perc(g.gain, t, lvl, a, d);
  P.c(o, g);
  return g;
}

/** modal wood knock (hollow plank / wooden UI tick) */
export function knock(P: Patch, t: number, f: number, lvl: number, decay = 0.07, hollow = 1): GainNode {
  const out = P.g(lvl);
  const modes: [number, number, number][] = [
    [1, 1, decay],
    [2.31 + P.r(-0.05, 0.05), 0.45 * hollow, decay * 0.55],
    [4.07 + P.r(-0.08, 0.08), 0.18, decay * 0.3],
  ];
  for (const [r, a, d] of modes) {
    const o = P.osc('sine', f * r, t, t + d + 0.05);
    const g = P.g(0);
    perc(g.gain, t, a, 0.001, d);
    P.c(o, g, out);
  }
  click(P, t, f * 3.2, 0.35, 0.004).connect(out);
  return out;
}

/** many tiny filtered noise grains on one source: crackle, rustle, debris, dust, claps */
export function grains(
  P: Patch,
  t: number,
  dur: number,
  n: number,
  o: { color?: NoiseColor; type?: BiquadFilterType; lo: number; hi: number; Q?: number; lvl: number; dmin: number; dmax: number; dist?: (u: number) => number; decay?: boolean },
): GainNode {
  const src = P.noise(o.color ?? 'white', t, t + dur + o.dmax * 4 + 0.05);
  const flt = P.bq(o.type ?? 'bandpass', o.lo, o.Q ?? 1);
  const g = P.g(0);
  g.gain.setValueAtTime(0, t);
  const times: number[] = [];
  for (let i = 0; i < n; i++) times.push(t + dur * (o.dist ? o.dist(P.r(0, 1)) : P.r(0, 1)));
  times.sort((a, b) => a - b);
  let last = -1;
  for (const ti of times) {
    if (ti - last < 0.0015) continue;
    last = ti;
    const fall = o.decay ? 1 - 0.75 * ((ti - t) / dur) : 1;
    flt.frequency.setValueAtTime(P.r(o.lo, o.hi), ti);
    const d = P.r(o.dmin, o.dmax);
    g.gain.setValueAtTime(0, ti);
    g.gain.linearRampToValueAtTime(o.lvl * P.r(0.25, 1) * fall, ti + 0.0007);
    g.gain.setTargetAtTime(0, ti + 0.0007, d / 3);
  }
  P.c(src, flt, g);
  return g;
}

/** stick-slip wood creak: irregular pulse train through wooden body resonances. size>1 = bigger/lower */
export function creak(P: Patch, t: number, dur: number, size: number, lvl: number): GainNode {
  const rate0 = P.r(16, 36) / Math.sqrt(size);
  const t1 = t + dur + 0.1;
  const o = P.osc('sawtooth', rate0, t, t1);
  const steps = Math.max(3, Math.ceil(dur * 5));
  o.frequency.setValueAtTime(rate0, t);
  for (let i = 1; i <= steps; i++) o.frequency.linearRampToValueAtTime(rate0 * P.r(0.45, 1.9), t + (dur * i) / steps);
  // stick-slip jitter
  const jn = P.noise('white', t, t1);
  const jl = P.bq('lowpass', 40, 0.7);
  const jg = P.g(rate0 * 1.2);
  P.c(jn, jl, jg);
  jg.connect(o.frequency);
  const sum = P.g(1);
  const res: [number, number, number][] = [
    [210, 9, 1],
    [480, 11, 0.7],
    [1050, 12, 0.35],
  ];
  for (const [fr, q, a] of res) {
    const b = P.bq('bandpass', (fr * P.r(0.85, 1.15)) / size, q);
    const fb = b.frequency.value;
    b.frequency.setValueAtTime(fb, t);
    b.frequency.linearRampToValueAtTime(fb * P.r(0.8, 1.25), t + dur);
    const g = P.g(a * 9);
    P.c(o, b, g, sum);
  }
  const env = P.g(0);
  pts(env.gain, t, [
    [0, 0],
    [dur * P.r(0.08, 0.25), lvl],
    [dur * 0.5, lvl * P.r(0.4, 1)],
    [dur * 0.8, lvl * P.r(0.5, 1)],
    [dur, 0],
  ]);
  sum.connect(env);
  return env;
}

/** play a pre-rendered instrument note with gain */
export function chime(P: Patch, t: number, kind: NoteKind, midi: number, lvl: number, dur?: number, cents = 0): GainNode {
  const s = P.note(kind, midi, t, dur, cents);
  const g = P.g(lvl);
  if (dur !== undefined) {
    g.gain.setValueAtTime(lvl, t);
    g.gain.setValueAtTime(lvl, t + Math.max(0, dur - 0.08));
    g.gain.linearRampToValueAtTime(0, t + dur);
  }
  s.connect(g);
  return g;
}

/** band-passed noise sweep with pan motion */
export function whoosh(P: Patch, t: number, dur: number, fA: number, fB: number, lvl: number, panA = 0, panB = 0, fPeak?: number): GainNode {
  const n = P.noise('pink', t, t + dur + 0.05);
  const b = P.bq('bandpass', fA, 1.1);
  const peak = fPeak ?? Math.max(fA, fB) * 1.3;
  xpts(b.frequency, t, [[0, fA], [dur * 0.45, peak], [dur, fB]]);
  const g = P.g(0);
  pts(g.gain, t, [[0, 0], [dur * 0.45, lvl], [dur, 0]]);
  const p = P.pan(panA);
  p.pan.setValueAtTime(panA, t);
  p.pan.linearRampToValueAtTime(panB, t + dur);
  P.c(n, b, g, p);
  return p as unknown as GainNode;
}

/** reverse-cymbal style rising noise swell ending at t+dur */
export function riser(P: Patch, t: number, dur: number, lvl: number, f0 = 800, f1 = 7000): GainNode {
  const n = P.noise('white', t, t + dur + 0.02);
  const b = P.bq('highpass', f0, 0.8);
  xpts(b.frequency, t, [[0, f0], [dur, f1]]);
  const g = P.g(0);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(lvl, t + dur);
  g.gain.linearRampToValueAtTime(0, t + dur + 0.015);
  P.c(n, b, g);
  return g;
}

export function sub(P: Patch, t: number, f0: number, f1: number, dur: number, lvl: number): GainNode {
  const o = P.osc('sine', f0, t, t + dur + 0.1);
  xpts(o.frequency, t, [[0, f0], [dur, f1]]);
  const g = P.g(0);
  perc(g.gain, t, lvl, 0.004, dur);
  const sh = P.ws(curve('soft', 0.6));
  P.c(o, g, sh);
  return sh as unknown as GainNode;
}

/** water drip "plink" */
export function drip(P: Patch, t: number, f: number, lvl: number): GainNode {
  const o = P.osc('sine', f, t, t + 0.2);
  xpts(o.frequency, t, [[0, f * 0.8], [0.012, f * 1.5], [0.08, f * 1.65]]);
  const g = P.g(0);
  perc(g.gain, t, lvl, 0.001, 0.09);
  P.c(o, g);
  const c = click(P, t, f * 2.5, lvl * 0.25, 0.003);
  c.connect(g);
  return g;
}

export function bubble(P: Patch, t: number, f: number, lvl: number, d = 0.035): GainNode {
  const o = P.osc('sine', f, t, t + d + 0.03);
  xpts(o.frequency, t, [[0, f], [d, f * P.r(1.8, 2.6)]]);
  const g = P.g(0);
  perc(g.gain, t, lvl, 0.003, d);
  P.c(o, g);
  return g;
}

// ------------------------------------------------------------------ formant voices
const VOW: Record<string, [number, number, number]> = {
  a: [780, 1200, 2700],
  e: [480, 1900, 2600],
  i: [320, 2300, 3000],
  o: [500, 850, 2600],
  u: [350, 650, 2400],
  h: [650, 1400, 2600],
  m: [280, 1100, 2400],
};
export interface VoiceOpts {
  f0: [number, number][];
  vowels: [number, string][];
  amp: [number, number][];
  breath?: number;
  voiced?: number;
  scale?: number;
  vib?: number; // cents
}
/** formant-filtered saw + breath noise: abstract vocal textures (crowds, gasps, laughs, whispers, hums) */
export function voice(P: Patch, t: number, o: VoiceOpts): GainNode {
  const dur = o.amp[o.amp.length - 1][0];
  const t1 = t + dur + 0.05;
  const mixIn = P.g(1);
  const voiced = o.voiced ?? 1;
  if (voiced > 0) {
    const s = P.osc('sawtooth', o.f0[0][1], t, t1);
    xpts(s.frequency, t, o.f0);
    if (o.vib) {
      const v = P.osc('sine', P.r(4.5, 6.2), t, t1);
      const vg = P.g(o.vib);
      P.c(v, vg);
      vg.connect(s.detune);
    }
    const sg = P.g(voiced);
    P.c(s, sg, mixIn);
  }
  if (o.breath) {
    const n = P.noise('white', t, t1);
    const ng = P.g(o.breath * 1.6);
    P.c(n, ng, mixIn);
  }
  const sum = P.g(1);
  const sc = o.scale ?? 1;
  const gains = [1, 0.55, 0.2];
  const qs = [6, 8, 10];
  for (let k = 0; k < 3; k++) {
    const b = P.bq('bandpass', VOW[o.vowels[0][1]][k] * sc, qs[k]);
    b.frequency.setValueAtTime(VOW[o.vowels[0][1]][k] * sc, t + o.vowels[0][0]);
    for (let i = 1; i < o.vowels.length; i++) b.frequency.linearRampToValueAtTime(VOW[o.vowels[i][1]][k] * sc, t + o.vowels[i][0]);
    const g = P.g(gains[k] * 2.2);
    P.c(mixIn, b, g, sum);
  }
  const lp = P.bq('lowpass', 4200 * sc, 0.6);
  const env = P.g(0);
  pts(env.gain, t, o.amp);
  P.c(sum, lp, env);
  return env;
}

// ------------------------------------------------------------------ birds
export type Bird = 'chip' | 'whistle' | 'trill' | 'warble' | 'thrush' | 'dove' | 'hawk' | 'owl' | 'crow' | 'weak';
/** synthesised bird call. Returns output node; P.end tracks duration. */
export function bird(P: Patch, t: number, kind: Bird, lvl: number): GainNode {
  const out = P.g(lvl);
  const sh = P.ws(curve('soft', 0.25));
  const mk = (type: OscillatorType, dur: number) => {
    const o = P.osc(type, 1000, t, t + dur + 0.05);
    const g = P.g(0);
    g.gain.setValueAtTime(0, t);
    P.c(o, g, sh);
    return { o, g };
  };
  sh.connect(out);
  const note = (o: OscillatorNode, g: GainNode, t0: number, d: number, fs: [number, number][], a = 1, atk = 0.008) => {
    xpts(o.frequency, t0, fs);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(a, t0 + atk);
    g.gain.setValueAtTime(a, t0 + Math.max(atk, d - atk * 1.5));
    g.gain.linearRampToValueAtTime(0, t0 + d);
  };
  switch (kind) {
    case 'chip': {
      const { o, g } = mk('sine', 0.6);
      const n = P.rng.int(1, 3);
      const f = P.r(3200, 4800);
      for (let i = 0; i < n; i++) {
        const t0 = t + i * P.r(0.09, 0.16);
        note(o, g, t0, 0.045, [[0, f * 0.85], [0.015, f * 1.2], [0.045, f * 0.9]], P.r(0.6, 1), 0.004);
      }
      break;
    }
    case 'whistle': {
      const { o, g } = mk('sine', 0.8);
      const f = P.r(3000, 4100);
      note(o, g, t, 0.22, [[0, f], [0.22, f * 0.97]]);
      note(o, g, t + 0.3, 0.3, [[0, f * 0.82], [0.3, f * 0.8]], 0.8);
      break;
    }
    case 'trill': {
      const n = P.rng.int(8, 15);
      const { o, g } = mk('sine', n * 0.045 + 0.1);
      let f = P.r(4200, 5600);
      for (let i = 0; i < n; i++) {
        const t0 = t + i * 0.043;
        note(o, g, t0, 0.03, [[0, f * 1.22], [0.03, f * 0.86]], 0.5 + 0.5 * Math.sin((i / n) * Math.PI), 0.003);
        f *= P.r(0.97, 1.0);
      }
      break;
    }
    case 'warble': {
      const d = P.r(0.6, 1.1);
      const { o, g } = mk('sine', d);
      const m = P.osc('sine', P.r(22, 38), t, t + d + 0.05);
      const mg = P.g(P.r(220, 480));
      P.c(m, mg);
      mg.connect(o.frequency);
      const f = P.r(2800, 4000);
      const pts5: [number, number][] = [[0, f]];
      for (let i = 1; i <= 4; i++) pts5.push([(d * i) / 4, f * P.r(0.8, 1.3)]);
      note(o, g, t, d, pts5, 0.8, 0.03);
      break;
    }
    case 'thrush': {
      const n = P.rng.int(3, 5);
      const { o, g } = mk('sine', 2.2);
      const scale = [1, 1.125, 1.25, 1.5, 1.68, 2];
      const base = P.r(1700, 2300);
      let tt = t;
      for (let i = 0; i < n; i++) {
        const f = base * P.pick(scale);
        const d = P.r(0.09, 0.22);
        note(o, g, tt, d, [[0, f * 0.96], [d * 0.3, f], [d, f * P.r(0.95, 1.05)]], P.r(0.6, 1), 0.012);
        tt += d + P.r(0.04, 0.12);
      }
      if (P.ch(0.5)) {
        for (let i = 0; i < 6; i++) {
          const f = base * 2.2;
          note(o, g, tt + i * 0.035, 0.025, [[0, f * 1.1], [0.025, f * 0.9]], 0.5, 0.003);
        }
      }
      break;
    }
    case 'dove': {
      const { o, g } = mk('sine', 2);
      const f = P.r(460, 600);
      note(o, g, t, 0.3, [[0, f * 0.95], [0.12, f], [0.3, f * 0.94]], 0.6, 0.06);
      note(o, g, t + 0.45, 0.5, [[0, f * 1.04], [0.2, f * 1.08], [0.5, f * 0.95]], 1, 0.08);
      note(o, g, t + 1.05, 0.28, [[0, f * 0.97], [0.28, f * 0.92]], 0.7, 0.06);
      break;
    }
    case 'hawk': {
      const { o, g } = mk('triangle', 1.6);
      const m = P.osc('sine', P.r(150, 220), t, t + 1.6);
      const mg = P.g(180);
      P.c(m, mg);
      mg.connect(o.frequency);
      const f = P.r(2600, 3100);
      note(o, g, t, 1.4, [[0, f * 0.9], [0.12, f * 1.08], [0.5, f], [1.4, f * 0.62]], 1, 0.04);
      break;
    }
    case 'owl': {
      const { o, g } = mk('sine', 2.4);
      const f = P.r(330, 400);
      note(o, g, t, 0.55, [[0, f * 1.02], [0.2, f], [0.55, f * 0.94]], 1, 0.09);
      note(o, g, t + 0.9, 0.25, [[0, f], [0.25, f * 0.96]], 0.7, 0.05);
      note(o, g, t + 1.25, 0.6, [[0, f * 1.02], [0.6, f * 0.92]], 0.9, 0.08);
      // breath
      const nb = burst(P, t, { color: 'pink', type: 'bandpass', f: f * 2, Q: 2, a: 0.1, d: 0.5, lvl: 0.25 });
      nb.connect(out);
      break;
    }
    case 'crow': {
      const n = P.rng.int(2, 3);
      for (let i = 0; i < n; i++) {
        const f0 = P.r(480, 620);
        voice(P, t + i * 0.42, {
          f0: [[0, f0], [0.12, f0 * 1.05], [0.3, f0 * 0.85]],
          vowels: [[0, 'a'], [0.3, 'o']],
          amp: [[0, 0], [0.03, 0.5], [0.22, 0.4], [0.3, 0]],
          breath: 0.25,
          scale: 1.5,
        }).connect(out);
      }
      break;
    }
    case 'weak': {
      // a bird call that falters and stops mid-phrase (corruption)
      const { o, g } = mk('sine', 0.9);
      const f = P.r(2600, 3400);
      note(o, g, t, 0.18, [[0, f], [0.18, f * 0.92]], 0.7);
      note(o, g, t + 0.3, 0.12, [[0, f * 0.86], [0.12, f * 0.7]], 0.35);
      break;
    }
  }
  return out;
}

/** woodpecker drum roll (distant) */
export function woodpecker(P: Patch, t: number, lvl: number): GainNode {
  const n = P.rng.int(10, 20);
  const rate = P.r(15, 21);
  const dur = n / rate;
  const src = P.noise('white', t, t + dur + 0.1);
  const b = P.bq('bandpass', P.r(1000, 1500), 6);
  const b2 = P.bq('peaking', 520, 3, 9);
  const g = P.g(0);
  for (let i = 0; i < n; i++) {
    const ti = t + i / rate;
    const a = lvl * (1 - (i / n) * 0.6) * P.r(0.8, 1);
    g.gain.setValueAtTime(0, ti);
    g.gain.linearRampToValueAtTime(a, ti + 0.001);
    g.gain.setTargetAtTime(0, ti + 0.001, 0.006);
  }
  P.c(src, b, b2, g);
  const out = P.g(3);
  g.connect(out);
  return out;
}

/** one heartbeat (lub-dub). Physical low thump with upper harmonics so it reads on laptop speakers. */
export function heartbeat(P: Patch, t: number, bpm: number, lvl: number): GainNode {
  const out = P.g(lvl);
  const sh = P.ws(curve('soft', 0.8));
  const post = P.bq('lowpass', 900, 0.5);
  P.c(sh, post, out);
  const gap = clamp(0.34 - (bpm - 60) * 0.0013, 0.17, 0.34);
  const heavy = clamp((bpm - 90) / 80, 0, 1);
  const one = (t0: number, f0: number, f1: number, d: number, a: number) => {
    const o = P.osc('sine', f0, t0, t0 + d + 0.08);
    xpts(o.frequency, t0, [[0, f0], [d, f1]]);
    const g = P.g(0);
    perc(g.gain, t0, a, 0.005, d);
    P.c(o, g, sh);
    const o2 = P.osc('triangle', f0 * 2.02, t0, t0 + d + 0.05);
    xpts(o2.frequency, t0, [[0, f0 * 2.02], [d * 0.7, f1 * 2.1]]);
    const g2 = P.g(0);
    perc(g2.gain, t0, a * 0.3, 0.004, d * 0.55);
    P.c(o2, g2, sh);
    const n = P.noise('brown', t0, t0 + d + 0.05);
    const nl = P.bq('lowpass', 170 + heavy * 60, 0.8);
    const ng = P.g(0);
    perc(ng.gain, t0, a * 0.9, 0.003, d * 0.6);
    P.c(n, nl, ng, sh);
    const k = click(P, t0, 650, a * 0.06, 0.018);
    k.connect(out);
  };
  one(t, 64 + heavy * 6, 40, 0.16 + heavy * 0.04, 0.9);
  one(t + gap, 80 + heavy * 6, 52, 0.11, 0.62);
  return out;
}

/** soft swelling chord pad (sines/triangles) for magical one-shots */
export function padSwell(P: Patch, t: number, midis: number[], lvl: number, a: number, h: number, r: number, type: OscillatorType = 'triangle', lp0 = 600, lp1 = 4000): GainNode {
  const sum = P.g(1);
  const end = t + a + h + r + 0.05;
  for (const m of midis) {
    const f = 440 * Math.pow(2, (m - 69) / 12);
    for (const det of [-6, 6]) {
      const o = P.osc(type, f, t, end, det + P.r(-3, 3));
      const g = P.g(1 / midis.length / 2);
      P.c(o, g, sum);
    }
  }
  const lp = P.bq('lowpass', lp0, 0.9);
  xpts(lp.frequency, t, [[0, lp0], [a, lp1], [a + h + r, lp0]]);
  const env = P.g(0);
  ahr(env.gain, t, lvl, a, h, r);
  P.c(sum, lp, env);
  return env;
}

/** shimmering high partials with staggered onsets */
export function shimmer(P: Patch, t: number, dur: number, n: number, lvl: number, midis: number[], kind: 'sine' | 'tine' | 'glass' = 'sine'): GainNode {
  const out = P.g(1);
  for (let i = 0; i < n; i++) {
    const t0 = t + P.r(0, dur * 0.6);
    const m = P.pick(midis);
    if (kind === 'sine') {
      const f = 440 * Math.pow(2, (m - 69) / 12);
      const d = P.r(0.25, Math.max(0.3, dur * 0.6));
      const o = P.osc('sine', f, t0, t0 + d + 0.05, P.r(-8, 8));
      const g = P.g(0);
      pts(g.gain, t0, [[0, 0], [d * 0.3, lvl * P.r(0.4, 1)], [d * 0.55, lvl * P.r(0.1, 0.6)], [d * 0.75, lvl * P.r(0.2, 0.7)], [d, 0]]);
      P.c(o, g, out);
    } else {
      chime(P, t0, kind, m, lvl * P.r(0.4, 1)).connect(out);
    }
  }
  return out;
}
