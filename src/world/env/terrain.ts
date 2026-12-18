// TERRAIN: crack-free multi-resolution tiles (dense around the village + canyon, coarse far away)
// with a layered procedural material: forest floor (soil, needle litter, moss), village paths,
// granite canyon walls with warm/cool strata, varnish streaks, cracks and lichen, canyon-floor
// gravel, snowy far peaks, bioluminescent blue moss and spreading silver corruption veins.
import * as THREE from 'three';
import { ANCHORS, canyonCenterX, canyonWallX, CANYON, heightAt, RIVER_Y, WORLD_BOUNDS } from '../layout';
import { fbm2, smoothstep } from '../../core/math';
import type { QualitySettings } from '../../core/quality';
import { U } from '../uniforms';
import { getNoiseTexture } from './textures';
import { CAUSTIC_GLSL, causticLights, getCausticTexture } from './water/waterTextures';
import { CORRUPT_GLSL } from './glsl';
import { PATH_BOUNDS, type PathNetwork } from './paths';

// ---------------------------------------------------------------- render height
/**
 * Height used for RENDERING. Identical to layout.heightAt inside the playable bounds except for a
 * shallow river channel; outside the bounds the runaway backdrop slopes are tamed into hills.
 */
/** Water level of the canyon river (the layout's RIVER_Y is above most of the canyon floor). */
export const RIVER_SURFACE = RIVER_Y - 1.6;

function baseTerrainHeight(x: number, z: number): number {
  let h = heightAt(x, z);
  if (x < -450) {
    const f = 0.7 + 0.3 * fbm2(x / 90, z / 90, 3);
    h -= (Math.pow((-220 - x) / 120, 1.6) - Math.pow(230 / 120, 1.6)) * 40 * f;
    h += (-450 - x) * 0.17 * f + 26 * fbm2(x / 210, z / 210, 3) * smoothstep(-450, -620, x);
  }
  const az = Math.abs(z);
  if (az > 450) {
    h -= (Math.pow((az - 320) / 100, 1.5) - Math.pow(1.3, 1.5)) * 25;
    h += (az - 450) * 0.13 * (0.8 + 0.4 * fbm2(x / 160, z / 160, 2));
  }
  // River and banks. The layout floor is -95 +-1.6 m of noise, mostly *below* RIVER_Y, which would
  // flood the floor wall to wall. The visible water sits at RIVER_SURFACE instead, in a carved channel,
  // with gravel banks lifted just clear of it so the floor reads as shore + river.
  const d = Math.abs(x - canyonCenterX(z));
  if (d < 24 && h < RIVER_SURFACE + 2.5) {
    const bankY = RIVER_SURFACE - 0.4 + 0.75 * smoothstep(7, 11, d);
    h = Math.max(h, bankY);
    const chan = 1 - smoothstep(3, 8.5, d);
    h += (Math.min(h, RIVER_SURFACE - 1.5) - h) * chan;
  }
  return h;
}

function baseGround(x: number, z: number) {
  return Math.max(baseTerrainHeight(x, z), RIVER_SURFACE - 0.55);
}

/**
 * The sealed cave door: at the foot of the east wall at the layout's cave z, facing west out of the
 * wall. (The layout's caveEntrance is 1.5 m *inside* the wall, ~13 m up its face.)
 */
export const CAVE_DOOR = (() => {
  const z = ANCHORS.caveEntrance.z;
  let x = canyonCenterX(z) + 14; // past the river, on the east shore
  while (x < ANCHORS.caveEntrance.x && baseGround(x + 0.5, z) - baseGround(x, z) < 0.35) x += 0.25;
  const pos = new THREE.Vector3(x + 0.6, baseGround(x, z), z);
  // the wall runs along the canyon (x = centre(z) + const): its outward normal points west
  const dx = (canyonCenterX(z + 1) - canyonCenterX(z - 1)) / 2;
  const facing = new THREE.Vector3(-1, 0, dx).normalize();
  return { pos, facing };
})();

/**
 * Rendered terrain: the shaped layout terrain plus a recessed alcove cut into the cliff foot around
 * the cave door, so no rock reaches through the facade and the floor in front stays open: >= 10 m out
 * and widening at 30 degrees either side (the Story agent frames the carvings shots in that space).
 */
/** The waterfall pours down the east wall at this z (see water/waterfall.ts). */
export const WATERFALL_Z = 26;

/**
 * The plunge pool at the waterfall's foot: a round basin cut into the cliff foot (the fall lands on the
 * dry east bank otherwise), drained into the river by a short outlet channel.
 */
export const PLUNGE_POOL = (() => {
  const wallFoot = canyonWallX(WATERFALL_Z, RIVER_SURFACE + 2, 'east');
  return { x: wallFoot - 2.5, z: WATERFALL_Z, r: 6.5 };
})();

/**
 * Rendered terrain: the shaped layout terrain plus
 *  - a recessed alcove cut into the cliff foot around the cave door, so no rock reaches through the
 *    facade and the floor in front stays open: >= 10 m out and widening at 30 degrees either side
 *    (the Story agent frames the carvings shots in that space);
 *  - the plunge pool and its outlet under the waterfall.
 */
export function terrainHeight(x: number, z: number): number {
  let h = baseTerrainHeight(x, z);
  const D = CAVE_DOOR.pos, f = CAVE_DOOR.facing;
  const rx = x - D.x, rz = z - D.z;
  if (rx * rx + rz * rz < 22 * 22) {
    const a = rx * f.x + rz * f.z; // metres out from the door plane
    const l = Math.abs(-rx * f.z + rz * f.x); // metres along the wall
    const halfW = 7.2 + 0.58 * Math.max(a, 0);
    const w = (1 - smoothstep(halfW, halfW + 3, l)) * smoothstep(-3.0, -2.5, a) * (1 - smoothstep(11, 15, a));
    if (w > 0) h += (Math.min(h, D.y) - h) * w;
  }
  const P = PLUNGE_POOL;
  const pz = z - P.z;
  if (Math.abs(pz) < P.r + 3) {
    const px = x - P.x;
    const r = Math.hypot(px, pz);
    if (r < P.r + 3) {
      // bowl: 1.9 m deep at the centre, a short steep rim cut into the cliff foot
      const k = r / P.r;
      const bowl = r < P.r ? RIVER_SURFACE - 1.9 * (1 - k * k) - 0.1 : RIVER_SURFACE - 0.1 + (r - P.r) * 0.9;
      const w = 1 - smoothstep(P.r - 0.5, P.r + 2.5, r);
      h += (Math.min(h, bowl) - h) * w;
    }
    // outlet: from the pool's west rim to the river channel
    const t = x - canyonCenterX(z);
    const t1 = P.x - canyonCenterX(P.z);
    if (t > 3 && t < t1) {
      const w = (1 - smoothstep(2.6, 4.6, Math.abs(pz))) * smoothstep(3, 6, t);
      h += (Math.min(h, RIVER_SURFACE - 0.75) - h) * w;
    }
  }
  return h;
}

/**
 * Walkable ground for collision: the visible terrain, except that the river channel is floored
 * ~0.55 m under the water surface so the player can wade across instead of sinking to the bed.
 */
export function groundHeight(x: number, z: number): number {
  return Math.max(terrainHeight(x, z), RIVER_SURFACE - 0.55);
}

// ---------------------------------------------------------------- geometry
const TILE = 40;
const BLOCK = 320;
const EXTENT = { minX: -1240, maxX: 1320, minZ: -1240, maxZ: 1240 };

function tileLevel(cx: number, cz: number): number {
  const r = Math.hypot(cx, cz);
  const dCan = Math.abs(cx - canyonCenterX(cz));
  const inBounds = cx > WORLD_BOUNDS.minX && cx < WORLD_BOUNDS.maxX && Math.abs(cz) < WORLD_BOUNDS.maxZ;
  if (r < 105 || (dCan < 95 && Math.abs(cz) < 170)) return 0;
  if (r < 300 || (dCan < 150 && Math.abs(cz) < 330)) return 1;
  if (inBounds) return 2;
  if (r < 800) return 3;
  return 5;
}

export function buildTerrain(q: QualitySettings, paths: PathNetwork) {
  const base = q.level === 'low' ? 2.5 : 1.25;
  const nx = Math.round((EXTENT.maxX - EXTENT.minX) / TILE);
  const nz = Math.round((EXTENT.maxZ - EXTENT.minZ) / TILE);
  const levels = new Int8Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const L = tileLevel(EXTENT.minX + (i + 0.5) * TILE, EXTENT.minZ + (j + 0.5) * TILE);
      levels[j * nx + i] = Math.min(L, Math.log2(TILE / base));
      // low: the cave door's own tile keeps the 1.25 m grid, or the cliff cuts across the alcove and fills the doorway
      const tx = EXTENT.minX + i * TILE, tz = EXTENT.minZ + j * TILE;
      if (q.level === 'low' && CAVE_DOOR.pos.x >= tx && CAVE_DOOR.pos.x < tx + TILE && CAVE_DOOR.pos.z >= tz && CAVE_DOOR.pos.z < tz + TILE) levels[j * nx + i] = -1;
    }
  const lvl = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= nz ? 99 : levels[j * nx + i]);

  // group tiles into blocks for frustum culling
  const blocks = new Map<number, { pos: number[]; nrm: number[]; idx: number[] }>();
  const bnx = Math.ceil((EXTENT.maxX - EXTENT.minX) / BLOCK);
  const tmpN = new THREE.Vector3();
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const L = levels[j * nx + i];
      const sp = base * 2 ** L;
      const n = Math.round(TILE / sp);
      const x0 = EXTENT.minX + i * TILE, z0 = EXTENT.minZ + j * TILE;
      const bk = Math.floor((x0 - EXTENT.minX) / BLOCK) + Math.floor((z0 - EXTENT.minZ) / BLOCK) * bnx;
      let b = blocks.get(bk);
      if (!b) blocks.set(bk, (b = { pos: [], nrm: [], idx: [] }));
      const start = b.pos.length / 3;
      // neighbour levels for stitching (W, E, N(-z), S(+z))
      const lw = lvl(i - 1, j), le = lvl(i + 1, j), ln = lvl(i, j - 1), ls = lvl(i, j + 1);
      const e = Math.max(0.75, sp * 0.5);
      for (let b2 = 0; b2 <= n; b2++)
        for (let a = 0; a <= n; a++) {
          const x = x0 + a * sp, z = z0 + b2 * sp;
          let y: number;
          // stitch edge vertices to a coarser neighbour's linear edge
          const coarse = (nl: number, t: number, at: (u: number) => number) => {
            if (nl === 99 || nl <= L) return null;
            const S = base * 2 ** Math.min(nl, 5);
            const t0 = Math.floor(t / S + 1e-6) * S;
            const f = (t - t0) / S;
            return f < 1e-6 ? at(t0) : at(t0) * (1 - f) + at(t0 + S) * f;
          };
          let c: number | null = null;
          if (a === 0) c = coarse(lw, z - z0, (u) => terrainHeight(x0, z0 + u));
          else if (a === n) c = coarse(le, z - z0, (u) => terrainHeight(x0 + TILE, z0 + u));
          if (c === null && b2 === 0) c = coarse(ln, x - x0, (u) => terrainHeight(x0 + u, z0));
          else if (c === null && b2 === n) c = coarse(ls, x - x0, (u) => terrainHeight(x0 + u, z0 + TILE));
          y = c ?? terrainHeight(x, z);
          b.pos.push(x, y, z);
          const hx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
          const hz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
          tmpN.set(-hx, 2 * e, -hz).normalize();
          b.nrm.push(tmpN.x, tmpN.y, tmpN.z);
        }
      const row = n + 1;
      for (let b2 = 0; b2 < n; b2++)
        for (let a = 0; a < n; a++) {
          const v = start + b2 * row + a;
          // alternate diagonals for nicer shading
          if ((a + b2) & 1) b.idx.push(v, v + row, v + 1, v + 1, v + row, v + row + 1);
          else b.idx.push(v, v + row, v + row + 1, v, v + row + 1, v + 1);
        }
    }

  const material = createTerrainMaterial(q, paths);
  const group = new THREE.Group();
  group.name = 'terrain';
  let verts = 0;
  for (const b of blocks.values()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
    g.setIndex(b.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    verts += b.pos.length / 3;
    const m = new THREE.Mesh(g, material);
    m.receiveShadow = true;
    m.castShadow = q.shadows;
    m.matrixAutoUpdate = false;
    group.add(m);
  }
  return { group, material, verts };
}

// ---------------------------------------------------------------- material
export function createTerrainMaterial(q: QualitySettings, paths: PathNetwork) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const uniforms = {
    tNoise: { value: getNoiseTexture() },
    tPath: { value: paths.texture },
    uPathMin: { value: new THREE.Vector2(PATH_BOUNDS.minX, PATH_BOUNDS.minZ) },
    uPathSize: { value: PATH_BOUNDS.size },
    uBump: { value: 0.45 + 0.45 * q.shaderDetail },
    uCanyon: { value: new THREE.Vector4(CANYON.baseX, CANYON.amp, CANYON.freq, 0) },
    uTime: U.uTime,
    uCorruption: U.uCorruption,
    uMossGlow: U.uMossGlow,
    uDaylight: U.uDaylight,
    uDust: U.uDust,
    uSunDir: U.uSunDir,
    tCaustic: { value: getCausticTexture() },
    uWaterY: { value: RIVER_SURFACE },
  };
  mat.userData.uniforms = uniforms; // debug / sandbox access
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * objectNormal);',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + TERRAIN_PARS)
      .replace('#include <map_fragment>', TERRAIN_ALBEDO)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = wBump(normal, -vViewPosition, tBumpH * uBump);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += tGlow;')
      .replace('#include <lights_fragment_begin>', causticLights());
  };
  mat.customProgramCacheKey = () => 'wtr-terrain';
  return mat;
}

const TERRAIN_PARS = /* glsl */ `
varying vec3 vWPos;
varying vec3 vWNrm;
uniform sampler2D tNoise;
uniform sampler2D tPath;
uniform vec2 uPathMin;
uniform float uPathSize;
uniform float uBump;
uniform vec4 uCanyon;
uniform float uTime, uCorruption, uMossGlow, uDaylight, uDust;
uniform vec3 uSunDir;
${CAUSTIC_GLSL}
uniform float uWaterY;
float wCaustic = 1.0; // multiplies direct light: caustic web on the river bed (set in the albedo stage)
${CORRUPT_GLSL}
float riverX(float z) { return uCanyon.x + uCanyon.y * sin(z * uCanyon.z) + 8.0 * sin(z / 53.0 + 1.3); }
vec3 wBump(vec3 n, vec3 pos, float h) {
  vec3 dpx = dFdx(pos), dpy = dFdy(pos);
  float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  return normalize(abs(det) * n - grad);
}
`;

const TERRAIN_ALBEDO = /* glsl */ `
vec3 wp = vWPos;
vec3 wn = normalize(vWNrm);
float slope = 1.0 - wn.y;
float rr = length(wp.xz);
vec4 nA = texture(tNoise, wp.xz * 0.0105);
vec4 nB = texture(tNoise, wp.xz * 0.071);
vec4 nC = texture(tNoise, wp.xz * 0.37);
vec2 puv = (wp.xz - uPathMin) / uPathSize;
float pin = step(0.0, puv.x) * step(0.0, puv.y) * step(puv.x, 1.0) * step(puv.y, 1.0);
vec4 pm = texture(tPath, clamp(puv, 0.0, 1.0)) * pin;

// ---- forest floor
vec3 soil = vec3(0.062, 0.042, 0.03);
vec3 litter = vec3(0.15, 0.072, 0.038);
vec3 mossD = vec3(0.05, 0.085, 0.026);
vec3 mossL = vec3(0.11, 0.16, 0.045);
float litterW = smoothstep(0.32, 0.66, nB.g + (nC.a - 0.5) * 0.35);
vec3 ground = mix(soil, litter, litterW);
float mossW = smoothstep(0.48, 0.66, nA.r + (nB.g - 0.5) * 0.3);
ground = mix(ground, mix(mossD, mossL, nC.a), mossW * 0.9);
float clearing = 1.0 - smoothstep(48.0, 78.0, rr);
vec3 grass = mix(vec3(0.085, 0.1, 0.035), vec3(0.16, 0.15, 0.06), nB.r);
ground = mix(ground, grass, clearing * smoothstep(0.35, 0.6, nA.g + nC.a * 0.2) * 0.85);
float pathW = smoothstep(0.12, 0.5, pm.r + (nC.a - 0.5) * 0.28);
vec3 pathCol = mix(vec3(0.17, 0.12, 0.08), vec3(0.27, 0.21, 0.15), nC.a) * (0.85 + 0.3 * nB.r);
ground = mix(ground, pathCol, pathW);
ground = mix(ground, pathCol * vec3(0.8, 0.78, 0.76), smoothstep(0.25, 0.7, pm.b) * (1.0 - pathW) * 0.85);

// ---- granite
float sy = wp.y + (nA.r - 0.5) * 7.0 + (texture(tNoise, wp.xz * 0.0037).r - 0.5) * 16.0;
float band1 = texture(tNoise, vec2(sy * 0.019, 0.37)).r;
float band2 = texture(tNoise, vec2(sy * 0.071, 0.71)).g;
float band3 = texture(tNoise, vec2(sy * 0.031, 0.13)).g; // fine strata (smooth channel: no aliasing)
vec3 granite = vec3(0.30, 0.285, 0.26);
vec3 warm = vec3(0.40, 0.285, 0.21);
vec3 cool = vec3(0.19, 0.205, 0.22);
vec3 rock = mix(cool, granite, smoothstep(0.3, 0.62, band1));
rock = mix(rock, warm, smoothstep(0.52, 0.74, band2) * 0.85);
rock *= 0.86 + 0.28 * band3;
vec3 bw = pow(abs(wn), vec3(4.0));
bw /= dot(bw, vec3(1.0));
vec4 tX = texture(tNoise, wp.zy * vec2(0.08, 0.05));
vec4 tZ = texture(tNoise, wp.xy * vec2(0.08, 0.05));
vec4 tY = texture(tNoise, wp.xz * 0.08);
vec4 tri = tX * bw.x + tY * bw.y + tZ * bw.z;
vec4 fX = texture(tNoise, wp.zy * 0.31);
vec4 fZ = texture(tNoise, wp.xy * 0.31);
float fine = (fX.a * bw.x + nC.a * bw.y + fZ.a * bw.z);
float sideW = max(bw.x + bw.z, 1e-3);
float streak = (texture(tNoise, wp.zy * vec2(0.13, 0.008)).g * bw.x + texture(tNoise, wp.xy * vec2(0.13, 0.008)).g * bw.z) / sideW;
rock *= mix(1.0, 0.5, smoothstep(0.55, 0.82, streak) * (1.0 - bw.y));
rock *= 0.78 + 0.44 * fine;
float crack = max(tri.b, (fX.b * bw.x + fZ.b * bw.z) * 0.8);
// only some cell edges become real fissures, otherwise the Worley net reads as paving
crack *= smoothstep(0.38, 0.62, tri.g + (nB.r - 0.5) * 0.3);
rock *= 1.0 - smoothstep(0.6, 0.9, crack) * 0.65;
float lich = smoothstep(0.68, 0.8, texture(tNoise, wp.xz * 0.19 + wp.y * 0.11).g + fine * 0.15);
rock = mix(rock, mix(vec3(0.3, 0.33, 0.13), vec3(0.42, 0.25, 0.08), nB.r), lich * 0.5);

// ---- weights
float inCanyon = smoothstep(-3.0, -12.0, wp.y);
float rockW = smoothstep(0.2, 0.42, slope + (nB.r - 0.5) * 0.16);
rockW = max(rockW, inCanyon * smoothstep(0.1, 0.24, slope));
rockW = max(rockW, smoothstep(30.0, 85.0, wp.y + nA.r * 25.0) * smoothstep(0.04, 0.2, slope));
float floorW = smoothstep(-80.0, -88.0, wp.y) * (1.0 - smoothstep(0.28, 0.5, slope));
vec3 col = mix(ground, rock, rockW);
float ledge = inCanyon * (1.0 - smoothstep(0.06, 0.2, slope)) * (1.0 - floorW);
col = mix(col, mix(mossD * 1.3, litter * 0.9, nB.r), ledge * 0.75);
vec3 sand = vec3(0.22, 0.19, 0.15);
vec3 gravel = mix(vec3(0.13, 0.125, 0.12), vec3(0.27, 0.255, 0.235), fine);
// river-bottom moss and wet silt keep the floor from reading as a bright plane
sand = mix(sand, mossD * 0.9, smoothstep(0.55, 0.75, nA.g) * 0.5);
vec3 floorC = mix(sand, gravel, smoothstep(0.38, 0.62, nB.g));
float dRiver = abs(wp.x - riverX(wp.z));
float wet = 1.0 - smoothstep(7.0, 15.0, dRiver);
floorC *= mix(1.0, 0.5, wet);
col = mix(col, floorC, floorW);
float snow = smoothstep(150.0, 178.0, wp.y + nA.r * 28.0) * smoothstep(0.3, 0.6, wn.y);
col = mix(col, vec3(0.78, 0.8, 0.85), snow);

// ---- bioluminescent blue moss (path edges, root mounds, mossy rocks near the village)
float edge = smoothstep(0.18, 0.5, pm.g) * (1.0 - smoothstep(0.08, 0.4, pm.r));
float patches = smoothstep(0.6, 0.8, nB.g + nC.a * 0.4);
float roots = (1.0 - smoothstep(15.0, 27.0, rr)) * smoothstep(0.6, 0.8, nB.r + nC.a * 0.3) * (1.0 - pathW);
float rockMoss = rockW * (1.0 - inCanyon) * smoothstep(0.7, 0.82, tri.g) * (1.0 - smoothstep(40.0, 85.0, rr));
// broken up by a fine cell pattern so the glow reads as moss cushions, never as flat sheets
float cushions = smoothstep(0.35, 0.75, nC.g);
// the glowing moss belongs to the village; out in the wild forest it is only occasional
float villageMoss = 1.0 - 0.85 * smoothstep(60.0, 110.0, rr);
float glowMask = clamp((edge * patches * 1.3 * villageMoss + roots * 0.8 + rockMoss * 0.35) * cushions, 0.0, 1.0);
float spore = smoothstep(0.8, 0.96, texture(tNoise, wp.xz * 0.83 + vec2(uTime * 0.013, 0.0)).a);
vec3 mossGlowCol = vec3(0.1, 0.68, 0.72);
float nightBoost = mix(1.0, 0.1, uDaylight);
float mossLive = uMossGlow * (1.0 - 0.92 * uCorruption);
col = mix(col, vec3(0.04, 0.085, 0.07), glowMask * 0.35);
vec3 tGlow = mossGlowCol * glowMask * (0.3 + 1.0 * spore) * mossLive * nightBoost * 0.7;

// ---- tungsten corruption: silver veins creeping out from the Mother Tree
float reach = uCorruption * 260.0 * (0.75 + 0.5 * nA.r);
float zone = (1.0 - smoothstep(reach * 0.65, reach + 1.0, rr)) * step(0.001, uCorruption);
// Veins: the 0.5 iso-line of a warped smooth noise field, drawn by *world-space distance* to the
// line (value offset / gradient), so they stay thin and even instead of swelling into white swirls.
vec2 vw = wp.xz * 0.011 + (nA.rg - 0.5) * 0.35;
float vn0 = texture(tNoise, vw).g;
float vnx = texture(tNoise, vw + vec2(0.0055, 0.0)).g;
float vnz = texture(tNoise, vw + vec2(0.0, 0.0055)).g;
float vd = abs(vn0 - 0.5) / max(length(vec2(vnx - vn0, vnz - vn0)) * 2.0, 1e-4); // metres to the line
float vWidth = mix(0.09, 0.035, smoothstep(0.0, max(reach, 1.0), rr));        // thinner far from the tree
float vein = 1.0 - smoothstep(vWidth, vWidth + fwidth(vd) + 0.015, vd);
// sparse: only in some patches, densest near the Mother Tree and fading out toward the reach edge
vein *= smoothstep(0.42, 0.62, texture(tNoise, wp.xz * 0.0045 + 0.2).r + 0.25 * (1.0 - smoothstep(0.0, 60.0, rr)));
vein *= 1.0 - smoothstep(reach * 0.3, reach, rr);
// the soil goes a little darker and colder (not paler), so its texture still reads under the veins
col = wCorrupt(col, uCorruption * 0.25 * zone) * (1.0 - 0.18 * uCorruption * zone);
float vAmt = vein * zone * uCorruption;
// a cold silver sheen over the soil (its texture still shows through), never hard white
col = mix(col, mix(col, vec3(0.6, 0.66, 0.72), 0.5), vAmt * 0.65);
tGlow += vec3(0.5, 0.64, 0.75) * vAmt * (0.025 + 0.06 * nightBoost) * (0.8 + 0.2 * sin(uTime * 2.2 - rr * 0.14));
// post-collapse dust settles on everything near the village
col = mix(col, vec3(0.3, 0.28, 0.25), uDust * 0.45 * (1.0 - smoothstep(80.0, 200.0, rr)));

// river bed: wetter/darker, plus animated caustics (sunlight focused by the moving surface).
// Applied to the direct light only (see lights chunk), so shadowed bed gets none.
float uw = uWaterY - wp.y;
if (uw > 0.0) {
  col *= 0.78;
  wCaustic = causticLight(wp.xz, uw, uTime);
}
diffuseColor.rgb = col;
float tRough = mix(mix(0.95, 0.82, rockW), 0.55, wet * floorW);
tRough = mix(tRough, 0.6, snow);
// Screen-space (derivative) bump works per 2x2 pixel quad, so any height detail that is small on
// screen turns into blocky speckle. Keep only broad structure (rock cracks/strata, litter mounds)
// and fade it out with distance.
float bumpDist = length(vViewPosition);
float bumpNear = 1.0 - smoothstep(4.0, 16.0, bumpDist);
float bumpFar = 1.0 - smoothstep(18.0, 70.0, bumpDist);
float tBumpH = (band2 * 0.3 + band3 * 0.25 + tri.r * 0.35) * bumpFar * rockW;
float _unusedNear = bumpNear; // soil relief comes from geometry + albedo only
`;
