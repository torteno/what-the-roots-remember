// Sequoia trunk lathe: buttress flare with root lobes, fluting, burls. Writes bark attributes.
// Supports partial angular ranges with a flat cut face (the Mother Tree's split halves) and
// jagged bottom / top edges (the snap line).
import * as THREE from 'three';
import { noise3 } from '../../../core/math';
import type { MeshBuilder } from '../common/builder';

export interface TrunkSpec {
  /** world (or local) base position of the trunk axis */
  base: THREE.Vector3;
  /** heights (relative to base.y) of the first and last ring */
  y0: number;
  y1: number;
  /** trunk radius (without flare) at height y */
  radiusAt: (y: number) => number;
  /** extra buttress radius at the ground and its decay height */
  flare: number;
  flareDecay: number;
  /** root lobe angles (radians) with weights */
  lobes: { a: number; w: number; s: number }[];
  radial: number;
  rings: number;
  /** ring distribution exponent (>1 = denser near the bottom) */
  ringPow?: number;
  /** optional angular range [a0, a1] (radians, a1 > a0) — adds a flat cut face across the chord */
  range?: [number, number];
  /** per-angle offsets of the first / last ring (jagged snap line) */
  jagBottom?: (a: number) => number;
  jagTop?: (a: number) => number;
  /** vein distance at y = 0 */
  vdBase?: number;
  seed?: number;
  /** bulges / fluting amount (0..1) */
  rough?: number;
}

/** radius of the trunk surface at angle a and height y (shared by geometry + collision) */
export function trunkSurfaceRadius(spec: TrunkSpec, a: number, y: number): number {
  const sd = spec.seed ?? 0;
  const rough = spec.rough ?? 1;
  const base = spec.radiusAt(y);
  const ca = Math.cos(a), sa = Math.sin(a);
  const flute = rough * (0.028 * Math.sin(a * 13 + y * 0.03 + sd) + 0.06 * noise3(ca * 1.6 + sd, sa * 1.6, y * 0.035) + 0.025 * noise3(ca * 4 + sd, sa * 4, y * 0.12));
  let lobe = 0;
  for (const l of spec.lobes) {
    let d = Math.abs(a - l.a) % (Math.PI * 2);
    if (d > Math.PI) d = Math.PI * 2 - d;
    lobe = Math.max(lobe, l.w * Math.exp(-((d / l.s) ** 2)));
  }
  const fl = spec.flare * Math.exp(-Math.max(0, y) / spec.flareDecay) * (0.18 + 0.82 * lobe);
  return base * (1 + flute) + fl;
}

/**
 * Radius of the trunk MESH at (a, y): the flat facets buildTrunk() makes from the profile, not the smooth
 * profile itself (they differ by up to ~0.1 m on the buttresses). For thin things that must hug the bark.
 * `step` = angle between columns, `off` = angle of the first column.
 */
export function trunkMeshRadius(spec: TrunkSpec, a: number, y: number, step: number, off = 0): number {
  const n = spec.rings;
  const pw = spec.ringPow ?? 1.6;
  const t = Math.max(0, Math.min(0.9999, (y - spec.y0) / (spec.y1 - spec.y0)));
  const i = Math.floor(Math.pow(t, 1 / pw) * n);
  const yOf = (k: number) => spec.y0 + (spec.y1 - spec.y0) * Math.pow(k / n, pw);
  const ya = yOf(i), yb = yOf(i + 1);
  const a0 = off + Math.floor((a - off) / step) * step, a1 = a0 + step;
  const chord = (yy: number) => {
    const r0 = trunkSurfaceRadius(spec, a0, yy), r1 = trunkSurfaceRadius(spec, a1, yy);
    return (r0 * r1 * Math.sin(step)) / (r0 * Math.sin(a - a0) + r1 * Math.sin(a1 - a));
  };
  const f = (y - ya) / (yb - ya || 1);
  return chord(ya) * (1 - f) + chord(yb) * f;
}

export function buildTrunk(b: MeshBuilder, spec: TrunkSpec) {
  const radial = spec.radial;
  const rings = spec.rings;
  const full = !spec.range;
  const a0 = spec.range ? spec.range[0] : 0;
  const a1 = spec.range ? spec.range[1] : Math.PI * 2;
  const cols = full ? radial : radial + 1; // partial: include both edges
  const pw = spec.ringPow ?? 1.6;
  const base = b.count;
  const P = new THREE.Vector3(), Nn = new THREE.Vector3(), dA = new THREE.Vector3(), dY = new THREE.Vector3();
  const pos = (a: number, y: number, out: THREE.Vector3) => {
    const r = trunkSurfaceRadius(spec, a, y);
    return out.set(Math.cos(a) * r, y, Math.sin(a) * r);
  };
  const pA = new THREE.Vector3(), pB = new THREE.Vector3();
  const edge: number[][] = [[], []];
  for (let i = 0; i <= rings; i++) {
    const t = Math.pow(i / rings, pw);
    for (let j = 0; j < cols; j++) {
      const a = a0 + ((a1 - a0) * j) / (full ? radial : radial);
      let y = spec.y0 + (spec.y1 - spec.y0) * t;
      if (i === 0 && spec.jagBottom) y += spec.jagBottom(a);
      if (i === rings && spec.jagTop) y += spec.jagTop(a);
      pos(a, y, P);
      // analytic-ish normal from finite differences
      dA.subVectors(pos(a + 0.01, y, pA), pos(a - 0.01, y, pB));
      dY.subVectors(pos(a, y + 0.05, pA), pos(a, y - 0.05, pB));
      Nn.crossVectors(dY, dA).normalize();
      if (Nn.x * P.x + Nn.z * P.z < 0) Nn.negate();
      const r0 = spec.radiusAt(y);
      const lobeAmt = Math.max(0, Math.hypot(P.x, P.z) - r0) / Math.max(0.01, spec.flare);
      const ao = (0.5 + 0.5 * Math.min(1, Math.max(0, y) / 3)) * (0.82 + 0.18 * Math.min(1, lobeAmt * 2));
      b.setExtra('aFiber', P.x, P.y, P.z);
      b.setExtra('aBark', (spec.vdBase ?? 8) + Math.max(0, y), lobeAmt * 0.6, 0, ao);
      const idx = b.v(P.x + spec.base.x, P.y + spec.base.y, P.z + spec.base.z, Nn.x, Nn.y, Nn.z, j / radial, y);
      if (!full && j === 0) edge[0].push(idx);
      if (!full && j === cols - 1) edge[1].push(idx);
    }
  }
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < (full ? radial : radial); j++) {
      const j1 = full ? (j + 1) % radial : j + 1;
      const a = base + i * cols + j, bb = base + i * cols + j1;
      const c = base + (i + 1) * cols + j1, d = base + (i + 1) * cols + j;
      b.quad(a, d, c, bb);
    }
  // flat cut face across the chord between the two edges (heartwood)
  if (!full) {
    const mid = (a0 + a1) / 2;
    const nx = -Math.cos(mid), nz = -Math.sin(mid); // facing away from this half
    const cut: number[][] = [[], []];
    for (let e = 0; e < 2; e++)
      for (const idx of edge[e]) {
        const x = b.P[idx * 3] - spec.base.x, y = b.P[idx * 3 + 1] - spec.base.y, z = b.P[idx * 3 + 2] - spec.base.z;
        b.setExtra('aFiber', x, y, z);
        b.setExtra('aBark', (spec.vdBase ?? 8) + y, 0, 1, 1);
        cut[e].push(b.v(x + spec.base.x, y + spec.base.y, z + spec.base.z, nx, 0, nz));
      }
    for (let i = 0; i < rings; i++) b.quad(cut[0][i], cut[0][i + 1], cut[1][i + 1], cut[1][i]);
  }
}

/** Jagged splintered cap (snap surface) at the top of the stump / bottom of the fallen butt. */
export function buildSnapCap(
  b: MeshBuilder,
  spec: TrunkSpec,
  y: number,
  jag: (a: number) => number,
  dir: 1 | -1,
  rng: () => number,
  segs = 48,
) {
  const c = new THREE.Vector3(spec.base.x, spec.base.y + y + dir * 0.6, spec.base.z);
  b.setExtra('aFiber', 0, y, 0);
  b.setExtra('aBark', 8 + y, 0, 1, 1);
  const ci = b.v(c.x, c.y, c.z, 0, dir, 0);
  const ring: number[] = [];
  const mids: number[] = [];
  for (let j = 0; j < segs; j++) {
    const a = (j / segs) * Math.PI * 2;
    const r = trunkSurfaceRadius(spec, a, y + jag(a)) * 0.995;
    const yy = y + jag(a);
    b.setExtra('aFiber', Math.cos(a) * r, yy, Math.sin(a) * r);
    ring.push(b.v(Math.cos(a) * r + spec.base.x, yy + spec.base.y, Math.sin(a) * r + spec.base.z, 0, dir, 0));
    // intermediate splinter ring
    const rm = r * (0.45 + rng() * 0.25);
    const ym = y + dir * (rng() * 2.2 - 0.4) + jag(a) * 0.5;
    b.setExtra('aFiber', Math.cos(a) * rm, ym, Math.sin(a) * rm);
    mids.push(b.v(Math.cos(a) * rm + spec.base.x, ym + spec.base.y, Math.sin(a) * rm + spec.base.z, 0, dir, 0));
  }
  for (let j = 0; j < segs; j++) {
    const j1 = (j + 1) % segs;
    if (dir > 0) {
      b.quad(ring[j], ring[j1], mids[j1], mids[j]);
      b.tri(mids[j], mids[j1], ci);
    } else {
      b.quad(ring[j], mids[j], mids[j1], ring[j1]);
      b.tri(mids[j], ci, mids[j1]);
    }
  }
  // tall splinters
  for (let k = 0; k < 14; k++) {
    const a = rng() * Math.PI * 2;
    const r = trunkSurfaceRadius(spec, a, y) * (0.3 + rng() * 0.62);
    const x = Math.cos(a) * r + spec.base.x, z = Math.sin(a) * r + spec.base.z;
    const h = 1 + rng() * 3.2;
    const w = 0.25 + rng() * 0.5;
    const yb = spec.base.y + y + jag(a) * 0.5;
    const tipY = yb + dir * h;
    const tx = x + (rng() - 0.5) * 0.6, tz = z + (rng() - 0.5) * 0.6;
    const tAng = rng() * Math.PI;
    const ox = Math.cos(tAng) * w, oz = Math.sin(tAng) * w;
    b.setExtra('aBark', 8 + y, 0, 1, 1);
    const i0 = b.v(x - ox, yb, z - oz, Math.sin(tAng), 0, -Math.cos(tAng));
    const i1 = b.v(x + ox, yb, z + oz, Math.sin(tAng), 0, -Math.cos(tAng));
    const i2 = b.v(tx, tipY, tz, Math.sin(tAng), 0, -Math.cos(tAng));
    b.tri(i0, i1, i2);
    b.tri(i0, i2, i1);
  }
}
