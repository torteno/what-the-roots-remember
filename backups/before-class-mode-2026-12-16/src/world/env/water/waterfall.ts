// WATERFALL: a ~90 m fall down the east wall into the plunge pool.
//  - two layered sheets (a denser core, a wider veil in front) of scrolling streaks that tear apart
//    into ropes and spray the further they fall,
//  - edge spray flicking off the sides, a burst of droplets where it lands,
//  - big soft mist puffs that rise from the pool and drift down-canyon on the wind.
// The plunge pool's boil and rings are drawn by the river shader and fed into the wave sim (index.ts).
import * as THREE from 'three';
import type { QualitySettings } from '../../../core/quality';
import { canyonCenterX, canyonWallX, heightAt } from '../../layout';
import { U } from '../../uniforms';
import { E } from '../envUniforms';
import { fogUniforms } from '../fogPatch';
import { getNoiseTexture, getSoftSprite } from '../textures';
import { RIVER_SURFACE, WATERFALL_Z } from '../terrain';

const SHEET_VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec3 aFall; // x = 0..1 down the fall, y = layer (0 core, 1 veil), z = metres fallen
varying vec3 vFall;
varying vec2 vUv;
void main() {
  vUv = uv;
  vFall = aFall;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const SHEET_FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform sampler2D tNoise;
uniform float uTime, uDaylight;
uniform vec3 uSunLight, uHemiSky;
varying vec3 vFall;
varying vec2 vUv;
void main() {
  float fall = vFall.x, layer = vFall.y, s = vFall.z;
  // streaks: long in the fall direction, scrolling at the (layer's) fall speed
  float speed = mix(7.0, 10.5, layer);
  float across = vUv.x * mix(3.0, 4.5, layer);
  float n1 = texture(tNoise, vec2(across, s * 0.028 - uTime * speed * 0.028)).g;
  float n2 = texture(tNoise, vec2(across * 2.7 + 0.4, s * 0.06 - uTime * speed * 0.06)).a;
  float n3 = texture(tNoise, vec2(across * 0.6 + 0.7, s * 0.012 - uTime * speed * 0.012)).r;
  float streak = n1 * 0.6 + n2 * 0.45 + n3 * 0.25;
  // a glassy lip at the top, tearing into ropes and spray further down
  float tear = mix(0.18, 0.64, smoothstep(0.02, 0.9, fall)) + layer * 0.1;
  float body = smoothstep(tear, tear + 0.2, streak);
  // the sheet narrows at the lip and frays at the edges as it falls
  float fray = 0.16 + 0.18 * fall + 0.12 * n3;
  float edge = smoothstep(0.0, fray, vUv.x) * smoothstep(1.0, 1.0 - fray, vUv.x);
  float a = edge * body * mix(0.9, 0.5, layer) * smoothstep(0.0, 0.02, fall);
  vec3 lit = uHemiSky * 0.95 + uSunLight * 0.28;
  vec3 col = mix(vec3(0.42, 0.52, 0.55), vec3(1.0), smoothstep(0.4, 1.1, streak)) * lit * 0.6;
  gl_FragColor = vec4(col, a);
  #include <fog_fragment>
  gl_FragColor.rgb *= gl_FragColor.a;
}`;

/** two-layer sheet following the wall face (the water free-falls once it leaves the wall) */
function sheetGeometry() {
  const z = WATERFALL_Z;
  const cx = canyonCenterX(z);
  const topY = heightAt(cx + 74, z) - 0.6;
  const pos: number[] = [], uv: number[] = [], fallA: number[] = [], idx: number[] = [];
  const across = 8;
  const rows = 72;
  let xFall = Infinity;
  const xs: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const y = topY - (topY - RIVER_SURFACE) * (j / rows);
    xFall = Math.min(xFall, canyonWallX(z, y, 'east') - 1.4);
    xs.push(xFall);
  }
  let base = 0;
  for (let layer = 0; layer < 2; layer++) {
    const W = layer ? 8.2 : 6.2;
    const out = layer ? 0.45 : 0;
    let along = 0, px = xs[0], py = topY;
    for (let j = 0; j <= rows; j++) {
      const f = j / rows;
      const y = topY - (topY - RIVER_SURFACE) * f;
      const x = xs[j] - out * (0.3 + f);
      along += Math.hypot(x - px, y - py);
      px = x;
      py = y;
      const spread = 1 + f * 0.9;
      for (let i = 0; i <= across; i++) {
        const t = i / across;
        pos.push(x - 0.35 * Math.sin(t * Math.PI), y, z + (t - 0.5) * W * spread);
        uv.push(t, f);
        fallA.push(f, layer, along);
      }
      if (j > 0) {
        const a = base + (j - 1) * (across + 1), b = base + j * (across + 1);
        for (let i = 0; i < across; i++) idx.push(a + i, b + i, a + i + 1, a + i + 1, b + i, b + i + 1);
      }
    }
    base += (rows + 1) * (across + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aFall', new THREE.Float32BufferAttribute(fallA, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return { geo: g, baseX: xFall, topY };
}

/**
 * Spray + mist in one stateless point cloud (animated in the shader):
 * kind 0 = landing burst (ballistic droplets), 1 = edge spray off the sheet, 2 = mist puff (rises, drifts).
 */
function sprayPoints(land: THREE.Vector3, topY: number, count: number) {
  const g = new THREE.BufferGeometry();
  const seeds = new Float32Array(count * 4);
  let s = 12345;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = rnd();
    seeds[i * 4 + 1] = rnd();
    seeds[i * 4 + 2] = rnd();
    const r = rnd();
    seeds[i * 4 + 3] = r < 0.4 ? 0 : r < 0.62 ? 1 : 2;
  }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: U.uTime,
      uWind: U.uWind,
      uLand: { value: land },
      uTopY: { value: topY },
      uScale: { value: 1 },
      tSprite: { value: getSoftSprite() },
      uHemiSky: E.uHemiSky,
      uSunLight: E.uSunLight,
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime, uTopY, uScale, uWind;
      uniform vec3 uLand;
      varying float vA;
      varying float vKind;
      void main() {
        float kind = aSeed.w;
        vec3 p;
        float size;
        // the wind blows down the canyon (-z), gusting
        vec3 wind = vec3(-0.15, 0.0, -1.0) * (0.6 + 0.4 * sin(uTime * 0.23 + aSeed.x * 6.0)) * uWind;
        if (kind < 0.5) {
          // landing burst: droplets thrown up and out, falling back under gravity
          float life = fract(uTime * (0.55 + aSeed.z * 0.4) + aSeed.x);
          float t = life * 1.6;
          float ang = aSeed.y * 6.2832;
          vec3 v = vec3(cos(ang) * (1.5 + aSeed.z * 3.5), 3.0 + aSeed.x * 5.0, sin(ang) * (1.5 + aSeed.z * 3.5));
          p = uLand + v * t + vec3(0.0, -4.9 * t * t, 0.0) + wind * t;
          p.y = max(p.y, uLand.y);
          vA = (1.0 - life) * 0.75;
          size = 0.35 + aSeed.z * 0.5;
        } else if (kind < 1.5) {
          // edge spray: flicks off the sheet's sides on the way down and drifts out
          float life = fract(uTime * (0.35 + aSeed.z * 0.3) + aSeed.x);
          float side = aSeed.y < 0.5 ? -1.0 : 1.0;
          float y0 = mix(uTopY - 10.0, uLand.y + 4.0, fract(aSeed.y * 7.31));
          float fallFrac = (uTopY - y0) / max(uTopY - uLand.y, 1.0);
          p = vec3(uLand.x + 0.4, y0 - life * 6.0, uLand.z + side * (3.2 + 3.0 * fallFrac + life * 1.8));
          p += wind * life * 1.5 + vec3(-life * 1.2, 0.0, 0.0);
          vA = sin(life * 3.14159) * 0.22;
          size = 0.25 + aSeed.z * 0.5;
        } else {
          // mist: rises off the pool, swells and drifts away down-canyon
          float life = fract(uTime * (0.045 + aSeed.z * 0.05) + aSeed.x);
          p = uLand + vec3((aSeed.y - 0.5) * 16.0 * (0.4 + life) - life * 4.0, life * 24.0, (fract(aSeed.y * 13.7) - 0.5) * 26.0 * (0.4 + life));
          p += wind * life * 22.0;
          vA = sin(life * 3.14159) * 0.1;
          size = 6.0 + life * 13.0;
        }
        vKind = kind;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(size * uScale / -mv.z, 1.0, 420.0);
        // tiny droplets far away just disappear instead of turning into flickering dots
        vA *= kind < 1.5 ? smoothstep(260.0, 60.0, -mv.z) : 1.0;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tSprite;
      uniform vec3 uHemiSky, uSunLight;
      varying float vA;
      varying float vKind;
      void main() {
        float a = texture(tSprite, gl_PointCoord).a * vA;
        vec3 c = (uHemiSky * 0.9 + uSunLight * 0.25) * (vKind > 1.5 ? 0.36 : 0.7);
        gl_FragColor = vec4(c * a, a * (vKind > 1.5 ? 0.55 : 0.8));
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.name = 'waterfallSpray';
  p.renderOrder = 4;
  return p;
}

export interface Waterfall {
  group: THREE.Group;
  /** where the sheet lands (on the pool surface) */
  land: THREE.Vector3;
  top: THREE.Vector3;
  /** call per frame with the camera's projection scale (drawing-buffer height * proj[1][1] / 2) */
  setPointScale(s: number): void;
}

export function buildWaterfall(q: QualitySettings): Waterfall {
  const group = new THREE.Group();
  group.name = 'waterfall';
  const sh = sheetGeometry();
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...fogUniforms(), tNoise: { value: getNoiseTexture() }, uTime: U.uTime, uDaylight: U.uDaylight, uSunLight: E.uSunLight, uHemiSky: E.uHemiSky },
    vertexShader: SHEET_VERT,
    fragmentShader: SHEET_FRAG,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  const sheet = new THREE.Mesh(sh.geo, mat);
  sheet.name = 'waterfallSheet';
  sheet.renderOrder = 3;
  group.add(sheet);
  const land = new THREE.Vector3(sh.baseX - 0.3, RIVER_SURFACE, WATERFALL_Z);
  const spray = sprayPoints(land, sh.topY, Math.floor(260 * Math.max(0.35, q.particles)));
  group.add(spray);
  const su = (spray.material as THREE.ShaderMaterial).uniforms;
  return {
    group,
    land,
    top: new THREE.Vector3(sh.baseX, sh.topY, WATERFALL_Z),
    setPointScale(s: number) {
      su.uScale.value = s;
    },
  };
}
