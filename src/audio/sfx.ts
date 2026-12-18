// Procedural SFX recipes — one per SfxName. Each recipe builds its sound inside a Patch starting at P.t.
// Pitch variation comes from P.p (set by the player); timbre variation from P.r()/P.pick() (seeded when exact).
import type { SfxName } from './types';
import type { Patch } from './patch';
import { ahr, curve, perc, pts, xpts } from './dsp';
import {
  bird, bubble, burst, chime, click, creak, drip, grains, heartbeat, knock, padSwell, riser, shimmer, sub, thud, voice, whoosh,
  type Bird,
} from './atoms';

export interface Recipe {
  fn: (P: Patch) => void;
  /** random pitch variation in semitones (± range) */
  vary?: number;
  /** max simultaneous voices of this sound */
  poly?: number;
  /** minimum ms between triggers */
  gap?: number;
  /** PannerNode refDistance for positional playback */
  ref?: number;
  /** auto-duck score/ambience [amount, seconds] */
  duck?: [number, number];
  /** output trim (level balancing) */
  lvl?: number;
}

const semi = (P: Patch) => 12 * Math.log2(P.p);
const PENTA = [62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86];

function strum(P: Patch, t: number, kind: 'harp' | 'tine' | 'marimba' | 'muted', midis: number[], gap: number, lvl: number, h = 0.3) {
  const s = semi(P);
  midis.forEach((m, i) => P.mix(chime(P, t + i * gap * P.r(0.85, 1.15), kind, m + s, lvl * P.r(0.8, 1)), { d: 1, h }));
}

function footstep(P: Patch, kind: 'wood' | 'dirt' | 'stone' | 'moss') {
  const t = P.t;
  const toe = t + P.r(0.022, 0.042);
  const lv = P.r(0.75, 1);
  switch (kind) {
    case 'wood': {
      const f = P.f(P.r(165, 235));
      P.mix(knock(P, t, f, 0.5 * lv, 0.065, 1.2), { d: 1, e: 0.12 });
      P.mix(knock(P, toe, f * 1.5, 0.2 * lv, 0.04), { d: 1, e: 0.08 });
      P.mix(burst(P, t, { color: 'pink', type: 'lowpass', f: 900, a: 0.002, d: 0.05, lvl: 0.25 * lv }));
      if (P.ch(0.12)) P.mix(creak(P, t + 0.02, P.r(0.12, 0.25), 0.8, 0.05), { d: 1, e: 0.1 });
      break;
    }
    case 'dirt': {
      P.mix(burst(P, t, { color: 'pink', type: 'lowpass', f: P.f(1500), Q: 0.8, a: 0.004, d: 0.075, lvl: 0.7 * lv }), { d: 1, e: 0.06 });
      P.mix(grains(P, t, 0.06, 6, { type: 'bandpass', lo: 1500, hi: 4200, Q: 1.4, lvl: 0.45 * lv, dmin: 0.004, dmax: 0.012 }));
      P.mix(thud(P, t, P.f(85), 50, 0.06, 0.35 * lv));
      P.mix(burst(P, toe, { color: 'pink', type: 'lowpass', f: P.f(2000), a: 0.003, d: 0.05, lvl: 0.35 * lv }));
      break;
    }
    case 'stone': {
      P.mix(click(P, t, P.f(2600), 0.55 * lv, 0.007, 'bandpass', 1.6), { d: 1, e: 0.12 });
      P.mix(burst(P, t, { type: 'bandpass', f: P.f(1150), Q: 1.5, a: 0.001, d: 0.05, lvl: 0.45 * lv }), { d: 1, e: 0.1 });
      P.mix(grains(P, t + 0.01, 0.05, 4, { type: 'highpass', lo: 3000, hi: 7000, lvl: 0.18 * lv, dmin: 0.003, dmax: 0.01 }));
      P.mix(thud(P, t, P.f(120), 70, 0.05, 0.3 * lv));
      P.mix(click(P, toe, P.f(3000), 0.3 * lv, 0.005), { d: 1, e: 0.08 });
      break;
    }
    case 'moss': {
      P.mix(burst(P, t, { color: 'pink', type: 'lowpass', f: P.f(650), Q: 0.6, a: 0.016, d: 0.12, lvl: 0.75 * lv }));
      P.mix(burst(P, t + 0.01, { color: 'pink', type: 'bandpass', f: P.f(420), Q: 2, a: 0.02, d: 0.08, lvl: 0.35 * lv }));
      P.mix(thud(P, t, P.f(70), 45, 0.08, 0.25 * lv));
      P.mix(grains(P, toe, 0.05, 3, { type: 'bandpass', lo: 1800, hi: 3500, lvl: 0.08 * lv, dmin: 0.005, dmax: 0.015 }));
      break;
    }
  }
}

function crowdVoices(P: Patch, n: number, kind: 'gasp' | 'cheer') {
  const t = P.t;
  for (let i = 0; i < n; i++) {
    const type = P.rng.int(0, 2);
    const base = [P.r(105, 150), P.r(185, 260), P.r(270, 360)][type] * P.p;
    const sc = [0.95, 1.1, 1.25][type] * P.r(0.95, 1.05);
    const t0 = t + (kind === 'gasp' ? P.r(0, 0.14) : P.r(0, 0.35));
    let node: AudioNode;
    if (kind === 'gasp') {
      const pk = P.r(0.16, 0.24);
      node = voice(P, t0, {
        f0: [[0, base * 1.1], [pk + 0.15, base * 1.3]],
        vowels: [[0, 'h'], [pk, P.pick(['a', 'o'])], [pk + 0.15, 'h']],
        amp: [[0, 0], [pk, 0.3], [pk + 0.08, 0.16], [pk + 0.26, 0]],
        breath: 1,
        voiced: 0.12,
        scale: sc,
      });
    } else {
      const d = P.r(1.3, 2.1);
      const v1 = P.pick(['e', 'a', 'o', 'a']);
      node = voice(P, t0, {
        f0: [[0, base], [0.25, base * P.r(1.25, 1.5)], [d * 0.6, base * P.r(1.15, 1.4)], [d, base * P.r(0.9, 1.1)]],
        vowels: [[0, v1], [0.3, 'a'], [d * 0.7, P.pick(['a', 'e', 'o'])], [d, 'h']],
        amp: [[0, 0], [0.12, 0.22], [d * 0.5, 0.18], [d * 0.75, 0.2], [d, 0]],
        breath: 0.3,
        vib: P.r(25, 60),
        scale: sc,
      });
    }
    const p = P.pan(P.r(-0.8, 0.8));
    node.connect(p);
    P.mix(p, { d: 1, h: 0.25, e: 0.2 });
  }
}

export const RECIPES: Record<SfxName, Recipe> = {
  // ------------------------------------------------------------------ UI (wooden / plucked, tasteful)
  ui_hover: {
    vary: 0.3,
    poly: 2,
    gap: 40,
    fn: (P) => {
      P.mix(knock(P, P.t, P.f(1700), 0.12, 0.03, 0.5), { d: 1, h: 0.08 });
      P.mix(chime(P, P.t, 'tine', P.pick([86, 88, 93]) + semi(P), 0.05, 0.3), { d: 1, h: 0.2 });
    },
  },
  ui_click: {
    vary: 0.3,
    poly: 3,
    gap: 25,
    fn: (P) => {
      P.mix(knock(P, P.t, P.f(1250), 0.4, 0.04, 0.8), { d: 1, h: 0.1 });
      P.mix(click(P, P.t, P.f(3500), 0.18, 0.004));
    },
  },
  ui_confirm: {
    vary: 0.15,
    poly: 2,
    gap: 40,
    fn: (P) => {
      const s = semi(P);
      P.mix(chime(P, P.t, 'tine', 74 + s, 0.38), { d: 1, h: 0.3 });
      P.mix(chime(P, P.t + 0.075, 'tine', 81 + s, 0.34), { d: 1, h: 0.35 });
      P.mix(chime(P, P.t, 'harp', 62 + s, 0.22, 1.2), { d: 1, h: 0.2 });
      P.mix(knock(P, P.t, P.f(900), 0.18, 0.04), { d: 1 });
    },
  },
  ui_back: {
    vary: 0.15,
    poly: 2,
    gap: 40,
    fn: (P) => {
      const s = semi(P);
      P.mix(chime(P, P.t, 'tine', 81 + s, 0.26), { d: 1, h: 0.25 });
      P.mix(chime(P, P.t + 0.065, 'tine', 76 + s, 0.24), { d: 1, h: 0.25 });
      P.mix(knock(P, P.t, P.f(700), 0.16, 0.05), { d: 1 });
    },
  },
  ui_error: {
    vary: 0.1,
    poly: 2,
    gap: 80,
    fn: (P) => {
      const s = semi(P);
      P.mix(knock(P, P.t, P.f(210), 0.5, 0.08, 1.3));
      P.mix(knock(P, P.t + 0.09, P.f(190), 0.42, 0.09, 1.3));
      P.mix(chime(P, P.t, 'muted', 50 + s, 0.35, 0.4));
      P.mix(chime(P, P.t + 0.09, 'muted', 51 + s, 0.3, 0.4));
    },
  },
  page_turn: {
    vary: 0.4,
    poly: 2,
    gap: 60,
    fn: (P) => {
      const t = P.t;
      const d = P.r(0.24, 0.34);
      const n = P.noise('white', t, t + d + 0.05);
      const b = P.bq('bandpass', 2400, 0.8);
      xpts(b.frequency, t, [[0, P.f(2000)], [d * 0.6, P.f(5500)], [d, P.f(3500)]]);
      const g = P.g(0);
      pts(g.gain, t, [[0, 0], [d * 0.35, 0.22], [d * 0.7, 0.3], [d, 0]]);
      P.c(n, b, g);
      const p = P.pan(0);
      p.pan.setValueAtTime(-0.3, t);
      p.pan.linearRampToValueAtTime(0.3, t + d);
      g.connect(p);
      P.mix(p, { d: 1, h: 0.1 });
      P.mix(grains(P, t + d * 0.2, d * 0.7, 10, { type: 'highpass', lo: 3000, hi: 6000, lvl: 0.12, dmin: 0.004, dmax: 0.015 }));
      P.mix(burst(P, t + d * 0.75, { color: 'pink', type: 'lowpass', f: 500, a: 0.005, d: 0.06, lvl: 0.35 }));
    },
  },
  codex_unlock: {
    vary: 0,
    poly: 2,
    gap: 200,
    fn: (P) => {
      const t = P.t;
      strum(P, t, 'tine', [74, 78, 81, 86], 0.075, 0.3, 0.45);
      P.mix(chime(P, t + 0.28, 'glass', 93, 0.12), { d: 1, h: 0.6 });
      P.mix(padSwell(P, t, [62, 69, 74, 78], 0.18, 0.35, 0.4, 1.3, 'triangle', 500, 3500), { d: 1, h: 0.4 });
      P.mix(shimmer(P, t + 0.2, 1.2, 8, 0.03, [93, 95, 98, 100, 102]), { d: 1, h: 0.6 });
    },
  },
  achievement: {
    vary: 0,
    poly: 1,
    gap: 300,
    fn: (P) => {
      const t = P.t;
      strum(P, t, 'harp', [62, 66, 69, 74, 78, 81], 0.04, 0.32, 0.35);
      P.mix(chime(P, t + 0.16, 'bell', 86, 0.14), { d: 1, h: 0.5 });
      P.mix(chime(P, t + 0.2, 'tine', 90, 0.2), { d: 1, h: 0.4 });
      P.mix(thud(P, t, 110, 60, 0.25, 0.45), { d: 1, h: 0.2 });
      P.mix(padSwell(P, t, [50, 62, 66, 69], 0.16, 0.15, 0.5, 1.4, 'sawtooth', 600, 2600), { d: 1, h: 0.4 });
      P.mix(shimmer(P, t + 0.15, 1.4, 10, 0.025, [90, 93, 95, 98, 102]), { d: 1, h: 0.6 });
    },
  },
  choice_select: {
    vary: 0.2,
    poly: 2,
    gap: 80,
    fn: (P) => {
      const s = semi(P);
      P.mix(chime(P, P.t, 'harp', 50 + s, 0.4, 1.6), { d: 1, h: 0.3 });
      P.mix(chime(P, P.t + 0.02, 'harp', 57 + s, 0.25, 1.4), { d: 1, h: 0.3 });
      P.mix(chime(P, P.t + 0.05, 'tine', 74 + s, 0.16), { d: 1, h: 0.35 });
      P.mix(knock(P, P.t, P.f(520), 0.22, 0.06));
    },
  },

  // ------------------------------------------------------------------ flowers & cultivation
  pickup_flower: {
    vary: 0.5,
    poly: 3,
    fn: (P) => {
      P.mix(grains(P, P.t, 0.22, 12, { type: 'bandpass', lo: 3000, hi: 7000, Q: 0.9, lvl: 0.22, dmin: 0.005, dmax: 0.02 }));
      P.mix(chime(P, P.t + 0.03, 'tine', P.pick([74, 76, 78, 81]) + semi(P), 0.28), { d: 1, h: 0.35 });
    },
  },
  harvest: {
    vary: 0.3,
    poly: 4,
    fn: (P) => {
      const t = P.t;
      P.mix(click(P, t, P.f(3400), 0.5, 0.005, 'bandpass', 2));
      P.mix(thud(P, t, P.f(420), 170, 0.06, 0.3));
      P.mix(chime(P, t + 0.012, 'harp', P.pick(PENTA.slice(3, 9)) + semi(P), 0.42), { d: 1, h: 0.3 });
      P.mix(grains(P, t, 0.18, 9, { type: 'bandpass', lo: 2500, hi: 6500, lvl: 0.15, dmin: 0.004, dmax: 0.015 }));
    },
  },
  harvest_perfect: {
    vary: 0.2,
    poly: 3,
    fn: (P) => {
      const t = P.t;
      const base = P.pick([74, 76, 78, 81]);
      P.mix(click(P, t, P.f(3600), 0.5, 0.005, 'bandpass', 2));
      P.mix(thud(P, t, P.f(440), 180, 0.06, 0.3));
      strum(P, t + 0.01, 'harp', [base - 12, base], 0.02, 0.38, 0.3);
      strum(P, t + 0.07, 'tine', [base + 4, base + 7, base + 12], 0.055, 0.26, 0.45);
      P.mix(shimmer(P, t + 0.1, 0.8, 6, 0.03, [93, 95, 98, 100]), { d: 1, h: 0.5 });
    },
  },
  bloom: {
    vary: 0.3,
    poly: 3,
    fn: (P) => {
      const t = P.t;
      const s = semi(P);
      const ch = P.pick([[62, 69, 76, 78], [62, 66, 73, 76], [59, 66, 71, 74], [57, 64, 69, 73]]).map((m) => m + s);
      P.mix(padSwell(P, t, ch, 0.3, 0.75, 0.45, 1.5, 'triangle', 400, 4500), { d: 1, h: 0.55 });
      P.mix(shimmer(P, t + 0.15, 1.8, 10, 0.035, ch.map((m) => m + 24).concat(ch.map((m) => m + 31))), { d: 1, h: 0.7 });
      P.mix(chime(P, t + 0.5, 'tine', ch[3] + 12, 0.14), { d: 1, h: 0.5 });
      const r = grains(P, t, 1.1, 30, { type: 'bandpass', lo: 2500, hi: 6000, Q: 0.8, lvl: 0.1, dmin: 0.005, dmax: 0.025, dist: (u) => Math.sqrt(u) });
      P.mix(r, { d: 1, e: 0.2 });
      P.mix(burst(P, t, { color: 'pink', type: 'lowpass', f: 380, a: 0.6, d: 1.2, lvl: 0.2 }));
    },
  },
  bloom_burst: { lvl: 0.75,
    vary: 0.2,
    poly: 2,
    duck: [0.3, 1.2],
    fn: (P) => {
      const t = P.t;
      const s = semi(P);
      const hit = t + 0.45;
      P.mix(riser(P, t, 0.45, 0.18, 900, 7000), { d: 1, h: 0.4 });
      P.mix(padSwell(P, t, [62, 69, 74].map((m) => m + s), 0.18, 0.45, 0.01, 0.3, 'sawtooth', 300, 2500), { d: 1, h: 0.3 });
      strum(P, hit, 'harp', [62, 69, 74, 78, 81, 86], 0.022, 0.3, 0.45);
      strum(P, hit + 0.02, 'tine', [86, 90, 93], 0.04, 0.22, 0.5);
      P.mix(sub(P, hit, P.f(95), 42, 0.5, 0.55));
      P.mix(burst(P, hit, { color: 'pink', type: 'lowpass', f: 2500, a: 0.002, d: 0.35, lvl: 0.3 }), { d: 1, e: 0.3 });
      P.mix(shimmer(P, hit, 1.6, 22, 0.08, [86, 88, 90, 93, 95, 98, 100, 102], 'tine'), { d: 1, h: 0.6 });
      P.mix(padSwell(P, hit, [62, 66, 69, 76].map((m) => m + 12 + s), 0.14, 0.1, 0.5, 2.0, 'sine', 2000, 6000), { d: 1, h: 0.7 });
    },
  },
  wilt: {
    vary: 0.4,
    poly: 2,
    fn: (P) => {
      const t = P.t;
      const d = 1.5;
      const sum = P.g(1);
      for (const [f, det] of [[P.f(660), 0], [P.f(664), 7], [P.f(495), -5]] as [number, number][]) {
        const o = P.osc('triangle', f, t, t + d + 0.1, det);
        xpts(o.frequency, t, [[0, f], [0.2, f * 1.01], [d, f * 0.79]]);
        const g = P.g(0.33);
        P.c(o, g, sum);
      }
      const lp = P.bq('lowpass', 3000, 1);
      xpts(lp.frequency, t, [[0, 3200], [d, 500]]);
      const env = P.g(0);
      pts(env.gain, t, [[0, 0], [0.15, 0.22], [0.7, 0.16], [d, 0]]);
      P.c(sum, lp, env);
      P.mix(env, { d: 1, h: 0.4 });
      P.mix(grains(P, t + 0.2, 0.9, 16, { type: 'bandpass', lo: 1800, hi: 5000, Q: 1.5, lvl: 0.16, dmin: 0.003, dmax: 0.012, decay: true }));
    },
  },
  soil_dig: {
    vary: 0.5,
    poly: 3,
    fn: (P) => {
      const t = P.t;
      P.mix(grains(P, t, 0.3, 22, { color: 'pink', type: 'lowpass', lo: 900, hi: 2600, Q: 0.8, lvl: 0.75, dmin: 0.01, dmax: 0.04, dist: (u) => u * u }));
      P.mix(grains(P, t + 0.02, 0.25, 10, { type: 'highpass', lo: 3000, hi: 6000, lvl: 0.15, dmin: 0.003, dmax: 0.01 }));
      P.mix(thud(P, t, P.f(95), 55, 0.12, 0.45));
    },
  },
  water_pour: {
    vary: 0.3,
    poly: 2,
    fn: (P) => {
      const t = P.t;
      const d = 1.3;
      const n = P.noise('pink', t, t + d + 0.1);
      const lp = P.bq('bandpass', 700, 0.9);
      const g = P.g(0);
      pts(g.gain, t, [[0, 0], [0.12, 0.35], [d * 0.7, 0.3], [d, 0]]);
      const am = P.noise('white', t, t + d + 0.1);
      const aml = P.bq('lowpass', 25, 0.7);
      const amg = P.g(0.35);
      P.c(am, aml, amg);
      amg.connect(g.gain);
      P.c(n, lp, g);
      P.mix(g, { d: 1, e: 0.2 });
      for (let i = 0; i < 28; i++) P.mix(bubble(P, t + P.r(0.03, d * 0.9), P.f(P.r(450, 1400)), P.r(0.04, 0.12), P.r(0.02, 0.05)));
    },
  },
  grind: {
    vary: 0.4,
    poly: 2,
    fn: (P) => {
      const t = P.t;
      const d = P.r(0.6, 0.85);
      const n = P.noise('pink', t, t + d + 0.1);
      const bp = P.bq('bandpass', P.f(800), 1.4);
      xpts(bp.frequency, t, [[0, P.f(700)], [d * 0.5, P.f(1150)], [d, P.f(800)]]);
      const g = P.g(0);
      ahr(g.gain, t, 0.55, 0.05, d - 0.25, 0.2);
      const am = P.osc('square', P.r(17, 26), t, t + d + 0.1);
      const amg = P.g(0.25);
      P.c(am, amg);
      amg.connect(g.gain);
      P.c(n, bp, g);
      P.mix(g, { d: 1, e: 0.1 });
      P.mix(grains(P, t, d, 30, { type: 'bandpass', lo: 1500, hi: 5000, Q: 2, lvl: 0.3, dmin: 0.003, dmax: 0.01 }));
      P.mix(burst(P, t, { color: 'brown', type: 'lowpass', f: 160, a: 0.05, d, lvl: 0.35 }));
    },
  },

  // ------------------------------------------------------------------ tungsten & tech (cold, glassy, uneasy)
  tungsten_chip: {
    vary: 0.6,
    poly: 4,
    fn: (P) => {
      const t = P.t;
      const s = semi(P);
      P.mix(click(P, t, 5000, 0.8, 0.004, 'highpass', 0.7), { d: 1, e: 0.2 });
      P.mix(chime(P, t, 'metal', P.pick([93, 95, 96]) + s, 0.5, 1.3), { d: 1, h: 0.3, e: 0.25 });
      P.mix(chime(P, t + 0.005, 'glass', 100 + s, 0.12, 0.8), { d: 1, h: 0.3 });
      for (let i = 0; i < 4; i++) P.mix(click(P, t + P.r(0.04, 0.2), P.r(4000, 8000), P.r(0.1, 0.3), 0.003), { d: 1, e: 0.3 });
      P.mix(thud(P, t, 300, 120, 0.04, 0.25));
    },
  },
  metal_ring: {
    vary: 0.5,
    poly: 3,
    fn: (P) => {
      const t = P.t;
      const s = semi(P);
      const src = P.note('metal', 81 + s, t);
      src.detune.setValueAtTime(0, t + 0.3);
      src.detune.linearRampToValueAtTime(-22, t + 3);
      const g = P.g(0.5);
      src.connect(g);
      P.mix(g, { d: 1, h: 0.4, e: 0.2 });
      P.mix(chime(P, t + 0.01, 'glass', 87 + s, 0.12), { d: 1, h: 0.4 });
      P.mix(click(P, t, 6000, 0.35, 0.003, 'highpass'));
    },
  },
  tungsten_infuse: { lvl: 0.6,
    vary: 0.2,
    poly: 2,
    duck: [0.25, 1.5],
    fn: (P) => {
      const t = P.t;
      const s = semi(P);
      const hit = t + 1.8;
      const car = P.osc('sine', P.f(220), t, hit + 0.1);
      xpts(car.frequency, t, [[0, P.f(220)], [1.8, P.f(880)]]);
      const mod = P.osc('sine', P.f(310), t, hit + 0.1);
      xpts(mod.frequency, t, [[0, P.f(310)], [1.8, P.f(1241)]]);
      const mg = P.g(0);
      pts(mg.gain, t, [[0, 40], [1.8, 1100]]);
      P.c(mod, mg);
      mg.connect(car.frequency);
      const cg = P.g(0);
      cg.gain.setValueAtTime(0.0001, t);
      cg.gain.exponentialRampToValueAtTime(0.2, hit);
      cg.gain.linearRampToValueAtTime(0, hit + 0.04);
      P.c(car, cg);
      P.mix(cg, { d: 1, h: 0.4 });
      // ring-modulated noise shimmer
      const n = P.noise('white', t, hit + 0.1);
      const rm = P.g(0);
      const ro = P.osc('sine', 3300, t, hit + 0.1);
      ro.connect(rm.gain);
      const hp = P.bq('highpass', 2500, 0.7);
      const ng = P.g(0);
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.exponentialRampToValueAtTime(0.18, hit);
      ng.gain.linearRampToValueAtTime(0, hit + 0.03);
      P.c(n, rm, hp, ng);
      P.mix(ng, { d: 1, h: 0.4 });
      P.mix(riser(P, t + 0.6, 1.2, 0.12, 2000, 9000), { d: 1, h: 0.3 });
      // cold sting
      [88, 89, 95].forEach((m, i) => P.mix(chime(P, hit + i * 0.012, 'metal', m + s, [0.32, 0.22, 0.16][i]), { d: 1, h: 0.45, e: 0.2 }));
      P.mix(chime(P, hit, 'glass', 100 + s, 0.12), { d: 1, h: 0.5 });
      P.mix(sub(P, hit, 70, 38, 0.6, 0.5));
      P.mix(shimmer(P, hit, 1.4, 10, 0.025, [96, 97, 101, 103, 106]), { d: 1, h: 0.6 });
    },
  },
  root_connect: {
    vary: 0.4,
    poly: 4,
    fn: (P) => {
      const t = P.t;
      P.mix(thud(P, t, P.f(180), P.f(1500), 0.09, 0.22, 'sine', 0.003), { d: 1, e: 0.15 });
      P.mix(grains(P, t, 0.12, 10, { type: 'bandpass', lo: 2000, hi: 6000, Q: 1.5, lvl: 0.45, dmin: 0.002, dmax: 0.008 }));
      P.mix(thud(P, t, P.f(115), 65, 0.16, 0.45));
      const sum = P.g(1);
      for (const f of [110, 165, 220.5]) {
        const o = P.osc('sine', P.f(f), t, t + 0.8);
        o.connect(sum);
      }
      const trem = P.g(0);
      ahr(trem.gain, t, 0.07, 0.02, 0.15, 0.5);
      const lfo = P.osc('sine', 14, t, t + 0.8);
      const lg = P.g(0.04);
      P.c(lfo, lg);
      lg.connect(trem.gain);
      P.c(sum, trem);
      P.mix(trem, { d: 1, e: 0.2 });
      P.mix(chime(P, t + 0.03, 'tine', P.pick([62, 66, 69, 74, 78]) + semi(P), 0.22), { d: 1, h: 0.35 });
    },
  },
  root_spark: {
    vary: 0.6,
    poly: 4,
    gap: 30,
    fn: (P) => {
      const t = P.t;
      P.mix(grains(P, t, 0.22, 14, { type: 'highpass', lo: 2000, hi: 7000, lvl: 0.55, dmin: 0.002, dmax: 0.007, dist: (u) => u * u }), { d: 1, e: 0.15 });
      P.mix(thud(P, t, P.f(3000), P.f(700), 0.05, 0.18));
      P.mix(bubble(P, t + 0.02, P.f(600), 0.12, 0.03));
    },
  },
  electric_hum: { lvl: 1.6,
    vary: 0.3,
    poly: 2,
    fn: (P) => {
      const t = P.t;
      const d = 1.6;
      const sum = P.g(1);
      for (const [f, det] of [[98, 0], [147.5, 6], [49, 0]] as [number, number][]) {
        const o = P.osc(f < 60 ? 'sine' : 'sawtooth', P.f(f), t, t + d + 0.1, det);
        const g = P.g(f < 60 ? 0.8 : 0.35);
        P.c(o, g, sum);
      }
      const bp = P.bq('bandpass', 400, 1.8);
      xpts(bp.frequency, t, [[0, 300], [d * 0.5, 900], [d, 380]]);
      const env = P.g(0);
      ahr(env.gain, t, 0.3, 0.25, 0.85, 0.45);
      const lfo = P.osc('sine', 28, t, t + d + 0.1);
      const lg = P.g(0.08);
      P.c(lfo, lg);
      lg.connect(env.gain);
      P.c(sum, bp, env);
      P.mix(env, { d: 1, e: 0.2 });
      P.mix(grains(P, t + 0.2, d - 0.4, 8, { type: 'highpass', lo: 3000, hi: 7000, lvl: 0.12, dmin: 0.002, dmax: 0.006 }));
    },
  },
  puzzle_complete: {
    vary: 0,
    poly: 1,
    gap: 300,
    fn: (P) => {
      const t = P.t;
      strum(P, t, 'harp', [62, 66, 69, 73, 76, 81], 0.08, 0.34, 0.4);
      P.mix(padSwell(P, t + 0.3, [50, 62, 66, 69, 76], 0.2, 0.45, 0.7, 1.8, 'triangle', 500, 3800), { d: 1, h: 0.5 });
      P.mix(chime(P, t + 0.55, 'glass', 93, 0.1), { d: 1, h: 0.6 });
      P.mix(chime(P, t + 0.5, 'bell', 74, 0.12), { d: 1, h: 0.5 });
      P.mix(shimmer(P, t + 0.5, 1.5, 10, 0.03, [90, 93, 95, 98, 100]), { d: 1, h: 0.6 });
    },
  },
  shimmer: {
    vary: 0.5,
    poly: 3,
    fn: (P) => {
      const s = semi(P);
      P.mix(shimmer(P, P.t, 1.5, 14, 0.05, [88, 90, 93, 95, 98, 100, 102].map((m) => m + s)), { d: 1, h: 0.7 });
      P.mix(chime(P, P.t + 0.1, 'glass', 98 + s, 0.06), { d: 1, h: 0.6 });
    },
  },
  glitch: {
    vary: 0.8,
    poly: 2,
    gap: 60,
    fn: (P) => {
      const t = P.t;
      const crush = P.ws(curve('crush', 1));
      const out = P.g(0.5);
      P.c(crush, out);
      P.mix(out, { d: 1, h: 0.15 });
      let tt = t;
      for (let i = 0; i < P.rng.int(6, 9); i++) {
        const d = P.r(0.015, 0.05);
        const reps = P.rng.int(1, 3);
        const useOsc = P.ch(0.6);
        const f = P.r(180, 2400) * P.p;
        for (let k = 0; k < reps; k++) {
          const t0 = tt + k * (d + 0.008);
          const g = P.g(0);
          g.gain.setValueAtTime(0, t0);
          g.gain.setValueAtTime(P.r(0.25, 0.6), t0 + 0.001);
          g.gain.setValueAtTime(0, t0 + d);
          if (useOsc) P.c(P.osc(P.pick(['square', 'sawtooth'] as const), f, t0, t0 + d + 0.01), g, crush);
          else P.c(P.noise('white', t0, t0 + d + 0.01), P.bq('bandpass', f * 2, 2), g, crush);
        }
        tt += reps * (d + 0.008) + P.r(0.005, 0.04);
      }
      P.mix(chime(P, tt, 'metal', 98, 0.12, 0.5), { d: 1, h: 0.3 });
    },
  },

  // ------------------------------------------------------------------ movement
  footstep_wood: { vary: 0.8, poly: 4, gap: 50, fn: (P) => footstep(P, 'wood') },
  footstep_dirt: { vary: 0.8, poly: 4, gap: 50, fn: (P) => footstep(P, 'dirt') },
  footstep_stone: { vary: 0.8, poly: 4, gap: 50, fn: (P) => footstep(P, 'stone') },
  footstep_moss: { vary: 0.8, poly: 4, gap: 50, fn: (P) => footstep(P, 'moss') },
  jump: { lvl: 2.2,
    vary: 0.6,
    poly: 2,
    fn: (P) => {
      P.mix(whoosh(P, P.t, 0.3, P.f(450), P.f(1700), 0.28));
      P.mix(burst(P, P.t, { color: 'pink', type: 'bandpass', f: P.f(900), Q: 0.8, a: 0.01, d: 0.08, lvl: 0.25 }));
      P.mix(voice(P, P.t, { f0: [[0, 180], [0.15, 200]], vowels: [[0, 'h'], [0.15, 'h']], amp: [[0, 0], [0.03, 0.08], [0.16, 0]], breath: 1, voiced: 0 }));
    },
  },
  land: {
    vary: 0.6,
    poly: 2,
    fn: (P) => {
      P.mix(thud(P, P.t, P.f(95), 48, 0.14, 0.65));
      P.mix(burst(P, P.t, { color: 'pink', type: 'lowpass', f: P.f(1500), a: 0.003, d: 0.1, lvl: 0.5 }), { d: 1, e: 0.1 });
      P.mix(grains(P, P.t, 0.08, 5, { type: 'bandpass', lo: 1500, hi: 4000, lvl: 0.25, dmin: 0.004, dmax: 0.012 }));
    },
  },
  land_hard: { lvl: 0.65,
    vary: 0.5,
    poly: 2,
    fn: (P) => {
      const t = P.t;
      P.mix(sub(P, t, P.f(88), 34, 0.38, 0.85));
      P.mix(burst(P, t, { color: 'pink', type: 'lowpass', f: P.f(1200), a: 0.003, d: 0.25, lvl: 0.65 }), { d: 1, e: 0.2 });
      P.mix(grains(P, t + 0.02, 0.5, 14, { type: 'bandpass', lo: 600, hi: 3000, Q: 2, lvl: 0.32, dmin: 0.005, dmax: 0.02, dist: (u) => u * u }), { d: 1, e: 0.15 });
      P.mix(voice(P, t + 0.03, { f0: [[0, 150], [0.2, 110]], vowels: [[0, 'u'], [0.2, 'h']], amp: [[0, 0], [0.02, 0.16], [0.2, 0]], breath: 0.4, voiced: 0.8 }));
    },
  },
  grab: {
    vary: 0.5,
    poly: 2,
    fn: (P) => {
      const t = P.t;
      P.mix(burst(P, t, { type: 'bandpass', f: P.f(1600), Q: 1, a: 0.001, d: 0.035, lvl: 0.55 }));
      P.mix(thud(P, t, P.f(160), 90, 0.06, 0.3));
      P.mix(creak(P, t + 0.03, 0.35, 0.9, 0.09), { d: 1, e: 0.15 });
      P.mix(grains(P, t, 0.35, 14, { type: 'bandpass', lo: 3000, hi: 7000, lvl: 0.15, dmin: 0.004, dmax: 0.02 }));
    },
  },
  whoosh: { lvl: 1.8,
    vary: 0.6,
    poly: 3,
    fn: (P) => {
      const dir = P.rng.sign();
      P.mix(whoosh(P, P.t, P.r(0.4, 0.6), P.f(300), P.f(500), 0.4, -0.6 * dir, 0.6 * dir, P.f(1600)), { d: 1, e: 0.1 });
    },
  },

  // ------------------------------------------------------------------ body
  heartbeat: { lvl: 0.85, vary: 0.15, poly: 3, gap: 120, fn: (P) => P.mix(heartbeat(P, P.t, 72, 0.9)) },
  gasp: { lvl: 1.6,
    vary: 0.5,
    poly: 1,
    gap: 300,
    fn: (P) => {
      const f = 230 * P.p;
      P.mix(
        voice(P, P.t, {
          f0: [[0, f], [0.35, f * 1.25]],
          vowels: [[0, 'h'], [0.18, 'a'], [0.34, 'a']],
          amp: [[0, 0], [0.22, 0.38], [0.3, 0.25], [0.38, 0]],
          breath: 1,
          voiced: 0.18,
        }),
        { d: 1, e: 0.1 },
      );
    },
  },
  breath_relief: { lvl: 1.8,
    vary: 0.4,
    poly: 1,
    gap: 500,
    fn: (P) => {
      const f = 150 * P.p;
      P.mix(
        voice(P, P.t, {
          f0: [[0, f], [1.4, f * 0.75]],
          vowels: [[0, 'h'], [0.25, 'a'], [0.9, 'o'], [1.4, 'h']],
          amp: [[0, 0], [0.14, 0.3], [0.5, 0.24], [1.0, 0.12], [1.45, 0]],
          breath: 1,
          voiced: 0.1,
        }),
        { d: 1, e: 0.1 },
      );
    },
  },

  // ------------------------------------------------------------------ world
  creak: { lvl: 0.8,
    vary: 0.6,
    poly: 3,
    ref: 8,
    fn: (P) => P.mix(creak(P, P.t, P.r(0.6, 1.4), P.r(0.9, 1.5) / P.p, 0.3), { d: 1, e: 0.35 }),
  },
  crack_big: { lvl: 0.55,
    vary: 0.4,
    poly: 2,
    ref: 30,
    duck: [0.3, 1.5],
    fn: (P) => {
      const t = P.t;
      P.mix(burst(P, t, { type: 'highpass', f: 900, a: 0.0005, d: 0.05, lvl: 1 }), { d: 1, e: 0.5 });
      P.mix(sub(P, t, P.f(160), 42, 0.55, 0.75), { d: 1, e: 0.3 });
      P.mix(grains(P, t, 1.4, 45, { type: 'bandpass', lo: 900, hi: 5000, Q: 1.5, lvl: 0.7, dmin: 0.004, dmax: 0.02, dist: (u) => Math.pow(u, 1.8) }), { d: 1, e: 0.5 });
      P.mix(grains(P, t + 0.02, 1.2, 20, { type: 'bandpass', lo: 250, hi: 900, Q: 2, lvl: 0.6, dmin: 0.01, dmax: 0.05, dist: (u) => u * u }), { d: 1, e: 0.5 });
      const n = P.noise('pink', t, t + 1.6);
      const bp = P.bq('bandpass', 500, 2);
      xpts(bp.frequency, t, [[0, P.f(500)], [0.3, P.f(1400)], [1.4, P.f(650)]]);
      const g = P.g(0);
      perc(g.gain, t, 0.4, 0.08, 1.3);
      P.c(n, bp, g);
      P.mix(g, { d: 1, e: 0.4 });
      P.mix(creak(P, t + 0.1, 1.6, 2, 0.4), { d: 1, e: 0.5 });
    },
  },
  tree_groan: { lvl: 0.3,
    vary: 0.5,
    poly: 2,
    ref: 40,
    fn: (P) => {
      const t = P.t;
      const D = P.r(4.6, 6);
      const f0 = P.f(P.r(36, 48));
      const o = P.osc('sawtooth', f0, t, t + D + 0.2);
      xpts(o.frequency, t, [[0, f0], [D * 0.3, f0 * 1.35], [D * 0.55, f0 * 0.9], [D * 0.8, f0 * 1.2], [D, f0 * 0.7]]);
      const jn = P.noise('white', t, t + D + 0.2);
      const jl = P.bq('lowpass', 18, 0.7);
      const jg = P.g(f0 * 0.25);
      P.c(jn, jl, jg);
      jg.connect(o.frequency);
      const lp = P.bq('lowpass', 300, 1.3);
      const pk = P.bq('peaking', 140, 2.5, 9);
      xpts(pk.frequency, t, [[0, 120], [D * 0.5, 180], [D, 110]]);
      const g = P.g(0);
      pts(g.gain, t, [[0, 0], [0.7, 0.32], [D * 0.5, 0.25], [D * 0.75, 0.38], [D, 0]]);
      const sh = P.ws(curve('soft', 0.5));
      P.c(o, lp, pk, sh, g);
      P.mix(g, { d: 1, e: 0.5 });
      P.mix(creak(P, t + 0.2, D * 0.7, 2.6, 0.55), { d: 1, e: 0.6 });
      P.mix(creak(P, t + D * 0.35, D * 0.55, 3.4, 0.5), { d: 1, e: 0.6 });
      P.mix(creak(P, t + P.r(0.5, D * 0.5), P.r(0.8, 1.6), 1.5, 0.22), { d: 1, e: 0.6 });
      const rb = P.noise('brown', t, t + D + 0.2);
      const rl = P.bq('lowpass', 75, 0.8);
      const rg = P.g(0);
      pts(rg.gain, t, [[0, 0], [D * 0.4, 0.5], [D * 0.8, 0.45], [D, 0]]);
      P.c(rb, rl, rg);
      P.mix(rg);
      const fn = P.noise('pink', t, t + D);
      const fb = P.bq('bandpass', 320, 4);
      xpts(fb.frequency, t, [[0, 300], [D * 0.6, 700], [D, 350]]);
      const fg = P.g(0);
      pts(fg.gain, t, [[0, 0], [D * 0.5, 0.12], [D, 0]]);
      P.c(fn, fb, fg);
      P.mix(fg, { d: 1, e: 0.4 });
      P.mix(grains(P, t + D * 0.3, D * 0.6, 8, { type: 'bandpass', lo: 800, hi: 3000, Q: 1.5, lvl: 0.25, dmin: 0.005, dmax: 0.02 }), { d: 1, e: 0.6 });
    },
  },
  tree_fall_impact: { lvl: 0.42,
    vary: 0.3,
    poly: 1,
    ref: 60,
    duck: [0.5, 2.5],
    fn: (P) => {
      const t = P.t;
      P.mix(sub(P, t, P.f(68), 22, 3, 1), { d: 1, e: 0.3 });
      P.mix(burst(P, t, { color: 'brown', type: 'lowpass', f: 320, a: 0.003, d: 1.6, lvl: 1 }), { d: 1, e: 0.4 });
      P.mix(burst(P, t, { color: 'pink', type: 'bandpass', f: 1400, Q: 0.7, a: 0.002, d: 0.45, lvl: 0.6 }), { d: 1, e: 0.5 });
      P.mix(grains(P, t, 1.2, 50, { type: 'bandpass', lo: 700, hi: 4500, Q: 1.4, lvl: 0.6, dmin: 0.004, dmax: 0.025, dist: (u) => u * u }), { d: 1, e: 0.5 });
      const tail = P.noise('brown', t, t + 5.2);
      const tl = P.bq('lowpass', 230, 0.7);
      const tg = P.g(0);
      ahr(tg.gain, t, 0.45, 0.2, 0.8, 3.6);
      P.c(tail, tl, tg);
      P.mix(tg, { d: 1, e: 0.4 });
      P.mix(grains(P, t + 0.15, 4.5, 60, { type: 'bandpass', lo: 300, hi: 2500, Q: 3, lvl: 0.4, dmin: 0.006, dmax: 0.03, dist: (u) => u * u, decay: true }), { d: 1, e: 0.5 });
      for (let i = 0; i < 12; i++) {
        const ti = t + 0.3 + Math.pow(P.r(0, 1), 1.6) * 3.2;
        const p = P.pan(P.r(-0.8, 0.8));
        knock(P, ti, P.r(180, 900), P.r(0.1, 0.3) * (1 - (ti - t) / 4), P.r(0.05, 0.12)).connect(p);
        P.mix(p, { d: 1, e: 0.5 });
      }
    },
  },
  debris: { lvl: 1.3,
    vary: 0.5,
    poly: 3,
    ref: 15,
    fn: (P) => {
      const t = P.t;
      P.mix(grains(P, t, 1.6, 35, { type: 'bandpass', lo: 400, hi: 3000, Q: 3, lvl: 0.5, dmin: 0.005, dmax: 0.025, dist: (u) => Math.pow(u, 1.5), decay: true }), { d: 1, e: 0.4 });
      for (let i = 0; i < 8; i++) {
        const ti = t + Math.pow(P.r(0, 1), 1.4) * 1.3;
        const p = P.pan(P.r(-0.7, 0.7));
        knock(P, ti, P.f(P.r(250, 1200)), P.r(0.12, 0.3), P.r(0.03, 0.08)).connect(p);
        P.mix(p, { d: 1, e: 0.35 });
      }
      P.mix(burst(P, t, { color: 'pink', type: 'lowpass', f: 1200, a: 0.05, d: 1.1, lvl: 0.18 }));
    },
  },
  rumble: {
    vary: 0.4,
    poly: 2,
    ref: 40,
    fn: (P) => {
      const t = P.t;
      const n = P.noise('brown', t, t + 3.8);
      const lp = P.bq('lowpass', P.f(110), 0.9);
      const g = P.g(0);
      ahr(g.gain, t, 0.75, 0.5, 1.2, 1.8);
      const am = P.noise('white', t, t + 3.8);
      const al = P.bq('lowpass', 7, 0.7);
      const ag = P.g(0.5);
      P.c(am, al, ag);
      ag.connect(g.gain);
      P.c(n, lp, g);
      P.mix(g, { d: 1, e: 0.3 });
      const o = P.osc('sine', P.f(36), t, t + 3.8);
      const og = P.g(0);
      ahr(og.gain, t, 0.35, 0.6, 1.0, 1.8);
      P.c(o, og);
      P.mix(og);
    },
  },
  wind_gust: { lvl: 1.6,
    vary: 0.4,
    poly: 2,
    fn: (P) => {
      const t = P.t;
      const d = P.r(2, 2.8);
      const n = P.noise('pink', t, t + d + 0.1, 1, true);
      const bp = P.bq('bandpass', 250, 0.9);
      xpts(bp.frequency, t, [[0, P.f(250)], [d * 0.5, P.f(850)], [d, P.f(350)]]);
      const g = P.g(0);
      pts(g.gain, t, [[0, 0], [d * 0.5, 0.42], [d * 0.65, 0.35], [d, 0]]);
      P.c(n, bp, g);
      P.mix(g, { d: 1, e: 0.2 });
      const w = P.noise('white', t, t + d + 0.1);
      const wb = P.bq('bandpass', 900, 12);
      xpts(wb.frequency, t, [[0, P.f(850)], [d * 0.5, P.f(1300)], [d, P.f(1000)]]);
      const wg = P.g(0);
      pts(wg.gain, t, [[0, 0], [d * 0.5, 0.25], [d, 0]]);
      P.c(w, wb, wg);
      P.mix(wg, { d: 1, e: 0.2 });
      P.mix(grains(P, t + d * 0.3, d * 0.5, 25, { type: 'bandpass', lo: 3000, hi: 7000, lvl: 0.1, dmin: 0.005, dmax: 0.02 }));
    },
  },
  bird_chirp: { lvl: 0.7,
    vary: 0.8,
    poly: 3,
    ref: 10,
    fn: (P) => {
      const k = P.pick<Bird>(['chip', 'whistle', 'trill', 'warble', 'thrush']);
      const b = bird(P, P.t, k, 0.32);
      const p = P.pan(P.r(-0.3, 0.3));
      b.connect(p);
      P.mix(p, { d: 1, e: 0.35 });
    },
  },
  water_drip: {
    vary: 1.5,
    poly: 4,
    ref: 6,
    fn: (P) => {
      P.mix(drip(P, P.t, P.f(P.r(1300, 2400)), 0.4), { d: 1, e: 0.6 });
      if (P.ch(0.4)) P.mix(bubble(P, P.t + 0.03, P.f(P.r(700, 1100)), 0.1), { d: 1, e: 0.4 });
    },
  },
  fire_crackle: {
    vary: 0.5,
    poly: 3,
    ref: 6,
    fn: (P) => {
      const t = P.t;
      P.mix(grains(P, t, 0.9, 18, { type: 'highpass', lo: 1500, hi: 6000, lvl: 0.55, dmin: 0.002, dmax: 0.012 }), { d: 1, e: 0.2 });
      for (let i = 0; i < 4; i++) P.mix(thud(P, t + P.r(0, 0.8), P.f(P.r(300, 650)), 150, 0.025, P.r(0.15, 0.3)));
      P.mix(burst(P, t, { color: 'brown', type: 'lowpass', f: 420, a: 0.1, d: 0.8, lvl: 0.3 }));
    },
  },
  door_stone: { lvl: 0.5,
    vary: 0.3,
    poly: 1,
    ref: 15,
    duck: [0.2, 2.5],
    fn: (P) => {
      const t = P.t;
      const d = 2.1;
      const n = P.noise('pink', t, t + d + 0.1);
      const bp = P.bq('bandpass', 300, 1.2);
      const fb: [number, number][] = [];
      for (let i = 0; i <= 8; i++) fb.push([(d * i) / 8, P.f(P.r(240, 460))]);
      xpts(bp.frequency, t, fb);
      P.c(n, bp);
      const sc = grains(P, t, d, 60, { color: 'pink', type: 'lowpass', lo: 600, hi: 1500, lvl: 0.55, dmin: 0.03, dmax: 0.12 });
      P.mix(sc, { d: 1, e: 0.4 });
      const g = P.g(0);
      ahr(g.gain, t, 0.45, 0.2, d - 0.4, 0.2);
      bp.connect(g);
      P.mix(g, { d: 1, e: 0.4 });
      P.mix(burst(P, t, { color: 'brown', type: 'lowpass', f: 140, a: 0.3, d: d, lvl: 0.4 }));
      P.mix(sub(P, t + d, P.f(72), 36, 0.5, 0.85), { d: 1, e: 0.5 });
      P.mix(burst(P, t + d, { color: 'pink', type: 'lowpass', f: 700, a: 0.003, d: 0.35, lvl: 0.55 }), { d: 1, e: 0.5 });
      P.mix(grains(P, t + d + 0.05, 1.2, 25, { type: 'highpass', lo: 2000, hi: 6000, lvl: 0.15, dmin: 0.003, dmax: 0.01, decay: true }), { d: 1, e: 0.4 });
    },
  },
  leaves_rustle: { lvl: 1.6,
    vary: 0.5,
    poly: 3,
    ref: 8,
    fn: (P) => {
      const d = P.r(0.8, 1.2);
      P.mix(grains(P, P.t, d, 50, { type: 'bandpass', lo: 2500, hi: 7500, Q: 0.8, lvl: 0.35, dmin: 0.006, dmax: 0.03, dist: (u) => 0.5 - 0.5 * Math.cos(u * Math.PI) }), { d: 1, e: 0.2 });
      P.mix(burst(P, P.t + d * 0.2, { type: 'highpass', f: 2500, a: d * 0.3, d: d * 0.6, lvl: 0.06 }));
    },
  },
  crowd_gasp: {
    vary: 0.3,
    poly: 1,
    gap: 400,
    fn: (P) => {
      crowdVoices(P, 10, 'gasp');
      P.mix(burst(P, P.t, { color: 'pink', type: 'bandpass', f: 1300, Q: 0.5, a: 0.2, d: 0.3, lvl: 0.12 }), { d: 1, h: 0.3 });
    },
  },
  crowd_cheer: { lvl: 0.6,
    vary: 0.2,
    poly: 1,
    gap: 500,
    duck: [0.2, 2],
    fn: (P) => {
      crowdVoices(P, 14, 'cheer');
      P.mix(grains(P, P.t + 0.15, 2.2, 55, { type: 'bandpass', lo: 900, hi: 2400, Q: 1.2, lvl: 0.55, dmin: 0.006, dmax: 0.018, decay: true }), { d: 1, h: 0.3 });
      const n = P.noise('pink', P.t, P.t + 2.6);
      const b = P.bq('bandpass', 1200, 0.5);
      const g = P.g(0);
      ahr(g.gain, P.t, 0.12, 0.3, 1.2, 1.0);
      P.c(n, b, g);
      P.mix(g, { d: 1, h: 0.3 });
    },
  },
  child_laugh: {
    vary: 0.6,
    poly: 2,
    gap: 300,
    fn: (P) => {
      const t = P.t;
      const n = P.rng.int(4, 6);
      const f = P.r(380, 470) * P.p;
      const f0: [number, number][] = [];
      const amp: [number, number][] = [[0, 0]];
      const vow: [number, string][] = [[0, 'h']];
      const step = P.r(0.12, 0.15);
      for (let i = 0; i < n; i++) {
        const ti = i * step;
        const fi = f * (1.15 - (i / n) * 0.3);
        f0.push([ti, fi * 1.08], [ti + step * 0.6, fi]);
        amp.push([ti + 0.02, 0.3 * (1 - i * 0.08)], [ti + step * 0.55, 0.2], [ti + step * 0.85, 0.02]);
        vow.push([ti + 0.02, 'a'], [ti + step * 0.8, 'h']);
      }
      amp.push([n * step + 0.05, 0]);
      P.mix(voice(P, t, { f0, vowels: vow, amp, breath: 0.35, voiced: 1, scale: 1.3, vib: 20 }), { d: 1, e: 0.3 });
    },
  },

  // ------------------------------------------------------------------ multiplayer / meta
  vote_cast: {
    vary: 0.3,
    poly: 3,
    gap: 40,
    fn: (P) => {
      P.mix(knock(P, P.t, P.f(900), 0.5, 0.05), { d: 1, h: 0.1 });
      P.mix(knock(P, P.t + 0.085, P.f(980), 0.2, 0.04), { d: 1, h: 0.1 });
      P.mix(chime(P, P.t + 0.02, 'tine', 79 + semi(P), 0.2), { d: 1, h: 0.3 });
    },
  },
  join_chime: {
    vary: 0.2,
    poly: 3,
    gap: 60,
    fn: (P) => {
      strum(P, P.t, 'tine', [74, 78, 81, 86], 0.065, 0.28, 0.4);
      P.mix(shimmer(P, P.t + 0.2, 0.6, 5, 0.025, [93, 95, 98]), { d: 1, h: 0.5 });
    },
  },
  countdown_tick: {
    vary: 0.05,
    poly: 2,
    gap: 50,
    fn: (P) => {
      P.mix(chime(P, P.t, 'marimba', 93 + semi(P), 0.38, 0.25), { d: 1, h: 0.15 });
      P.mix(click(P, P.t, 4200, 0.25, 0.004));
      P.mix(knock(P, P.t, P.f(1100), 0.18, 0.03));
    },
  },
  round_start: {
    vary: 0,
    poly: 1,
    gap: 400,
    fn: (P) => {
      const t = P.t;
      P.mix(thud(P, t, 115, 58, 0.32, 0.75), { d: 1, h: 0.25 });
      P.mix(burst(P, t, { color: 'pink', type: 'bandpass', f: 220, Q: 1, a: 0.002, d: 0.18, lvl: 0.4 }), { d: 1, h: 0.25 });
      P.mix(padSwell(P, t, [50, 57, 62, 66], 0.22, 0.2, 0.35, 0.8, 'sawtooth', 500, 2600), { d: 1, h: 0.35 });
      strum(P, t + 0.04, 'harp', [62, 69, 74, 78, 81], 0.03, 0.3, 0.35);
      P.mix(whoosh(P, t - 0.0, 0.4, 600, 2600, 0.14), { d: 1, h: 0.3 });
    },
  },
  round_end: { lvl: 0.75,
    vary: 0,
    poly: 1,
    gap: 400,
    fn: (P) => {
      const t = P.t;
      P.mix(chime(P, t, 'gong', 38, 0.45), { d: 1, h: 0.45 });
      P.mix(thud(P, t, 100, 50, 0.45, 0.6), { d: 1, h: 0.3 });
      strum(P, t + 0.05, 'tine', [81, 78, 74, 69], 0.11, 0.24, 0.45);
    },
  },
  leaderboard_up: {
    vary: 0.2,
    poly: 2,
    gap: 80,
    fn: (P) => {
      strum(P, P.t, 'harp', [69, 74, 78, 81], 0.05, 0.3, 0.3);
      P.mix(chime(P, P.t + 0.2, 'tine', 86 + semi(P), 0.2), { d: 1, h: 0.4 });
      P.mix(shimmer(P, P.t + 0.2, 0.5, 4, 0.025, [93, 98]), { d: 1, h: 0.5 });
    },
  },
  alert: {
    vary: 0,
    poly: 1,
    gap: 300,
    fn: (P) => {
      [81, 76, 81, 76].forEach((m, i) => P.mix(chime(P, P.t + i * 0.12, 'marimba', m, 0.4 - i * 0.04), { d: 1, h: 0.2 }));
      P.mix(thud(P, P.t, 70, 50, 0.18, 0.5));
      P.mix(thud(P, P.t + 0.24, 70, 50, 0.18, 0.4));
      P.mix(chime(P, P.t, 'muted', 45, 0.3, 0.5));
    },
  },
  sparkle: {
    vary: 0.6,
    poly: 4,
    gap: 40,
    fn: (P) => {
      const s = semi(P);
      for (let i = 0; i < P.rng.int(5, 8); i++)
        P.mix(chime(P, P.t + P.r(0, 0.35), 'tine', P.pick([86, 88, 90, 93, 95, 98, 100]) + s, P.r(0.08, 0.16), 0.6), { d: 1, h: 0.45 });
    },
  },
  title_hit: { lvl: 0.45,
    vary: 0,
    poly: 1,
    gap: 500,
    duck: [0.4, 2],
    fn: (P) => {
      const t = P.t;
      P.mix(sub(P, t, 50, 26, 3.2, 0.95), { d: 1, h: 0.2 });
      P.mix(burst(P, t, { color: 'brown', type: 'lowpass', f: 240, a: 0.002, d: 1.7, lvl: 0.9 }), { d: 1, h: 0.5 });
      P.mix(burst(P, t, { color: 'pink', type: 'bandpass', f: 520, Q: 0.8, a: 0.002, d: 0.4, lvl: 0.5 }), { d: 1, h: 0.6 });
      P.mix(burst(P, t, { type: 'highpass', f: 2200, a: 0.0008, d: 0.05, lvl: 0.35 }), { d: 1, h: 0.6 });
      P.mix(chime(P, t + 0.01, 'gong', 38, 0.35), { d: 1, h: 0.6 });
      [86, 93, 98].forEach((m, i) => P.mix(chime(P, t + 0.03 + i * 0.05, 'glass', m, 0.12), { d: 1, h: 0.8 }));
      P.mix(shimmer(P, t + 0.15, 4, 18, 0.03, [86, 88, 90, 93, 95, 98, 100]), { d: 1, h: 0.85 });
      P.mix(padSwell(P, t, [38, 50, 57, 62, 69], 0.16, 0.6, 1.2, 3.5, 'sawtooth', 300, 1800), { d: 1, h: 0.5 });
    },
  },
};
