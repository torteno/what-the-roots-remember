// RIVER SURFACE: the water you see. One transparent strip trimmed to the wet channel, shaded with
//  - two-phase flow-mapped ripple normals (they travel with the baked flow and never stretch),
//  - standing waves behind rocks (baked phase, so they stay crisp at any distance),
//  - the interactive wave sim near the camera (wakes, rings, plunge-pool chop),
//  - fresnel reflection of the sky and the canyon walls, sun glints only where the sun clears the rim,
//  - fake refraction on low/medium (depth absorption; the real bed shows through alpha), a real
//    refracted copy of the scene on high/ultra,
//  - whitewater from the flow model, shore foam from the shoreline distance, sim foam, plunge boil,
//  - the global height fog (premultiplied correctly).
import * as THREE from 'three';
import type { QualitySettings } from '../../../core/quality';
import { canyonCenterX, CANYON } from '../../layout';
import { U } from '../../uniforms';
import { E } from '../envUniforms';
import { fogUniforms } from '../fogPatch';
import { getNoiseTexture } from '../textures';
import { RIVER_SURFACE } from '../terrain';
import { RF, RIVER_UV_GLSL, type RiverField } from './riverField';
import { getWaterNormalTexture } from './waterTextures';

const VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
varying vec3 vWP;
varying vec2 vRiver;
${RIVER_UV_GLSL}
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  vRiver = riverUV(wp.xz);
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform sampler2D tRiverA, tRiverB, tNormal, tNoise, tSim;
uniform vec4 uSimWin;   // origin x, origin z, 1/size, strength
uniform vec4 uPlunge;   // x, z, radius, strength
uniform float uTime, uCorruption, uCanyonStars, uDaylight;
uniform vec3 uSunDir, uSunLight, uGlow, uZenith, uHorizon, uHemiSky;
#ifdef REFRACT
uniform sampler2D tRefr;
uniform vec2 uInvRes;
uniform float uRefrOn;
#endif
varying vec3 vWP;
varying vec2 vRiver;

// does the sun clear the canyon rim from here? (straight-walled canyon: floor half-width 18 m,
// rim half-width 75 m, 95 m deep; the canyon runs roughly along z)
float canyonSun(vec2 wp, vec3 sd) {
  float cx = ${CANYON.baseX.toFixed(3)} + ${CANYON.amp.toFixed(3)} * sin(wp.y * ${CANYON.freq.toFixed(8)}) + 8.0 * sin(wp.y / 53.0 + 1.3);
  float t = wp.x - cx;
  float need = 95.0 * abs(sd.x) / max(sd.y, 0.01);
  return smoothstep(-8.0, 8.0, 57.0 + 18.0 - t * sign(sd.x) - need) * smoothstep(0.0, 0.06, sd.y);
}

void main() {
  vec4 ra = texture(tRiverA, vRiver);
  float depth = ra.r * 2.5;
  if (depth <= 0.003) discard; // the strip is a little wider than the water
  vec4 rb = texture(tRiverB, vRiver);
  vec2 flow = rb.xy;
  float speed = length(flow);
  vec3 toCam = cameraPosition - vWP;
  float dist = length(toCam);
  vec3 V = toCam / dist;

  // ---- flow-mapped ripples: two phases half a cycle apart, crossfaded, so the texture moves with
  // the water without ever stretching
  float cyc = 1.8;
  float p0 = fract(uTime / cyc), p1 = fract(uTime / cyc + 0.5);
  float w0 = 1.0 - abs(2.0 * p0 - 1.0);
  vec2 fl = flow * cyc;
  vec2 uvA = vWP.xz * 0.15;
  vec2 sl = mix(texture(tNormal, uvA - fl * 0.15 * p1 + 0.37).rg, texture(tNormal, uvA - fl * 0.15 * p0).rg, w0) * 2.0 - 1.0;
  // slicks and gusts: broad patches of calmer / choppier water drifting with the current
  float patchN = texture(tNoise, (vWP.xz - flow * uTime * 0.6) * 0.017).r;
  float rough = (0.14 + 0.24 * min(speed, 2.2)) * mix(0.45, 1.35, smoothstep(0.3, 0.7, patchN));
  vec2 slope = sl * rough;
#if DETAIL > 0
  vec2 uvB = vWP.xz * 0.53 + vec2(0.21, 0.63);
  vec2 sb = mix(texture(tNormal, uvB - fl * 0.53 * p1 + 0.11).rg, texture(tNormal, uvB - fl * 0.53 * p0).rg, w0) * 2.0 - 1.0;
  slope += sb * rough * 0.55;
#endif
  // the crossfade halves the contrast mid-way: restore it
  slope *= 1.0 / sqrt(w0 * w0 + (1.0 - w0) * (1.0 - w0));
  // far away the ripples average out to a calmer sheen
  slope *= mix(1.0, 0.45, smoothstep(40.0, 260.0, dist));

  // ---- standing waves (arcs downstream of rocks)
  vec2 fdir = speed > 0.01 ? flow / speed : vec2(0.0);
  float wph = rb.w * 6.2832 + (sl.x + sl.y) * 1.1 + (patchN - 0.5) * 3.0; // ripples break the crests up
  slope += fdir * rb.z * 0.22 * sin(wph);
  float crest = rb.z * smoothstep(0.55, 1.0, cos(wph));

  // ---- interactive sim (fades at the window rim)
  vec2 suv = (vWP.xz - uSimWin.xy) * uSimWin.z;
  vec2 se = min(suv, 1.0 - suv);
  float simW = uSimWin.w * smoothstep(0.0, 0.12, min(se.x, se.y));
  float simFoam = 0.0;
  float relief = 0.0;
  if (simW > 0.0) {
    vec4 sim = texture(tSim, suv);
    vec2 ss = (sim.rg - 0.502) * 0.5 * simW;
    slope += ss;
    relief = clamp(-dot(ss, V.xz), -0.1, 0.2);
    simFoam = sim.b * simW;
  }

  // ---- plunge pool: boiling rings around where the fall lands (always on, even far from the sim)
  vec2 pq = vWP.xz - uPlunge.xy;
  float pd = length(pq);
  float boil = exp(-pd * pd / (uPlunge.z * uPlunge.z)) * uPlunge.w;
  slope += (pq / max(pd, 0.1)) * cos(pd * 3.2 - uTime * 7.0) * 0.12 * exp(-pd / 3.5) * uPlunge.w;

  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  float NdV = max(dot(N, V), 0.0);

  // ---- reflection: sky overhead, canyon walls toward the horizon
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  vec3 sky = mix(uHorizon, uZenith, smoothstep(0.05, 0.75, R.y));
  vec3 wall = vec3(0.15, 0.14, 0.125) * (uHemiSky * 0.75 + uSunLight * 0.1);
  vec3 refl = mix(wall, sky, smoothstep(0.3, 0.8, R.y));
  float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
  float sunLit = canyonSun(vWP.xz, uSunDir);
  float sp = max(dot(R, uSunDir), 0.0);
#if DETAIL > 0
  vec3 glint = uSunLight * (pow(sp, 1400.0) * 9.0 + pow(sp, 90.0) * 0.12) * sunLit;
#else
  vec3 glint = uSunLight * (pow(sp, 500.0) * 5.0 + pow(sp, 60.0) * 0.1) * sunLit;
#endif
  // far away the sparkles would merge into glitter: keep the sheen, drop the sparkle
  glint *= mix(1.0, 0.1, smoothstep(12.0, 80.0, dist));

  // ---- the water body: absorption along the view path through it (fake refraction)
  float path = depth / max(NdV, 0.2);
  vec3 absorb = exp(-path * vec3(0.42, 0.15, 0.12));
  float T = clamp(dot(absorb, vec3(0.3, 0.45, 0.25)), 0.0, 1.0);
  vec3 scatter = vec3(0.02, 0.05, 0.047) * (uHemiSky * 0.85 + uSunLight * 0.2 * sunLit);
  // corruption: the river runs colder and more milky
  scatter = mix(scatter, vec3(0.06, 0.07, 0.08) * (uHemiSky + 0.2), uCorruption * 0.35);
  float a = 1.0 - T * (1.0 - F);
  // light gathered by the sim's ripple faces: keeps wakes and rings readable in the canyon's shade,
  // where there is little but dark wall to reflect
  vec3 lift = (uHemiSky * 0.3 + uSunLight * 0.06 * sunLit) * max(relief, 0.0);
  vec3 col = lift + scatter * (1.0 - T) * (1.0 - F) + refl * F + glint;
#ifdef REFRACT
  if (uRefrOn > 0.5) {
    // the actual scene behind the surface, bent by the ripples and tinted by the path
    vec2 ruv = gl_FragCoord.xy * uInvRes + slope * 0.04 * min(depth, 1.2) / max(dist * 0.06, 1.0);
    vec3 bed = texture(tRefr, ruv).rgb;
    col += bed * absorb * (1.0 - F);
    a = 1.0;
  }
#endif

  // ---- foam: whitewater + shore line + standing-wave crests + sim + plunge boil, broken up by
  // flow-advected noise so it streams with the current
  vec2 fuv = vWP.xz * 0.19;
  float fn = mix(texture(tNoise, fuv - fl * 0.19 * p1 + 0.5).g, texture(tNoise, fuv - fl * 0.19 * p0).g, w0);
  float fine = texture(tNoise, vWP.xz * 0.9 - flow * uTime * 0.9).a;
  float shore = ra.g * 8.0;
  float shoreFoam = (1.0 - smoothstep(0.0, 0.12 + 0.45 * fn, shore)) * smoothstep(0.45, 0.85, fn + fine * 0.45) * 0.5;
  float white = smoothstep(0.3, 0.75, ra.b * (0.45 + fn + fine * 0.35));
  float foam = clamp(white + shoreFoam + crest * 0.14 * fn + smoothstep(0.22, 0.85, simFoam * (0.35 + fn + fine * 0.5)) * 0.8 + smoothstep(0.3, 1.0, boil * (0.25 + fn + fine * 0.5)) * 0.8, 0.0, 1.0);
  foam *= smoothstep(0.0, 0.05, depth);
  vec3 foamCol = vec3(0.92, 0.95, 0.96) * (uHemiSky * 0.9 + uSunLight * (0.15 + 0.35 * sunLit) * max(uSunDir.y, 0.0));
  col = mix(col, foamCol, foam * 0.85);
  a = mix(a, 1.0, foam * 0.85);

  // canyon stars glinting on the water at night
  col += vec3(0.55, 0.78, 1.0) * uCanyonStars * pow(texture(tNoise, vWP.xz * 0.7 + slope * 0.4).a, 16.0) * (F + 0.1) * 3.0;
  // soft waterline: no hard seam where the surface meets the bank
  a *= smoothstep(0.0, 0.06, depth);

  gl_FragColor = vec4(min(col / max(a, 0.002), vec3(12.0)), a);
  #include <fog_fragment>
  gl_FragColor.rgb *= gl_FragColor.a; // premultiplied
}`;

/** strip trimmed per row to the wet range (+ a margin), in 2 m rows along the canyon */
function riverGeometry(field: RiverField) {
  const pos: number[] = [], idx: number[] = [];
  const across = 24;
  const step = 2;
  const NT = RF.NT, DT = (RF.T1 - RF.T0) / NT;
  let row = 0;
  for (let z = RF.Z0; z <= RF.Z1; z += step, row++) {
    const j = Math.max(0, Math.min(RF.NZ - 1, Math.round((z - RF.Z0) / ((RF.Z1 - RF.Z0) / RF.NZ) - 0.5)));
    // wet range over this row and its neighbours (rows are 2 m apart, cells 0.46 m)
    let lo = Infinity, hi = -Infinity;
    for (let jj = Math.max(0, j - 3); jj <= Math.min(RF.NZ - 1, j + 3); jj++)
      for (let i = 0; i < NT; i++)
        if (field.depth[jj * NT + i] > 0) {
          const t = RF.T0 + (i + 0.5) * DT;
          lo = Math.min(lo, t);
          hi = Math.max(hi, t);
        }
    if (lo > hi) lo = hi = 0;
    lo = Math.max(RF.T0, lo - 1.2);
    hi = Math.min(RF.T1, hi + 1.2);
    const cx = canyonCenterX(z);
    for (let i = 0; i <= across; i++) pos.push(cx + lo + ((hi - lo) * i) / across, RIVER_SURFACE, z);
    if (row > 0) {
      const a = (row - 1) * (across + 1), b = row * (across + 1);
      for (let i = 0; i < across; i++) idx.push(a + i, b + i, a + i + 1, a + i + 1, b + i, b + i + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export interface RiverSurface {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  setSim(tex: THREE.Texture, origin: THREE.Vector2, size: number, strength: number): void;
  dispose(): void;
}

export function buildRiverSurface(q: QualitySettings, field: RiverField, plunge: THREE.Vector4): RiverSurface {
  const detail = q.level === 'low' ? 0 : q.level === 'medium' ? 1 : 2;
  const refract = q.level === 'high' || q.level === 'ultra';
  const uniforms: Record<string, THREE.IUniform> = {
    ...fogUniforms(),
    tRiverA: { value: field.texA },
    tRiverB: { value: field.texB },
    tNormal: { value: getWaterNormalTexture() },
    tNoise: { value: getNoiseTexture() },
    tSim: { value: null },
    uSimWin: { value: new THREE.Vector4(0, 0, 1 / 48, 0) },
    uPlunge: { value: plunge },
    uTime: U.uTime,
    uCorruption: U.uCorruption,
    uCanyonStars: U.uCanyonStars,
    uDaylight: U.uDaylight,
    uSunDir: U.uSunDir,
    uSunLight: E.uSunLight,
    uGlow: E.uGlow,
    uZenith: E.uZenith,
    uHorizon: E.uHorizon,
    uHemiSky: E.uHemiSky,
  };
  if (refract) {
    uniforms.tRefr = { value: null };
    uniforms.uInvRes = { value: new THREE.Vector2(1, 1) };
    uniforms.uRefrOn = { value: 0 };
  }
  const material = new THREE.ShaderMaterial({
    defines: { DETAIL: detail, ...(refract ? { REFRACT: '' } : {}) },
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    fog: true,
  });
  const mesh = new THREE.Mesh(riverGeometry(field), material);
  mesh.name = 'river';
  mesh.renderOrder = 2;

  let tex: THREE.FramebufferTexture | null = null;
  if (refract) {
    // grab what is already drawn (opaque scene) into a texture just before the river draws: one copy
    // per frame, only in the main scene pass (not depth/override passes)
    let last = -1;
    mesh.onBeforeRender = (renderer, _scene, _camera, _geo, mat) => {
      if (mat !== material) return;
      const rt = renderer.getRenderTarget();
      const frame = renderer.info.render.frame;
      if (frame === last) return;
      last = frame;
      const w = rt ? rt.width : renderer.domElement.width;
      const h = rt ? rt.height : renderer.domElement.height;
      const type = rt ? rt.texture.type : THREE.UnsignedByteType;
      if (rt && (rt.samples ?? 0) > 0) {
        uniforms.uRefrOn.value = 0; // can't copy from a multisampled target
        return;
      }
      if (!tex || tex.image.width !== w || tex.image.height !== h || tex.type !== type) {
        tex?.dispose();
        tex = new THREE.FramebufferTexture(w, h);
        tex.type = type;
        uniforms.tRefr.value = tex;
        uniforms.uInvRes.value.set(1 / w, 1 / h);
      }
      renderer.copyFramebufferToTexture(tex);
      uniforms.uRefrOn.value = 1;
    };
  }

  return {
    mesh,
    material,
    setSim(tex, origin, size, strength) {
      uniforms.tSim.value = tex;
      uniforms.uSimWin.value.set(origin.x, origin.y, 1 / size, strength);
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
      tex?.dispose();
    },
  };
}
