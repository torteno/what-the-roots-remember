// INSERT STAGE — a small, fully controlled scene for cinematic insert shots that the open world can't
// light or detail well at macro scale:
//   'macro' : extreme close-up of glowing blue moss + dew on furrowed sequoia bark (built at 10x scale)
//   'bed'   : the three blooms (world.createFlower) on a mossy root bed, village bokeh behind,
//             with a time-lapse light cycle for "They take months to grow."
// Rendered with the world camera via engine.scene swap (no resize, no DOF rebuild).
import * as THREE from 'three';
import type { World } from '../../world/types';
import { noise2 } from '../../core/math';

export type BloomKind = 'violet' | 'red' | 'blue';
const MOSS = new THREE.Color(0x7ff0dc);
const BLOOM_COL: Record<BloomKind, number> = { violet: 0xb79cff, red: 0xff7a6b, blue: 0x6fb6ff };

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ shared shaders
const skyVert = /* glsl */ `
varying vec3 vDir;
void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const skyFrag = /* glsl */ `
uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uBot; uniform vec3 uGlow; uniform float uGlowDir; uniform float uDay;
varying vec3 vDir;
void main(){
  float y = vDir.y;
  vec3 c = mix(uMid, uTop, smoothstep(0.0, 0.55, y));
  c = mix(uBot, c, smoothstep(-0.35, 0.02, y));
  float g = pow(max(0.0, 1.0 - abs(y - 0.02) * 3.0), 3.0) * (0.6 + 0.4 * dot(normalize(vDir.xz + 1e-4), vec2(cos(uGlowDir), sin(uGlowDir))));
  c += uGlow * g;
  c *= mix(1.0, 2.6, uDay);
  gl_FragColor = vec4(c, 1.0);
}`;

const bokehVert = /* glsl */ `
attribute float aSize; attribute vec3 aColor; attribute float aSeed;
uniform float uTime; uniform float uPix; uniform float uGain;
varying vec3 vColor; varying float vA;
void main(){
  vec3 p = position;
  p.y += sin(uTime * 0.25 + aSeed * 6.28) * 0.15 * aSize;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uPix / max(0.5, -mv.z), 1.0, 380.0);
  vColor = aColor * uGain;
  vA = 0.75 + 0.25 * sin(uTime * (0.6 + aSeed) + aSeed * 40.0);
}`;
const bokehFrag = /* glsl */ `
varying vec3 vColor; varying float vA;
void main(){
  vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float disc = smoothstep(1.0, 0.86, r);
  float rim = smoothstep(0.62, 0.95, r) * disc;
  float a = (disc * 0.55 + rim * 0.45) * vA;
  gl_FragColor = vec4(vColor * a, a);
}`;

const sporeVert = /* glsl */ `
attribute float aSeed; uniform float uTime; uniform float uPix; uniform vec3 uBox; uniform vec3 uOrigin;
varying float vA;
void main(){
  vec3 p = position;
  float t = uTime * (0.08 + 0.06 * fract(aSeed * 7.13));
  p.y = uOrigin.y + mod(p.y - uOrigin.y + t * uBox.y, uBox.y);
  p.x += sin(uTime * 0.4 + aSeed * 30.0) * 0.12;
  p.z += cos(uTime * 0.33 + aSeed * 17.0) * 0.12;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp((0.6 + fract(aSeed * 13.7)) * uPix * 0.018 / max(0.2, -mv.z), 1.0, 40.0);
  vA = 0.5 + 0.5 * sin(uTime * 1.7 + aSeed * 50.0);
}`;
const sporeFrag = /* glsl */ `
uniform vec3 uColor; varying float vA;
void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; float a = pow(1.0 - r, 2.0) * vA; gl_FragColor = vec4(uColor * a, a); }`;

const dewVert = /* glsl */ `
varying vec3 vN; varying vec3 vV;
void main(){
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const dewFrag = /* glsl */ `
uniform vec3 uTint; uniform vec3 uSky; uniform vec3 uL; uniform float uGlow;
varying vec3 vN; varying vec3 vV;
void main(){
  vec3 n = normalize(vN); vec3 v = normalize(vV);
  float ndv = max(dot(n, v), 0.0);
  float fres = pow(1.0 - ndv, 2.5);
  vec3 r = reflect(-v, n);
  float spec = pow(max(dot(r, normalize(uL)), 0.0), 160.0) * 14.0 + pow(max(dot(r, normalize(uL)), 0.0), 18.0) * 0.6;
  float caustic = smoothstep(0.1, 0.95, dot(n, -normalize(uL))) * 1.4;
  vec3 c = uTint * (0.12 + caustic * uGlow) + uSky * fres * 0.9 + vec3(1.0, 0.98, 0.95) * spec;
  gl_FragColor = vec4(c, clamp(0.35 + fres * 0.65 + spec, 0.0, 1.0));
}`;

function bokehPoints(n: number, seed: number, place: (r: () => number, i: number) => { p: THREE.Vector3; size: number; color: THREE.Color }) {
  const r = rng(seed);
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const sd = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const b = place(r, i);
    pos.set([b.p.x, b.p.y, b.p.z], i * 3);
    col.set([b.color.r, b.color.g, b.color.b], i * 3);
    size[i] = b.size;
    sd[i] = r();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
  const m = new THREE.ShaderMaterial({
    vertexShader: bokehVert,
    fragmentShader: bokehFrag,
    uniforms: { uTime: { value: 0 }, uPix: { value: 600 }, uGain: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  return pts;
}

function fiberTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#808080';
  g.fillRect(0, 0, 512, 128);
  const r = rng(77);
  for (let i = 0; i < 900; i++) {
    const y = r() * 128;
    const x = r() * 512;
    const len = 30 + r() * 200;
    const v = Math.floor(60 + r() * 140);
    g.strokeStyle = `rgba(${v},${v},${v},${0.25 + r() * 0.5})`;
    g.lineWidth = 0.6 + r() * 2.2;
    g.beginPath();
    g.moveTo(x, y);
    g.bezierCurveTo(x + len * 0.33, y + (r() - 0.5) * 6, x + len * 0.66, y + (r() - 0.5) * 6, x + len, y + (r() - 0.5) * 4);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export class InsertStage {
  readonly scene = new THREE.Scene();
  readonly macro = new THREE.Group();
  readonly bed = new THREE.Group();
  /** bloom height in metres (from the hero flowers' bounding boxes) */
  bloomSize = 0.35;
  private flowers: Partial<Record<BloomKind, THREE.Object3D>> = {};
  private flowerBase: Partial<Record<BloomKind, THREE.Vector3>> = {};
  private flowerScale: Partial<Record<BloomKind, number>> = {};
  private sky: THREE.Mesh;
  private skyU: Record<string, THREE.IUniform>;
  private bokehM: THREE.Points;
  private bokehB: THREE.Points;
  private spores: THREE.Points;
  private dew!: THREE.InstancedMesh;
  private mossLights: THREE.PointLight[] = [];
  private mossMats: { m: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial; base: number }[] = [];
  private hemi = new THREE.HemisphereLight(0x5a7fb5, 0x140d08, 0.7);
  private key = new THREE.DirectionalLight(0xa8c4ff, 1.4);
  private rim = new THREE.DirectionalLight(0x8fb3ff, 1.2);
  private lantern = new THREE.PointLight(0xffb866, 6, 9, 2);
  private bloomLights: Partial<Record<BloomKind, THREE.PointLight>> = {};
  private petals!: THREE.InstancedMesh;
  private petalSeeds: number[] = [];
  private disposables: { dispose(): void }[] = [];
  private envRT: THREE.WebGLRenderTarget | null = null;
  private mode: 'macro' | 'bed' = 'macro';
  private glow = 1;
  private timelapse = 0;

  constructor(private world: World, renderer: THREE.WebGLRenderer) {
    const s = this.scene;
    s.name = 'cine-insert-stage';
    // backdrop dome (follows the camera)
    this.skyU = {
      uTop: { value: new THREE.Color(0x06101e) },
      uMid: { value: new THREE.Color(0x15304c) },
      uBot: { value: new THREE.Color(0x05080a) },
      uGlow: { value: new THREE.Color(0x1d4a5a) },
      uGlowDir: { value: 0 },
      uDay: { value: 0 },
    };
    const skyMat = new THREE.ShaderMaterial({ vertexShader: skyVert, fragmentShader: skyFrag, uniforms: this.skyU, side: THREE.BackSide, depthWrite: false });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    s.add(this.sky);
    s.fog = new THREE.FogExp2(0x0d1a28, 0.018);
    s.add(this.hemi, this.key, this.key.target, this.rim, this.rim.target, this.lantern);
    this.disposables.push(skyMat, this.sky.geometry);

    // a soft environment so bark / dew / petals pick up blue-hour reflections
    try {
      const envScene = new THREE.Scene();
      const envSky = new THREE.Mesh(new THREE.SphereGeometry(10, 16, 8), skyMat);
      envScene.add(envSky);
      const pm = new THREE.PMREMGenerator(renderer);
      this.envRT = pm.fromScene(envScene, 0.04);
      s.environment = this.envRT.texture;
      (s as any).environmentIntensity = 0.6;
      pm.dispose();
      envSky.geometry.dispose();
    } catch {
      /* optional */
    }

    this.buildMacro();
    this.buildBed();
    s.add(this.macro, this.bed);

    this.bokehM = bokehPoints(70, 11, (r, i) => {
      const warm = r() < 0.22;
      const c = new THREE.Color(warm ? 0xffb35c : i % 5 === 0 ? 0x9cc8ff : 0x6ff2d8).multiplyScalar(0.25 + r() * 0.45);
      return { p: new THREE.Vector3(14 + r() * 50, 0.5 + r() * 14, (r() - 0.5) * 50), size: 2.5 + r() * 5, color: c };
    });
    this.macro.add(this.bokehM);
    this.bokehB = bokehPoints(80, 23, (r, i) => {
      const warm = r() < 0.45;
      const c = new THREE.Color(warm ? 0xffa94d : i % 4 === 0 ? 0xb79cff : 0x6ff2d8).multiplyScalar(0.5 + r() * 0.9);
      return { p: new THREE.Vector3((r() - 0.5) * 70, 0.5 + r() * 12, -14 - r() * 40), size: 2 + r() * 4.5, color: c };
    });
    this.bed.add(this.bokehB);

    // floating spores
    {
      const n = 220;
      const r = rng(5);
      const pos = new Float32Array(n * 3);
      const sd = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        pos.set([-3 + r() * 10, -0.2 + r() * 3, -2.5 + r() * 5], i * 3);
        sd[i] = r();
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
      const m = new THREE.ShaderMaterial({
        vertexShader: sporeVert,
        fragmentShader: sporeFrag,
        uniforms: { uTime: { value: 0 }, uPix: { value: 600 }, uColor: { value: new THREE.Color(0x9ffff0).multiplyScalar(1.6) }, uBox: { value: new THREE.Vector3(10, 3, 5) }, uOrigin: { value: new THREE.Vector3(-3, -0.2, -2.5) } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.spores = new THREE.Points(g, m);
      this.spores.frustumCulled = false;
      this.scene.add(this.spores);
      this.disposables.push(g, m);
    }
    for (const p of [this.bokehM, this.bokehB]) this.disposables.push(p.geometry, p.material as THREE.Material);
    this.setMode('macro');
  }

  // ---------------------------------------------------------------- macro set (10x scale)
  private buildMacro() {
    const R = 6;
    const spacing = 0.62;
    const r = rng(1234);
    const warpAt = (x: number) => 0.32 * noise2(x * 0.16, 3.1) + 0.12 * noise2(x * 0.55, 7.7);
    const disp = (s: number, x: number) => {
      const ph = ((s + warpAt(x)) / spacing) * Math.PI * 2;
      const ridge = Math.pow(0.5 + 0.5 * Math.cos(ph), 0.55);
      const fib = 0.05 * noise2(s * 11, x * 0.7) + 0.025 * noise2(s * 31, x * 1.9);
      return { d: 0.26 * ridge + fib + 0.09 * noise2(s * 0.7, x * 0.25), ridge };
    };
    const surf = (s: number, x: number, off: number, out = new THREE.Vector3()) => {
      const th = s / R;
      const { d } = disp(s, x);
      const rr = R + d + off;
      return out.set(x, rr * Math.cos(th) - R, rr * Math.sin(th));
    };
    const normalAt = (s: number) => new THREE.Vector3(0, Math.cos(s / R), Math.sin(s / R));
    // bark
    const nx = 260,
      ns = 150;
    const x0 = -7,
      x1 = 16,
      s0 = -5.2,
      s1 = 5.2;
    const pos = new Float32Array((nx + 1) * (ns + 1) * 3);
    const col = new Float32Array((nx + 1) * (ns + 1) * 3);
    const uv = new Float32Array((nx + 1) * (ns + 1) * 2);
    const cF = new THREE.Color(0x2a130a),
      cR = new THREE.Color(0x7c3f24),
      cW = new THREE.Color(0x8f6552),
      c = new THREE.Color(),
      v = new THREE.Vector3();
    let k = 0;
    for (let j = 0; j <= ns; j++) {
      const s = s0 + ((s1 - s0) * j) / ns;
      for (let i = 0; i <= nx; i++) {
        const x = x0 + ((x1 - x0) * i) / nx;
        surf(s, x, 0, v);
        pos.set([v.x, v.y, v.z], k * 3);
        const { ridge } = disp(s, x);
        c.copy(cF).lerp(cR, Math.min(1, ridge * 1.4));
        c.lerp(cW, Math.max(0, ridge - 0.75) * 1.6 * (0.5 + 0.5 * noise2(x * 0.3, s * 0.3)));
        c.multiplyScalar(0.85 + 0.3 * noise2(x * 0.9 + 9, s * 2.1));
        col.set([c.r, c.g, c.b], k * 3);
        uv.set([x / 3, s / 1.2], k * 2);
        k++;
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < ns; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i;
        idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const fib = fiberTexture();
    const barkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, bumpMap: fib, bumpScale: 1.4 });
    const bark = new THREE.Mesh(g, barkMat);
    this.macro.add(bark);
    this.disposables.push(g, barkMat, fib);

    // moss: cushions + glowing fronds clustered in furrows near the focus area
    const cushGeo = new THREE.IcosahedronGeometry(1, 3);
    {
      const p = cushGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const n = 1 + 0.22 * noise2(v.x * 3.1 + v.z, v.y * 3.1) + 0.12 * noise2(v.x * 9, v.z * 9);
        v.multiplyScalar(n);
        p.setXYZ(i, v.x, v.y, v.z);
      }
      cushGeo.computeVertexNormals();
    }
    const cushMat = new THREE.MeshStandardMaterial({ color: 0x123f38, emissive: 0x2bd8bf, emissiveIntensity: 0.22, roughness: 0.95 });
    this.mossMats.push({ m: cushMat, base: 0.22 });
    const stalkGeo = new THREE.CylinderGeometry(0.0045, 0.008, 1, 5, 1);
    stalkGeo.translate(0, 0.5, 0);
    const stalkMat = new THREE.MeshStandardMaterial({ color: 0x1b4d44, emissive: 0x1fae98, emissiveIntensity: 0.12, roughness: 0.8 });
    this.mossMats.push({ m: stalkMat, base: 0.12 });
    const capGeo = new THREE.SphereGeometry(1, 10, 8);
    capGeo.scale(1, 1.35, 1);
    const capMat = new THREE.MeshBasicMaterial({ color: MOSS.clone().multiplyScalar(0.9) });
    this.mossMats.push({ m: capMat, base: 0.9 });

    const patches: { s: number; x: number; n: number }[] = [];
    for (let i = 0; i < 26; i++) {
      const x = -2.5 + r() * 9;
      const kf = Math.round((r() - 0.5) * 6);
      patches.push({ x, s: spacing * (kf + 0.5) - warpAt(x), n: 6 + Math.floor(r() * 10) });
    }
    patches.push({ x: 1.6, s: spacing * 0.5 - warpAt(1.6), n: 22 }, { x: 2.8, s: -spacing * 0.5 - warpAt(2.8), n: 18 }, { x: 0.4, s: spacing * 1.5 - warpAt(0.4), n: 14 });
    const cushions: THREE.Matrix4[] = [];
    const fronds: { p: THREE.Vector3; n: THREE.Vector3; h: number }[] = [];
    const dews: THREE.Matrix4[] = [];
    const m4 = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      sc = new THREE.Vector3(),
      up = new THREE.Vector3(0, 1, 0);
    for (const P of patches) {
      for (let i = 0; i < P.n; i++) {
        const x = P.x + (r() - 0.5) * 0.9;
        const s = P.s + (r() - 0.5) * 0.24;
        const p = surf(s, x, 0.02);
        const n = normalAt(s);
        const rad = 0.07 + r() * 0.16;
        q.setFromUnitVectors(up, n).multiply(new THREE.Quaternion().setFromAxisAngle(up, r() * 6.28));
        sc.set(rad * (1 + r() * 0.6), rad * (0.45 + r() * 0.3), rad);
        cushions.push(new THREE.Matrix4().compose(p, q, sc));
        const nf = 2 + Math.floor(r() * 5);
        for (let f = 0; f < nf; f++) {
          const fp = surf(s + (r() - 0.5) * 0.2, x + (r() - 0.5) * 0.3, rad * 0.35);
          const fn = n.clone().add(new THREE.Vector3((r() - 0.5) * 0.7, 0, (r() - 0.5) * 0.7)).normalize();
          fronds.push({ p: fp, n: fn, h: 0.12 + r() * 0.24 });
        }
        if (r() < 0.35) {
          const dp = p.clone().addScaledVector(n, rad * 0.5);
          const dr = 0.025 + r() * 0.05;
          dews.push(new THREE.Matrix4().compose(dp, new THREE.Quaternion(), new THREE.Vector3(dr, dr * 0.86, dr)));
        }
      }
    }
    // dew on ridge tops near focus
    for (let i = 0; i < 40; i++) {
      const x = -1 + r() * 6;
      const kf = Math.round((r() - 0.5) * 4);
      const s = spacing * kf - warpAt(x) + (r() - 0.5) * 0.1;
      const p = surf(s, x, 0.0);
      const dr = 0.02 + r() * 0.06;
      p.y += dr * 0.6;
      dews.push(new THREE.Matrix4().compose(p, new THREE.Quaternion(), new THREE.Vector3(dr, dr * 0.8, dr)));
    }
    const cush = new THREE.InstancedMesh(cushGeo, cushMat, cushions.length);
    cushions.forEach((m, i) => cush.setMatrixAt(i, m));
    const stalks = new THREE.InstancedMesh(stalkGeo, stalkMat, fronds.length);
    const caps = new THREE.InstancedMesh(capGeo, capMat, fronds.length);
    fronds.forEach((f, i) => {
      q.setFromUnitVectors(up, f.n);
      m4.compose(f.p, q, new THREE.Vector3(1, f.h, 1));
      stalks.setMatrixAt(i, m4);
      const tip = f.p.clone().addScaledVector(f.n, f.h);
      const cr = 0.009 + (i % 7) * 0.0016;
      m4.compose(tip, q, new THREE.Vector3(cr, cr, cr));
      caps.setMatrixAt(i, m4);
      if (i % 9 === 0) dews.push(new THREE.Matrix4().compose(tip.clone().addScaledVector(f.n, cr * 1.6), new THREE.Quaternion(), new THREE.Vector3(cr * 1.5, cr * 1.4, cr * 1.5)));
    });
    const dewGeo = new THREE.SphereGeometry(1, 24, 16);
    const dewMat = new THREE.ShaderMaterial({
      vertexShader: dewVert,
      fragmentShader: dewFrag,
      uniforms: { uTint: { value: new THREE.Color(0x58e8d2) }, uSky: { value: new THREE.Color(0x5d86b8) }, uL: { value: new THREE.Vector3(0.4, 0.6, 0.7) }, uGlow: { value: 1 } },
      transparent: true,
    });
    this.dew = new THREE.InstancedMesh(dewGeo, dewMat, dews.length);
    dews.forEach((m, i) => this.dew.setMatrixAt(i, m));
    this.macro.add(cush, stalks, caps, this.dew);
    this.disposables.push(cushGeo, cushMat, stalkGeo, stalkMat, capGeo, capMat, dewGeo, dewMat);
    // local moss light spill
    for (const [x, s, i] of [
      [1.6, spacing * 0.5, 1.4],
      [2.9, -spacing * 0.5, 1.1],
      [0.3, spacing * 1.5, 0.9],
      [5.0, 0, 1.0],
    ] as const) {
      const L = new THREE.PointLight(0x5ff0d6, i, 2.8, 2);
      L.position.copy(surf(s - warpAt(x), x, 0.35));
      L.userData.base = i;
      // on the scene root, not in the macro group: hiding the group would change the stage's light count
      // at the macro → bed switch and recompile every stage material (a ~1 s stall). Off by intensity instead.
      this.scene.add(L);
      this.mossLights.push(L);
    }
  }

  // ---------------------------------------------------------------- bloom bed (unit: bloom height = 1)
  private buildBed() {
    const r = rng(99);
    const ground = new THREE.CircleGeometry(9, 96, 0, Math.PI * 2);
    ground.rotateX(-Math.PI / 2);
    const p = ground.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(p.count * 3);
    const soil = new THREE.Color(0x24160d),
      moss = new THREE.Color(0x0f3a32),
      c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        z = p.getZ(i);
      const d = Math.hypot(x, z);
      p.setY(i, 0.12 * noise2(x * 0.9, z * 0.9) + 0.05 * noise2(x * 3, z * 3) - 0.02 * d);
      const m = Math.max(0, noise2(x * 0.45 + 4, z * 0.45));
      c.copy(soil).lerp(moss, Math.min(1, m * 1.6)).multiplyScalar(0.8 + 0.3 * noise2(x * 2, z * 2));
      cols.set([c.r, c.g, c.b], i * 3);
    }
    ground.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    ground.computeVertexNormals();
    const gm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 });
    this.bed.add(new THREE.Mesh(ground, gm));
    this.disposables.push(ground, gm);
    // roots arching through the bed
    const barkMat = new THREE.MeshStandardMaterial({ color: 0x5a2e1c, roughness: 0.9 });
    this.disposables.push(barkMat);
    const roots: [number, number, number][][] = [
      [[-7, -0.3, -2.5], [-3.5, 0.25, -1.6], [-1.6, 0.18, -1.1], [0.6, 0.05, -1.5], [3, -0.2, -2.8]],
      [[7.5, -0.3, -1], [4.5, 0.3, -0.4], [2.6, 0.1, 0.9], [2, -0.25, 2.8]],
      [[-6, -0.3, 2.2], [-3.4, 0.15, 1.3], [-2.4, 0.02, 2.6]],
      [[-2, -0.3, -6], [-0.6, 0.35, -3.4], [1.2, 0.2, -2.6], [4, -0.2, -4]],
    ];
    roots.forEach((pts, i) => {
      const curve = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)));
      const tg = new THREE.TubeGeometry(curve, 48, 0.16 + i * 0.05, 10, false);
      this.bed.add(new THREE.Mesh(tg, barkMat));
      this.disposables.push(tg);
    });
    // moss cushions + glowing fronds scattered on the bed
    const cushGeo = new THREE.IcosahedronGeometry(1, 2);
    const cushMat = new THREE.MeshStandardMaterial({ color: 0x0f3a34, emissive: 0x2bd8bf, emissiveIntensity: 0.4, roughness: 0.95 });
    this.mossMats.push({ m: cushMat, base: 0.4 });
    const n = 70;
    const cush = new THREE.InstancedMesh(cushGeo, cushMat, n);
    const capGeo = new THREE.SphereGeometry(1, 8, 6);
    const capMat = new THREE.MeshBasicMaterial({ color: MOSS.clone().multiplyScalar(1.8) });
    this.mossMats.push({ m: capMat, base: 1.8 });
    const caps = new THREE.InstancedMesh(capGeo, capMat, n * 3);
    const m4 = new THREE.Matrix4();
    let ci = 0;
    for (let i = 0; i < n; i++) {
      let x = 0,
        z = 0;
      do {
        x = (r() - 0.5) * 12;
        z = (r() - 0.5) * 9;
      } while (Math.hypot(x + 1.25, z - 0.1) < 0.45 || Math.hypot(x, z + 0.55) < 0.45 || Math.hypot(x - 1.3, z - 0.15) < 0.45);
      const rad = 0.12 + r() * 0.3;
      m4.compose(new THREE.Vector3(x, 0.02, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6), new THREE.Vector3(rad * 1.3, rad * 0.5, rad));
      cush.setMatrixAt(i, m4);
      for (let k = 0; k < 3; k++) {
        const cr = 0.018 + r() * 0.02;
        m4.compose(new THREE.Vector3(x + (r() - 0.5) * rad, rad * 0.5 + 0.05 + r() * 0.1, z + (r() - 0.5) * rad), new THREE.Quaternion(), new THREE.Vector3(cr, cr, cr));
        caps.setMatrixAt(ci++, m4);
      }
    }
    this.bed.add(cush, caps);
    this.disposables.push(cushGeo, cushMat, capGeo, capMat);

    // blooms (hero content) — scaled so the bed is designed around a unit bloom height
    const kinds: BloomKind[] = ['violet', 'red', 'blue'];
    const spots: Record<BloomKind, THREE.Vector3> = { violet: new THREE.Vector3(-1.25, 0, 0.1), red: new THREE.Vector3(0, 0, -0.55), blue: new THREE.Vector3(1.3, 0, 0.15) };
    let maxH = 0;
    const objs: Partial<Record<BloomKind, THREE.Object3D>> = {};
    for (const k of kinds) {
      try {
        const o = this.world.createFlower(k);
        o.removeFromParent();
        objs[k] = o;
        const b = new THREE.Box3().setFromObject(o);
        maxH = Math.max(maxH, b.max.y - b.min.y, b.max.x - b.min.x);
      } catch (e) {
        console.warn('[cine] createFlower failed', e);
      }
    }
    this.bloomSize = Math.max(0.12, Math.min(2, maxH || 0.35));
    const S = this.bloomSize;
    this.bed.scale.setScalar(S);
    for (const k of kinds) {
      const o = objs[k];
      if (!o) continue;
      const holder = new THREE.Group();
      holder.position.copy(spots[k]);
      holder.scale.setScalar(1 / S);
      o.rotation.y += k === 'red' ? 0.6 : k === 'blue' ? -0.4 : 0.2;
      holder.add(o);
      // seat the bloom on the ground
      const b = new THREE.Box3().setFromObject(o);
      o.position.y -= b.min.y;
      this.bed.add(holder);
      this.flowers[k] = holder;
      this.flowerBase[k] = holder.position.clone();
      this.flowerScale[k] = 1 / S;
      const L = new THREE.PointLight(BLOOM_COL[k], 1.2, 3.5, 2);
      L.position.set(spots[k].x + 0.3, 1.4, spots[k].z + 0.9);
      this.bed.add(L);
      this.bloomLights[k] = L;
    }
    // drifting petals
    const petalShape = new THREE.Shape();
    petalShape.moveTo(0, 0);
    petalShape.bezierCurveTo(0.06, 0.05, 0.05, 0.14, 0, 0.18);
    petalShape.bezierCurveTo(-0.05, 0.14, -0.06, 0.05, 0, 0);
    const pg = new THREE.ShapeGeometry(petalShape, 6);
    const pm = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.12 });
    this.petals = new THREE.InstancedMesh(pg, pm, 36);
    const pc = [0xb79cff, 0xff7a6b, 0x6fb6ff].map((x) => new THREE.Color(x));
    for (let i = 0; i < 36; i++) {
      this.petals.setColorAt(i, pc[i % 3]);
      this.petalSeeds.push(r());
    }
    this.petals.frustumCulled = false;
    this.bed.add(this.petals);
    this.disposables.push(pg, pm);
  }

  /** world-space centre of a bloom (stage coordinates) */
  bloomCenter(k: BloomKind, out = new THREE.Vector3()) {
    const h = this.flowers[k];
    if (!h) return out.set(0, this.bloomSize * 0.5, 0);
    h.updateWorldMatrix(true, true);
    const b = new THREE.Box3().setFromObject(h);
    if (b.isEmpty()) return h.getWorldPosition(out).add(new THREE.Vector3(0, this.bloomSize * 0.5, 0));
    b.getCenter(out);
    out.y = out.y * 0.7 + b.max.y * 0.3;
    return out;
  }

  setMode(mode: 'macro' | 'bed') {
    this.mode = mode;
    this.macro.visible = mode === 'macro';
    this.bed.visible = mode === 'bed';
    this.spores.visible = mode === 'macro';
    const fog = this.scene.fog as THREE.FogExp2;
    if (mode === 'macro') {
      this.skyU.uTop.value.set(0x050d18);
      this.skyU.uMid.value.set(0x12283f);
      this.skyU.uGlow.value.set(0x1b4a58);
      fog.color.set(0x0b1824);
      fog.density = 0.022;
      this.hemi.color.set(0x5a7fb5);
      this.hemi.intensity = 0.55;
      this.key.color.set(0x9fbfff);
      this.key.intensity = 1.3;
      this.key.position.set(14, 6, -5);
      this.key.target.position.set(0, 0, 0);
      this.rim.intensity = 0;
      this.lantern.intensity = 0;
    } else {
      const S = this.bloomSize;
      this.skyU.uTop.value.set(0x07111f);
      this.skyU.uMid.value.set(0x1a3350);
      this.skyU.uGlow.value.set(0x3a3a4a);
      fog.color.set(0x0e1a28);
      fog.density = 0.05 / S;
      this.hemi.color.set(0x6d8fc4);
      this.hemi.intensity = 0.6;
      this.key.color.set(0xffc98f);
      this.key.intensity = 0.9;
      this.key.position.set(-4 * S, 3 * S, 4 * S);
      this.key.target.position.set(0, 0, 0);
      this.rim.color.set(0x9fc3ff);
      this.rim.intensity = 1.6;
      this.rim.position.set(1 * S, 2.5 * S, -5 * S);
      this.lantern.position.set(-2.4 * S, 1.6 * S, 1.8 * S);
      this.lantern.distance = 9 * S;
      this.lantern.intensity = 3 * S * S + 0.4;
    }
  }

  /** 0..1.5 moss brightness */
  setGlow(g: number) {
    this.glow = g;
  }
  /** 0..1 time-lapse progress for the bed (light sweeps through days and nights) */
  setTimelapse(k: number) {
    this.timelapse = k;
  }

  update(t: number, cam: THREE.PerspectiveCamera, viewportH: number) {
    this.sky.position.copy(cam.position);
    const pix = viewportH / (2 * Math.tan((cam.fov * Math.PI) / 360));
    for (const p of [this.bokehM, this.bokehB]) {
      const u = (p.material as THREE.ShaderMaterial).uniforms;
      u.uTime.value = t;
      u.uPix.value = pix * 0.05;
    }
    const su = (this.spores.material as THREE.ShaderMaterial).uniforms;
    su.uTime.value = t;
    su.uPix.value = pix;
    const breath = 0.85 + 0.15 * Math.sin(t * 1.1);
    for (const { m, base } of this.mossMats) {
      if ((m as THREE.MeshStandardMaterial).emissiveIntensity !== undefined && 'emissive' in m) (m as THREE.MeshStandardMaterial).emissiveIntensity = base * this.glow * breath;
      else (m as THREE.MeshBasicMaterial).color.copy(MOSS).multiplyScalar(base * this.glow * breath);
    }
    const mossOn = this.mode === 'macro' ? 1 : 0;
    for (const L of this.mossLights) L.intensity = (L.userData.base as number) * this.glow * breath * mossOn;
    (this.dew.material as THREE.ShaderMaterial).uniforms.uGlow.value = 0.6 + 0.5 * this.glow;

    if (this.mode === 'bed') {
      const S = this.bloomSize;
      // petals drift down through the frame (deterministic in t)
      const m4 = new THREE.Matrix4(),
        q = new THREE.Quaternion(),
        e = new THREE.Euler();
      for (let i = 0; i < this.petalSeeds.length; i++) {
        const s = this.petalSeeds[i];
        const H = 3.2;
        const y = H - ((t * (0.12 + s * 0.1) + s * H) % H);
        const x = (s * 9.7 % 1 - 0.5) * 6 + Math.sin(t * 0.5 + s * 20) * 0.4;
        const z = (s * 5.3 % 1 - 0.5) * 3 - 0.3 + Math.cos(t * 0.4 + s * 11) * 0.3;
        e.set(t * (0.8 + s) + s * 9, t * 0.6 + s * 4, t * 0.5);
        m4.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e), new THREE.Vector3(1.4, 1.4, 1.4));
        this.petals.setMatrixAt(i, m4);
      }
      this.petals.instanceMatrix.needsUpdate = true;
      // time-lapse: suns and moons sweep across the bed, blooms creep open
      const k = this.timelapse;
      if (k > 0) {
        const cyc = k * 3.2;
        const ang = cyc * Math.PI * 2;
        const day = Math.max(0, Math.sin(ang));
        this.key.position.set(Math.cos(ang) * 5 * S, (0.5 + Math.abs(Math.sin(ang)) * 3) * S, -1.5 * S + Math.sin(ang * 0.5) * 2 * S);
        this.key.intensity = 0.25 + day * 3.2;
        this.key.color.setHSL(0.09, 0.7, 0.55 + day * 0.3);
        this.hemi.intensity = 0.35 + day * 0.9;
        this.skyU.uDay.value = day * 0.9;
        this.lantern.intensity = (3 * S * S + 0.4) * (1 - day);
        for (const kk of ['violet', 'red', 'blue'] as BloomKind[]) {
          const h = this.flowers[kk];
          if (h) h.scale.setScalar(this.flowerScale[kk]! * (0.82 + 0.18 * Math.min(1, k * 1.2)));
        }
      } else {
        this.skyU.uDay.value = 0;
        for (const kk of ['violet', 'red', 'blue'] as BloomKind[]) {
          const h = this.flowers[kk];
          if (h) h.scale.setScalar(this.flowerScale[kk]!);
        }
      }
    }
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.envRT?.dispose();
    for (const k of Object.keys(this.flowers) as BloomKind[]) this.flowers[k]?.removeFromParent();
    this.scene.clear();
  }
}
