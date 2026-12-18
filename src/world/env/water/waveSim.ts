// INTERACTIVE WATER SURFACE: a GPU heightfield wave simulation in ping-pong render targets.
//
// A square window (48 m) follows the camera along the river and scrolls in whole texels, so the waves
// stay put in the world. Each fixed step (60 Hz, 30 Hz on 'low', at most 2 per frame, the backlog is
// dropped after a hitch):
//   1. semi-Lagrangian advection of the state by the river flow (+ the window scroll),
//   2. damped wave equation  h' = h + v(1 - damping) + k * laplacian(h),
//   3. sources: wading feet, the plunge pool, anything dropped in (disturb()), and churn in whitewater,
//   4. boundaries: dry ground and emergent rocks clamp the surface (waves reflect), the window edge absorbs.
// Then a surface pass turns the state into slopes + foam + height in a small linear-filtered RGBA8
// texture, so the river shader needs one fetch per pixel (the iPad budget).
//
// State texel: (h, v = h - h_prev, foam). Half-float targets when the GPU can render to them;
// otherwise RGBA8 with h packed in 16 bits (RG), v in B and foam in A, sampled with a manual bilinear.
import * as THREE from 'three';
import type { QualitySettings } from '../../../core/quality';
import { getNoiseTexture } from '../textures';
import { RIVER_UV_GLSL, type RiverField } from './riverField';

export interface Disturbance {
  x: number;
  z: number;
  /** gaussian radius (m) */
  r: number;
  /** height the splash peaks at (m); negative = trough */
  s: number;
}

export const SIM_SIZE = 48;
const MAX_DIST = 16;
/** ripple phase speed (m/s): capillary-gravity ripples a few decimetres long */
const WAVE_SPEED = 1.6;
/** amplitude decay rate (1/s) */
const DAMPING = 0.7;
/**
 * Pull back to the rest level (rad/s): the wave equation alone lets the whole surface drift up or down
 * under the slightest bias in the sources. Only slows waves longer than ~10 m.
 */
const RESTORE = 1.6;

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const STATE_IO = /* glsl */ `
uniform sampler2D tState;
uniform float uN;
#ifdef PACKED
vec3 decodeState(vec4 c) { return vec3(c.r + c.g / 255.0 - 0.5, (c.b - 0.5) / 20.0, c.a); }
vec4 encodeState(vec3 s) {
  float h = clamp(s.x + 0.5, 0.0, 0.9999);
  return vec4(floor(h * 255.0) / 255.0, fract(h * 255.0), clamp(s.y * 20.0 + 0.5, 0.0, 1.0), clamp(s.z, 0.0, 1.0));
}
// packed texels can't be filtered by the hardware: bilinear by hand
vec3 readState(vec2 uv) {
  vec2 p = uv * uN - 0.5;
  vec2 f = fract(p);
  vec2 b = (floor(p) + 0.5) / uN;
  float o = 1.0 / uN;
  vec3 a = mix(decodeState(texture(tState, b)), decodeState(texture(tState, b + vec2(o, 0.0))), f.x);
  vec3 c = mix(decodeState(texture(tState, b + vec2(0.0, o))), decodeState(texture(tState, b + vec2(o))), f.x);
  return mix(a, c, f.y);
}
vec3 readTexel(vec2 uv) { return decodeState(texture(tState, uv)); }
#else
vec4 encodeState(vec3 s) { return vec4(s, 1.0); }
vec3 readState(vec2 uv) { return texture(tState, uv).rgb; }
vec3 readTexel(vec2 uv) { return texture(tState, uv).rgb; }
#endif
`;

const STEP_FRAG = /* glsl */ `
uniform sampler2D tRiverA, tRiverB, tNoise;
uniform vec2 uOrigin, uShift;
uniform float uSize, uDt, uK, uDamp, uRestore, uTime, uReset;
uniform vec4 uDist[${MAX_DIST}];
uniform int uDistN;
varying vec2 vUv;
${STATE_IO}
${RIVER_UV_GLSL}
void main() {
  if (uReset > 0.5) { gl_FragColor = encodeState(vec3(0.0)); return; }
  vec2 wp = uOrigin + vUv * uSize;
  vec2 ruv = riverUV(wp);
  vec4 ra = texture(tRiverA, ruv);
  vec2 flow = texture(tRiverB, ruv).xy;
  // 1. advect (back-trace along the flow; the window scroll is folded in)
  vec2 src = vUv + uShift - flow * uDt / uSize;
  float o = 1.0 / uN;
  vec3 c = readState(src);
  vec3 lx = readState(src + vec2(o, 0.0)) + readState(src - vec2(o, 0.0)) - 2.0 * c;
  vec3 lz = readState(src + vec2(0.0, o)) + readState(src - vec2(0.0, o)) - 2.0 * c;
  float lap = lx.x + lz.x;
  // Bilinear back-tracing blurs by f(1-f)/2 * d2 per axis every step, which would wipe out short
  // ripples within a fraction of a second. Subtract exactly that term (second-order advection).
  vec2 f = fract(src * uN - 0.5);
  f = 0.5 * f * (1.0 - f);
  c.xy -= f.x * lx.xy + f.y * lz.xy;
  // 2. damped wave equation
  float v = c.y * (1.0 - uDamp) + uK * lap - uRestore * c.x;
  float foam = c.z * exp(-uDt * 1.0);
  // 3. sources
  float src_ = 0.0;
  for (int i = 0; i < ${MAX_DIST}; i++) {
    if (i >= uDistN) break;
    vec4 d = uDist[i];
    vec2 q = wp - d.xy;
    float g = exp(-dot(q, q) / (d.z * d.z));
    src_ += d.w * g;
    foam += abs(d.w) * g * 0.27 / uDt;
  }
  // churn: whitewater keeps throwing up a choppy, low-frequency surface
  float speed = length(flow);
  float churn = ra.b * speed;
  // (two half-metre noise fields sliding through each other, fast enough to excite metre-long waves)
  float jig = texture(tNoise, wp * 0.12 + vec2(uTime * 0.31, uTime * 0.17)).g - texture(tNoise, wp * 0.12 + vec2(0.37 - uTime * 0.23, 0.61 - uTime * 0.29)).g;
  src_ += jig * min(churn, 0.25) * 10.0 * uDt * uDt;
  v += src_;
  float h = c.x + v;
  // steep, breaking ripples and the churn itself leave foam behind
  float curv = abs(lap) * (uN * uN) / (uSize * uSize);
  foam += (clamp(curv - 2.4, 0.0, 4.0) * 0.26 + churn * 0.12) * uDt;
  // 4. boundaries: dry land and emergent rocks hold the surface flat; the window rim absorbs
  float wet = smoothstep(0.0, 0.02, ra.r) * (1.0 - ra.a);
  vec2 e = min(vUv, 1.0 - vUv);
  float rim = mix(0.86, 1.0, smoothstep(0.0, 0.1, min(e.x, e.y)));
  h = clamp(h * wet * rim, -0.3, 0.3);
  v = clamp((h - c.x * wet * rim), -0.024, 0.024);
  gl_FragColor = encodeState(vec3(h, v, clamp(foam, 0.0, 1.0) * wet));
}`;

const SURF_FRAG = /* glsl */ `
varying vec2 vUv;
${STATE_IO}
// RGBA8: RG = slope (dh/dx, dh/dz) * 2 + 0.5, B = foam, A = height * 4 + 0.5
void main() {
  float o = 1.0 / uN;
  vec3 c = readTexel(vUv);
  float hx = readTexel(vUv + vec2(o, 0.0)).x - readTexel(vUv - vec2(o, 0.0)).x;
  float hz = readTexel(vUv + vec2(0.0, o)).x - readTexel(vUv - vec2(0.0, o)).x;
  vec2 slope = vec2(hx, hz) * uN / (2.0 * ${SIM_SIZE.toFixed(1)});
  gl_FragColor = vec4(clamp(slope * 2.0 + 0.5, 0.0, 1.0), c.z, clamp(c.x * 4.0 + 0.5, 0.0, 1.0));
}`;

/** can this renderer render to half-float targets (WebGL2 needs EXT_color_buffer_(half_)float)? */
function halfFloatRenderable(r: THREE.WebGLRenderer) {
  try {
    return r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float');
  } catch {
    return false;
  }
}

export class WaveSim {
  readonly N: number;
  readonly packed: boolean;
  /** world xz of the window's (0, 0) corner, as of the last step */
  readonly origin = new THREE.Vector2();
  /** 0..1: how much the river shader should use the sim (fades in/out as it (de)activates) */
  strength = 0;
  private texel: number;
  private hz: number;
  private rts: THREE.WebGLRenderTarget[];
  private surf: THREE.WebGLRenderTarget;
  private cur = 0;
  private acc = 0;
  private center = new THREE.Vector2(1e9, 1e9);
  private pendingShift = new THREE.Vector2();
  private needsReset = true;
  private stepMat: THREE.ShaderMaterial;
  private surfMat: THREE.ShaderMaterial;
  private quad: THREE.Mesh;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private dist: THREE.Vector4[] = [];
  private time = 0;
  /** steps run last frame (stats/debug) */
  lastSteps = 0;

  constructor(private renderer: THREE.WebGLRenderer, q: QualitySettings, field: RiverField) {
    this.N = q.level === 'low' ? 128 : q.level === 'medium' ? 256 : 512;
    this.hz = q.level === 'low' ? 30 : 60;
    this.texel = SIM_SIZE / this.N;
    this.packed = !halfFloatRenderable(renderer);
    const mk = (packedState: boolean, linear: boolean) =>
      new THREE.WebGLRenderTarget(this.N, this.N, {
        type: packedState ? THREE.UnsignedByteType : THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: linear ? THREE.LinearFilter : THREE.NearestFilter,
        magFilter: linear ? THREE.LinearFilter : THREE.NearestFilter,
        depthBuffer: false,
        stencilBuffer: false,
        generateMipmaps: false,
      });
    this.rts = [mk(this.packed, !this.packed), mk(this.packed, !this.packed)];
    this.surf = mk(true, true);
    for (let i = 0; i < MAX_DIST; i++) this.dist.push(new THREE.Vector4());
    const defines: Record<string, string> = this.packed ? { PACKED: '' } : {};
    const k = Math.min(0.45, ((WAVE_SPEED * (1 / this.hz)) / this.texel) ** 2);
    this.stepMat = new THREE.ShaderMaterial({
      defines,
      uniforms: {
        tState: { value: null },
        tRiverA: { value: field.texA },
        tRiverB: { value: field.texB },
        tNoise: { value: getNoiseTexture() },
        uN: { value: this.N },
        uOrigin: { value: new THREE.Vector2() },
        uShift: { value: new THREE.Vector2() },
        uSize: { value: SIM_SIZE },
        uDt: { value: 1 / this.hz },
        uK: { value: k },
        uRestore: { value: (RESTORE / this.hz) ** 2 },
        uDamp: { value: 1 - Math.exp(-DAMPING / this.hz) },
        uTime: { value: 0 },
        uReset: { value: 0 },
        uDist: { value: this.dist },
        uDistN: { value: 0 },
      },
      vertexShader: VERT,
      fragmentShader: STEP_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.surfMat = new THREE.ShaderMaterial({
      defines,
      uniforms: { tState: { value: null }, uN: { value: this.N } },
      vertexShader: VERT,
      fragmentShader: SURF_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(g, this.stepMat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** will update(dt) run at least one step? (sources only count on frames that step) */
  willStep(dt: number) {
    return this.needsReset || this.acc + dt >= 1 / this.hz;
  }

  /** linear-filtered surface texture for the river shader */
  get surfaceTexture() {
    return this.surf.texture;
  }

  /**
   * Advance the simulation. `focus` = world point the window should centre on (null = idle).
   * `sources` are applied once, on the first step of this frame.
   */
  update(dt: number, focus: THREE.Vector2 | null, sources: Disturbance[]) {
    this.lastSteps = 0;
    this.strength = Math.max(0, Math.min(1, this.strength + (focus ? dt : -dt) * 1.5));
    if (!focus) {
      this.needsReset = true;
      this.acc = 0;
      return;
    }
    // scroll the window in whole texels
    const T = this.texel;
    const sx = Math.round(focus.x / T) * T, sz = Math.round(focus.y / T) * T;
    const shx = Math.round((sx - this.center.x) / T), shz = Math.round((sz - this.center.y) / T);
    if (Math.abs(shx) > this.N / 3 || Math.abs(shz) > this.N / 3) this.needsReset = true;
    else {
      this.pendingShift.x += shx;
      this.pendingShift.y += shz;
    }
    this.center.set(sx, sz);
    this.origin.set(sx - SIM_SIZE / 2, sz - SIM_SIZE / 2);

    const h = 1 / this.hz;
    this.acc += dt;
    let steps = 0;
    let first = true;
    while ((this.acc >= h || this.needsReset) && steps < 2) {
      this.step(first ? sources : [], h);
      first = false;
      this.acc = Math.max(0, this.acc - h);
      steps++;
    }
    if (this.acc > h) this.acc = 0; // drop the backlog after a hitch instead of spiralling
    if (steps > 0) this.surface();
    this.lastSteps = steps;
  }

  private render(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget) {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    const ac = r.autoClear;
    r.autoClear = false;
    this.quad.material = mat;
    r.setRenderTarget(target);
    r.render(this.scene, this.cam);
    r.setRenderTarget(prev);
    r.autoClear = ac;
  }

  private step(sources: Disturbance[], h: number) {
    this.time += h;
    const u = this.stepMat.uniforms;
    u.uReset.value = this.needsReset ? 1 : 0;
    if (this.needsReset) this.pendingShift.set(0, 0);
    this.needsReset = false;
    u.tState.value = this.rts[this.cur].texture;
    u.uOrigin.value.copy(this.origin);
    u.uShift.value.set(this.pendingShift.x / this.N, this.pendingShift.y / this.N);
    this.pendingShift.set(0, 0);
    u.uTime.value = this.time;
    let n = 0;
    for (const s of sources) {
      if (n >= MAX_DIST) break;
      // only those that touch the window
      const lx = s.x - this.origin.x, lz = s.z - this.origin.y;
      if (lx < -2 * s.r || lz < -2 * s.r || lx > SIM_SIZE + 2 * s.r || lz > SIM_SIZE + 2 * s.r) continue;
      const r = Math.max(s.r, this.texel * 1.2);
      // a velocity kick v raises a bump of radius r to about v * r / (2 c dt) before it spreads
      this.dist[n++].set(s.x, s.z, r, (s.s * 2 * WAVE_SPEED * h) / r);
    }
    u.uDistN.value = n;
    const next = 1 - this.cur;
    this.render(this.stepMat, this.rts[next]);
    this.cur = next;
  }

  private surface() {
    this.surfMat.uniforms.tState.value = this.rts[this.cur].texture;
    this.render(this.surfMat, this.surf);
  }

  dispose() {
    for (const rt of this.rts) rt.dispose();
    this.surf.dispose();
    this.stepMat.dispose();
    this.surfMat.dispose();
    this.quad.geometry.dispose();
  }
}
