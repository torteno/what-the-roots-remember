// Curve, easing and interpolation helpers for camera work.
import * as THREE from 'three';

export type V3 = THREE.Vector3 | readonly [number, number, number];
export const v3 = (p: V3): THREE.Vector3 => (p instanceof THREE.Vector3 ? p.clone() : new THREE.Vector3(p[0], p[1], p[2]));

export type EaseFn = (x: number) => number;
const c01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export const E = {
  linear: (x: number) => c01(x),
  inSine: (x: number) => 1 - Math.cos((c01(x) * Math.PI) / 2),
  outSine: (x: number) => Math.sin((c01(x) * Math.PI) / 2),
  inOutSine: (x: number) => -(Math.cos(Math.PI * c01(x)) - 1) / 2,
  inQuad: (x: number) => c01(x) ** 2,
  outQuad: (x: number) => 1 - (1 - c01(x)) ** 2,
  inOutQuad: (x: number) => {
    x = c01(x);
    return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
  },
  inCubic: (x: number) => c01(x) ** 3,
  outCubic: (x: number) => 1 - (1 - c01(x)) ** 3,
  inOutCubic: (x: number) => {
    x = c01(x);
    return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
  },
  outQuart: (x: number) => 1 - (1 - c01(x)) ** 4,
  inOutQuart: (x: number) => {
    x = c01(x);
    return x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2;
  },
  outQuint: (x: number) => 1 - (1 - c01(x)) ** 5,
  inExpo: (x: number) => (c01(x) === 0 ? 0 : 2 ** (10 * c01(x) - 10)),
  outExpo: (x: number) => (c01(x) === 1 ? 1 : 1 - 2 ** (-10 * c01(x))),
  inOutExpo: (x: number) => {
    x = c01(x);
    if (x === 0 || x === 1) return x;
    return x < 0.5 ? 2 ** (20 * x - 10) / 2 : (2 - 2 ** (-20 * x + 10)) / 2;
  },
};

export const smooth = (e0: number, e1: number, x: number) => {
  const t = c01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Monotone cubic (Fritsch–Carlson) interpolation through [x, y] keys. Great for speed profiles
 * ("song time → path progress") that must never go backwards. Optional end slopes (0 = ease to rest).
 */
export function monotone(keys: readonly (readonly [number, number])[], startSlope?: number, endSlope?: number): (x: number) => number {
  const n = keys.length;
  const xs = keys.map((k) => k[0]);
  const ys = keys.map((k) => k[1]);
  if (n === 1) return () => ys[0];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m: number[] = new Array(n);
  m[0] = startSlope ?? d[0];
  m[n - 1] = endSlope ?? d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

/** Linear keys → value (clamped). */
export function keysLinear(keys: readonly (readonly [number, number])[], ease: EaseFn = E.inOutSine): (x: number) => number {
  return (x: number) => {
    if (x <= keys[0][0]) return keys[0][1];
    for (let i = 0; i < keys.length - 1; i++) {
      const [x0, y0] = keys[i];
      const [x1, y1] = keys[i + 1];
      if (x <= x1) return lerp(y0, y1, ease((x - x0) / (x1 - x0)));
    }
    return keys[keys.length - 1][1];
  };
}

/** Arc-length parameterised centripetal Catmull-Rom path. */
export class Path {
  readonly curve: THREE.CatmullRomCurve3;
  constructor(points: V3[], closed = false, type: 'centripetal' | 'catmullrom' | 'chordal' = 'centripetal', tension = 0.5) {
    const pts = points.map(v3);
    if (pts.length === 1) pts.push(pts[0].clone().add(new THREE.Vector3(0, 1e-4, 0)));
    this.curve = new THREE.CatmullRomCurve3(pts, closed, type, tension);
    this.curve.arcLengthDivisions = 400;
  }
  at(u: number, out = new THREE.Vector3()) {
    return this.curve.getPointAt(c01(u), out);
  }
  get length() {
    return this.curve.getLength();
  }
}

/** Tiny deterministic 1D value noise (smooth), for handheld drift. */
export function vnoise(x: number, seed = 0): number {
  const i = Math.floor(x);
  const f = x - i;
  const h = (n: number) => {
    const s = Math.sin((n + seed * 57.13) * 127.1) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
  };
  const u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}
