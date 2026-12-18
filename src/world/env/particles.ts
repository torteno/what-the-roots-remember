// PARTICLES. All GPU-animated, one draw call each, premultiplied blending so additive glows
// (alpha = 0) and soft alpha sprites share one material.
//  * AmbientParticles: stateless, wrap around the camera — pollen motes (sunlit day), fireflies
//    (night), falling leaves (rate rises with corruption, silver when corrupted), plus the big
//    post-collapse dust cloud anchored over the village (U.uDust).
//  * BurstPool: ring buffer for world.burst(kind, at, count, color).
import * as THREE from 'three';
import type { QualitySettings } from '../../core/quality';
import { U } from '../uniforms';
import { E } from './envUniforms';

const PREMUL = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
} as const;

const SPRITES = /* glsl */ `
// kind 0 soft dot, 1 leaf, 2 petal, 3 spark/glow, 4 puff
float spriteMask(float kind, vec2 pc, float rot) {
  vec2 p = pc * 2.0 - 1.0;
  float c = cos(rot), s = sin(rot);
  p = mat2(c, -s, s, c) * p;
  if (kind < 0.5) return smoothstep(1.0, 0.0, length(p));
  if (kind < 1.5) { // leaf: pointed ellipse with a midrib
    float l = length(vec2(p.x * 1.9, p.y));
    float m = smoothstep(1.0, 0.85, l + abs(p.y) * 0.25);
    return m * (1.0 - smoothstep(0.06, 0.0, abs(p.x)) * 0.35);
  }
  if (kind < 2.5) { // petal: rounded teardrop
    float l = length(vec2(p.x * 1.5, p.y * 1.1 + 0.15 * p.x * p.x));
    return smoothstep(1.0, 0.8, l);
  }
  if (kind < 3.5) { float r = length(p); return exp(-r * r * 6.0) + smoothstep(0.25, 0.0, r); }
  float r = length(p); return smoothstep(1.0, 0.1, r) * 0.8;
}
`;

// ---------------------------------------------------------------- ambient
const ambVert = /* glsl */ `
attribute vec4 aSeed;
attribute float aKind; // 0 pollen, 1 firefly, 2 leaf, 3 dust
uniform float uTime, uCorruption, uDaylight, uDust, uLeafRate, uPixel;
uniform vec3 uCam;
uniform vec3 uDustCenter;
varying vec4 vCol;
varying float vSprite;
varying float vRot;
vec3 wrapBox(vec3 local, vec3 box) {
  // position = camera + wrapped offset in [-box/2, box/2]
  return uCam + mod(local - uCam + box * 0.5, box) - box * 0.5;
}
void main() {
  vec3 p;
  float size;
  vCol = vec4(0.0);
  vRot = 0.0;
  if (aKind < 0.5) { // pollen motes drifting in sunbeams
    vec3 box = vec3(46.0, 22.0, 46.0);
    vec3 base = aSeed.xyz * box * 3.0 + vec3(sin(uTime * 0.11 + aSeed.w * 9.0) * 2.0, sin(uTime * 0.07 + aSeed.x * 7.0) * 1.5, uTime * 0.25);
    p = wrapBox(base, box);
    size = 0.06 + aSeed.w * 0.06;
    float vis = uDaylight * (0.35 + 0.65 * smoothstep(0.3, 1.0, aSeed.w));
    vCol = vec4(E_GLOW * 2.2 * vis, 0.0);
    vSprite = 3.0;
  } else if (aKind < 1.5) { // fireflies (night, low to the ground around the camera)
    vec3 box = vec3(60.0, 9.0, 60.0);
    float t = uTime * (0.2 + aSeed.w * 0.2);
    vec3 base = aSeed.xyz * box * 3.0 + vec3(sin(t + aSeed.w * 30.0) * 3.0, sin(t * 1.7 + aSeed.x * 20.0) * 1.2, cos(t * 0.9 + aSeed.z * 10.0) * 3.0);
    p = wrapBox(base, box);
    p.y = uCam.y - 2.5 + mod(base.y, 7.0);
    float blink = pow(max(0.0, sin(uTime * (1.0 + aSeed.w * 1.5) + aSeed.x * 50.0)), 6.0);
    float night = 1.0 - smoothstep(0.05, 0.35, uDaylight);
    size = 0.09;
    vCol = vec4(vec3(0.75, 1.0, 0.35) * 3.5 * blink * night * (1.0 - uCorruption * 0.8), 0.0);
    vSprite = 3.0;
  } else if (aKind < 2.5) { // falling leaves / needles
    vec3 box = vec3(70.0, 40.0, 70.0);
    float fall = uTime * (1.1 + aSeed.w * 0.9);
    vec3 base = aSeed.xyz * box * 3.0 + vec3(sin(uTime * 0.9 + aSeed.w * 20.0) * 1.2, -fall, cos(uTime * 0.7 + aSeed.x * 11.0) * 1.2 + uTime * 0.4);
    p = wrapBox(base, box);
    float on = step(aSeed.w, uLeafRate);
    size = 0.22 * on;
    vec3 green = mix(vec3(0.16, 0.2, 0.06), vec3(0.32, 0.18, 0.06), aSeed.x);
    vec3 silver = vec3(0.6, 0.66, 0.7);
    vec3 alb = mix(green, silver, uCorruption * 0.85);
    vec3 light = E_HEMI * 0.35 + E_SUN * 0.18;
    vCol = vec4(alb * light, 1.0) * on;
    vSprite = 1.0;
    vRot = uTime * (1.0 + aSeed.y * 3.0) + aSeed.z * 6.28;
  } else { // post-collapse dust billows over the village
    float t = uTime * 0.012;
    vec3 off = (aSeed.xyz - 0.5) * vec3(240.0, 30.0, 240.0);
    off += vec3(sin(t * 6.0 + aSeed.w * 10.0) * 12.0, sin(t * 3.0 + aSeed.x * 8.0) * 4.0 + 10.0, cos(t * 5.0 + aSeed.z * 9.0) * 12.0);
    p = uDustCenter + off;
    size = (14.0 + aSeed.w * 18.0) * step(0.001, uDust);
    vec3 light = E_HEMI * 0.5 + E_SUN * 0.22;
    vCol = vec4(vec3(0.45, 0.4, 0.34) * light, 0.32 * uDust * (0.5 + 0.5 * aSeed.y));
    vSprite = 4.0;
  }
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(size * uPixel / max(-mv.z, 0.1), 0.0, 512.0);
  if (aKind < 1.5) gl_PointSize = max(gl_PointSize, vCol.r + vCol.g > 0.01 ? 1.5 : 0.0);
}`;

const ambFrag = /* glsl */ `
varying vec4 vCol;
varying float vSprite;
varying float vRot;
${SPRITES}
void main() {
  float m = spriteMask(vSprite, gl_PointCoord, vRot);
  if (m < 0.01) discard;
  if (vSprite > 0.5 && vSprite < 1.5) { m = step(0.5, m); }
  gl_FragColor = vec4(vCol.rgb * m * (vCol.a > 0.0 ? vCol.a : 1.0), vCol.a * m);
}`;

function lightDefines(src: string) {
  return src.replace(/E_GLOW/g, 'uGlowC').replace(/E_HEMI/g, 'uHemiC').replace(/E_SUN/g, 'uSunC');
}

export class AmbientParticles {
  readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;
  constructor(q: QualitySettings) {
    const k = Math.max(0.3, q.particles);
    const counts = [Math.floor(500 * k), Math.floor(260 * k), Math.floor(450 * k), Math.floor(380 * k)];
    const total = counts.reduce((a, b) => a + b, 0);
    const seed = new Float32Array(total * 4);
    const kind = new Float32Array(total);
    let o = 0;
    counts.forEach((c, ki) => {
      for (let i = 0; i < c; i++, o++) {
        for (let j = 0; j < 4; j++) seed[o * 4 + j] = Math.random();
        kind[o] = ki;
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(total * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: U.uTime,
        uCorruption: U.uCorruption,
        uDaylight: U.uDaylight,
        uDust: U.uDust,
        uLeafRate: { value: 0.15 },
        uPixel: { value: 900 },
        uCam: { value: new THREE.Vector3() },
        uDustCenter: { value: new THREE.Vector3(10, 4, -10) },
        uGlowC: E.uGlow,
        uHemiC: E.uHemiSky,
        uSunC: E.uSunLight,
      },
      vertexShader: 'uniform vec3 uGlowC, uHemiC, uSunC;\n' + lightDefines(ambVert),
      fragmentShader: ambFrag,
      ...PREMUL,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.name = 'ambientParticles';
    this.points.renderOrder = 10;
  }
  update(cam: THREE.Camera, viewportH: number, corruption: number) {
    const u = this.mat.uniforms;
    cam.getWorldPosition(u.uCam.value);
    u.uPixel.value = viewportH * 1.1;
    u.uLeafRate.value = 0.12 + corruption * 0.88;
  }
}

// ---------------------------------------------------------------- bursts
export type BurstKind = 'petals' | 'silver' | 'dust' | 'leaves' | 'embers' | 'pollen';

const burstVert = /* glsl */ `
attribute vec3 aVel;
attribute vec4 aTime; // start, life, size, kind
attribute vec3 aColor;
uniform float uTime, uPixel;
uniform vec3 uHemiC, uSunC;
varying vec4 vCol;
varying float vSprite;
varying float vRot;
void main() {
  float age = uTime - aTime.x;
  float life = aTime.y;
  float k = aTime.w;
  float t = clamp(age / life, 0.0, 1.0);
  bool alive = age >= 0.0 && age < life;
  // per-kind physics: gravity, drag
  float g = 0.0, drag = 1.0;
  vec3 p = position;
  vec3 v = aVel;
  if (k < 0.5) { g = -1.2; drag = 1.6; vSprite = 2.0; }        // petals
  else if (k < 1.5) { g = -0.6; drag = 1.2; vSprite = 3.0; }   // silver sparks
  else if (k < 2.5) { g = 0.25; drag = 2.2; vSprite = 4.0; }   // dust puffs (rise slowly)
  else if (k < 3.5) { g = -1.8; drag = 1.4; vSprite = 1.0; }   // leaves
  else if (k < 4.5) { g = 1.4; drag = 0.8; vSprite = 3.0; }    // embers
  else { g = 0.15; drag = 0.6; vSprite = 3.0; }                // pollen
  float e = (1.0 - exp(-drag * age)) / drag;
  p += v * e;
  p.y += 0.5 * g * age * age * 0.5;
  // flutter for petals / leaves
  if (k < 0.5 || (k > 2.5 && k < 3.5)) p.xz += vec2(sin(age * 3.0 + v.x * 5.0), cos(age * 2.6 + v.z * 5.0)) * 0.35 * t;
  vRot = age * (2.0 + v.y) + v.x * 4.0;
  float fade = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.6, 1.0, t));
  float size = aTime.z * (k > 1.5 && k < 2.5 ? (1.0 + t * 3.0) : 1.0);
  vec3 c = aColor;
  if (vSprite > 2.5 && vSprite < 3.5) {
    float flick = k > 3.5 && k < 4.5 ? 0.6 + 0.4 * sin(age * 30.0 + v.x * 20.0) : 1.0;
    vCol = vec4(c * 3.0 * fade * flick, 0.0); // glowing, additive
  } else {
    vec3 light = uHemiC * 0.4 + uSunC * 0.2;
    float a = fade * (k > 1.5 && k < 2.5 ? 0.45 : 1.0);
    vCol = vec4(c * light, a);
  }
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = alive ? clamp(size * uPixel / max(-mv.z, 0.1), 1.0, 600.0) : 0.0;
}`;

const burstFrag = /* glsl */ `
varying vec4 vCol;
varying float vSprite;
varying float vRot;
${SPRITES}
void main() {
  float m = spriteMask(vSprite, gl_PointCoord, vRot);
  if (m < 0.01) discard;
  bool solid = vSprite > 0.5 && vSprite < 2.5;
  if (solid) m = step(0.5, m);
  float a = vCol.a * m;
  gl_FragColor = vCol.a > 0.0 ? vec4(vCol.rgb * a, a) : vec4(vCol.rgb * m, 0.0);
}`;

const KIND_INDEX: Record<BurstKind, number> = { petals: 0, silver: 1, dust: 2, leaves: 3, embers: 4, pollen: 5 };
const KIND_COLOR: Record<BurstKind, number[]> = {
  petals: [0xb79cff, 0xff7a6b, 0x6fb6ff, 0xf3d0ff],
  silver: [0xe6f2ff, 0xa5f3fc],
  dust: [0x8a7f70, 0x9a8f80],
  leaves: [0x4a6a2a, 0x6a5a26, 0x3a5420],
  embers: [0xffa040, 0xff7020],
  pollen: [0xffe6a0, 0xfff2c8],
};

export class BurstPool {
  readonly points: THREE.Points;
  private cap: number;
  private head = 0;
  private pos: THREE.BufferAttribute;
  private vel: THREE.BufferAttribute;
  private time: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private mat: THREE.ShaderMaterial;
  private c = new THREE.Color();
  constructor(q: QualitySettings) {
    this.cap = Math.floor(2600 * Math.max(0.5, q.particles));
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(this.cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.vel = new THREE.BufferAttribute(new Float32Array(this.cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const t = new Float32Array(this.cap * 4);
    for (let i = 0; i < this.cap; i++) t[i * 4] = -1e6;
    this.time = new THREE.BufferAttribute(t, 4).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(this.cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('aVel', this.vel);
    g.setAttribute('aTime', this.time);
    g.setAttribute('aColor', this.col);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uPixel: { value: 900 }, uHemiC: E.uHemiSky, uSunC: E.uSunLight },
      vertexShader: burstVert,
      fragmentShader: burstFrag,
      ...PREMUL,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.name = 'bursts';
    this.points.renderOrder = 11;
  }
  setViewportHeight(h: number) {
    this.mat.uniforms.uPixel.value = h * 1.1;
  }
  burst(kind: BurstKind, at: THREE.Vector3, count = 40, color?: THREE.ColorRepresentation) {
    const now = U.uTime.value;
    const ki = KIND_INDEX[kind] ?? 0;
    const palette = KIND_COLOR[kind] ?? [0xffffff];
    const n = Math.min(count, this.cap);
    for (let i = 0; i < n; i++) {
      const s = this.head;
      this.head = (this.head + 1) % this.cap;
      const a = Math.random() * Math.PI * 2;
      const up = Math.random();
      let sp = 1, size = 0.12, life = 2.5, spread = 0.3;
      switch (kind) {
        case 'petals': sp = 1.5 + Math.random() * 2.5; size = 0.09; life = 2.5 + Math.random() * 2; break;
        case 'silver': sp = 2 + Math.random() * 5; size = 0.07; life = 1.2 + Math.random() * 1.4; break;
        case 'dust': sp = 1 + Math.random() * 3; size = 1.2 + Math.random() * 2.5; life = 3 + Math.random() * 4; spread = 1.5; break;
        case 'leaves': sp = 1 + Math.random() * 2; size = 0.16; life = 3 + Math.random() * 3; spread = 1; break;
        case 'embers': sp = 0.5 + Math.random() * 1.5; size = 0.05; life = 1.5 + Math.random() * 2; break;
        case 'pollen': sp = 0.3 + Math.random() * 0.8; size = 0.05; life = 3 + Math.random() * 3; spread = 0.8; break;
      }
      this.pos.setXYZ(s, at.x + (Math.random() - 0.5) * spread, at.y + (Math.random() - 0.5) * spread, at.z + (Math.random() - 0.5) * spread);
      const vy = kind === 'dust' ? up * 0.8 : 0.4 + up * 1.2;
      this.vel.setXYZ(s, Math.cos(a) * sp * (1 - up * 0.5), vy * sp * 0.7, Math.sin(a) * sp * (1 - up * 0.5));
      this.time.setXYZW(s, now, life, size, ki);
      this.c.set(color ?? palette[Math.floor(Math.random() * palette.length)]);
      if (!color) this.c.offsetHSL(0, 0, (Math.random() - 0.5) * 0.06);
      this.col.setXYZ(s, this.c.r, this.c.g, this.c.b);
    }
    this.pos.needsUpdate = this.vel.needsUpdate = this.time.needsUpdate = this.col.needsUpdate = true;
  }
}
