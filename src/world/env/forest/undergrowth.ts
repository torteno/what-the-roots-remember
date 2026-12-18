// UNDERGROWTH: ferns, grass tufts, granite boulders, fallen logs, glowing fungi.
// Instances are generated once per 32 m cell (deterministic) and streamed: every frame the cells
// near the camera (and inside its frustum) are copied into one InstancedMesh per type, and a
// shader-side distance fade hides the streaming edge. Density follows quality.density.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CANYON, canyonCenterX, HOME_TREE, MOTHER_TREE, VILLAGE, WORLD_BOUNDS, normalAt } from '../../layout';
import { fbm2, mulberry32 } from '../../../core/math';
import type { QualitySettings } from '../../../core/quality';
import type { CollisionWorld } from '../../collision';
import { U } from '../../uniforms';
import { CAVE_DOOR, RIVER_SURFACE, terrainHeight } from '../terrain';
import type { PathNetwork } from '../paths';
import { getFernTexture, getGrassTexture, getNoiseTexture } from '../textures';
import { createBarkMaterial, createFoliageMaterial } from './materials';
import { CORRUPT_GLSL } from '../glsl';

type Gen = (rnd: () => number, x0: number, z0: number, size: number, out: number[]) => void;

/** One streamed instanced layer. */
class ScatterLayer {
  mesh: THREE.InstancedMesh;
  private cells = new Map<number, Float32Array>();
  private keys: { k: number; cx: number; cz: number }[] = [];
  private box = new THREE.Box3();
  private last = new THREE.Vector3(1e9, 0, 0);
  private lastDir = new THREE.Vector3();
  private dir = new THREE.Vector3();
  constructor(
    name: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    private cell: number,
    public radius: number,
    capacity: number,
    private maxH = 30,
  ) {
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.name = name;
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  generate(bounds: { minX: number; maxX: number; minZ: number; maxZ: number }, gen: Gen, seed: number) {
    const tmp: number[] = [];
    for (let z = bounds.minZ; z < bounds.maxZ; z += this.cell)
      for (let x = bounds.minX; x < bounds.maxX; x += this.cell) {
        const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
        tmp.length = 0;
        gen(mulberry32(seed ^ (cx * 73856093) ^ (cz * 19349663)), cx * this.cell, cz * this.cell, this.cell, tmp);
        if (!tmp.length) continue;
        const k = cx * 100003 + cz;
        this.cells.set(k, new Float32Array(tmp));
        this.keys.push({ k, cx, cz });
      }
  }
  get total() {
    let n = 0;
    for (const a of this.cells.values()) n += a.length / 16;
    return n;
  }
  update(cam: THREE.Camera, frustum: THREE.Frustum, force = false) {
    cam.getWorldDirection(this.dir);
    const p = cam.position;
    if (!force && p.distanceToSquared(this.last) < 1 && this.dir.dot(this.lastDir) > 0.999) return;
    this.last.copy(p);
    this.lastDir.copy(this.dir);
    const arr = this.mesh.instanceMatrix.array as Float32Array;
    const cap = arr.length / 16;
    const R = this.radius + this.cell;
    let n = 0;
    for (const { k, cx, cz } of this.keys) {
      const x0 = cx * this.cell, z0 = cz * this.cell;
      const dx = Math.max(x0 - p.x, 0, p.x - (x0 + this.cell));
      const dz = Math.max(z0 - p.z, 0, p.z - (z0 + this.cell));
      if (dx * dx + dz * dz > R * R) continue;
      this.box.min.set(x0 - 4, -120, z0 - 4);
      this.box.max.set(x0 + this.cell + 4, this.maxH + 200, z0 + this.cell + 4);
      if (!frustum.intersectsBox(this.box)) continue;
      const blk = this.cells.get(k)!;
      const cnt = Math.min(blk.length / 16, cap - n);
      if (cnt <= 0) break;
      arr.set(cnt * 16 === blk.length ? blk : blk.subarray(0, cnt * 16), n * 16);
      n += cnt;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- geometries
function fernGeometry(seed: number) {
  const rnd = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  const fronds = 7;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rnd() * 0.5;
    const L = 0.9 + rnd() * 0.5;
    const rise = 0.55 + rnd() * 0.35;
    const segs = 5;
    const pos: number[] = [], uv: number[] = [], nrm: number[] = [], idx: number[] = [];
    const ca = Math.cos(a), sa = Math.sin(a);
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const r = L * t;
      const y = rise * Math.sin(t * Math.PI * 0.75) - 0.25 * t * t;
      const w = 0.32 * (1 - t * 0.6);
      // frond plane tilts with the arch
      const px = ca * r, pz = sa * r;
      const tx = -sa * w, tz = ca * w;
      pos.push(px - tx, y, pz - tz, px + tx, y, pz + tz);
      uv.push(0, t, 1, t);
      nrm.push(ca * 0.3, 1, sa * 0.3, ca * 0.3, 1, sa * 0.3);
      if (i < segs) {
        const b = i * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    parts.push(g);
  }
  return mergeGeometries(parts)!;
}

function tuftGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.PlaneGeometry(1.1, 0.8);
    g.translate(0, 0.4, 0);
    g.rotateY((i / 3) * Math.PI);
    const n = g.attributes.normal as THREE.BufferAttribute;
    for (let k = 0; k < n.count; k++) n.setXYZ(k, 0, 1, 0);
    parts.push(g);
  }
  return mergeGeometries(parts)!;
}

function boulderGeometry(seed: number) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  const rnd = mulberry32(seed);
  const o = [rnd() * 10, rnd() * 10, rnd() * 10];
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm2(v.x * 1.3 + o[0], v.z * 1.3 + v.y * 0.7 + o[1], 3);
    const flat = v.y < -0.2 ? 0.55 : 1; // flattened bottom, sits in the soil
    v.multiplyScalar(1 + n * 0.35);
    v.y *= 0.72 * flat;
    p.setXYZ(i, v.x * 1.15, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function logGeometry() {
  const g = new THREE.CylinderGeometry(0.75, 0.9, 1, 10, 4, false);
  g.rotateZ(Math.PI / 2); // along X
  return g;
}

function fungiGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const rnd = mulberry32(55);
  for (let i = 0; i < 5; i++) {
    const s = 0.5 + rnd() * 0.7;
    const cap = new THREE.SphereGeometry(0.09 * s, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.scale(1, 0.55, 1);
    const stem = new THREE.CylinderGeometry(0.018 * s, 0.025 * s, 0.12 * s, 5, 1, true);
    stem.translate(0, 0.06 * s, 0);
    cap.translate(0, 0.12 * s, 0);
    const ox = (rnd() - 0.5) * 0.35, oz = (rnd() - 0.5) * 0.35;
    for (const g of [cap, stem]) {
      g.deleteAttribute('uv');
      g.translate(ox, 0, oz);
      const glow = new Float32Array(g.attributes.position.count).fill(g === cap ? 1 : 0.25);
      g.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1));
      parts.push(g.index ? g.toNonIndexed() : g);
    }
  }
  return mergeGeometries(parts)!;
}

// ---------------------------------------------------------------- materials
function rockMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, flatShading: false });
  const uniforms = { tNoise: { value: getNoiseTexture() }, uCorruption: U.uCorruption, uMossGlow: U.uMossGlow, uDaylight: U.uDaylight, uTime: U.uTime };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRP; varying vec3 vRN;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 rp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        rp = instanceMatrix * rp;
        vRN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
        vRN = normalize(mat3(modelMatrix) * objectNormal);
        #endif
        vRP = (modelMatrix * rp).xyz;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRP; varying vec3 vRN;
        uniform sampler2D tNoise; uniform float uCorruption, uMossGlow, uDaylight, uTime;
        ${CORRUPT_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 bw = pow(abs(vRN), vec3(4.0)); bw /= dot(bw, vec3(1.0));
        vec4 t = texture(tNoise, vRP.zy * 0.35) * bw.x + texture(tNoise, vRP.xz * 0.35) * bw.y + texture(tNoise, vRP.xy * 0.35) * bw.z;
        vec3 rc = mix(vec3(0.27, 0.27, 0.27), vec3(0.42, 0.40, 0.37), t.r);
        rc *= 0.75 + 0.45 * t.a;
        rc *= 1.0 - smoothstep(0.6, 0.9, t.b) * 0.5;
        float top = smoothstep(0.25, 0.75, vRN.y + (t.g - 0.5) * 0.6);
        float inVillage = 1.0 - smoothstep(60.0, 160.0, length(vRP.xz));
        vec3 moss = mix(vec3(0.05, 0.09, 0.025), vec3(0.1, 0.15, 0.04), t.a);
        rc = mix(rc, moss, top * 0.9 * step(-20.0, vRP.y));
        float blue = top * smoothstep(0.55, 0.75, t.g) * inVillage;
        rc = mix(rc, vec3(0.05, 0.17, 0.15), blue * 0.7);
        diffuseColor.rgb = wCorrupt(rc, uCorruption * 0.5);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.14, 0.8, 0.68) * blue * uMossGlow * (1.0 - 0.92 * uCorruption) * (1.0 - uDaylight * 0.8) * 1.1;`,
      );
  };
  mat.customProgramCacheKey = () => 'wtr-rock';
  return mat;
}

function fungiMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xbfe8ff, roughness: 0.5, emissive: 0x000000 });
  const uniforms = { uCorruption: U.uCorruption, uMossGlow: U.uMossGlow, uDaylight: U.uDaylight, uTime: U.uTime };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGlow; varying float vGlow; varying float vSeed;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vGlow = aGlow;
        vSeed = 0.0;
        #ifdef USE_INSTANCING
        vSeed = fract(instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.17);
        #endif`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow; varying float vSeed; uniform float uCorruption, uMossGlow, uDaylight, uTime;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec3 fc = mix(vec3(0.2, 0.95, 0.85), vec3(0.45, 0.6, 1.0), step(0.6, vSeed));
        fc = mix(fc, vec3(1.0, 0.7, 0.35), step(0.9, vSeed));
        float pulse = 0.75 + 0.25 * sin(uTime * (0.8 + vSeed) + vSeed * 40.0);
        float live = uMossGlow * (1.0 - 0.95 * uCorruption);
        totalEmissiveRadiance += fc * vGlow * pulse * live * (1.6 - uDaylight * 1.1) * 1.6;`,
      );
  };
  mat.customProgramCacheKey = () => 'wtr-fungi';
  return mat;
}

// ---------------------------------------------------------------- placement rules
function avoid(x: number, z: number, paths: PathNetwork, collision: CollisionWorld, clear: number, pathTol = 0.08) {
  if (paths.pathAt(x, z) > pathTol) return true;
  if (Math.hypot(x - MOTHER_TREE.pos.x, z - MOTHER_TREE.pos.z) < MOTHER_TREE.flareRadius + 2) return true;
  if (Math.hypot(x - HOME_TREE.pos.x, z - HOME_TREE.pos.z) < HOME_TREE.flareRadius + 1) return true;
  for (const [cx, cz, cr] of VILLAGE.keepClear) if (Math.hypot(x - cx, z - cz) < cr * 0.8) return true;
  const p = { x, y: terrainHeight(x, z), z };
  collision.collide(p, clear);
  return Math.abs(p.x - x) + Math.abs(p.z - z) > 0.01;
}

export class Undergrowth {
  readonly group = new THREE.Group();
  layers: ScatterLayer[] = [];
  private fadeMats: THREE.Material[] = [];
  private frustum = new THREE.Frustum();
  private pm = new THREE.Matrix4();
  logs: THREE.InstancedMesh | null = null;

  constructor(private q: QualitySettings, private collision: CollisionWorld, private paths: PathNetwork) {
    this.group.name = 'undergrowth';
  }

  build() {
    const q = this.q;
    const d = Math.max(0.25, q.density);
    const B = { minX: WORLD_BOUNDS.minX, maxX: WORLD_BOUNDS.maxX, minZ: WORLD_BOUNDS.minZ, maxZ: WORLD_BOUNDS.maxZ };
    const nrm = new THREE.Vector3();
    const m = new THREE.Matrix4();
    const qt = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const push = (out: number[], x: number, y: number, z: number, s: number, tiltN: THREE.Vector3 | null, rotY: number, sx = s, sz = s) => {
      qt.setFromAxisAngle(up, rotY);
      if (tiltN) qt.premultiply(new THREE.Quaternion().setFromUnitVectors(up, tiltN));
      m.compose(v.set(x, y, z), qt, sc.set(sx, s, sz));
      for (let i = 0; i < 16; i++) out.push(m.elements[i]);
    };
    const canyonD = (x: number, z: number) => Math.abs(x - canyonCenterX(z));

    // ---- ferns: forest floor shade; thick at the forest edge, sparse in the clearing
    const fernMat = createFoliageMaterial({ map: getFernTexture(), color: 0x7e9a56, alphaTest: 0.42, sway: 0.18, translucency: 0.8, uvSway: true, thinning: 0.9, distanceFade: true });
    const fernR = 48 + 30 * Math.min(1, d);
    const ferns = new ScatterLayer('ferns', fernGeometry(3), fernMat, 32, fernR, Math.floor(9000 * d) + 500, 20);
    ferns.generate(B, (rnd, x0, z0, S, out) => {
      const n = Math.floor(48 * d);
      for (let i = 0; i < n; i++) {
        const x = x0 + rnd() * S, z = z0 + rnd() * S;
        const r = Math.hypot(x, z);
        const patch = fbm2(x / 40, z / 40, 2);
        const want = r < 55 ? 0.12 : r < 85 ? 0.55 : 0.7;
        if (rnd() > want * (0.5 + patch)) continue;
        if (r < 36) continue; // Mother Tree roots: story cameras work here
        if (canyonD(x, z) < CANYON.topHalfWidth + 4 && terrainHeight(x, z) < -6) continue;
        normalAt(x, z, nrm);
        if (nrm.y < 0.8) continue;
        if (avoid(x, z, this.paths, this.collision, 0.8, 0.05)) continue;
        // capped size, and smaller inside the village where story cameras sit low
        push(out, x, terrainHeight(x, z) - 0.05, z, (0.7 + rnd() * 0.6) * (r < 85 ? 0.75 : 1), nrm, rnd() * 6.28);
      }
    }, 11);

    // ---- grass tufts: clearing, meadows, canyon ledges and floor
    const grassMat = createFoliageMaterial({ map: getGrassTexture(), color: 0x9aa860, alphaTest: 0.4, sway: 0.12, translucency: 0.7, uvSway: true, thinning: 0.7, distanceFade: true });
    const grass = new ScatterLayer('grass', tuftGeometry(), grassMat, 32, 40 + 20 * Math.min(1, d), Math.floor(9000 * d) + 500, 20);
    grass.generate(B, (rnd, x0, z0, S, out) => {
      const n = Math.floor(70 * d);
      for (let i = 0; i < n; i++) {
        const x = x0 + rnd() * S, z = z0 + rnd() * S;
        const r = Math.hypot(x, z);
        const h = terrainHeight(x, z);
        normalAt(x, z, nrm);
        if (nrm.y < 0.86) continue;
        const meadow = fbm2(x / 70 + 3, z / 70, 2) > 0.1;
        const want = r < 70 ? 0.55 : h < -80 ? 0.35 : meadow ? 0.4 : 0.06;
        if (rnd() > want) continue;
        if (r < 26) continue;
        if (canyonD(x, z) < 9) continue;
        if (avoid(x, z, this.paths, this.collision, 0.4, 0.18)) continue;
        push(out, x, h - 0.04, z, 0.6 + rnd() * 0.7, nrm, rnd() * 6.28);
      }
    }, 13);

    // ---- boulders (granite, mossy tops, blue moss near the village)
    const rockMat = rockMaterial();
    const doorX = CAVE_DOOR.pos.x + CAVE_DOOR.facing.x * 5, doorZ = CAVE_DOOR.pos.z + CAVE_DOOR.facing.z * 5; // middle of its forecourt
    const rocks = new ScatterLayer('boulders', boulderGeometry(7), rockMat, 64, 260, 1400, 60);
    rocks.mesh.castShadow = q.shadows;
    rocks.generate({ minX: B.minX, maxX: B.maxX + 200, minZ: B.minZ, maxZ: B.maxZ }, (rnd, x0, z0, S, out) => {
      const n = Math.floor(10 * Math.max(0.5, d));
      for (let i = 0; i < n; i++) {
        const x = x0 + rnd() * S, z = z0 + rnd() * S;
        const h = terrainHeight(x, z);
        const cd = canyonD(x, z);
        const inCanyonFloor = h < -84 && cd > 9;
        const rim = cd > CANYON.topHalfWidth - 10 && cd < CANYON.topHalfWidth + 25;
        const want = inCanyonFloor ? 0.6 : rim ? 0.45 : h < -10 ? 0.12 : 0.22;
        if (rnd() > want) continue;
        if (Math.hypot(x, z) < 84) continue; // the hut ring (r 26-78) is the hero's to dress
        if (avoid(x, z, this.paths, this.collision, 2.5, 0.05)) continue;
        normalAt(x, z, nrm);
        const s = inCanyonFloor ? 0.8 + rnd() * 3.2 : 0.5 + Math.pow(rnd(), 2) * 3.5;
        const yaw = rnd() * 6.28, sy = s * (0.8 + rnd() * 0.5), sz = s * (0.8 + rnd() * 0.5);
        // not in the river (its rocks shape the flow: water/rocks.ts) and not in front of the cave door
        // (tested after the rnd() calls, so every other boulder stays where it was)
        if (h < RIVER_SURFACE + 0.1) continue;
        if (h < -84 && Math.hypot(x - doorX, z - doorZ) < 10 + s * 1.3) continue;
        push(out, x, h - s * 0.25, z, s, nrm.y > 0.6 ? nrm : null, yaw, sy, sz);
        if (s > 1.5 && Math.abs(x) < 470 && Math.abs(z) < 450)
          this.collision.addBlocker({ kind: 'circle', x, z, r: s * 0.95, y0: h - 2, y1: h + s * 0.9, tag: 'rocks' });
      }
    }, 17);

    // ---- glowing fungi clusters (forest floor, log ends, around giant roots)
    const fung = new ScatterLayer('fungi', fungiGeometry(), fungiMaterial(), 32, 70, Math.floor(2400 * d) + 200, 10);
    fung.generate(B, (rnd, x0, z0, S, out) => {
      const n = Math.floor(14 * d);
      for (let i = 0; i < n; i++) {
        const x = x0 + rnd() * S, z = z0 + rnd() * S;
        const r = Math.hypot(x, z);
        if (rnd() > (r < 90 ? 0.75 : 0.45)) continue;
        const h = terrainHeight(x, z);
        if (h < -8) continue;
        if (avoid(x, z, this.paths, this.collision, 0.3, 0.25)) continue;
        normalAt(x, z, nrm);
        push(out, x, h - 0.02, z, 0.8 + rnd() * 1.6, nrm, rnd() * 6.28);
      }
    }, 19);

    this.layers = [ferns, grass, rocks, fung];
    this.fadeMats = [fernMat, grassMat];
    for (const l of this.layers) this.group.add(l.mesh);

    // ---- fallen logs (static; few hundred)
    const logMat = createBarkMaterial({ mossy: 1.6 });
    const rnd = mulberry32(31);
    const mats: number[] = [];
    for (let i = 0; i < 520 * d; i++) {
      const x = B.minX + rnd() * (B.maxX - B.minX), z = B.minZ + rnd() * (B.maxZ - B.minZ);
      const r = Math.hypot(x, z);
      if (r < 90 || canyonD(x, z) < CANYON.topHalfWidth + 6) continue;
      if (avoid(x, z, this.paths, this.collision, 4, 0.03)) continue;
      const len = 7 + rnd() * 16;
      const rot = rnd() * Math.PI;
      const ex = Math.cos(rot) * len * 0.5, ez = -Math.sin(rot) * len * 0.5;
      if (this.paths.pathAt(x + ex, z + ez) > 0.03 || this.paths.pathAt(x - ex, z - ez) > 0.03) continue;
      const ya = terrainHeight(x + ex, z + ez), yb = terrainHeight(x - ex, z - ez);
      const rad = 0.6 + rnd() * 0.9;
      const y = (ya + yb) / 2 + rad * 0.55;
      const pitch = Math.atan2(ya - yb, len);
      m.compose(v.set(x, y, z), qt.setFromEuler(new THREE.Euler(0, rot, pitch, 'YZX')), sc.set(len, rad, rad));
      for (let k = 0; k < 16; k++) mats.push(m.elements[k]);
      if (Math.abs(x) < 450 && Math.abs(z) < 450)
        this.collision.addBlocker({ kind: 'segment', ax: x + ex, az: z + ez, bx: x - ex, bz: z - ez, r: rad, y0: y - rad - 1, y1: y + rad * 0.6, tag: 'logs' });
    }
    this.logs = new THREE.InstancedMesh(logGeometry(), logMat, mats.length / 16);
    (this.logs.instanceMatrix.array as Float32Array).set(mats);
    this.logs.castShadow = q.shadows;
    this.logs.receiveShadow = true;
    this.logs.name = 'logs';
    this.logs.computeBoundingSphere();
    this.group.add(this.logs);
  }

  get counts() {
    return Object.fromEntries(this.layers.map((l) => [l.mesh.name, l.total]));
  }

  update(cam: THREE.PerspectiveCamera) {
    cam.updateMatrixWorld();
    this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pm);
    for (const l of this.layers) l.update(cam, this.frustum);
    for (const [i, mat] of this.fadeMats.entries()) {
      const u = (mat.userData as any).uniforms;
      const R = this.layers[i].radius;
      u.uFadeCenter.value.copy(cam.position);
      u.uFadeRange.value.set(R * 0.72, R);
    }
  }
}
