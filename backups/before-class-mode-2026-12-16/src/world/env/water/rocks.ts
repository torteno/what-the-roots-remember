// RIVER ROCKS: the ford's stepping stones by the cave plus water-worn boulders strewn down the river
// (denser in three rapids). They are obstacles in the flow field (riverField.ts), so the water
// piles up, foams and sheds standing waves and eddies around them.
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import { ANCHORS, canyonCenterX } from '../../layout';
import type { CollisionWorld } from '../../collision';
import { CAVE_DOOR, groundHeight, PLUNGE_POOL, RIVER_SURFACE, terrainHeight } from '../terrain';
import { createStoneMaterial } from '../canyon/caveDoor';
import { U } from '../../uniforms';
import type { QualitySettings } from '../../../core/quality';
import { CAUSTIC_GLSL, causticLights, getCausticTexture } from './waterTextures';

export interface RiverRock {
  x: number;
  z: number;
  /** radius at the waterline */
  r: number;
  /** top of the rock (y); below RIVER_SURFACE = submerged */
  top: number;
  kind: 'ford' | 'boulder';
}

/** stretches of fast water with many rocks (z ranges) */
export const RAPIDS: readonly [number, number][] = [
  [-340, -275],
  [105, 160],
  [290, 345],
];

let _rocks: RiverRock[] | null = null;

/** ford stones from the canyon-floor landing to the cave door (the Ch II crossing) */
function fordStones(out: RiverRock[]) {
  const to = CAVE_DOOR.pos;
  const from = ANCHORS.canyonFloor;
  const z1 = to.z + 2;
  const rnd = mulberry32(77);
  const n = 9;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const x = from.x + (to.x - from.x) * t + Math.sin(i * 1.7) * 0.6;
    const z = from.z + (z1 - from.z) * t + Math.cos(i * 2.3) * 0.6;
    const r = 0.9 + rnd() * 0.3;
    if (groundHeight(x, z) > RIVER_SURFACE + 0.2) continue; // dry bank: no stone needed
    out.push({ x, z, r, top: RIVER_SURFACE + 0.32, kind: 'ford' });
  }
}

/** distance from p to segment ab (xz) */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

/** Every rock in the river (deterministic). */
export function riverRocks(): RiverRock[] {
  if (_rocks) return _rocks;
  const out: RiverRock[] = [];
  fordStones(out);
  const rnd = mulberry32(31337);
  const from = ANCHORS.canyonFloor, door = CAVE_DOOR.pos;
  const ok = (x: number, z: number, r: number) => {
    if (segDist(x, z, from.x, from.z, door.x, door.z + 2) < 8 + r) return false; // keep the ford walk clear
    if (Math.hypot(x - PLUNGE_POOL.x, z - PLUNGE_POOL.z) < PLUNGE_POOL.r + 1.5 + r) return false;
    for (const o of out) if (Math.hypot(x - o.x, z - o.z) < r + o.r + 0.6) return false;
    return RIVER_SURFACE - terrainHeight(x, z) > 0.3; // in the wet channel
  };
  for (let z = -445; z < 445; ) {
    const rapid = RAPIDS.some(([a, b]) => z > a && z < b);
    z += rapid ? 2.5 + rnd() * 4 : 8 + rnd() * 17;
    const n = rapid ? 1 + Math.floor(rnd() * 2.2) : 1;
    for (let k = 0; k < n; k++) {
      const side = rnd() < 0.5 ? -1 : 1;
      const t = side * (rnd() < (rapid ? 0.4 : 0.6) ? 4.5 + rnd() * 4 : rnd() * 4.5);
      const x = canyonCenterX(z) + t;
      const zz = z + (rnd() - 0.5) * 2;
      const r = rapid ? 0.5 + rnd() * 1.1 : 0.45 + rnd() * 0.9;
      // some break the surface, some lurk just under it (those only show as a glassy hump + waves)
      const top = RIVER_SURFACE + (-0.28 + rnd() * 0.85) * Math.min(1, r);
      if (ok(x, zz, r)) out.push({ x, z: zz, r, top, kind: 'boulder' });
    }
  }
  _rocks = out;
  return out;
}

/**
 * A water-worn boulder whose top (y = 0) is a gently domed, walkable face and whose body reaches down
 * `depth` metres, so it looks rooted in the river bed rather than floating like a puck.
 */
function fordGeometry(rnd: () => number, r: number, depth: number) {
  const g = new THREE.CylinderGeometry(r * 0.92, r * 1.18, depth, 10, 4);
  g.translate(0, -depth / 2, 0);
  const p = g.attributes.position as THREE.BufferAttribute;
  const seed = rnd() * 10;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const k = 1 + 0.12 * Math.sin(a * 3 + seed) + 0.07 * Math.sin(a * 5 + seed * 2.1);
    const rr = Math.hypot(x, z);
    const top = y > -0.02;
    const edge = rr / (r * 0.92);
    const ny = top ? 0.08 * (1 - edge * edge) - 0.12 * Math.max(0, edge - 0.7) : y;
    p.setXYZ(i, x * k, ny, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** river stone: dark and wet at the waterline and below, with the bed's caustics playing over it */
function riverStoneMaterial(tint: number) {
  const mat = createStoneMaterial(tint);
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    base.call(mat, sh, r);
    sh.uniforms.tCaustic = { value: getCausticTexture() };
    sh.uniforms.uTime = U.uTime;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nfloat wCaustic = 1.0;\n${CAUSTIC_GLSL}`)
      .replace(
        '#include <roughnessmap_fragment>',
        `float uw = ${RIVER_SURFACE.toFixed(3)} - vSP.y;
        float wetR = smoothstep(-0.22, 0.02, uw);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.62, 0.64, 0.6), wetR);
        if (uw > 0.0) wCaustic = causticLight(vSP.xz, uw, uTime);
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.45, wetR * (1.0 - smoothstep(0.0, 0.05, uw))); // sheen on the wet rim only`,
      )
      .replace('#include <lights_fragment_begin>', causticLights());
  };
  mat.customProgramCacheKey = () => 'wtr-riverstone';
  return mat;
}

/** unit river boulder centred on the bed: instances show its upper half, a dome widening to the bed */
function boulderUnitGeometry(seed: number, detail: number) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + 0.13 * Math.sin(v.x * 2.3 + seed) * Math.sin(v.z * 1.9 + seed * 1.7) + 0.07 * Math.sin(v.y * 4.1 + v.x * 2.0 + seed * 3.1);
    v.multiplyScalar(k);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeBoundingBox();
  g.scale(1, 1 / g.boundingBox!.max.y, 1);
  // IcosahedronGeometry is non-indexed (flat facets); merge so the boulder shades smooth
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const m = mergeVerts(g);
  m.computeVertexNormals();
  return m;
}

/** merge coincident vertices (position only) */
function mergeVerts(g: THREE.BufferGeometry) {
  const p = g.attributes.position as THREE.BufferAttribute;
  const map = new Map<string, number>();
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
    let j = map.get(k);
    if (j === undefined) {
      j = pos.length / 3;
      map.set(k, j);
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
    }
    idx.push(j);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setIndex(idx);
  return out;
}

/** Build every river rock: ford stones (walkable) + instanced boulders (blockers where they rise). */
export function buildRiverRocks(collision: CollisionWorld, quality: QualitySettings): THREE.Group {
  const group = new THREE.Group();
  group.name = 'riverRocks';
  const rocks = riverRocks();
  const fordMat = riverStoneMaterial(0x77716a);
  const rnd = mulberry32(78);
  for (const r of rocks) {
    if (r.kind !== 'ford') continue;
    const bed = terrainHeight(r.x, r.z);
    const m = new THREE.Mesh(fordGeometry(rnd, r.r, r.top - bed + 0.4), fordMat);
    m.position.set(r.x, r.top, r.z);
    m.rotation.y = rnd() * Math.PI * 2;
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    collision.addWalkable({ kind: 'disc', x: r.x, z: r.z, y: r.top, r: r.r * 0.94, material: 'stone', tag: 'ford' });
  }
  const boulders = rocks.filter((r) => r.kind === 'boulder');
  const variants = [1.3, 4.7, 8.1].map((s) => boulderUnitGeometry(s, quality.level === 'low' ? 3 : 4));
  const mat = riverStoneMaterial(0x6c675f);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const e = new THREE.Euler();
  variants.forEach((geo, vi) => {
    const mine = boulders.filter((_, i) => i % variants.length === vi);
    const im = new THREE.InstancedMesh(geo, mat, mine.length);
    im.name = 'riverBoulders';
    mine.forEach((r, i) => {
      const bed = terrainHeight(r.x, r.z);
      // half-buried: centred on the bed, as tall as it needs to be, and broad enough there that the
      // cross-section at the waterline comes out at r.r
      const H = r.top - bed;
      const hw = Math.min(0.95, Math.max(0, (RIVER_SURFACE - bed) / H));
      const R = r.top > RIVER_SURFACE ? r.r / Math.max(0.5, Math.sqrt(1 - hw * hw)) : r.r * 1.15;
      e.set((rnd() - 0.5) * 0.12, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.12);
      m4.compose(p.set(r.x, bed, r.z), q.setFromEuler(e), s.set(R, H, R * (0.85 + rnd() * 0.3)));
      im.setMatrixAt(i, m4);
      // the wading floor is 0.55 m under the surface: anything above it blocks
      if (r.top > RIVER_SURFACE - 0.5)
        collision.addBlocker({ kind: 'circle', x: r.x, z: r.z, r: r.r * 0.85, y0: bed - 1, y1: r.top + 0.2, tag: 'riverRock' });
    });
    im.castShadow = im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  });
  return group;
}
