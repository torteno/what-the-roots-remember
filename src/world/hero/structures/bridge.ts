// Bridges: woven living-branch bridges (braided under-strands, slats, twisted side rails, hangers,
// glowing moss nodules) and plank rope bridges. Both register walkable ramps + rail blockers.
import * as THREE from 'three';
import type { CollisionWorld } from '../../collision';
import { frameMatrix, smoothPath } from '../common/builder';
import type { Sink } from '../common/buckets';

export interface BridgeSpec {
  /** polyline of deck-top points (≥2). Intermediate points are kept (landings / supports). */
  points: THREE.Vector3[];
  width?: number;
  /** extra sag at the middle of each span */
  sag?: number;
  rng: () => number;
  tag?: string;
  style?: 'woven' | 'rope';
  /** glowing moss nodules on the rails */
  glow?: boolean;
}

/** Sample the deck curve (with sag per span). */
export function bridgeCurve(points: THREE.Vector3[], sag: number, perSpan = 12): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    const len = a.distanceTo(b);
    const n = Math.max(2, Math.ceil((perSpan * len) / 12));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      const p = a.clone().lerp(b, t);
      p.y -= sag * (len / 20) * 4 * t * (1 - t);
      out.push(p);
    }
  }
  return out;
}

export function buildBridge(sink: Sink, spec: BridgeSpec, col?: CollisionWorld) {
  const rng = spec.rng;
  const w = spec.width ?? 1.8;
  const hw = w / 2;
  const style = spec.style ?? 'woven';
  const curve = bridgeCurve(spec.points, spec.sag ?? (style === 'rope' ? 1.2 : 0.35));
  const dense = smoothPath(curve, Math.max(8, Math.ceil(curveLength(curve) / 0.3)));
  const up = new THREE.Vector3(0, 1, 0);
  const side = (i: number) => {
    const a = dense[Math.max(0, i - 1)], b = dense[Math.min(dense.length - 1, i + 1)];
    const t = b.clone().sub(a);
    return new THREE.Vector3(-t.z, 0, t.x).normalize();
  };
  const tang = (i: number) => dense[Math.min(dense.length - 1, i + 1)].clone().sub(dense[Math.max(0, i - 1)]).normalize();
  const m = new THREE.Matrix4();
  const off = (i: number, lat: number, dy: number) => dense[i].clone().addScaledVector(side(i), lat).add(new THREE.Vector3(0, dy, 0));

  // deck slats
  let acc = 0;
  for (let i = 0; i < dense.length; i++) {
    if (i > 0) acc += dense[i].distanceTo(dense[i - 1]);
    if (i > 0 && acc < (style === 'rope' ? 0.34 : 0.27)) continue;
    acc = 0;
    const p = dense[i].clone();
    p.y -= 0.05;
    const t = tang(i);
    frameMatrix(p, side(i), up, 1, m);
    // rotate so the box length (local z) runs across the bridge
    if (style === 'rope') {
      const b = sink('wood', p);
      const v = 0.7 + rng() * 0.35;
      b.setColor(v, v * 0.93, v * 0.85);
      b.box(m, 0.3, 0.07, w + (rng() - 0.5) * 0.2, 0.5);
    } else {
      const b = sink('branch', p);
      const v = 0.75 + rng() * 0.3;
      b.setColor(v, v, v);
      const a = p.clone().addScaledVector(side(i), -hw * (0.95 + rng() * 0.1)).addScaledVector(t, (rng() - 0.5) * 0.06);
      const bb = p.clone().addScaledVector(side(i), hw * (0.95 + rng() * 0.1)).addScaledVector(t, (rng() - 0.5) * 0.06);
      b.log(a, bb, 0.07, 0.065, 5, true, 1, 0.8);
    }
  }
  const b = sink(style === 'rope' ? 'plain' : 'branch', dense[0]);
  if (style === 'rope') b.setColor(0.32, 0.25, 0.17);
  else b.setColor(0.85, 0.82, 0.78);
  if (style === 'woven') {
    // braided under-strands: pairs twisting around each other
    for (const base of [-0.6, 0.6]) {
      for (const ph of [0, Math.PI]) {
        const pts = dense.map((_, i) => off(i, base * hw + Math.sin(i * 0.35 + ph) * 0.22, -0.2 + Math.cos(i * 0.35 + ph) * 0.1));
        b.tube(pts, (t) => 0.13 - 0.03 * Math.sin(t * Math.PI), { radial: 6, vScale: 0.5 });
      }
    }
  } else {
    for (const s of [-1, 1]) b.tube(dense.map((_, i) => off(i, s * (hw - 0.05), -0.12)), () => 0.04, { radial: 5 });
  }
  // side rails
  for (const s of [-1, 1]) {
    const railY = style === 'rope' ? 1.0 : 1.0;
    if (style === 'woven') {
      for (const ph of [0, Math.PI * 0.66, Math.PI * 1.33]) {
        const pts = dense.map((_, i) => off(i, s * (hw + 0.02) + Math.sin(i * 0.5 + ph) * 0.07, railY + Math.cos(i * 0.5 + ph) * 0.07));
        b.tube(pts, () => 0.05, { radial: 5, vScale: 0.6 });
      }
    } else {
      b.tube(dense.map((_, i) => off(i, s * (hw + 0.02), railY)), () => 0.035, { radial: 5 });
      b.tube(dense.map((_, i) => off(i, s * (hw + 0.02), railY * 0.5)), () => 0.025, { radial: 4 });
    }
    // hangers
    const stepH = style === 'rope' ? 6 : 5;
    for (let i = 0; i < dense.length; i += stepH) {
      b.log(off(i, s * (hw + 0.02), -0.15), off(i, s * (hw + 0.02), railY + 0.02), style === 'rope' ? 0.02 : 0.04, style === 'rope' ? 0.02 : 0.035, 4, false);
      if (style === 'woven' && rng() < 0.6) {
        const j = Math.min(dense.length - 1, i + 2);
        b.log(off(i, s * (hw + 0.02), 0.0), off(j, s * (hw + 0.02), railY - 0.05), 0.025, 0.025, 4, false);
      }
    }
    if (spec.glow)
      for (let i = 3; i < dense.length; i += 9 + Math.floor(rng() * 6)) {
        const g = sink('glowMoss', dense[i]);
        g.setColor(0.4 * 2, 1.0 * 2, 0.9 * 2);
        const sg = new THREE.SphereGeometry(0.06 + rng() * 0.06, 6, 4);
        g.addGeometry(sg, new THREE.Matrix4().makeTranslation(off(i, s * (hw + 0.05), railY + 0.06)));
        sg.dispose();
      }
  }
  // collision
  if (col) {
    for (let i = 0; i < curve.length - 1; i++) {
      const a = curve[i], c = curve[i + 1];
      col.addWalkable({ kind: 'ramp', ax: a.x, ay: a.y, az: a.z, bx: c.x, by: c.y, bz: c.z, halfWidth: hw + 0.05, material: 'wood', tag: spec.tag });
      const sd = new THREE.Vector3(-(c.z - a.z), 0, c.x - a.x).normalize();
      for (const s of [-1, 1]) {
        const pa = a.clone().addScaledVector(sd, s * (hw + 0.18)), pc = c.clone().addScaledVector(sd, s * (hw + 0.18));
        col.addBlocker({ kind: 'segment', ax: pa.x, az: pa.z, bx: pc.x, bz: pc.z, r: 0.1, y0: Math.min(a.y, c.y) - 0.4, y1: Math.max(a.y, c.y) + 1.0, tag: spec.tag });
      }
    }
  }
  return { curve, dense };
}

export function curveLength(p: THREE.Vector3[]) {
  let l = 0;
  for (let i = 1; i < p.length; i++) l += p[i].distanceTo(p[i - 1]);
  return l;
}
