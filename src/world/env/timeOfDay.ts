// TIME OF DAY: keyframed palette + astronomical-ish sun/moon path.
// Colours are authored in sRGB hex and converted to linear by THREE.Color.
// Key hours (from the GDD): 5.5 blue hour · 6.8 sunrise (amber) · 12 day · 18.5 sunset · 21 night.
import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';

export interface SkyState {
  hour: number;
  sunDir: THREE.Vector3; // toward the sun (may be below the horizon)
  moonDir: THREE.Vector3;
  lightDir: THREE.Vector3; // direction toward the active key light (sun, or moon at night)
  lightColor: THREE.Color;
  lightIntensity: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  glow: THREE.Color; // sun halo / in-scatter colour
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fogColor: THREE.Color;
  fogDensity: number;
  cloudLit: THREE.Color;
  cloudShade: THREE.Color;
  stars: number; // 0..1
  daylight: number; // 0 night .. 1 day
  sunDisc: number; // visible sun disc brightness
  godRays: number; // suggested god-ray weight
  mist: number; // valley mist density multiplier (mornings are mistier)
}

interface Key {
  h: number;
  zenith: number;
  horizon: number;
  glow: number;
  light: number;
  li: number;
  hemiSky: number;
  hemiGround: number;
  hi: number;
  fog: number;
  fd: number;
  cloudLit: number;
  cloudShade: number;
  stars: number;
  rays: number;
  mist: number;
}

// prettier-ignore
const KEYS: Key[] = [
  { h: 0,    zenith: 0x040814, horizon: 0x0d1729, glow: 0x16233a, light: 0x8eaadf, li: 2.6, hemiSky: 0x5a70a6, hemiGround: 0x07090c, hi: 2.2, fog: 0x0b1322, fd: 0.0015, cloudLit: 0x2a3550, cloudShade: 0x0b1020, stars: 1, rays: 0, mist: 1.3 },
  { h: 4.6,  zenith: 0x060b1c, horizon: 0x141f38, glow: 0x1d2a48, light: 0x8eaadf, li: 2.2, hemiSky: 0x5a70a6, hemiGround: 0x08090d, hi: 2.0, fog: 0x0f182c, fd: 0.0016, cloudLit: 0x2d3858, cloudShade: 0x0c1222, stars: 0.95, rays: 0, mist: 1.5 },
  { h: 5.5,  zenith: 0x1a2c55, horizon: 0x6d7fa8, glow: 0xe0a092, light: 0x8ea6dc, li: 0.9, hemiSky: 0x5670a6, hemiGround: 0x15161e, hi: 1.45, fog: 0x4b5e88, fd: 0.0019, cloudLit: 0xb08a9a, cloudShade: 0x2e3858, stars: 0.4, rays: 0.05, mist: 1.8 },
  { h: 6.15, zenith: 0x2d5590, horizon: 0xc9a2a0, glow: 0xffaa6a, light: 0xff9e62, li: 0.9, hemiSky: 0x7a90ba, hemiGround: 0x241c18, hi: 1.05, fog: 0x7d8bac, fd: 0.0019, cloudLit: 0xffb48a, cloudShade: 0x4a4e6c, stars: 0.06, rays: 0.25, mist: 1.8 },
  { h: 6.8,  zenith: 0x4677b4, horizon: 0xdcc2ae, glow: 0xffbc72, light: 0xffb36a, li: 2.6, hemiSky: 0x8ea7cc, hemiGround: 0x3a2a1e, hi: 0.78, fog: 0x97a4be, fd: 0.0016, cloudLit: 0xffd2a4, cloudShade: 0x6e7088, stars: 0, rays: 0.55, mist: 1.5 },
  { h: 7.7,  zenith: 0x5389cc, horizon: 0xe3d5c4, glow: 0xffdcaa, light: 0xffd096, li: 3.0, hemiSky: 0x9ab6dc, hemiGround: 0x3c3024, hi: 0.82, fog: 0xa4b4c9, fd: 0.0013, cloudLit: 0xfff0da, cloudShade: 0x8a92a8, stars: 0, rays: 0.45, mist: 1.1 },
  { h: 9.5,  zenith: 0x4a83d0, horizon: 0xbad0e6, glow: 0xfff0d8, light: 0xffeedc, li: 3.3, hemiSky: 0xa6c2e6, hemiGround: 0x3e3428, hi: 0.88, fog: 0xa2b8d2, fd: 0.0011, cloudLit: 0xffffff, cloudShade: 0x9eaac0, stars: 0, rays: 0.3, mist: 0.7 },
  { h: 12.5, zenith: 0x3f7bd0, horizon: 0xb2cbe6, glow: 0xfff6ea, light: 0xfff4e8, li: 3.5, hemiSky: 0xa8c6ea, hemiGround: 0x40372a, hi: 0.9, fog: 0xa0b9d6, fd: 0.001, cloudLit: 0xffffff, cloudShade: 0xa4b0c6, stars: 0, rays: 0.25, mist: 0.55 },
  { h: 15.5, zenith: 0x4580cc, horizon: 0xbccfe2, glow: 0xffeed4, light: 0xffeacc, li: 3.3, hemiSky: 0xa6c0e2, hemiGround: 0x403428, hi: 0.88, fog: 0xa6bad0, fd: 0.0011, cloudLit: 0xfffaf0, cloudShade: 0xa0a8bc, stars: 0, rays: 0.3, mist: 0.6 },
  { h: 17.4, zenith: 0x4f7cbe, horizon: 0xe6c6a0, glow: 0xffc27c, light: 0xffc27c, li: 2.9, hemiSky: 0x98aed0, hemiGround: 0x44301f, hi: 0.8, fog: 0xb0b2ba, fd: 0.0013, cloudLit: 0xffdcae, cloudShade: 0x8a8498, stars: 0, rays: 0.5, mist: 0.7 },
  { h: 18.5, zenith: 0x34508c, horizon: 0xf0925a, glow: 0xff8240, light: 0xff8a48, li: 2.1, hemiSky: 0x878eb2, hemiGround: 0x3a2418, hi: 0.68, fog: 0xa48c94, fd: 0.0016, cloudLit: 0xff9a64, cloudShade: 0x5a4a6a, stars: 0, rays: 0.65, mist: 0.9 },
  { h: 19.25, zenith: 0x1a2752, horizon: 0xae6276, glow: 0xd05a5a, light: 0xc0728a, li: 1.3, hemiSky: 0x4a5282, hemiGround: 0x1a1418, hi: 1.2, fog: 0x4e4a6c, fd: 0.0018, cloudLit: 0xc06878, cloudShade: 0x2a2a48, stars: 0.2, rays: 0.1, mist: 1.0 },
  { h: 20.1, zenith: 0x0c1636, horizon: 0x2f3c66, glow: 0x4c3a5c, light: 0x7c94cc, li: 1.6, hemiSky: 0x52659c, hemiGround: 0x0b0b10, hi: 1.7, fog: 0x1e2642, fd: 0.0017, cloudLit: 0x3a3c5c, cloudShade: 0x101428, stars: 0.75, rays: 0, mist: 1.1 },
  { h: 21,   zenith: 0x050a1a, horizon: 0x111c34, glow: 0x18243e, light: 0x8eaadf, li: 2.6, hemiSky: 0x586ea4, hemiGround: 0x07090c, hi: 2.2, fog: 0x0d1729, fd: 0.0015, cloudLit: 0x2b3654, cloudShade: 0x0b1020, stars: 1, rays: 0, mist: 1.2 },
  { h: 24,   zenith: 0x040814, horizon: 0x0d1729, glow: 0x16233a, light: 0x8eaadf, li: 2.6, hemiSky: 0x5a70a6, hemiGround: 0x07090c, hi: 2.2, fog: 0x0b1322, fd: 0.0015, cloudLit: 0x2a3550, cloudShade: 0x0b1020, stars: 1, rays: 0, mist: 1.3 },
];

const _a = new THREE.Color();
const _b = new THREE.Color();
function mixHex(out: THREE.Color, a: number, b: number, t: number) {
  _a.setHex(a);
  _b.setHex(b);
  return out.copy(_a).lerp(_b, t);
}

/** Sun direction for an hour. Astronomical sunrise ≈ 5.95, sunset ≈ 19.1; at 6.8 the sun clears the eastern peaks. */
export function sunDirection(hour: number, out = new THREE.Vector3()) {
  const s = ((hour - 12.525) / 6.575) * (Math.PI / 2);
  const maxElev = THREE.MathUtils.degToRad(62);
  // east (+X) in the morning, south (+Z) at noon, west (-X) in the evening
  out.set(-Math.sin(s), Math.cos(s) * Math.sin(maxElev), Math.cos(s) * Math.cos(maxElev) + 0.18);
  return out.normalize();
}

export function createSkyState(): SkyState {
  return {
    hour: 7,
    sunDir: new THREE.Vector3(0, 1, 0),
    moonDir: new THREE.Vector3(0, 1, 0),
    lightDir: new THREE.Vector3(0, 1, 0),
    lightColor: new THREE.Color(),
    lightIntensity: 1,
    zenith: new THREE.Color(),
    horizon: new THREE.Color(),
    glow: new THREE.Color(),
    hemiSky: new THREE.Color(),
    hemiGround: new THREE.Color(),
    hemiIntensity: 1,
    fogColor: new THREE.Color(),
    fogDensity: 0.002,
    cloudLit: new THREE.Color(),
    cloudShade: new THREE.Color(),
    stars: 0,
    daylight: 1,
    sunDisc: 1,
    godRays: 0,
    mist: 1,
  };
}

const _tmp = new THREE.Vector3();
/** Evaluate the palette + celestial directions for an hour (wraps to 0..24). */
export function evaluateSky(hour: number, s: SkyState): SkyState {
  const h = ((hour % 24) + 24) % 24;
  s.hour = h;
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
  const k0 = KEYS[i], k1 = KEYS[i + 1];
  const raw = clamp((h - k0.h) / Math.max(1e-4, k1.h - k0.h));
  const t = raw * raw * (3 - 2 * raw);
  mixHex(s.zenith, k0.zenith, k1.zenith, t);
  mixHex(s.horizon, k0.horizon, k1.horizon, t);
  mixHex(s.glow, k0.glow, k1.glow, t);
  mixHex(s.lightColor, k0.light, k1.light, t);
  mixHex(s.hemiSky, k0.hemiSky, k1.hemiSky, t);
  mixHex(s.hemiGround, k0.hemiGround, k1.hemiGround, t);
  mixHex(s.fogColor, k0.fog, k1.fog, t);
  mixHex(s.cloudLit, k0.cloudLit, k1.cloudLit, t);
  mixHex(s.cloudShade, k0.cloudShade, k1.cloudShade, t);
  const L = (a: number, b: number) => a + (b - a) * t;
  s.lightIntensity = L(k0.li, k1.li);
  s.hemiIntensity = L(k0.hi, k1.hi);
  s.fogDensity = L(k0.fd, k1.fd);
  s.stars = L(k0.stars, k1.stars);
  s.godRays = L(k0.rays, k1.rays);
  s.mist = L(k0.mist, k1.mist);

  sunDirection(h, s.sunDir);
  // moon rides roughly opposite the sun, tilted south & high
  s.moonDir.copy(s.sunDir).negate().add(_tmp.set(0.1, 0.62, 0.34)).normalize();
  s.daylight = smoothstep(-0.12, 0.22, s.sunDir.y);
  s.sunDisc = smoothstep(-0.03, 0.02, s.sunDir.y);

  // key light: the sun (kept a few degrees above the horizon during twilight so the glowing
  // sky still models the forms), cross-fading to the moon at night
  const sunLift = _tmp.copy(s.sunDir);
  if (sunLift.y < 0.1) {
    sunLift.y = 0.1;
    sunLift.normalize();
  }
  const sunWeight = smoothstep(-0.2, -0.03, s.sunDir.y);
  s.lightDir.copy(s.moonDir).lerp(sunLift, sunWeight).normalize();
  return s;
}
