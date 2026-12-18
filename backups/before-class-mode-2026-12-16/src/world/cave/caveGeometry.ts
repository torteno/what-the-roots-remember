// Cave tunnel geometry: a winding descending passage (~75 m) swept along a spline, opening into a
// vein chamber. Cross-sections are noisy ellipses with a flattened walkable floor. Also provides
// the floor height function and wall segments used for collision.
import * as THREE from 'three';
import { fbm2, mulberry32, noise2 } from '../../core/math';

export interface CaveSample {
  p: THREE.Vector3; // centreline point
  t: THREE.Vector3; // tangent
  side: THREE.Vector3; // horizontal right vector
  rx: number; // half width
  ry: number; // half height
  floor: number; // floor offset below the centreline
  s: number; // 0..1 along the path
}

export const CAVE_PATH = [
  new THREE.Vector3(0, 0, 2),
  new THREE.Vector3(0, -0.2, -6),
  new THREE.Vector3(3.5, -2.5, -17),
  new THREE.Vector3(-1.5, -6, -29),
  new THREE.Vector3(2.5, -9.5, -41),
  new THREE.Vector3(-1, -12.5, -52),
  new THREE.Vector3(-4.5, -14.5, -62),
  new THREE.Vector3(-6, -15.5, -74),
  new THREE.Vector3(-6.5, -15.8, -86),
  new THREE.Vector3(-6.5, -15.8, -92),
];

/** radius profile along s: tunnel, a wider grotto mid-way (sulphur pool), the big chamber at the end */
function profile(s: number) {
  const grotto = Math.exp(-Math.pow((s - 0.5) / 0.06, 2));
  const chamber = THREE.MathUtils.smoothstep(s, 0.74, 0.86);
  const endCap = 1 - THREE.MathUtils.smoothstep(s, 0.965, 1.0);
  const entry = THREE.MathUtils.smoothstep(s, 0.0, 0.03) * 0.25 + 0.75;
  const rx = (2.3 + grotto * 3.2 + chamber * 8.5) * endCap * entry + 0.05;
  const ry = (2.7 + grotto * 2.2 + chamber * 5.5) * Math.max(endCap, 0.05) * entry + 0.05;
  return { rx, ry, floor: ry * 0.62 };
}

export function sampleCave(n: number): CaveSample[] {
  const curve = new THREE.CatmullRomCurve3(CAVE_PATH, false, 'centripetal');
  const out: CaveSample[] = [];
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    const p = curve.getPointAt(s);
    const t = curve.getTangentAt(s);
    const side = new THREE.Vector3(-t.z, 0, t.x).normalize();
    const pr = profile(s);
    out.push({ p, t, side, rx: pr.rx, ry: pr.ry, floor: pr.floor, s });
  }
  return out;
}

/** Inward-facing tunnel mesh. Vertex attribute aFloor = 1 on the floor (wet sheen / puddles). */
export function buildCaveMesh(samples: CaveSample[], radial = 28) {
  const pos: number[] = [];
  const floorA: number[] = [];
  const idx: number[] = [];
  const rnd = mulberry32(5);
  const up = new THREE.Vector3();
  const v = new THREE.Vector3();
  const o1 = rnd() * 100;
  for (let j = 0; j < samples.length; j++) {
    const S = samples[j];
    up.crossVectors(S.side, S.t).normalize();
    if (up.y < 0) up.negate();
    for (let i = 0; i <= radial; i++) {
      const a = (i / radial) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      // rock noise on the walls (more on the ceiling), smooth on the floor
      const n = fbm2(a * 1.6 + o1, S.s * 40, 3) * 0.35 + noise2(a * 5, S.s * 120) * 0.08;
      let x = ca * S.rx * (1 + n);
      let y = sa * S.ry * (1 + n * 1.2);
      let fl = 0;
      if (y < -S.floor) {
        y = -S.floor + noise2(x * 0.7, S.s * 90) * 0.06;
        x *= 1.0;
        fl = 1;
      }
      v.copy(S.p).addScaledVector(S.side, x).addScaledVector(up, y);
      pos.push(v.x, v.y, v.z);
      floorA.push(fl);
    }
  }
  const row = radial + 1;
  for (let j = 0; j < samples.length - 1; j++)
    for (let i = 0; i < radial; i++) {
      const a = j * row + i;
      idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFloor', new THREE.Float32BufferAttribute(floorA, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** nearest centreline sample to (x,z): returns index and lateral offset */
export function nearestSample(samples: CaveSample[], x: number, z: number) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const p = samples[i].p;
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  const S = samples[best];
  const lat = (x - S.p.x) * S.side.x + (z - S.p.z) * S.side.z;
  return { i: best, S, lat };
}

/** floor height at (x,z) or null outside the walkable floor */
export function caveFloorAt(samples: CaveSample[], x: number, z: number): number | null {
  const { S, lat, i } = nearestSample(samples, x, z);
  if (Math.abs(lat) > S.rx * 0.8 - 0.3) return null;
  if (i >= samples.length - 2) return null;
  return S.p.y - S.floor;
}
