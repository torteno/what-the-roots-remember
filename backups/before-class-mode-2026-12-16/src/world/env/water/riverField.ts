// RIVER FIELD: a CPU model of how the canyon river flows, baked once at build time into two textures
// in river space (t = metres across from the canyon centreline, z = metres along the world z axis).
//
//  - discharge is constant along the river, so the water speeds up where the channel is shallow or
//    narrow (Manning: speed ~ depth^(2/3) across a section), and slows in the deep pools;
//  - every rock deflects the flow (2-D potential flow around a cylinder), leaves a slow lee with
//    recirculating eddies (a vortex pair) and sheds standing waves downstream;
//  - whitewater potential where the water hits rocks, races past banks and through the rapids;
//  - shoreline distance + depth (from terrainHeight, no depth-texture pass) for shore foam/colour.
//
// texA (RGBA8): R = depth / 2.5 m, G = shore distance / 8 m, B = whitewater, A = emergent rock mask
// texB (RGBA16F): RG = flow velocity (world x, z; m/s), B = standing-wave amplitude, A = wave phase (cycles)
import * as THREE from 'three';
import { smoothstep } from '../../../core/math';
import { canyonCenterX, CANYON } from '../../layout';
import { PLUNGE_POOL, RIVER_SURFACE, terrainHeight } from '../terrain';
import { riverRocks } from './rocks';

/** river-space grid: t across [T0, T1] (asymmetric: the plunge pool lies on the east bank), z along */
export const RF = { T0: -16, T1: 24, NT: 80, Z0: -470, Z1: 470, NZ: 2048 } as const;
const DT = (RF.T1 - RF.T0) / RF.NT;
const DZ = (RF.Z1 - RF.Z0) / RF.NZ;
/** the river runs toward -z: past the waterfall, the ford and the cave */
export const FLOW_SIGN = -1;
/** discharge (m^3/s): sets the typical speed, ~0.8 m/s in pools to ~2.5 m/s in the rapids */
const DISCHARGE = 15;
const MAX_DEPTH = 2.5;
const MAX_SHORE = 8;
/** where the waterfall sheet lands in the plunge pool */
export const PLUNGE_POINT = new THREE.Vector2(PLUNGE_POOL.x + 1.0, PLUNGE_POOL.z);

/** canyon centreline slope dx/dz */
function centreSlope(z: number) {
  return CANYON.amp * CANYON.freq * Math.cos(z * CANYON.freq) + (8 / 53) * Math.cos(z / 53 + 1.3);
}

export class RiverField {
  readonly depth: Float32Array;
  readonly flowX: Float32Array;
  readonly flowZ: Float32Array;
  readonly waveAmp: Float32Array;
  readonly wavePhase: Float32Array;
  readonly foam: Float32Array;
  readonly shore: Float32Array;
  readonly rock: Float32Array;
  readonly texA: THREE.DataTexture;
  readonly texB: THREE.DataTexture;

  constructor() {
    const n = RF.NT * RF.NZ;
    this.depth = new Float32Array(n);
    this.flowX = new Float32Array(n);
    this.flowZ = new Float32Array(n);
    this.waveAmp = new Float32Array(n);
    this.wavePhase = new Float32Array(n);
    this.foam = new Float32Array(n);
    this.shore = new Float32Array(n);
    this.rock = new Float32Array(n);
    this.bakeBaseFlow();
    this.bakeRocks();
    this.bakeShore();
    this.bakePlunge();
    this.texA = this.packA();
    this.texB = this.packB();
  }

  // ------------------------------------------------------------------ sampling (CPU)
  /** bilinear sample of a field at world (x, z); 0 outside the grid */
  sample(arr: Float32Array, x: number, z: number) {
    const fi = (x - canyonCenterX(z) - RF.T0) / DT - 0.5;
    const fj = (z - RF.Z0) / DZ - 0.5;
    if (fi < 0 || fj < 0 || fi >= RF.NT - 1 || fj >= RF.NZ - 1) return 0;
    const i = fi | 0, j = fj | 0, u = fi - i, v = fj - j;
    const k = j * RF.NT + i;
    const a = arr[k] + (arr[k + 1] - arr[k]) * u;
    const b = arr[k + RF.NT] + (arr[k + RF.NT + 1] - arr[k + RF.NT]) * u;
    return a + (b - a) * v;
  }

  /** standing-wave height (m) at world (x, z), time-independent (as on the GPU) */
  standingWave(x: number, z: number) {
    const a = this.sample(this.waveAmp, x, z);
    return a > 0.001 ? a * 0.055 * Math.cos(this.sample(this.wavePhase, x, z) * Math.PI * 2) : 0;
  }

  // ------------------------------------------------------------------ bake
  private bakeBaseFlow() {
    const { NT, NZ } = RF;
    // depth + Manning section integral S = sum d^(5/3) dt per row
    const S = new Float32Array(NZ);
    for (let j = 0; j < NZ; j++) {
      const z = RF.Z0 + (j + 0.5) * DZ;
      const cx = canyonCenterX(z);
      let s = 0;
      for (let i = 0; i < NT; i++) {
        const t = RF.T0 + (i + 0.5) * DT;
        const d = RIVER_SURFACE - terrainHeight(cx + t, z);
        this.depth[j * NT + i] = Math.max(0, d);
        if (d > 0) s += Math.pow(d, 5 / 3) * DT;
      }
      S[j] = s;
    }
    // smooth the section along the river so speed changes over metres, not cells
    const Ss = new Float32Array(NZ);
    const W = 10;
    for (let j = 0; j < NZ; j++) {
      let a = 0, c = 0;
      for (let k = Math.max(0, j - W); k <= Math.min(NZ - 1, j + W); k++) {
        a += S[k];
        c++;
      }
      Ss[j] = a / c;
    }
    for (let j = 0; j < NZ; j++) {
      const z = RF.Z0 + (j + 0.5) * DZ;
      const sl = centreSlope(z);
      const inv = FLOW_SIGN / Math.hypot(sl, 1);
      const ex = sl * inv, ez = inv;
      for (let i = 0; i < NT; i++) {
        const k = j * NT + i;
        const d = this.depth[k];
        if (d <= 0 || Ss[j] < 0.05) continue;
        const u = Math.min(3, (DISCHARGE * Math.pow(d, 2 / 3)) / Ss[j]);
        this.flowX[k] = ex * u;
        this.flowZ[k] = ez * u;
        // rapids: fast water churns white
        this.foam[k] = Math.max(this.foam[k], smoothstep(1.45, 2.4, u) * 0.6);
      }
    }
  }

  /** rocks: potential flow deflection, lee eddies, standing waves, impact foam, emergent mask */
  private bakeRocks() {
    const { NT, NZ } = RF;
    for (const rk of riverRocks()) {
      const R = rk.r;
      // local undisturbed flow at the rock
      const u0x = this.sample(this.flowX, rk.x, rk.z), u0z = this.sample(this.flowZ, rk.x, rk.z);
      const U0 = Math.hypot(u0x, u0z);
      if (U0 < 0.05) continue;
      const ex = u0x / U0, ez = u0z / U0;
      const emergent = rk.top > RIVER_SURFACE - 0.05;
      // a submerged rock blocks less of the flow the deeper it lies
      const b = emergent ? 1 : Math.max(0.25, Math.min(1, 1 - (RIVER_SURFACE - rk.top) / 0.45));
      const lambda = Math.max(0.8, Math.min(2.2, (2 * Math.PI * U0 * U0) / 9.81)); // gravity-wave length for this speed
      const L = R * 5 + 3;
      const j0 = Math.max(0, Math.floor((rk.z - L - RF.Z0) / DZ)), j1 = Math.min(NZ - 1, Math.ceil((rk.z + L - RF.Z0) / DZ));
      for (let j = j0; j <= j1; j++) {
        const z = RF.Z0 + (j + 0.5) * DZ;
        const cx = canyonCenterX(z);
        const i0 = Math.max(0, Math.floor((rk.x - L - cx - RF.T0) / DT)), i1 = Math.min(NT - 1, Math.ceil((rk.x + L - cx - RF.T0) / DT));
        for (let i = i0; i <= i1; i++) {
          const k = j * NT + i;
          if (this.depth[k] <= 0) continue;
          const dx = cx + RF.T0 + (i + 0.5) * DT - rk.x, dz = z - rk.z;
          const a = (dx * ex + dz * ez) / R; // along the flow, in rock radii
          const n = (-dx * ez + dz * ex) / R; // across
          const r2 = a * a + n * n;
          const rho = Math.sqrt(r2);
          if (rho < 1) {
            if (emergent) {
              this.flowX[k] = this.flowZ[k] = 0;
            }
            this.rock[k] = Math.max(this.rock[k], emergent ? smoothstep(1.08, 0.85, rho) : 0);
            this.foam[k] = Math.max(this.foam[k], emergent ? 0.35 : 0.2 * b * smoothstep(0.3, 1.2, U0));
            continue;
          }
          if (emergent) this.rock[k] = Math.max(this.rock[k], smoothstep(1.08, 0.85, rho));
          // potential flow around a cylinder: (u - iv) = U0 (1 - 1/zeta^2)
          const r4 = r2 * r2;
          let va = U0 * (1 - (a * a - n * n) / r4) - U0;
          let vn = U0 * ((-2 * a * n) / r4);
          const fade = 1 - smoothstep(2.5, 5, rho);
          va *= fade;
          vn *= fade;
          // the lee: slow, even reversed water right behind the rock ...
          const wake = a > 0 ? Math.exp(-((n / 1.15) * (n / 1.15))) * Math.exp(-Math.max(a - 1, 0) / 3.2) * smoothstep(0.5, 1.1, a) : 0;
          va -= U0 * 1.2 * wake;
          // ... turned into a pair of counter-rotating eddies (Lamb-Oseen vortices)
          for (const sgn of [1, -1]) {
            const ra = a - 1.9, rn = n - 0.95 * sgn;
            const q2 = ra * ra + rn * rn;
            const rc2 = 0.65 * 0.65;
            const q = Math.sqrt(q2) + 1e-4;
            const vt = ((0.45 * U0 * (0.65 / q) * (1 - Math.exp(-q2 / rc2))) / 0.638) * Math.exp(-q2 / 4.8);
            // upper eddy (n > 0) turns clockwise so the water on the centreline runs back upstream
            va += sgn * vt * (rn / q);
            vn += -sgn * vt * (ra / q);
          }
          this.flowX[k] += b * (va * ex - vn * ez);
          this.flowZ[k] += b * (va * ez + vn * ex);
          // standing waves: chevrons in a narrow wedge downstream (crests swept back like a V wake),
          // wavelength from the gravity-wave dispersion at this speed
          const wedge = 0.45 * a + 1.1;
          if (a > 0.5 && Math.abs(n) < wedge) {
            const amp = b * Math.min(1, Math.max(0, (U0 - 0.3) / 1.2)) * Math.exp((-(a - 1) * R) / (1.6 + 1.2 * R)) * smoothstep(0.7, 1.5, a) * (1 - smoothstep(0.45, 1, Math.abs(n) / wedge));
            if (amp > this.waveAmp[k]) {
              this.waveAmp[k] = amp;
              this.wavePhase[k] = ((a - 0.6 * Math.sqrt(n * n + 0.25)) * R) / lambda;
            }
          }
          // whitewater: a collar where the water piles into the rock, and a foamy wake line
          const hit = smoothstep(0.35, 1.3, U0) * b;
          // (the collar is thickest on the upstream face; the wake foam trails off in a thin streak)
          const collar = Math.exp(-(((rho - 1) / 0.4) ** 2)) * (a < 0 ? 1 : Math.max(0.2, 1 - a * 0.8));
          const trail = a > 0.8 ? Math.exp(-((n / 0.75) ** 2)) * Math.exp(-(a - 0.8) / 5) * 0.5 : 0;
          const f = hit * (collar + trail) * (emergent ? 1 : 0.3);
          if (f > this.foam[k]) this.foam[k] = f;
        }
      }
    }
  }

  /** shoreline distance (metres to the nearest dry cell): two-pass chamfer; plus bank foam */
  private bakeShore() {
    const { NT, NZ } = RF;
    const d = this.shore;
    for (let k = 0; k < d.length; k++) d[k] = this.depth[k] > 0 ? 1e4 : 0;
    const dd = Math.hypot(DT, DZ);
    for (let j = 0; j < NZ; j++)
      for (let i = 0; i < NT; i++) {
        const k = j * NT + i;
        if (d[k] === 0) continue;
        let v = d[k];
        if (i > 0) v = Math.min(v, d[k - 1] + DT);
        if (j > 0) {
          v = Math.min(v, d[k - NT] + DZ);
          if (i > 0) v = Math.min(v, d[k - NT - 1] + dd);
          if (i < NT - 1) v = Math.min(v, d[k - NT + 1] + dd);
        }
        d[k] = v;
      }
    for (let j = NZ - 1; j >= 0; j--)
      for (let i = NT - 1; i >= 0; i--) {
        const k = j * NT + i;
        if (d[k] === 0) continue;
        let v = d[k];
        if (i < NT - 1) v = Math.min(v, d[k + 1] + DT);
        if (j < NZ - 1) {
          v = Math.min(v, d[k + NT] + DZ);
          if (i < NT - 1) v = Math.min(v, d[k + NT + 1] + dd);
          if (i > 0) v = Math.min(v, d[k + NT - 1] + dd);
        }
        d[k] = v;
      }
    for (let k = 0; k < d.length; k++) {
      d[k] = Math.min(d[k], MAX_SHORE);
      if (this.depth[k] <= 0) continue;
      const u = Math.hypot(this.flowX[k], this.flowZ[k]);
      const bank = Math.max(0, 1 - d[k] / 1.3) * smoothstep(0.5, 1.6, u) * 0.55;
      if (bank > this.foam[k]) this.foam[k] = bank;
    }
  }

  /** the plunge pool: water boils out radially from where the fall lands and drains to the river */
  private bakePlunge() {
    const { NT } = RF;
    const P = PLUNGE_POOL;
    const j0 = Math.floor((P.z - P.r - 6 - RF.Z0) / DZ), j1 = Math.ceil((P.z + P.r + 6 - RF.Z0) / DZ);
    for (let j = j0; j <= j1; j++) {
      const z = RF.Z0 + (j + 0.5) * DZ;
      const cx = canyonCenterX(z);
      for (let i = 0; i < NT; i++) {
        const k = j * NT + i;
        if (this.depth[k] <= 0) continue;
        const x = cx + RF.T0 + (i + 0.5) * DT;
        const dx = x - PLUNGE_POINT.x, dz = z - PLUNGE_POINT.y;
        const r = Math.hypot(dx, dz) + 1e-3;
        const w = 1 - smoothstep(P.r * 0.6, P.r + 3, r);
        if (w <= 0) continue;
        // radial boil-out, biased west down the outlet toward the river
        const sp = 1.3 * Math.exp(-r / 4);
        const vx = (dx / r) * sp - 0.45, vz = (dz / r) * sp;
        this.flowX[k] += (vx - this.flowX[k]) * w;
        this.flowZ[k] += (vz - this.flowZ[k]) * w;
        this.foam[k] = Math.max(this.foam[k], Math.exp(-(r * r) / 7) * 0.4 + Math.exp(-(r * r) / 30) * 0.4);
      }
    }
  }

  // ------------------------------------------------------------------ pack
  private packA() {
    const n = RF.NT * RF.NZ;
    const d = new Uint8Array(n * 4);
    for (let k = 0; k < n; k++) {
      d[k * 4] = Math.round(255 * Math.min(1, this.depth[k] / MAX_DEPTH));
      d[k * 4 + 1] = Math.round((255 * this.shore[k]) / MAX_SHORE);
      d[k * 4 + 2] = Math.round(255 * Math.min(1, this.foam[k]));
      d[k * 4 + 3] = Math.round(255 * this.rock[k]);
    }
    const t = new THREE.DataTexture(d, RF.NT, RF.NZ, THREE.RGBAFormat);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    return t;
  }

  private packB() {
    const n = RF.NT * RF.NZ;
    const d = new Uint16Array(n * 4);
    const h = THREE.DataUtils.toHalfFloat;
    for (let k = 0; k < n; k++) {
      d[k * 4] = h(this.flowX[k]);
      d[k * 4 + 1] = h(this.flowZ[k]);
      d[k * 4 + 2] = h(this.waveAmp[k]);
      d[k * 4 + 3] = h(this.wavePhase[k]);
    }
    const t = new THREE.DataTexture(d, RF.NT, RF.NZ, THREE.RGBAFormat, THREE.HalfFloatType);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  }
}

/** GLSL: world xz -> river-field uv (must match RF and canyonCenterX) */
export const RIVER_UV_GLSL = /* glsl */ `
vec2 riverUV(vec2 wp) {
  float cx = ${CANYON.baseX.toFixed(3)} + ${CANYON.amp.toFixed(3)} * sin(wp.y * ${CANYON.freq.toFixed(8)}) + 8.0 * sin(wp.y / 53.0 + 1.3);
  return vec2((wp.x - cx - (${RF.T0.toFixed(1)})) / ${(RF.T1 - RF.T0).toFixed(1)}, (wp.y - (${RF.Z0.toFixed(1)})) / ${(RF.Z1 - RF.Z0).toFixed(1)});
}`;
