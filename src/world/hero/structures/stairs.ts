// Spiral stairs hugging a trunk (or free-standing around it): plank treads, log stringers,
// diagonal brackets into the bark (or posts to the ground), outer handrail. Walkable ramps + rail blockers.
import * as THREE from 'three';
import type { CollisionWorld } from '../../collision';
import { frameMatrix } from '../common/builder';
import type { Sink } from '../common/buckets';

export interface HelixSpec {
  center: THREE.Vector3;
  y0: number;
  y1: number;
  /** start angle (radians, atan2(z,x)) */
  a0: number;
  /** +1 counter-clockwise (increasing angle), -1 clockwise */
  dir: 1 | -1;
  /** centreline radius at height y */
  rAt: (y: number) => number;
  width: number;
  /** rise / run */
  slope: number;
  rng: () => number;
  tag?: string;
  /** brackets into the bark at radius trunkR(y), else posts down to ground */
  trunkR?: (y: number) => number;
  heightAt?: (x: number, z: number) => number;
  innerRail?: boolean;
  /** leave the inner rail off for this much rise at the top (an opening onto a side landing) */
  innerRailStop?: number;
}

export interface HelixResult {
  base: THREE.Vector3;
  top: THREE.Vector3;
  a1: number;
  /** point at height y on the centreline */
  at: (y: number) => THREE.Vector3;
}

export function buildHelixStairs(sink: Sink, s: HelixSpec, col?: CollisionWorld): HelixResult {
  const { center: C, y0, y1, rng } = s;
  // integrate angle vs height: dθ = dy / (slope * r)
  const dy = 0.05;
  const ys: number[] = [], as: number[] = [];
  let a = s.a0;
  for (let y = y0; y <= y1 + 1e-6; y += dy) {
    ys.push(y);
    as.push(a);
    a += (s.dir * dy) / (s.slope * s.rAt(y));
  }
  const angAt = (y: number) => {
    const f = Math.min(ys.length - 1, Math.max(0, (y - y0) / dy));
    const i = Math.floor(f);
    const t = f - i;
    return as[i] + (as[Math.min(as.length - 1, i + 1)] - as[i]) * t;
  };
  const pt = (y: number, dr = 0, dyy = 0) => {
    const an = angAt(y);
    const r = s.rAt(y) + dr;
    return new THREE.Vector3(C.x + Math.cos(an) * r, y + dyy, C.z + Math.sin(an) * r);
  };
  const tangent = (y: number) => pt(Math.min(y1, y + 0.1)).sub(pt(Math.max(y0, y - 0.1))).setY(0).normalize();
  const hw = s.width / 2;
  const m = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);

  // treads
  const rise = 0.21;
  const n = Math.ceil((y1 - y0) / rise);
  for (let k = 1; k <= n; k++) {
    const y = y0 + (k / n) * (y1 - y0);
    const p = pt(y - 0.06);
    const run = rise / s.slope;
    frameMatrix(p, tangent(y), up, 1, m);
    const b = sink('wood', p);
    const v = 0.72 + rng() * 0.35;
    b.setColor(v, v * 0.95, v * 0.88);
    b.box(m, s.width + (rng() - 0.5) * 0.1, 0.1, run + 0.12, 0.5);
  }
  // stringers + handrail paths
  const stringOut: THREE.Vector3[] = [], stringIn: THREE.Vector3[] = [], rail: THREE.Vector3[] = [], railIn: THREE.Vector3[] = [];
  const nS = Math.max(4, Math.ceil(((y1 - y0) / s.slope) / 0.6));
  for (let i = 0; i <= nS; i++) {
    const y = y0 + ((y1 - y0) * i) / nS;
    stringOut.push(pt(y, hw - 0.08, -0.22));
    stringIn.push(pt(y, -hw + 0.08, -0.22));
    rail.push(pt(y, hw - 0.1, 1.0));
    if (y <= y1 - (s.innerRailStop ?? 0) + 1e-3) railIn.push(pt(y, -hw + 0.1, 1.0));
  }
  // long tubes are written in chunks so each piece lands in the right bucket (tree halves)
  const chunked = (pts: THREE.Vector3[], r: number) => {
    for (let c = 0; c < pts.length - 1; c += 6) {
      const sub = pts.slice(c, c + 7);
      if (sub.length < 2) break;
      const bb = sink('branch', sub[Math.floor(sub.length / 2)]);
      bb.setColor(0.85, 0.8, 0.75);
      bb.tube(sub, () => r, { radial: 6, vScale: 0.5 });
    }
  };
  chunked(stringOut, 0.15);
  chunked(stringIn, 0.13);
  chunked(rail, 0.065);
  if (s.innerRail) chunked(railIn, 0.06);
  // posts + brackets
  const postEvery = 1.7;
  const len = (y1 - y0) / s.slope;
  const nP = Math.max(2, Math.ceil(len / postEvery));
  for (let i = 0; i <= nP; i++) {
    const y = y0 + ((y1 - y0) * i) / nP;
    const pb = sink('branch', pt(y));
    pb.log(pt(y, hw - 0.1, -0.2), pt(y, hw - 0.1, 1.05), 0.05, 0.045, 5, true);
    if (s.innerRail && y <= y1 - (s.innerRailStop ?? 0) + 1e-3) pb.log(pt(y, -hw + 0.1, -0.2), pt(y, -hw + 0.1, 1.05), 0.05, 0.045, 5, true);
    if (i % 2 === 0) {
      if (s.trunkR) {
        const yb = y - 2.2;
        const an = angAt(y);
        const tr = s.trunkR(Math.max(0, yb)) - 0.2;
        const pIn = new THREE.Vector3(C.x + Math.cos(an) * tr, yb, C.z + Math.sin(an) * tr);
        pb.log(pIn, pt(y, hw - 0.15, -0.25), 0.12, 0.09, 5, false);
      } else if (s.heightAt) {
        const p = pt(y, hw - 0.15, -0.25);
        const g = s.heightAt(p.x, p.z);
        if (p.y - g > 0.4) pb.log(new THREE.Vector3(p.x, g - 0.3, p.z), p, 0.13, 0.11, 6, false);
        const q = pt(y, -hw + 0.15, -0.25);
        const gq = s.heightAt(q.x, q.z);
        if (q.y - gq > 0.4) pb.log(new THREE.Vector3(q.x, gq - 0.3, q.z), q, 0.13, 0.11, 6, false);
      }
    }
  }
  // collision: ramp chords every ~8°
  if (col) {
    const steps = Math.max(2, Math.ceil(Math.abs(angAt(y1) - s.a0) / 0.14));
    let prev = pt(y0);
    for (let i = 1; i <= steps; i++) {
      const y = y0 + ((y1 - y0) * i) / steps;
      const cur = pt(y);
      col.addWalkable({ kind: 'ramp', ax: prev.x, ay: prev.y, az: prev.z, bx: cur.x, by: cur.y, bz: cur.z, halfWidth: hw, material: 'wood', tag: s.tag });
      const ro = pt(y, hw + 0.12), rp = pt(y - (y1 - y0) / steps, hw + 0.12);
      col.addBlocker({ kind: 'segment', ax: rp.x, az: rp.z, bx: ro.x, bz: ro.z, r: 0.12, y0: prev.y - 0.3, y1: cur.y + 1.0, tag: s.tag });
      if (s.innerRail && cur.y <= y1 - (s.innerRailStop ?? 0) + 1e-3) {
        const ri = pt(y, -hw - 0.12), rq = pt(y - (y1 - y0) / steps, -hw - 0.12);
        col.addBlocker({ kind: 'segment', ax: rq.x, az: rq.z, bx: ri.x, bz: ri.z, r: 0.12, y0: prev.y - 0.3, y1: cur.y + 1.0, tag: s.tag });
      }
      prev = cur;
    }
    // under the first steps the treads come down to head height: shut that wedge for people on the floor
    // below (y1 stays well under the feet of anyone climbing towards it)
    const below = Math.max(0.95, (hw + 0.42) * s.slope) + 0.1;
    const hi = Math.min(y1, y0 + 3.1);
    for (let y = y0 + below + 0.05; y < hi - 0.2; y += 0.5) {
      const a = pt(y), b = pt(Math.min(hi, y + 0.5));
      col.addBlocker({ kind: 'segment', ax: a.x, az: a.z, bx: b.x, bz: b.z, r: hw, y0: y0 - 0.05, y1: y - below, tag: s.tag });
    }
  }
  return { base: pt(y0), top: pt(y1), a1: angAt(y1), at: (y: number) => pt(y) };
}
