// SKY: gradient dome with sun halo, twilight arch, drifting clouds, stars + milky way, moon, and
// layered hazy mountain/forest ridges on the horizon (always "at infinity", any camera far plane).
// The sun disc is a separate billboard mesh so the post god-rays effect can use it as its source.
import * as THREE from 'three';
import { getNoiseTexture } from './textures';
import { NOISE_GLSL } from './glsl';
import { U } from '../uniforms';
import type { SkyState } from './timeOfDay';

const SHARED = /* glsl */ `
uniform sampler2D tNoise;
uniform float uCloudCover;
uniform vec3 uRidgeTint;
${NOISE_GLSL}

float cloudDensity(vec3 d) {
  if (d.y <= 0.0) return 0.0;
  vec2 uv = d.xz / (d.y * 0.85 + 0.1) * 0.16;
  vec2 w = vec2(uTime * 0.0028, uTime * 0.0011);
  float n = texture(tNoise, uv * 0.55 + w).r * 0.66
          + texture(tNoise, uv * 1.6 - w * 1.4).g * 0.26
          + texture(tNoise, uv * 4.3 + w * 2.2).a * 0.1;
  float c = smoothstep(uCloudCover, uCloudCover + 0.26, n);
  return c * smoothstep(0.0, 0.16, d.y);
}

// layered horizon silhouettes (heights are sin(elevation))
float ridgeH(float az, vec2 seed, float freq, float amp, float base) {
  vec2 p = vec2(cos(az), sin(az)) * freq + seed;
  float n = texture(tNoise, p * 0.11).r * 0.72 + texture(tNoise, p * 0.37).g * 0.28;
  return base + amp * (n - 0.3);
}
float treeLine(float az, float k) {
  float x = az * k;
  float f = fract(x);
  float id = floor(x);
  float hgt = 0.35 + 0.65 * wHash12(vec2(id, 3.1));
  return (1.0 - abs(f - 0.5) * 2.0) * hgt;
}
// returns coverage of the nearest ridge layers (for occluding the sun disc)
float ridgeMask(vec3 d) {
  float az = atan(d.z, d.x);
  float west = smoothstep(0.1, -0.4, cos(az));
  float h1 = ridgeH(az, vec2(3.0, 7.0), 3.2, 0.06, 0.012) + west * 0.012 * treeLine(az, 420.0);
  float h2 = ridgeH(az, vec2(11.0, 2.0), 2.2, 0.08, 0.02);
  float h3 = ridgeH(az, vec2(5.0, 19.0), 1.4, 0.1, 0.03);
  return max(max(step(d.y, h1), step(d.y, h2)), step(d.y, h3));
}
`;

const skyVert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // at the far plane
}
`;

const skyFrag = /* glsl */ `
uniform float uTime;
uniform vec3 uZenith, uHorizon, uGlow, uFog, uSunDir, uMoonDir, uCloudLit, uCloudShade;
uniform float uStars, uGlowStrength, uDaylight, uMoon;
varying vec3 vDir;
${SHARED}

vec3 starField(vec3 d) {
  vec3 p = d * 230.0;
  vec3 c = floor(p);
  float h = wHash13(c);
  if (h < 0.955) return vec3(0.0);
  vec3 o = vec3(wHash13(c + 1.7), wHash13(c + 3.1), wHash13(c + 5.3));
  float dist = length(p - (c + o));
  float mag = (h - 0.955) / 0.045;
  float b = smoothstep(0.32, 0.0, dist) * mag * mag * 2.2;
  float tw = 0.6 + 0.4 * sin(uTime * (1.3 + h * 5.0) + h * 61.0);
  vec3 tint = mix(vec3(0.75, 0.84, 1.0), vec3(1.0, 0.88, 0.72), fract(h * 37.0));
  return tint * b * tw;
}

void main() {
  vec3 d = normalize(vDir);
  float y = d.y;
  float yc = max(y, 0.0);
  float mu = max(dot(d, uSunDir), 0.0);

  // base gradient + horizon haze
  vec3 col = mix(uHorizon, uZenith, pow(yc, 0.48));
  col = mix(col, uFog, exp(-yc * 18.0) * 0.55);
  // twilight arch: warm band hugging the horizon on the sun side
  float side = pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0), 2.0);
  col += uGlow * side * exp(-yc * 9.0) * 0.35 * uGlowStrength;
  // sun halo (mie-ish)
  col += uGlow * (0.16 * pow(mu, 5.0) + 0.42 * pow(mu, 42.0) + 1.4 * pow(mu, 900.0)) * uGlowStrength;

  // night sky: stars + milky way + moon
  if (uStars > 0.01) {
    vec3 mwN = normalize(vec3(0.35, 0.42, -0.84));
    float band = exp(-pow(dot(d, mwN) / 0.2, 2.0));
    float mwn = texture(tNoise, d.xz / (abs(d.y) + 0.4) * 0.6).r;
    col += vec3(0.08, 0.09, 0.13) * band * smoothstep(0.35, 0.8, mwn) * uStars * smoothstep(0.0, 0.25, y);
    col += starField(d) * uStars * smoothstep(0.0, 0.12, y);
  }
  {
    vec3 mu3 = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
    vec3 mv3 = cross(mu3, uMoonDir);
    float md = dot(d, uMoonDir);
    vec2 mp = vec2(dot(d, mu3), dot(d, mv3)) / 0.026;
    float r = length(mp);
    if (md > 0.0 && r < 1.0) {
      vec3 n = vec3(mp, sqrt(1.0 - r * r));
      float lit = smoothstep(-0.15, 0.25, dot(n, normalize(vec3(0.55, 0.25, 0.8))));
      float crater = texture(tNoise, mp * 0.35 + 0.2).r * 0.5 + texture(tNoise, mp * 0.9).b * 0.25;
      vec3 mc = vec3(1.0, 0.97, 0.9) * (0.65 + 0.5 * crater) * (0.08 + 0.92 * lit) * 2.6;
      col = mix(col, mc, uMoon * smoothstep(1.0, 0.94, r));
    }
    col += vec3(0.55, 0.62, 0.8) * (pow(max(md, 0.0), 900.0) * 0.5 + pow(max(md, 0.0), 60.0) * 0.06) * uMoon;
  }

  // clouds
  float cd = cloudDensity(d);
  if (cd > 0.001) {
    float cd2 = cloudDensity(normalize(d + uSunDir * 0.05));
    float lit = clamp(0.62 + (cd - cd2) * 1.6, 0.0, 1.0);
    vec3 cc = mix(uCloudShade, uCloudLit, lit);
    cc += uGlow * pow(mu, 7.0) * (1.0 - cd) * 1.2 * uGlowStrength; // silver lining
    cc = mix(cc, uFog, exp(-yc * 7.0) * 0.6);
    col = mix(col, cc, cd * 0.94);
  }

  // layered ridges (far -> near), each hazier toward the horizon
  float az = atan(d.z, d.x);
  float west = smoothstep(0.1, -0.4, cos(az));
  float h3 = ridgeH(az, vec2(5.0, 19.0), 1.4, 0.1, 0.03);
  float h2 = ridgeH(az, vec2(11.0, 2.0), 2.2, 0.08, 0.02);
  float h1 = ridgeH(az, vec2(3.0, 7.0), 3.2, 0.06, 0.012) + west * 0.012 * treeLine(az, 420.0);
  vec3 r3 = mix(uFog, uHorizon, 0.35) * uRidgeTint * 0.96;
  vec3 r2 = mix(uFog, uZenith, 0.16) * uRidgeTint * 0.84;
  vec3 r1 = mix(uFog, uZenith, 0.28) * uRidgeTint * 0.7;
  // sun-side ridges pick up glow on their rims
  float rim = pow(mu, 12.0) * uGlowStrength;
  if (y < h3) col = mix(r3 + uGlow * rim * 0.25, uFog, smoothstep(h3, h3 - 0.08, y) * 0.5);
  if (y < h2) col = mix(r2 + uGlow * rim * 0.15, uFog, smoothstep(h2, h2 - 0.1, y) * 0.55);
  if (y < h1) col = mix(r1 + uGlow * rim * 0.08, uFog, smoothstep(h1, h1 - 0.12, y) * 0.6);
  if (y < -0.02) col = mix(col, uFog, smoothstep(-0.02, -0.15, y));

  gl_FragColor = vec4(col, 1.0);
}
`;

const sunVert = /* glsl */ `
uniform float uSize;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vec3 center = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = center + (right * position.x + up * position.y) * uSize;
  vWorld = wp;
  vUv = position.xy;
  vec4 p = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  p.z = p.w * 0.99999;
  gl_Position = p;
}
`;

const sunFrag = /* glsl */ `
uniform float uTime;
uniform vec3 uSunColor;
uniform float uVis;
varying vec2 vUv;
varying vec3 vWorld;
${SHARED}
void main() {
  float r = length(vUv) * 2.0; // 0 centre .. 1 edge of the quad
  float disc = smoothstep(0.22, 0.19, r);
  float halo = exp(-r * 7.0) * 0.5 + exp(-r * 2.6) * 0.08;
  vec3 dir = normalize(vWorld - cameraPosition);
  float cl = cloudDensity(dir);
  float occl = 1.0 - ridgeMask(dir);
  float vis = uVis * occl * (1.0 - cl * 0.9);
  vec3 c = uSunColor * (disc * 22.0 + halo * 3.0) * vis;
  gl_FragColor = vec4(c, 1.0);
}
`;

export class Sky {
  readonly dome: THREE.Mesh;
  readonly sun: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private sunMat: THREE.ShaderMaterial;
  cloudCover = 0.52;

  constructor() {
    const noise = getNoiseTexture();
    const common = {
      tNoise: { value: noise },
      uTime: U.uTime,
      uCloudCover: { value: this.cloudCover },
      uRidgeTint: { value: new THREE.Color(1, 1, 1) },
    };
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        ...common,
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGlow: { value: new THREE.Color() },
        uFog: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
        uCloudLit: { value: new THREE.Color() },
        uCloudShade: { value: new THREE.Color() },
        uStars: { value: 0 },
        uGlowStrength: { value: 1 },
        uDaylight: { value: 1 },
        uMoon: { value: 0 },
      },
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(60, 48, 24), this.skyMat);
    this.dome.name = 'skyDome';
    this.dome.renderOrder = -1000;
    this.dome.frustumCulled = false;
    this.dome.matrixAutoUpdate = false;
    this.dome.onBeforeRender = (_r, _s, cam) => {
      this.dome.position.copy(cam.position);
      cam.getWorldPosition(this.dome.position);
      this.dome.updateMatrix();
      this.dome.updateMatrixWorld();
    };

    this.sunMat = new THREE.ShaderMaterial({
      uniforms: {
        ...common,
        uCloudCover: common.uCloudCover,
        uSunColor: { value: new THREE.Color(1, 0.9, 0.7) },
        uVis: { value: 1 },
        uSize: { value: 70 },
      },
      vertexShader: sunVert,
      fragmentShader: sunFrag,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.sun = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.sunMat);
    this.sun.name = 'sunDisc';
    this.sun.frustumCulled = false;
    this.sun.renderOrder = -999;
  }

  /** Place the sun billboard relative to the active camera (call each frame). */
  follow(camPos: THREE.Vector3, sunDir: THREE.Vector3) {
    this.sun.position.copy(camPos).addScaledVector(sunDir, 400);
    this.sun.updateMatrixWorld();
  }

  apply(s: SkyState) {
    const u = this.skyMat.uniforms;
    u.uZenith.value.copy(s.zenith);
    u.uHorizon.value.copy(s.horizon);
    u.uGlow.value.copy(s.glow);
    u.uFog.value.copy(s.fogColor);
    u.uSunDir.value.copy(s.sunDir);
    u.uMoonDir.value.copy(s.moonDir);
    u.uCloudLit.value.copy(s.cloudLit);
    u.uCloudShade.value.copy(s.cloudShade);
    u.uStars.value = s.stars;
    u.uDaylight.value = s.daylight;
    u.uGlowStrength.value = 0.45 + 0.75 * Math.max(s.sunDisc, 1 - s.stars);
    u.uMoon.value = Math.max(0, s.stars * 1.1 - 0.1);
    u.uCloudCover.value = this.cloudCover;
    const su = this.sunMat.uniforms;
    su.uSunColor.value.copy(s.glow).lerp(s.lightColor, 0.5);
    su.uVis.value = s.sunDisc;
  }

  /** silver corruption makes the distant ridges colder */
  setCorruption(c: number) {
    (this.skyMat.uniforms.uRidgeTint.value as THREE.Color).setRGB(1 - 0.08 * c, 1 - 0.02 * c, 1 + 0.06 * c);
  }
}
