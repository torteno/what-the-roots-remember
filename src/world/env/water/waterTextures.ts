// WATER TEXTURES (procedural, tileable, built once on first use)
//  - getWaterNormalTexture: a spectrum of directional waves -> RG = surface slope (x, z), B = height
//  - getCausticTexture:      two caustic webs (R, G) from warped Voronoi cell edges
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';

const TAU = Math.PI * 2;
const LUT_N = 4096;
let _lut: Float32Array | null = null;
/** sin lookup over one turn (phase in turns) */
function sinTurns(p: number) {
  if (!_lut) {
    _lut = new Float32Array(LUT_N);
    for (let i = 0; i < LUT_N; i++) _lut[i] = Math.sin((i / LUT_N) * TAU);
  }
  return _lut[((p * LUT_N) | 0) & (LUT_N - 1)];
}

function tex(data: Uint8Array, size: number) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

let _normal: THREE.DataTexture | null = null;
/**
 * Tileable capillary/gravity ripple normals: 40 waves with integer wave vectors (so the tile repeats
 * seamlessly), amplitude falling with wavenumber like a real wind-wave spectrum.
 * RG = slope dh/dx, dh/dz mapped from [-1, 1]; B = height [0, 1].
 */
export function getWaterNormalTexture(): THREE.DataTexture {
  if (_normal) return _normal;
  const S = 256;
  const rnd = mulberry32(2718);
  const waves: { kx: number; ky: number; a: number; ph: number }[] = [];
  while (waves.length < 40) {
    const kx = Math.round((rnd() * 2 - 1) * 22), ky = Math.round((rnd() * 2 - 1) * 22);
    const k = Math.hypot(kx, ky);
    if (k < 2.5 || k > 22) continue;
    waves.push({ kx, ky, a: Math.pow(k, -1.55), ph: rnd() });
  }
  const hx = new Float32Array(S * S), hz = new Float32Array(S * S), hh = new Float32Array(S * S);
  let maxS = 0, minH = Infinity, maxH = -Infinity;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      let h = 0, dx = 0, dz = 0;
      for (const w of waves) {
        const p = w.kx * u + w.ky * v + w.ph;
        h += w.a * sinTurns(p);
        const c = w.a * TAU * sinTurns(p + 0.25); // derivative (per tile unit)
        dx += c * w.kx;
        dz += c * w.ky;
      }
      const i = y * S + x;
      hx[i] = dx;
      hz[i] = dz;
      hh[i] = h;
      maxS = Math.max(maxS, Math.abs(dx), Math.abs(dz));
      minH = Math.min(minH, h);
      maxH = Math.max(maxH, h);
    }
  const d = new Uint8Array(S * S * 4);
  const ks = 0.85 / maxS;
  for (let i = 0; i < S * S; i++) {
    d[i * 4] = 255 * (0.5 + 0.5 * hx[i] * ks);
    d[i * 4 + 1] = 255 * (0.5 + 0.5 * hz[i] * ks);
    d[i * 4 + 2] = (255 * (hh[i] - minH)) / (maxH - minH);
    d[i * 4 + 3] = 255;
  }
  _normal = tex(d, S);
  return _normal;
}

/** periodic Voronoi edge distance (F2 - F1, in cell units) on a G x G jittered grid */
function voronoiEdge(u: number, v: number, G: number, pts: Float32Array) {
  const fx = u * G, fy = v * G;
  const cx = Math.floor(fx), cy = Math.floor(fy);
  let f1 = 9, f2 = 9;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const gx = cx + i, gy = cy + j;
      const wx = ((gx % G) + G) % G, wy = ((gy % G) + G) % G;
      const k = (wy * G + wx) * 2;
      const dx = gx + pts[k] - fx, dy = gy + pts[k + 1] - fy;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < f1) {
        f2 = f1;
        f1 = d;
      } else if (d < f2) f2 = d;
    }
  return f2 - f1;
}

let _caustic: THREE.DataTexture | null = null;
/**
 * Caustic webs: thin bright filaments along (domain-warped) Voronoi cell edges, two different webs in
 * R and G. Sampled twice with different drift and combined with min() they shimmer like real caustics.
 */
export function getCausticTexture(): THREE.DataTexture {
  if (_caustic) return _caustic;
  const S = 256;
  const d = new Uint8Array(S * S * 4);
  const chans = [
    { G: 6, seed: 5 },
    { G: 7, seed: 9 },
  ];
  for (let c = 0; c < 2; c++) {
    const { G, seed } = chans[c];
    const rnd = mulberry32(seed);
    const pts = new Float32Array(G * G * 2);
    for (let i = 0; i < pts.length; i++) pts[i] = 0.15 + 0.7 * rnd();
    const ph = rnd();
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        let u = x / S, v = y / S;
        // periodic warp bends the cell edges into the curved filaments caustics have
        u += 0.035 * sinTurns(2 * v + ph) + 0.015 * sinTurns(5 * v + 3 * u + ph * 2);
        v += 0.035 * sinTurns(3 * u + 0.3 + ph) + 0.015 * sinTurns(4 * u - 2 * v);
        const e = voronoiEdge(((u % 1) + 1) % 1, ((v % 1) + 1) % 1, G, pts);
        const line = Math.pow(Math.max(0, 1 - e / 0.26), 2.6);
        d[(y * S + x) * 4 + c] = 255 * Math.min(1, line * 1.15 + 0.04);
      }
  }
  for (let i = 0; i < S * S; i++) d[i * 4 + 3] = 255;
  _caustic = tex(d, S);
  return _caustic;
}

/** GLSL: direct-light multiplier for a surface `uw` metres under water (drifting caustic web + absorption) */
export const CAUSTIC_GLSL = /* glsl */ `
uniform sampler2D tCaustic;
float causticLight(vec2 p, float uw, float t) {
  vec2 cuv = p * 0.19;
  float c1 = texture(tCaustic, cuv + vec2(t * 0.031, t * 0.017)).r;
  float c2 = texture(tCaustic, cuv * 0.79 + vec2(-t * 0.022, t * 0.027)).g;
  float att = smoothstep(0.02, 0.3, uw) * exp(-uw * 0.55);
  return mix(1.0, 0.62 + 2.6 * min(c1, c2), att) * exp(-uw * 0.3);
}`;

/** the standard light loop with every direct light scaled by a `float wCaustic` the shader has set */
export function causticLights() {
  return THREE.ShaderChunk.lights_fragment_begin.replaceAll('RE_Direct(', 'directLight.color *= wCaustic;\n\t\tRE_Direct(');
}
