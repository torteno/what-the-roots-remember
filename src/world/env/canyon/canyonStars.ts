// CANYON STARS: thousands of glowing silver flower clusters strung along silver vines on both
// canyon walls ("as though the canyon had grown its own stars"). Driven by U.uCanyonStars: the
// bloom spreads outward from where the Mother Tree's vines reach the rim (near the overlook),
// flowers twinkle, and their HDR emissive is tuned for bloom.
import * as THREE from 'three';
import { CANYON, canyonCenterX, canyonWallX, heightAt } from '../../layout';
import { mulberry32 } from '../../../core/math';
import type { QualitySettings } from '../../../core/quality';
import { U } from '../../uniforms';

const SOURCE = new THREE.Vector3(0, -2, -10); // x filled in below (west rim at the overlook)

const starVert = /* glsl */ `
attribute vec4 aSeed; // x twinkle phase, y reveal threshold, z size, w hue
uniform float uTime, uStars, uPixel;
varying float vA;
varying float vHue;
varying float vTw;
void main() {
  float reveal = smoothstep(aSeed.y, aSeed.y + 0.08, uStars * 1.12);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.65 + 0.35 * sin(uTime * (1.2 + aSeed.x * 2.5) + aSeed.x * 40.0);
  vTw = tw;
  vA = reveal;
  vHue = aSeed.w;
  float sz = (0.55 + aSeed.z * 0.9) * uPixel / -mv.z;
  gl_PointSize = reveal > 0.001 ? clamp(sz * (0.6 + 0.4 * reveal), 1.6, 42.0) : 0.0;
  // fade with distance haze
  vA *= exp(-max(-mv.z - 60.0, 0.0) * 0.0016);
}`;

const starFrag = /* glsl */ `
uniform float uDaylight, uCorruption;
varying float vA;
varying float vHue;
varying float vTw;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float petals = 0.55 + 0.45 * cos(a * 5.0 + vHue * 6.0);
  float flower = smoothstep(petals * 0.62, petals * 0.62 - 0.12, r);
  float core = smoothstep(0.22, 0.0, r);
  float halo = exp(-r * 3.2) * 0.55;
  vec3 silver = mix(vec3(0.82, 0.92, 1.0), vec3(0.62, 0.95, 1.0), vHue);
  float night = 1.0 - uDaylight * 0.72;
  vec3 c = silver * (flower * 2.4 + core * 3.5 + halo * 1.4) * vTw * night * 1.3;
  float alpha = vA * clamp(flower + core + halo, 0.0, 1.0);
  gl_FragColor = vec4(c * vA, 0.0); // additive (premultiplied with zero alpha)
}`;

const vineVert = /* glsl */ `
attribute float aReveal;
uniform float uStars;
varying float vA;
void main() {
  vA = smoothstep(aReveal, aReveal + 0.06, uStars * 1.12);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vA *= exp(-max(-mv.z - 50.0, 0.0) * 0.002);
  gl_Position = projectionMatrix * mv;
}`;
const vineFrag = /* glsl */ `
uniform float uDaylight, uTime;
varying float vA;
void main() {
  float night = 1.0 - uDaylight * 0.75;
  gl_FragColor = vec4(vec3(0.5, 0.78, 0.9) * vA * night * 0.9, 0.0);
}`;

export function buildCanyonStars(q: QualitySettings) {
  const rnd = mulberry32(777);
  SOURCE.x = canyonWallX(-10, -2, 'west');
  const maxD = 420;
  const target = Math.floor(7000 * Math.max(0.45, q.particles));
  const pos: number[] = [];
  const seed: number[] = [];
  const vinePos: number[] = [];
  const vineRev: number[] = [];
  const wallPoint = (z: number, y: number, side: 'west' | 'east', out: THREE.Vector3) => {
    const x = canyonWallX(z, y, side);
    const cx = canyonCenterX(z);
    const dir = Math.sign(cx - x);
    // nudge slightly out of the rock toward the canyon centre
    out.set(x + dir * 0.35, Math.max(y, heightAt(x + dir * 0.35, z) + 0.15), z);
    return out;
  };
  const p = new THREE.Vector3();
  const prev = new THREE.Vector3();
  while (pos.length / 3 < target) {
    // one vine: starts at the rim, wanders down the wall, flowers cluster along it
    const side: 'west' | 'east' = rnd() < 0.55 ? 'west' : 'east';
    let z = (rnd() * 2 - 1) * (rnd() < 0.6 ? 170 : 330);
    const rimY = side === 'west' ? -2 : Math.min(18, heightAt(canyonCenterX(z) + CANYON.topHalfWidth - 2, z) - 2);
    let y = rimY - rnd() * 6;
    const floorY = -92 + rnd() * 3;
    let first = true;
    const steps = 18 + Math.floor(rnd() * 26);
    const stepY = (y - floorY) / steps;
    for (let s = 0; s < steps; s++) {
      wallPoint(z, y, side, p);
      const reveal = Math.min(0.98, p.distanceTo(SOURCE) / maxD + rnd() * 0.06);
      if (!first) {
        vinePos.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
        vineRev.push(reveal, reveal);
      }
      first = false;
      prev.copy(p);
      // flower cluster
      const n = rnd() < 0.6 ? 3 + Math.floor(rnd() * 6) : 0;
      for (let k = 0; k < n; k++) {
        const fz = z + (rnd() - 0.5) * 2.4;
        const fy = y + (rnd() - 0.5) * 2.0;
        wallPoint(fz, fy, side, p);
        pos.push(p.x, p.y, p.z);
        seed.push(rnd(), reveal + rnd() * 0.05, rnd(), rnd());
      }
      y -= stepY * (0.6 + rnd() * 0.8);
      z += (rnd() - 0.5) * 4;
      if (y < floorY) break;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
  g.computeBoundingSphere();
  const blend = {
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  } as const;
  const starMat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uStars: U.uCanyonStars, uDaylight: U.uDaylight, uCorruption: U.uCorruption, uPixel: { value: 900 } },
    vertexShader: starVert,
    fragmentShader: starFrag,
    ...blend,
  });
  const stars = new THREE.Points(g, starMat);
  stars.name = 'canyonStars';
  stars.renderOrder = 5;
  const vg = new THREE.BufferGeometry();
  vg.setAttribute('position', new THREE.Float32BufferAttribute(vinePos, 3));
  vg.setAttribute('aReveal', new THREE.Float32BufferAttribute(vineRev, 1));
  vg.computeBoundingSphere();
  const vines = new THREE.LineSegments(
    vg,
    new THREE.ShaderMaterial({ uniforms: { uStars: U.uCanyonStars, uDaylight: U.uDaylight, uTime: U.uTime }, vertexShader: vineVert, fragmentShader: vineFrag, ...blend }),
  );
  vines.name = 'canyonVines';
  const group = new THREE.Group();
  group.name = 'canyonStarsGroup';
  group.add(vines, stars);
  return {
    group,
    count: pos.length / 3,
    /** keep point sizes resolution independent */
    setViewportHeight(h: number) {
      starMat.uniforms.uPixel.value = h * 1.1;
    },
  };
}
