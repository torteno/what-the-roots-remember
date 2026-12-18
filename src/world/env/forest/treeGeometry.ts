// Procedural tree geometry: giant sequoias (buttressed, fissured trunk, stubby branches, high
// dome of foliage clumps) and young firs (conical tiers). Each tree is returned as separate
// trunk + crown geometries so trunk (bark) and crown (alpha-cut foliage cards) use their own
// materials. Crown card normals are "spherized" for soft volumetric lighting.
// Crown vertices carry `aClump` (x = clump hash 0..1, y = sway weight 0..1).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../../core/math';

export interface TreeGeoms {
  trunk: THREE.BufferGeometry;
  crown: THREE.BufferGeometry;
  height: number;
  radius: number; // crown radius (bounding)
}

export interface SequoiaParams {
  height: number;
  baseRadius: number;
  seed: number;
  radial: number; // trunk radial segments
  rings: number; // trunk height segments
  branches: boolean;
  clumps: number;
  cardsPerClump: number;
}

/** Trunk profile: tapered with a broad buttress flare and lobes near the ground. */
function trunkGeometry(H: number, r0: number, top: number, radial: number, rings: number, seed: number, flare = 0.75, lean = 0.012) {
  const rnd = mulberry32(seed);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const lobePh = rnd() * 6.28;
  const lobeN = 5 + Math.floor(rnd() * 3);
  const leanX = (rnd() - 0.5) * lean, leanZ = (rnd() - 0.5) * lean;
  const circ = 2 * Math.PI * r0;
  const uRep = Math.max(1, Math.round(circ / 9));
  // denser rings near the ground where the flare changes quickly
  const ys: number[] = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    ys.push(top * Math.pow(t, 1.35));
  }
  ys.unshift(-1.5);
  for (let j = 0; j < ys.length; j++) {
    const y = ys[j];
    const t = Math.max(0, y) / H;
    const base = r0 * (0.32 + 0.68 * Math.pow(1 - t, 1.25));
    const fl = Math.exp(-Math.max(0, y) / (r0 * 0.9)) * flare;
    for (let i = 0; i <= radial; i++) {
      const a = (i / radial) * Math.PI * 2;
      const lobe = 1 + fl * (0.55 + 0.45 * Math.sin(a * lobeN + lobePh)) + 0.04 * Math.sin(a * 13 + y * 0.2);
      const r = base * lobe;
      pos.push(Math.cos(a) * r + leanX * y * y * 0.05, y, Math.sin(a) * r + leanZ * y * y * 0.05);
      uv.push((i / radial) * uRep, y / (circ / uRep) / 2);
    }
  }
  const row = radial + 1;
  for (let j = 0; j < ys.length - 1; j++)
    for (let i = 0; i < radial; i++) {
      const a = j * row + i;
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** a tapered branch from a to b */
function branchGeometry(a: THREE.Vector3, b: THREE.Vector3, r: number) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r * 0.35, r, len, 5, 1, true);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  g.applyQuaternion(q);
  g.translate(a.x, a.y, a.z);
  g.deleteAttribute('uv');
  const uvs = new Float32Array((g.attributes.position.count) * 2);
  for (let i = 0; i < g.attributes.position.count; i++) {
    uvs[i * 2] = (i % 6) / 6;
    uvs[i * 2 + 1] = g.attributes.position.getY(i) / 16;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return g;
}

/** a clump of crossed foliage cards around `c`; normals point away from `axisC` */
function clumpCards(c: THREE.Vector3, size: number, cards: number, rnd: () => number, axisC: THREE.Vector3, clumpHash: number, sway: number) {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const cl: number[] = [];
  const idx: number[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let k = 0; k < cards; k++) {
    // mostly horizontal-ish cards (sequoia sprays droop outward), some vertical
    e.set((rnd() - 0.5) * 1.3 + (k % 2 ? Math.PI / 2 : 0) * 0.55, rnd() * Math.PI, (rnd() - 0.5) * 0.8);
    q.setFromEuler(e);
    const s = size * (0.75 + rnd() * 0.45);
    m.compose(c.clone().add(new THREE.Vector3((rnd() - 0.5) * size * 0.3, (rnd() - 0.5) * size * 0.2, (rnd() - 0.5) * size * 0.3)), q, new THREE.Vector3(s, s, s));
    const base = pos.length / 3;
    const corners = [
      [-0.5, -0.5, 0, 0],
      [0.5, -0.5, 1, 0],
      [0.5, 0.5, 1, 1],
      [-0.5, 0.5, 0, 1],
    ];
    for (const [x, y, u, w] of corners) {
      v.set(x, y, 0).applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
      n.copy(v).sub(axisC);
      n.y = n.y * 0.6 + Math.abs(n.length()) * 0.25;
      n.normalize();
      nrm.push(n.x, n.y, n.z);
      uv.push(u, w);
      cl.push(clumpHash, sway);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aClump', new THREE.Float32BufferAttribute(cl, 2));
  g.setIndex(idx);
  return g;
}

/**
 * A foliage spray along a branch: cards laid mostly horizontally from the trunk outward, drooping
 * toward the tip, with a couple of upright cards for volume. Reads as layered sequoia branches.
 */
function branchSpray(o: THREE.Vector3, a: number, len: number, droop: number, cards: number, size: number, rnd: () => number, axisC: THREE.Vector3, hash: number, sway: number) {
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], cl: number[] = [], idx: number[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), n = new THREE.Vector3();
  const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
  for (let k = 0; k < cards; k++) {
    const t = 0.25 + 0.75 * (cards === 1 ? 1 : k / (cards - 1)) + (rnd() - 0.5) * 0.15;
    const c = o.clone().addScaledVector(dir, len * t);
    c.y -= droop * t * t;
    c.x += (rnd() - 0.5) * size * 0.35;
    c.z += (rnd() - 0.5) * size * 0.35;
    c.y += (rnd() - 0.5) * size * 0.25;
    const upright = k % 3 === 2;
    // horizontal spray (rotate the XY card into XZ), yawed along the branch, tilted by the droop
    if (upright) e.set((rnd() - 0.5) * 0.5, -a + Math.PI / 2 + (rnd() - 0.5) * 0.8, (rnd() - 0.5) * 0.4, 'YXZ');
    // sprays roll 20-60 degrees around the branch axis so they show area from the side too
    else e.set(-Math.PI / 2 + (k % 2 ? 1 : -1) * (0.35 + rnd() * 0.7), -a + (rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.35, 'YXZ');
    q.setFromEuler(e);
    const sz = size * (1.1 - t * 0.35) * (0.8 + rnd() * 0.4);
    m.compose(c, q, new THREE.Vector3(sz * 1.25, sz, sz));
    const base = pos.length / 3;
    for (const [x, y, u, w] of [[-0.5, -0.5, 0, 0], [0.5, -0.5, 1, 0], [0.5, 0.5, 1, 1], [-0.5, 0.5, 0, 1]]) {
      v.set(x, y, 0).applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
      n.copy(v).sub(axisC);
      n.y = Math.max(n.y, 0) * 0.5 + n.length() * 0.35; // bias normals upward: lit from the sky
      n.normalize();
      nrm.push(n.x, n.y, n.z);
      uv.push(u, w);
      cl.push(hash, sway * (0.4 + 0.6 * t));
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aClump', new THREE.Float32BufferAttribute(cl, 2));
  g.setIndex(idx);
  return g;
}

/** Giant sequoia: massive buttressed trunk, crown from ~45% up of layered, drooping branch sprays. */
export function buildSequoia(p: SequoiaParams): TreeGeoms {
  const rnd = mulberry32(p.seed);
  const H = p.height;
  const crownBase = H * (0.42 + rnd() * 0.08);
  const trunkParts: THREE.BufferGeometry[] = [trunkGeometry(H, p.baseRadius, H * 0.97, p.radial, p.rings, p.seed)];
  const crownParts: THREE.BufferGeometry[] = [];
  const crownR = H * 0.17;
  const sc = H / 75;
  for (let i = 0; i < p.clumps; i++) {
    const t = (i + rnd() * 0.6) / p.clumps;
    const y = crownBase + (H - crownBase) * (0.02 + 0.9 * Math.pow(t, 0.9));
    const ct = (y - crownBase) / (H - crownBase);
    // irregular dome: widest a third of the way up, with random gaps (sequoia crowns are clumpy)
    const env = Math.pow(Math.sin(Math.PI * Math.min(0.97, 0.22 + ct * 0.78)), 0.65) * (0.7 + rnd() * 0.5);
    const a = i * 2.39996 + rnd() * 0.8;
    const trunkR = p.baseRadius * (0.32 + 0.68 * Math.pow(1 - y / H, 1.25));
    const len = Math.max(2, crownR * env * (0.7 + rnd() * 0.5));
    const o = new THREE.Vector3(Math.cos(a) * trunkR * 0.7, y, Math.sin(a) * trunkR * 0.7);
    const droop = len * (0.25 + rnd() * 0.3);
    const size = (5.6 + rnd() * 2.8) * sc * (0.75 + env * 0.35);
    crownParts.push(branchSpray(o, a, len + trunkR * 0.5, droop, p.cardsPerClump, size, rnd, new THREE.Vector3(0, y - 3, 0), rnd(), Math.min(1, ct * 0.7 + 0.3)));
    if (p.branches) {
      const tip = o.clone().addScaledVector(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), (len + trunkR * 0.5) * 0.7);
      tip.y -= droop * 0.45;
      trunkParts.push(branchGeometry(o.clone().setY(y + 0.4), tip, (0.22 + (H / 90) * 0.32) * (0.7 + env * 0.4)));
    }
  }
  // rounded top: a few short sprays hugging the leader
  for (let k = 0; k < 5; k++) {
    const a = k * 1.26 + rnd();
    crownParts.push(branchSpray(new THREE.Vector3(0, H - 3 - k * 1.6, 0), a, 3 * sc, 1.2, 2, 4.2 * sc, rnd, new THREE.Vector3(0, H - 8, 0), rnd(), 1));
  }
  const trunk = mergeGeometries(trunkParts, false)!;
  const crown = mergeGeometries(crownParts, false)!;
  trunk.computeBoundingSphere();
  crown.computeBoundingSphere();
  return { trunk, crown, height: H, radius: crownR + p.baseRadius };
}

/** Young fir / incense-cedar: slim trunk, conical tiers of foliage cards. */
export function buildFir(height: number, seed: number, tiers: number, cardsPerTier: number): TreeGeoms {
  const rnd = mulberry32(seed);
  const H = height;
  const r0 = H * 0.022 + 0.15;
  const trunk = trunkGeometry(H, r0, H * 0.96, 6, 6, seed, 0.25, 0.005);
  const parts: THREE.BufferGeometry[] = [];
  const crownStart = H * (0.12 + rnd() * 0.1);
  const maxR = H * 0.2;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = crownStart + (H - crownStart) * t;
    const r = maxR * Math.pow(1 - t, 0.9) + 0.6;
    for (let k = 0; k < cardsPerTier; k++) {
      const a = (k / cardsPerTier) * Math.PI * 2 + i * 0.7 + rnd() * 0.4;
      const c = new THREE.Vector3(Math.cos(a) * r * 0.55, y - r * 0.15, Math.sin(a) * r * 0.55);
      parts.push(clumpCards(c, r * 1.1 + 0.8, 2, rnd, new THREE.Vector3(0, y + r * 0.3, 0), rnd(), Math.min(1, 0.2 + t)));
    }
  }
  parts.push(clumpCards(new THREE.Vector3(0, H - 0.5, 0), 1.6, 2, rnd, new THREE.Vector3(0, H - 2, 0), rnd(), 1));
  const crown = mergeGeometries(parts, false)!;
  trunk.computeBoundingSphere();
  crown.computeBoundingSphere();
  return { trunk, crown, height: H, radius: maxR };
}
