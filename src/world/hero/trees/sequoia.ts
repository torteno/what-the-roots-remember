// Secondary giant sequoias (the Home Tree and the upper-phase village trees): trunk with flare,
// a few surface roots, crooked high limbs and clumps (returned for one shared InstancedMesh).
import * as THREE from 'three';
import type { CollisionWorld } from '../../collision';
import { smoothPath } from '../common/builder';
import { barkTube, type Sink } from '../common/buckets';
import { buildTrunk, type TrunkSpec } from './trunk';
import { buildRoot, registerRootCollision } from './roots';
import { foliageTint, type Clump } from './foliage';

export interface SequoiaSpec {
  pos: THREE.Vector3;
  height: number;
  radiusAt: (y: number) => number;
  flare: number;
  crownStart: number;
  seed: number;
  radial: number;
  /** angles (radians) where roots must not go (stairs, paths) */
  avoid?: number[];
  /** angular sectors [a0, a1] (CCW, radians) that must stay free of surface roots (paths, stair feet) */
  avoidArcs?: [number, number][];
  tag?: string;
  heightAt: (x: number, z: number) => number;
}

export function buildSequoia(sink: Sink, s: SequoiaSpec, clumps: Clump[], rnd: () => number, col?: CollisionWorld) {
  const nRoots = 6;
  const lobes: { a: number; w: number; s: number }[] = [];
  const rootAngles: number[] = [];
  for (let i = 0; i < nRoots; i++) {
    let a = (i / nRoots) * Math.PI * 2 + s.seed + (rnd() - 0.5) * 0.4;
    for (const av of s.avoid ?? []) {
      let d = Math.abs(((a - av + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (d < 0.35) a += 0.5;
    }
    for (const [a0, a1] of s.avoidArcs ?? []) {
      const m = 0.22;
      const TAU = Math.PI * 2;
      const rel = (((a - (a0 - m)) % TAU) + TAU) % TAU;
      const span = (((a1 - a0) % TAU) + TAU) % TAU + 2 * m;
      if (rel < span) a = rel < span / 2 ? a0 - m - 0.05 : a1 + m + 0.05;
    }
    rootAngles.push(a);
    lobes.push({ a, w: 0.7 + rnd() * 0.3, s: 0.28 });
  }
  const spec: TrunkSpec = {
    base: new THREE.Vector3(s.pos.x, s.pos.y, s.pos.z),
    y0: -2,
    y1: s.height + 0.5,
    radiusAt: s.radiusAt,
    flare: s.flare,
    flareDecay: 3.6,
    lobes,
    radial: s.radial,
    rings: 46,
    ringPow: 1.5,
    seed: s.seed,
    rough: 0.8,
  };
  buildTrunk(sink('bark', s.pos), spec);
  // roots
  rootAngles.forEach((a, i) => {
    const S = buildRoot(sink, s.pos, { angle: a, length: 6 + rnd() * 5, r0: 1.0 + rnd() * 0.5, startR: s.radiusAt(1) + s.flare * 0.5, startY: 1.4, seed: s.seed * 10 + i, wander: 0.6, sink: 0.45 }, s.heightAt, 7, 6);
    if (col) registerRootCollision(col, S, s.heightAt, s.tag ?? 'trees');
  });
  // limbs + clumps
  // dense enough to read as a healthy living crown from across the village
  const nL = Math.round((s.height - s.crownStart) / 2.2);
  for (let i = 0; i < nL; i++) {
    const t = i / Math.max(1, nL - 1);
    const y = s.crownStart + t * (s.height - s.crownStart - 4) + rnd() * 2;
    const a = i * 2.399 + s.seed + rnd() * 0.5;
    const len = THREE.MathUtils.lerp(13, 5, t) * (0.75 + rnd() * 0.5);
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const st = s.pos.clone().add(new THREE.Vector3(dir.x * s.radiusAt(y) * 0.7, y, dir.z * s.radiusAt(y) * 0.7));
    const rise = 0.25 + rnd() * 0.3;
    const path = smoothPath([st, st.clone().addScaledVector(dir, len * 0.5).add(new THREE.Vector3(0, len * rise * 0.5, 0)), st.clone().addScaledVector(dir, len).add(new THREE.Vector3((rnd() - 0.5) * 2, len * rise * 0.4, (rnd() - 0.5) * 2))], 8);
    barkTube(sink('bark', st), path, (tt) => (0.9 - t * 0.5) * (1 - tt * 0.8) + 0.1, { radial: 6, seed: s.seed + i, vd: (d) => y + d, capEnd: true });
    for (let k = 3; k < path.length; k += 2)
      clumps.push({ pos: path[k].clone().add(new THREE.Vector3((rnd() - 0.5) * 1.5, 0.8 + rnd(), (rnd() - 0.5) * 1.5)), size: 3.6 + rnd() * 2.2, rot: rnd() * 6.28, tint: foliageTint(rnd, -0.02), sy: 0.8 + rnd() * 0.3 });
  }
  for (let i = 0; i < 12; i++) {
    const a = rnd() * Math.PI * 2;
    const y = s.height - 9 + rnd() * 10;
    const r = 1.5 + rnd() * 3.5 * (1 - (y - s.height + 9) / 12);
    clumps.push({ pos: s.pos.clone().add(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)), size: 3.6 + rnd() * 1.8, rot: rnd() * 6.28, tint: foliageTint(rnd, 0), sy: 0.9 });
  }
  // trunk blockers
  if (col) {
    col.addBlocker({ kind: 'circle', x: s.pos.x, z: s.pos.z, r: s.radiusAt(0) + s.flare * 0.45, y0: -5, y1: 3, tag: s.tag });
    for (let y = 3; y < s.height; y += 5) col.addBlocker({ kind: 'circle', x: s.pos.x, z: s.pos.z, r: s.radiusAt(y + 5) * 0.97, y0: y, y1: y + 5, tag: s.tag });
  }
  return spec;
}
