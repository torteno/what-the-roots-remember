// The Lantern Grove: the Council's Silver Festival, built procedurally into the clearing found by findSite().
// Stage + silver effigy of the Mother Tree, bonfire, food stalls, game booths, the Gratitude Wall, the Ledger,
// perimeter lantern poles with bulb strings, bunting and slogan banners, an entrance arch, the festival floor
// and drifting spores. Shares the village's hero materials (one draw call per material), with its own glow
// materials so the festival lights can come up on cue.
import * as THREE from 'three';
import { mulberry32 } from '../../core/math';
import { Buckets, type MatKey } from '../../world/hero/common/buckets';
import { MeshBuilder } from '../../world/hero/common/builder';
import { createGlowMaterial, heroMaterials, type GlowMaterial, type HeroMaterials } from '../../world/hero/common/materials';
import type { LightSource } from '../../world/hero/common/lights';
import { softDotTexture } from '../../world/hero/common/textures';
import { U } from '../../world/uniforms';
import type { CollisionWorld, Blocker, Walkable } from '../../world/collision';
import type { FestSite } from '../site';
import { V3 } from '../site';
import { B } from '../text';
import { Frame, ball, banner, bulb, catenary, cup, cylinder, noClip, quad, stone } from './kit';
import { bannerAtlas, groundTexture, lightMapTexture, notesTexture, petalTexture, signAtlas, type Atlas, type GlowSpot } from './textures';
import { MeshGround } from './ground';
import { dressRoad, roadRibbon } from './road';

export type StallId = 'cakes' | 'nuts' | 'drinks' | 'tea';
export type BoothId = 'drums' | 'toss' | 'tug';

export interface Spot {
  pos: THREE.Vector3;
  yaw: number;
}

export interface Grove {
  group: THREE.Group;
  /** hero materials with the festival's own glow materials (for the carriage) */
  mats: HeroMaterials;
  sources: LightSource[];
  /** 0..1: festival bulbs, banners' silver ink, fire (for the arrival reveal) */
  setLit(k: number): void;
  lit: number;
  /** the effigy's silver threads (0..2) */
  setEffigy(k: number): void;
  /** silver flame in the release brazier (0 = cold) */
  setBrazier(k: number): void;
  anchors: {
    podium: Spot;
    stageTop: number;
    brazier: THREE.Vector3;
    brazierStand: Spot;
    stall: Record<StallId, { vendor: Spot; customer: Spot; counter: THREE.Vector3 }>;
    booth: Record<BoothId, { host: Spot; play: Spot; centre: THREE.Vector3; frame: Frame }>;
    baskets: THREE.Vector3[];
    /** the hanging baskets, each in a group pivoted at the beam (local x = along the beam) */
    swing: THREE.Group[];
    /** the vine of the tug booth (local x = along the vine), at rest between its posts */
    vine: THREE.Group;
    tugEnds: [THREE.Vector3, THREE.Vector3];
    drums: THREE.Vector3[];
    wall: { read: Spot; pin: THREE.Vector3; frame: Frame };
    ledger: { clerk: Spot; stand: Spot; book: THREE.Vector3 };
    seats: Spot[];
    crowd: Spot[];
    effigyTop: THREE.Vector3;
    arch: Spot;
    /** road fraction of the grove's entrance arch, and of the three slogan arches on the way */
    archT: number;
    roadArches: number[];
  };
  dispose(): void;
}

const GLOW = {
  amber: [2.4, 1.45, 0.55],
  violet: [1.55, 0.85, 2.6],
  silver: [1.7, 2.1, 2.6],
  moss: [0.45, 1.8, 1.45],
} as const;

/** fire: additive crossed planes, colours as uniforms so the same shader does the bonfire and the silver brazier */
function fireMaterial(a: THREE.Color, b: THREE.Color, gain: number) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uTime: U.uTime, uPhase: { value: 0 }, uA: { value: a }, uB: { value: b }, uGain: { value: gain } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uPhase, uGain; uniform vec3 uA, uB; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      void main(){
        vec2 uv = vUv; float t = uTime * 2.0 + uPhase;
        float nn = n(vec2(uv.x * 4.0, uv.y * 3.0 - t * 1.5)) * 0.6 + n(vec2(uv.x * 9.0, uv.y * 6.0 - t * 2.6)) * 0.4;
        float w = (0.5 - abs(uv.x - 0.5)) * 2.0;
        float shape = smoothstep(0.0, 0.5, w - uv.y * 0.8 + nn * 0.5 - 0.15);
        shape *= smoothstep(1.0, 0.2, uv.y) * smoothstep(0.0, 0.06, uv.y);
        vec3 c = mix(uA, uB, shape);
        gl_FragColor = vec4(c * shape * uGain, shape * min(uGain, 1.0));
      }`,
  });
}

/** drifting spores / fireflies over the grove (shader-animated points) */
function sporeField(c: THREE.Vector3, R: number, ground: (x: number, z: number) => number, n: number) {
  const rnd = mulberry32(4242);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), ph = new Float32Array(n);
  const pal = [new THREE.Color(0.75, 0.9, 1.0), new THREE.Color(0.7, 0.55, 1.0), new THREE.Color(0.45, 1.0, 0.85), new THREE.Color(1.0, 0.8, 0.45)];
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * (R + 6);
    const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
    pos[i * 3] = x;
    pos[i * 3 + 1] = ground(x, z) + 0.6 + rnd() * rnd() * 8;
    pos[i * 3 + 2] = z;
    const k = pal[Math.floor(rnd() * pal.length)];
    col.set([k.r, k.g, k.b], i * 3);
    ph[i] = rnd() * 100;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
  const lit = { value: 0 };
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: U.uTime, uMap: { value: softDotTexture() }, uLit: lit, uScale: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float aPh; attribute vec3 color; uniform float uTime, uScale; varying vec3 vCol; varying float vA;
      void main(){
        vec3 p = position;
        float t = uTime * 0.35 + aPh;
        p += vec3(sin(t * 1.1) * 0.9, sin(t * 0.7 + aPh) * 0.6, cos(t * 0.9) * 0.9);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.55 + 0.45 * sin(uTime * 2.3 + aPh * 7.0);
        vA = tw;
        vCol = color;
        gl_PointSize = uScale * (26.0 + 18.0 * tw) / max(1.0, -mv.z);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform float uLit; varying vec3 vCol; varying float vA;
      void main(){ float a = texture2D(uMap, gl_PointCoord).a * texture2D(uMap, gl_PointCoord).r; gl_FragColor = vec4(vCol * 1.8 * a * vA * uLit, a * vA * uLit); }`,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  pts.userData.noCameraClip = true;
  return { pts, lit };
}

export function buildGrove(world: { scene: THREE.Scene; heightAt(x: number, z: number): number; collision: CollisionWorld; renderer?: unknown }, site: FestSite, quality: 'low' | 'medium' | 'high' | 'ultra' = 'high'): Grove {
  const { c, R, axis, spots } = site;
  const H = (x: number, z: number) => world.heightAt(x, z);
  const rnd = mulberry32(2026);
  const group = new THREE.Group();
  group.name = 'festival-grove';
  const bk = new Buckets();
  const hm = heroMaterials(1);
  const glow: Record<'amber' | 'violet' | 'silver' | 'moss', GlowMaterial> = {
    amber: createGlowMaterial('amber'),
    violet: createGlowMaterial('violet'),
    silver: createGlowMaterial('silver'),
    moss: createGlowMaterial('moss'),
  };
  const mats: HeroMaterials = { ...hm, glowAmber: glow.amber, glowViolet: glow.violet, glowSilver: glow.silver, glowMoss: glow.moss };
  const blockers: Blocker[] = [];
  const walkables: Walkable[] = [];
  const block = (b: Blocker) => blockers.push(world.collision.addBlocker({ ...b, tag: 'festival' } as Blocker));
  const walk = (w: Walkable) => walkables.push(world.collision.addWalkable({ ...w, tag: 'festival' } as Walkable));
  const circle = (p: THREE.Vector3, r: number, h = 2.5) => block({ kind: 'circle', x: p.x, z: p.z, r, y0: p.y - 1, y1: p.y + h });
  const boxBlock = (f: Frame, lx: number, lz: number, hw: number, hd: number, h = 1.2, y0 = -1) => {
    const p = f.p(lx, 0, lz);
    block({ kind: 'box', cx: p.x, cz: p.z, hw, hd, rot: f.rot, y0: f.o.y + y0, y1: f.o.y + h });
  };
  const sources: LightSource[] = [];
  let litLevel = 0;
  const light = (pos: THREE.Vector3, color: [number, number, number], intensity: number, distance: number, flicker = 0) => {
    const s: LightSource = { pos, color: new THREE.Color(...color), intensity, distance, flicker, enabled: () => litLevel > 0.01 };
    (s as LightSource & { base: number }).base = intensity;
    sources.push(s);
    return s;
  };

  // builders by material
  const W = () => bk.get('wood');
  const Br = () => bk.get('branch');
  const Cl = () => bk.get('cloth');
  const Pl = () => bk.get('plain');
  const St = () => bk.get('stone');
  const Gl = (k: keyof typeof GLOW) => {
    const key = ('glow' + k[0].toUpperCase() + k.slice(1)) as MatKey;
    const b = bk.get(key);
    const col = GLOW[k];
    b.setColor(col[0], col[1], col[2]);
    return b;
  };
  const toCentre = (p: THREE.Vector3) => V3(c.x - p.x, 0, c.z - p.z).normalize();
  const spotOf = (p: THREE.Vector3, face: THREE.Vector3): Spot => ({ pos: V3(p.x, H(p.x, p.z), p.z), yaw: Math.atan2(face.x - p.x, face.z - p.z) });

  /** a pole/post from local (x,z) in frame f, from below ground to height h */
  const post = (f: Frame, x: number, z: number, h: number, r = 0.07, col: [number, number, number] = [0.62, 0.52, 0.42]) => {
    const b = Br();
    b.setColor(...col);
    const foot = f.p(x, 0, z);
    foot.y = Math.min(foot.y, H(foot.x, foot.z)) - 0.4;
    b.log(foot, f.p(x, h, z), r * 1.15, r, 6, true);
  };
  /** a glowing bulb in a little woven cap */
  const lantern = (p: THREE.Vector3, kind: keyof typeof GLOW = 'amber', s = 1) => {
    const b = Br();
    b.setColor(0.5, 0.42, 0.36);
    b.log(p.clone().add(V3(0, 0.26 * s, 0)), p.clone().add(V3(0, 0.12 * s, 0)), 0.012 * s, 0.012 * s, 3, false);
    cylinder(b, new THREE.Matrix4().makeTranslation(p.x, p.y + 0.08 * s, p.z), 0.11 * s, 0.03 * s, 0.07 * s, 6);
    bulb(Gl(kind), p, 0.1 * s, 1.3);
  };
  /** a sign board using the sign atlas (local frame f, centre lx,ly,lz, width w) */
  const signs: { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; d: THREE.Vector3; slot: number }[] = [];
  const sign = (f: Frame, lx: number, ly: number, lz: number, w: number, slot: number) => {
    const h = w / 4;
    const wd = W();
    wd.setColor(0.55, 0.42, 0.32);
    wd.box(f.m(lx, ly, lz - 0.035), w + 0.12, h + 0.12, 0.05, 0.5);
    signs.push({ a: f.p(lx - w / 2, ly - h / 2, lz), b: f.p(lx + w / 2, ly - h / 2, lz), c: f.p(lx + w / 2, ly + h / 2, lz), d: f.p(lx - w / 2, ly + h / 2, lz), slot });
  };
  const banners: { left: THREE.Vector3; right: THREE.Vector3; h: number; slot: number; billow: number }[] = [];
  const hangBanner = (left: THREE.Vector3, right: THREE.Vector3, slot: number, billow = 0.1) => {
    const h = left.distanceTo(right) * (200 / 1024);
    banners.push({ left, right, h, slot, billow });
    // the cord it hangs from (slightly longer than the banner)
    const d = right.clone().sub(left).normalize().multiplyScalar(0.15);
    const b = Br();
    b.setColor(0.4, 0.34, 0.3);
    b.tube(catenary(left.clone().sub(d), right.clone().add(d), 0.12, 8), () => 0.012, { radial: 3 });
  };
  const placards: { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; d: THREE.Vector3; slot: number }[] = [];
  /** a painted board on stakes carrying a slogan (banner atlas, flat) */
  const placard = (f: Frame, lx: number, ly: number, lz: number, w: number, slot: number) => {
    const h = w * (200 / 1024);
    const wd = W();
    wd.setColor(0.32, 0.26, 0.24);
    wd.box(f.m(lx, ly - h * 0.06, lz - 0.03), w + 0.1, h + 0.06, 0.04, 0.5);
    placards.push({ a: f.p(lx - w / 2, ly - h / 2, lz), b: f.p(lx + w / 2, ly - h / 2, lz), c: f.p(lx + w / 2, ly + h / 2, lz), d: f.p(lx - w / 2, ly + h / 2, lz), slot });
  };
  /** silver blooms in a clay pot (the Council's flowers everywhere) */
  const planter = (p: THREE.Vector3, s = 1) => {
    const pl = Pl();
    pl.setColor(0.62, 0.36, 0.24);
    cup(pl, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(new THREE.Matrix4().makeScale(s, s, s)), 0.2, 0.28, 0.36, 10);
    pl.setColor(0.12, 0.09, 0.07);
    const soil = new THREE.CircleGeometry(0.26 * s, 10);
    soil.rotateX(-Math.PI / 2);
    pl.addGeometry(soil, new THREE.Matrix4().makeTranslation(p.x, p.y + 0.32 * s, p.z));
    const br = Br();
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + rnd();
      const top = p.clone().add(V3(Math.cos(a) * 0.12 * s, (0.62 + rnd() * 0.3) * s, Math.sin(a) * 0.12 * s));
      br.setColor(0.35, 0.45, 0.32);
      br.log(p.clone().add(V3(0, 0.3 * s, 0)), top, 0.012 * s, 0.01 * s, 3, false);
      const g = Gl('silver');
      for (let q = 0; q < 5; q++) {
        const qa = (q / 5) * Math.PI * 2;
        ball(g, top.clone().add(V3(Math.cos(qa) * 0.05 * s, 0.01, Math.sin(qa) * 0.05 * s)), 0.04 * s, 0.5);
      }
    }
  };

  // ======================================================================================= festival floor
  const groundTex = groundTexture();
  const petalTex = petalTexture();
  const Rg = R + 4;
  const mesh0 = new MeshGround(H, quality === 'low' ? 2.5 : 1.25);
  let floorGeo: THREE.BufferGeometry;
  {
    const UV: number[] = [], UV1: number[] = [], C: number[] = [];
    floorGeo = mesh0.disc(c.x, c.z, Rg, (x, z, d) => {
      // uv1: the grove's own frame (worn dance ring round the fire); uv: world metres for the petals
      const dx = x - c.x, dz = z - c.z;
      UV1.push(0.5 + (dx * axis.x + dz * axis.z) / (2 * Rg), 0.5 + (dx * -axis.z + dz * axis.x) / (2 * Rg));
      UV.push(x / 5.2, z / 5.2);
      // petals thin out toward the trees and are trodden away round the fire
      const fd = Math.hypot(x - spots.bonfire.x, z - spots.bonfire.z);
      const patch = 0.62 + 0.38 * Math.sin(x * 0.9 + Math.sin(z * 0.7) * 1.7) * Math.cos(z * 0.8);
      C.push(1, 1, 1, patch * THREE.MathUtils.smoothstep(Rg - d, 0, 6) * THREE.MathUtils.smoothstep(fd, 1.8, 4.2));
    });
    floorGeo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    floorGeo.setAttribute('uv1', new THREE.Float32BufferAttribute(UV1, 2));
    floorGeo.setAttribute('color', new THREE.Float32BufferAttribute(C, 4));
  }

  // ======================================================================================= stage
  const deckY = 1.1;
  const stageBase = spots.stage.clone();
  {
    // the clearing rolls a little: lift the deck clear of the highest ground under it
    const probe = new Frame(stageBase, axis);
    let top = -Infinity;
    for (let x = -5.2; x <= 5.2; x += 1.3) for (let z = -3.2; z <= 4.6; z += 1.3) top = Math.max(top, H(probe.p(x, 0, z).x, probe.p(x, 0, z).z));
    stageBase.y = Math.max(stageBase.y, top - 0.3);
  }
  const sf = new Frame(stageBase, axis);
  /** terrain height under a point of the stage, in the stage's own frame */
  const sg = (x: number, z: number) => {
    const p = sf.p(x, 0, z);
    return H(p.x, p.z) - sf.o.y;
  };
  {
    const wd = W();
    // deck: planks on a frame, skirted in cloth
    wd.setColor(0.78, 0.66, 0.54);
    for (let k = 0; k < 12; k++) wd.box(sf.m(0, deckY - 0.06, -2.75 + k * 0.5), 10, 0.1, 0.47, 0.5);
    wd.setColor(0.55, 0.43, 0.33);
    wd.box(sf.m(0, deckY - 0.2, 0), 9.9, 0.2, 5.9, 0.5);
    // skirt: deep violet / cream drapes with a silver hem
    const cl = Cl();
    const drape = (x0: number, z0: number, x1: number, z1: number, n: number) => {
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 1) / n;
        const a = V3(x0 + (x1 - x0) * t0, 0, z0 + (z1 - z0) * t0), b = V3(x0 + (x1 - x0) * t1, 0, z0 + (z1 - z0) * t1);
        cl.setColor(...((i % 2 ? [0.32, 0.2, 0.5] : [0.85, 0.8, 0.7]) as [number, number, number]));
        const bulge = 0.05;
        const nx = (b.z - a.z), nz = -(b.x - a.x);
        const len = Math.hypot(nx, nz) || 1;
        const o = V3((nx / len) * bulge, 0, (nz / len) * bulge);
        quad(cl, sf.p(a.x + o.x, sg(a.x, a.z) - 0.15, a.z + o.z), sf.p(b.x + o.x, sg(b.x, b.z) - 0.15, b.z + o.z), sf.p(b.x, deckY - 0.12, b.z), sf.p(a.x, deckY - 0.12, a.z));
      }
    };
    drape(-5, 3, 5, 3, 10);
    drape(5, 3, 5, -3, 6);
    drape(-5, -3, -5, 3, 6);
    const sv = Gl('silver');
    sv.setColor(1.2, 1.5, 1.8);
    sv.box(sf.m(0, deckY - 0.16, 3.04), 10.1, 0.05, 0.04);
    // steps down to the ground
    wd.setColor(0.7, 0.58, 0.46);
    const drop = deckY - sg(0, 4.6);
    const nSteps = Math.max(2, Math.round(drop / 0.27) - 1);
    const stepRun = 0.42;
    for (let k = 0; k < nSteps; k++) {
      const top = deckY - (drop * (k + 1)) / (nSteps + 1);
      wd.box(sf.m(0, top - 0.75, 3 + k * stepRun + stepRun / 2), 2.4, 1.5, stepRun, 0.5);
    }
    const stairEnd = 3 + nSteps * stepRun + 0.2;
    // back wall posts, front posts, crossbars
    for (const x of [-4.8, -1.6, 1.6, 4.8]) post(sf, x, -2.85, 5.1, 0.12);
    for (const x of [-4.8, 4.8]) post(sf, x, 2.9, 6.25, 0.12);
    const br = Br();
    br.setColor(0.6, 0.5, 0.4);
    br.log(sf.p(-5.1, 5.0, -2.85), sf.p(5.1, 5.0, -2.85), 0.1, 0.1, 6);
    br.log(sf.p(-5.0, 3.95, 2.9), sf.p(5.0, 3.95, 2.9), 0.09, 0.09, 6);
    // backdrop cloth
    cl.setColor(0.16, 0.12, 0.3);
    quad(cl, sf.p(-4.75, deckY, -2.95), sf.p(4.75, deckY, -2.95), sf.p(4.75, 4.85, -2.95), sf.p(-4.75, 4.85, -2.95));
    // silver ribbons down the backdrop
    for (const x of [-4.2, -3.0, 3.0, 4.2]) {
      const g = Gl('silver');
      g.setColor(1.0, 1.3, 1.6);
      g.box(sf.m(x, (deckY + 4.6) / 2, -2.9), 0.06, 4.6 - deckY, 0.02);
    }
    // the Council's emblem on the backdrop: a silver bloom that looks a good deal like a cog
    {
      const g = Gl('silver');
      g.setColor(1.15, 1.45, 1.8);
      const cy = 3.1;
      for (const [r0, w] of [[0.62, 0.035], [0.3, 0.03]] as [number, number][]) {
        const ring: THREE.Vector3[] = [];
        for (let k = 0; k <= 28; k++) ring.push(sf.p(Math.cos((k / 28) * Math.PI * 2) * r0, cy + Math.sin((k / 28) * Math.PI * 2) * r0, -2.88));
        g.tube(ring, () => w, { radial: 4 });
      }
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2 + Math.PI / 2;
        g.log(sf.p(Math.cos(a) * 0.7, cy + Math.sin(a) * 0.7, -2.88), sf.p(Math.cos(a) * 1.08, cy + Math.sin(a) * 1.08, -2.88), 0.085, 0.02, 4, true);
      }
    }
    // the great banner over the front of the stage, above the canopy's edge
    hangBanner(sf.p(-4.55, 6.1, 3.0), sf.p(4.55, 6.1, 3.0), B.stage, 0.06);
    // canopy: striped cloth from the back crossbar to the front crossbar, then a scalloped valance
    const nx = 10, nz = 4;
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const x0 = -5.2 + (10.4 * i) / nx, x1 = -5.2 + (10.4 * (i + 1)) / nx;
        const zA = -2.9 + (5.9 * j) / nz, zB = -2.9 + (5.9 * (j + 1)) / nz;
        const y = (z: number, x: number) => {
          const t = (z + 2.9) / 5.9;
          return 5.05 + (3.98 - 5.05) * t - 0.35 * Math.sin(Math.PI * t) * (0.6 + 0.4 * Math.cos((x / 5.2) * Math.PI * 0.5));
        };
        cl.setColor(...((i % 2 ? [0.3, 0.18, 0.46] : [0.86, 0.82, 0.72]) as [number, number, number]));
        quad(cl, sf.p(x0, y(zB, x0), zB), sf.p(x1, y(zB, x1), zB), sf.p(x1, y(zA, x1), zA), sf.p(x0, y(zA, x0), zA));
      }
    for (let i = 0; i < 16; i++) {
      const x0 = -5.2 + (10.4 * i) / 16, x1 = -5.2 + (10.4 * (i + 1)) / 16;
      cl.setColor(...((i % 2 ? [0.86, 0.82, 0.72] : [0.3, 0.18, 0.46]) as [number, number, number]));
      const a = sf.p(x0, 3.98, 3.0), b = sf.p(x1, 3.98, 3.0), m = sf.p((x0 + x1) / 2, 3.6, 3.02);
      const n = sf.z;
      const ia = cl.v(a.x, a.y, a.z, n.x, 0, n.z), ib = cl.v(b.x, b.y, b.z, n.x, 0, n.z), im = cl.v(m.x, m.y, m.z, n.x, 0, n.z);
      cl.tri(ia, im, ib);
      bulb(Gl(i % 2 ? 'amber' : 'silver'), sf.p(x0 + 0.33, 3.82, 3.08), 0.07);
    }
    // lectern
    wd.setColor(0.6, 0.47, 0.36);
    wd.box(sf.m(0, deckY + 0.44, 1.75), 0.66, 0.88, 0.42, 0.5);
    wd.box(sf.m(0, deckY + 0.91, 1.7, -0.25), 0.8, 0.05, 0.5, 0.5);
    cl.setColor(0.8, 0.85, 0.95);
    quad(cl, sf.p(-0.28, deckY + 0.08, 1.97), sf.p(0.28, deckY + 0.08, 1.97), sf.p(0.28, deckY + 0.8, 1.97), sf.p(-0.28, deckY + 0.8, 1.97));
    // planters at the deck corners, lanterns on the front posts
    planter(sf.p(-4.3, deckY, 2.55), 1.1);
    planter(sf.p(4.3, deckY, 2.55), 1.1);
    planter(sf.p(-1.9, sg(-1.9, 4.1), 4.1), 0.9);
    planter(sf.p(1.9, sg(1.9, 4.1), 4.1), 0.9);
    lantern(sf.p(-4.8, 3.4, 3.1), 'amber', 1.4);
    lantern(sf.p(4.8, 3.4, 3.1), 'amber', 1.4);
    light(sf.p(-2.6, 3.3, 2.0), [1, 0.72, 0.48], 26, 15);
    light(sf.p(2.6, 3.3, 2.0), [1, 0.72, 0.48], 26, 15);
    // collision: solid deck from the ground, walkable on top, a ramp up the steps
    boxBlock(sf, 0, 0, 5, 3, deckY - 0.1, -4);
    for (const x of [-4.8, -1.6, 1.6, 4.8]) {
      const p = sf.p(x, 0, -2.85);
      block({ kind: 'circle', x: p.x, z: p.z, r: 0.18, y0: p.y - 3, y1: p.y + 6 });
    }
    for (const x of [-4.8, 4.8]) {
      const p = sf.p(x, 0, 2.9);
      block({ kind: 'circle', x: p.x, z: p.z, r: 0.16, y0: p.y - 3, y1: p.y + 6 });
    }
    const lp = sf.p(0, 0, 1.75);
    block({ kind: 'circle', x: lp.x, z: lp.z, r: 0.42, y0: sf.o.y + deckY - 0.2, y1: sf.o.y + deckY + 1.3 });
    walk({ kind: 'rect', cx: sf.o.x, cz: sf.o.z, y: sf.o.y + deckY, hw: 5, hd: 3, rot: sf.rot, material: 'wood' });
    const ra = sf.p(0, 0, stairEnd), rb = sf.p(0, 0, 3.0);
    walk({ kind: 'ramp', ax: ra.x, ay: H(ra.x, ra.z), az: ra.z, bx: rb.x, by: sf.o.y + deckY, bz: rb.z, halfWidth: 1.15, material: 'wood' });
  }

  // ======================================================================================= effigy
  const ef = new Frame(spots.effigy, axis);
  const ES = 1.4;
  const E = (x: number, y: number, z: number) => ef.p(x * ES, y * ES, z * ES);
  const effigyTop = E(0, 8.2, 0);
  {
    const br = Br();
    br.setColor(0.72, 0.66, 0.6);
    // roots
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + 0.3;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const r = 0.5 + t * 2.0;
        pts.push(E(Math.cos(a) * r, 0.9 * (1 - t) * (1 - t) - 0.15 * t, Math.sin(a) * r));
      }
      br.tube(pts, (t) => 0.2 * (1 - t) + 0.05, { radial: 6 });
    }
    // woven trunk: strands spiralling up
    for (let k = 0; k < 8; k++) {
      const a0 = (k / 8) * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        const a = a0 + t * 2.4 * (k % 2 ? 1 : -1);
        const r = 0.95 * (1 - t) + 0.38 * t + 0.1 * Math.sin(t * Math.PI);
        pts.push(E(Math.cos(a) * r, 0.2 + t * 5.0, Math.sin(a) * r));
      }
      br.tube(pts, () => 0.085, { radial: 5 });
    }
    // crown arcs
    const tips: THREE.Vector3[] = [];
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * Math.PI * 2 + rnd() * 0.3;
      const reach = 2.4 + rnd() * 1.0;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const r = 0.35 + t * reach;
        pts.push(E(Math.cos(a) * r, 5.0 + Math.sin(t * Math.PI * 0.8) * (2.6 + rnd() * 0.2) - t * t * 0.8, Math.sin(a) * r));
      }
      br.tube(pts, (t) => 0.11 * (1 - t) + 0.025, { radial: 5 });
      tips.push(pts[pts.length - 1]);
      // a few twigs
      for (let q = 0; q < 2; q++) {
        const from = pts[4 + q * 2];
        const to = from.clone().add(V3((rnd() - 0.5) * 1.2, 0.5 + rnd() * 0.6, (rnd() - 0.5) * 1.2));
        br.log(from, to, 0.035, 0.012, 4, false);
        tips.push(to);
      }
    }
    // silver threads wrapping the trunk and silver bloom pods on every tip
    for (let k = 0; k < 3; k++) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const a = (k / 3) * Math.PI * 2 + t * 9;
        const r = 1.0 * (1 - t) + 0.45 * t + 0.08;
        pts.push(E(Math.cos(a) * r, 0.3 + t * 4.9, Math.sin(a) * r));
      }
      Gl('silver').tube(pts, () => 0.028, { radial: 4 });
    }
    for (const t of tips) {
      const g = Gl('silver');
      for (let q = 0; q < 5; q++) {
        const qa = (q / 5) * Math.PI * 2;
        ball(g, t.clone().add(V3(Math.cos(qa) * 0.13, 0.03, Math.sin(qa) * 0.13)), 0.1, 0.5);
      }
      ball(g, t, 0.08);
    }
    circle(ef.o, 1.9, 6);
    light(E(0, 4.9, 1.6), [0.7, 0.86, 1.0], 22, 15);
  }

  // ======================================================================================= bonfire
  const fireAt = spots.bonfire.clone();
  const fireMats: THREE.ShaderMaterial[] = [];
  const seats: Spot[] = [];
  {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const p = fireAt.clone().add(V3(Math.cos(a) * 1.6, 0.12, Math.sin(a) * 1.6));
      p.y = H(p.x, p.z) + 0.1;
      St().setColor(0.62 + rnd() * 0.2, 0.6 + rnd() * 0.18, 0.58 + rnd() * 0.16);
      stone(St(), p, 0.3 + rnd() * 0.08, k * 1.7);
    }
    const br = Br();
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + rnd() * 0.2;
      br.setColor(0.42, 0.34, 0.28);
      br.log(fireAt.clone().add(V3(Math.cos(a) * 1.15, 0.05, Math.sin(a) * 1.15)), fireAt.clone().add(V3(-Math.cos(a) * 0.12, 2.0 + rnd() * 0.4, -Math.sin(a) * 0.12)), 0.11, 0.06, 5, true);
    }
    const eb = new THREE.CircleGeometry(1.15, 14);
    eb.rotateX(-Math.PI / 2);
    Gl('amber').setColor(2.6, 0.75, 0.18);
    bk.get('glowAmber').addGeometry(eb, new THREE.Matrix4().makeTranslation(fireAt.x, fireAt.y + 0.07, fireAt.z));
    const flames = quality === 'low' ? 2 : 4;
    for (let k = 0; k < flames; k++) {
      const m = fireMaterial(new THREE.Color(1.0, 0.25, 0.04), new THREE.Color(1.0, 0.82, 0.42), 0);
      m.uniforms.uPhase.value = k * 3.7;
      fireMats.push(m);
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 3.6), m);
      pl.position.set(fireAt.x, fireAt.y + 1.65, fireAt.z);
      pl.rotation.y = (k / flames) * Math.PI;
      pl.renderOrder = 4;
      pl.userData.noCameraClip = true;
      group.add(pl);
    }
    light(fireAt.clone().add(V3(0, 1.8, 0)), [1, 0.6, 0.3], 34, 26, 0.5);
    circle(fireAt, 2.0, 2.5);
    // log seats in a ring, leaving the stage side (-u) and the carriage side (+u) open
    const base = Math.atan2(axis.z, axis.x);
    for (const la of [0.95, 1.6, 2.25, -0.95, -1.6, -2.25]) {
      const ang = base + la;
      const p = fireAt.clone().add(V3(Math.cos(ang) * 4.6, 0, Math.sin(ang) * 4.6));
      p.y = H(p.x, p.z);
      const t = V3(-Math.sin(ang), 0, Math.cos(ang));
      br.setColor(0.6, 0.5, 0.42);
      br.log(p.clone().addScaledVector(t, -0.85).add(V3(0, 0.24, 0)), p.clone().addScaledVector(t, 0.85).add(V3(0, 0.24, 0)), 0.26, 0.24, 7, true);
      block({ kind: 'segment', ax: p.x - t.x * 0.85, az: p.z - t.z * 0.85, bx: p.x + t.x * 0.85, bz: p.z + t.z * 0.85, r: 0.28, y0: p.y - 1, y1: p.y + 0.45 });
      for (const o of [-0.45, 0.45]) {
        const q = p.clone().addScaledVector(t, o);
        seats.push({ pos: q, yaw: Math.atan2(fireAt.x - q.x, fireAt.z - q.z) });
      }
    }
  }

  // ======================================================================================= stalls
  const stall: Partial<Record<StallId, { vendor: Spot; customer: Spot; counter: THREE.Vector3 }>> = {};
  const buildStall = (id: StallId, sp: THREE.Vector3, slot: number, colA: [number, number, number], colB: [number, number, number]) => {
    const f = new Frame(sp, toCentre(sp));
    const small = id === 'tea';
    const hw = small ? 1.1 : 1.6;
    const wd = W();
    // counter
    wd.setColor(0.66, 0.53, 0.41);
    wd.box(f.m(0, 0.45, 0.45), hw * 2 - 0.2, 1.0, 0.7, 0.5);
    wd.setColor(0.78, 0.64, 0.5);
    wd.box(f.m(0, 0.98, 0.47), hw * 2, 0.07, 0.86, 0.5);
    // counter cloth with stripes
    const cl = Cl();
    const n = small ? 4 : 6;
    for (let i = 0; i < n; i++) {
      const x0 = -hw + 0.1 + ((hw * 2 - 0.2) * i) / n, x1 = -hw + 0.1 + ((hw * 2 - 0.2) * (i + 1)) / n;
      cl.setColor(...(i % 2 ? colA : colB));
      quad(cl, f.p(x0, 0.35, 0.81), f.p(x1, 0.35, 0.81), f.p(x1, 0.95, 0.91), f.p(x0, 0.95, 0.91));
    }
    // posts + canopy
    const fh = small ? 2.3 : 2.6, bh = small ? 1.9 : 2.3;
    for (const x of [-hw, hw]) {
      post(f, x, 0.95, fh, 0.065);
      post(f, x, -0.95, bh, 0.065);
    }
    const stripes = small ? 4 : 7;
    for (let i = 0; i < stripes; i++) {
      const x0 = -hw - 0.15 + ((hw * 2 + 0.3) * i) / stripes, x1 = -hw - 0.15 + ((hw * 2 + 0.3) * (i + 1)) / stripes;
      cl.setColor(...(i % 2 ? colA : colB));
      const ym = (fh + bh) / 2 - 0.1;
      quad(cl, f.p(x0, ym, 0.05), f.p(x1, ym, 0.05), f.p(x1, fh + 0.03, 1.25), f.p(x0, fh + 0.03, 1.25));
      quad(cl, f.p(x0, bh + 0.03, -1.15), f.p(x1, bh + 0.03, -1.15), f.p(x1, ym, 0.05), f.p(x0, ym, 0.05));
      // scallop
      const a = f.p(x0, fh + 0.03, 1.25), b = f.p(x1, fh + 0.03, 1.25), m = f.p((x0 + x1) / 2, fh - 0.28, 1.27);
      cl.setColor(...(i % 2 ? colB : colA));
      const nz = f.z;
      const ia = cl.v(a.x, a.y, a.z, nz.x, 0, nz.z), ib = cl.v(b.x, b.y, b.z, nz.x, 0, nz.z), im = cl.v(m.x, m.y, m.z, nz.x, 0, nz.z);
      cl.tri(ia, im, ib);
    }
    sign(f, 0, fh + 0.42, 1.27, small ? 1.4 : 2.2, slot);
    lantern(f.p(-hw, fh - 0.45, 1.12), 'amber', 1.1);
    if (!small) lantern(f.p(hw, fh - 0.45, 1.12), id === 'drinks' ? 'violet' : 'amber', 1.1);
    // goods
    const top = 1.02;
    const pl = Pl();
    if (id === 'cakes') {
      for (let k = 0; k < 2; k++) {
        const x = -0.7 + k * 1.4;
        wd.setColor(0.7, 0.58, 0.46);
        cylinder(wd, f.m(x, top, 0.45), 0.32, 0.32, 0.03, 12);
        cylinder(wd, f.m(x, top + 0.03, 0.45), 0.03, 0.03, 0.28, 5);
        cylinder(wd, f.m(x, top + 0.3, 0.45), 0.22, 0.22, 0.025, 10);
        for (let q = 0; q < 6; q++) {
          const a = (q / 6) * Math.PI * 2;
          const p = f.p(x + Math.cos(a) * 0.22, top + 0.03, 0.45 + Math.sin(a) * 0.22);
          pl.setColor(0.86, 0.6, 0.34);
          cylinder(pl, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z), 0.075, 0.07, 0.07, 8);
          Gl('silver').setColor(1.4, 1.7, 2.0);
          cylinder(bk.get('glowSilver'), new THREE.Matrix4().makeTranslation(p.x, p.y + 0.07, p.z), 0.07, 0.05, 0.015, 8);
        }
        for (let q = 0; q < 3; q++) {
          const a = (q / 3) * Math.PI * 2;
          const p = f.p(x + Math.cos(a) * 0.12, top + 0.325, 0.45 + Math.sin(a) * 0.12);
          pl.setColor(0.86, 0.6, 0.34);
          cylinder(pl, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z), 0.07, 0.065, 0.065, 8);
          cylinder(bk.get('glowSilver'), new THREE.Matrix4().makeTranslation(p.x, p.y + 0.065, p.z), 0.065, 0.045, 0.015, 8);
        }
      }
      // honey pots
      for (let q = 0; q < 3; q++) {
        pl.setColor(0.7, 0.42, 0.22);
        const p = f.p(0.1 + q * 0.18 - 0.18, top, 0.75);
        cylinder(pl, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z), 0.06, 0.05, 0.12, 8);
      }
    } else if (id === 'nuts') {
      // clay brazier with coals on the counter, a sack and a bowl of nuts
      const p = f.p(-0.8, top, 0.45);
      St().setColor(0.5, 0.45, 0.42);
      cup(St(), new THREE.Matrix4().makeTranslation(p.x, p.y, p.z), 0.24, 0.34, 0.24, 10);
      Gl('amber').setColor(2.8, 0.9, 0.25);
      for (let q = 0; q < 14; q++) ball(bk.get('glowAmber'), p.clone().add(V3((rnd() - 0.5) * 0.4, 0.2, (rnd() - 0.5) * 0.4)), 0.05 + rnd() * 0.03, 0.6);
      const bw = f.p(0.4, top, 0.45);
      pl.setColor(0.55, 0.38, 0.26);
      cup(pl, new THREE.Matrix4().makeTranslation(bw.x, bw.y, bw.z), 0.16, 0.3, 0.14, 12);
      for (let q = 0; q < 30; q++) {
        pl.setColor(0.42 + rnd() * 0.1, 0.28, 0.16);
        ball(pl, bw.clone().add(V3((rnd() - 0.5) * 0.4, 0.1 + rnd() * 0.08, (rnd() - 0.5) * 0.4)), 0.04, 0.8);
      }
      Cl().setColor(0.62, 0.52, 0.36);
      ball(Cl(), f.p(1.25, 0.35, 1.1), 0.36, 1.0);
      light(f.p(-0.8, top + 0.6, 0.45), [1, 0.5, 0.18], 5, 5, 0.5);
    } else if (id === 'drinks') {
      for (let q = 0; q < 8; q++) {
        const p = f.p(-1.15 + q * 0.32, top, 0.3 + (q % 2) * 0.22);
        const vio = q % 3 !== 2;
        Gl(vio ? 'violet' : 'silver');
        bk.get(vio ? 'glowViolet' : 'glowSilver').setColor(...((vio ? [1.0, 0.5, 1.9] : [1.2, 1.5, 1.9]) as [number, number, number]));
        cylinder(bk.get(vio ? 'glowViolet' : 'glowSilver'), new THREE.Matrix4().makeTranslation(p.x, p.y, p.z), 0.07, 0.065, 0.2, 8);
        pl.setColor(0.5, 0.4, 0.32);
        cylinder(pl, new THREE.Matrix4().makeTranslation(p.x, p.y + 0.2, p.z), 0.04, 0.04, 0.04, 6);
      }
      for (let q = 0; q < 6; q++) {
        const p = f.p(-0.6 + q * 0.25, top, 0.78);
        pl.setColor(0.8, 0.72, 0.6);
        cup(pl, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z), 0.035, 0.045, 0.09, 8);
      }
      wd.setColor(0.6, 0.45, 0.32);
      cylinder(wd, f.m(1.25, 0, -0.7), 0.38, 0.42, 0.95, 12);
      cylinder(wd, f.m(-1.25, 0, -0.7), 0.38, 0.42, 0.95, 12);
    } else {
      // moss tea: kettle over a little fire pot, cups on a low tray
      const p = f.p(-0.45, top, 0.45);
      St().setColor(0.45, 0.42, 0.4);
      cup(St(), new THREE.Matrix4().makeTranslation(p.x, p.y, p.z), 0.14, 0.18, 0.14, 8);
      Gl('amber').setColor(2.6, 0.85, 0.22);
      ball(bk.get('glowAmber'), p.clone().add(V3(0, 0.12, 0)), 0.1, 0.4);
      pl.setColor(0.3, 0.32, 0.3);
      ball(pl, p.clone().add(V3(0, 0.3, 0)), 0.15, 0.85);
      pl.setColor(0.28, 0.3, 0.28);
      const sp0 = p.clone().add(V3(0, 0.3, 0)).addScaledVector(f.x, 0.12), sp1 = sp0.clone().addScaledVector(f.x, 0.14).add(V3(0, 0.08, 0));
      pl.log(sp0, sp1, 0.025, 0.015, 5, false);
      for (let q = 0; q < 4; q++) {
        const cp = f.p(0.2 + q * 0.18, top, 0.5 + (q % 2) * 0.12);
        pl.setColor(0.35, 0.55, 0.5);
        cup(pl, new THREE.Matrix4().makeTranslation(cp.x, cp.y, cp.z), 0.035, 0.045, 0.07, 8);
      }
      // moss cushions round the stall
      for (let q = 0; q < 3; q++) {
        const mp = f.p(-1.4 + q * 1.4, 0, 2.0 + (q % 2) * 0.3);
        mp.y = H(mp.x, mp.z);
        Gl('moss').setColor(0.25, 0.7, 0.55);
        ball(bk.get('glowMoss'), mp.clone().add(V3(0, 0.1, 0)), 0.3, 0.35);
      }
    }
    light(f.p(0, fh - 0.3, 1.0), [1, 0.64, 0.32], 13, 8);
    boxBlock(f, 0, 0, hw + 0.1, 1.05, 1.1);
    for (const x of [-hw, hw]) for (const z of [0.95, -0.95]) {
      const p = f.p(x, 0, z);
      block({ kind: 'circle', x: p.x, z: p.z, r: 0.12, y0: p.y - 1, y1: p.y + 3 });
    }
    const vendor = f.p(0, 0, -0.55);
    const cust = f.p(0, 0, 1.75);
    stall[id] = { vendor: spotOf(vendor, cust), customer: spotOf(cust, vendor), counter: f.p(0, top, 0.45) };
  };
  buildStall('cakes', spots.cakes, 0, [0.82, 0.3, 0.36], [0.92, 0.86, 0.74]);
  buildStall('nuts', spots.nuts, 1, [0.82, 0.5, 0.2], [0.3, 0.22, 0.16]);
  buildStall('drinks', spots.drinks, 2, [0.42, 0.26, 0.66], [0.84, 0.86, 0.95]);
  buildStall('tea', spots.tea, 3, [0.25, 0.42, 0.36], [0.58, 0.62, 0.5]);

  // ======================================================================================= game booths
  /** something that moves on its own: built in local space, in its own group */
  const loose = (at: THREE.Vector3, yaw: number, name: string, make: (b: Buckets) => void) => {
    const g2 = new THREE.Group();
    g2.name = name;
    const b2 = new Buckets();
    make(b2);
    b2.flush(g2, mats, { name });
    g2.position.copy(at);
    g2.rotation.y = yaw;
    noClip(g2);
    group.add(g2);
    return g2;
  };
  const booth: Partial<Record<BoothId, { host: Spot; play: Spot; centre: THREE.Vector3; frame: Frame }>> = {};
  const drums: THREE.Vector3[] = [];
  const baskets: THREE.Vector3[] = [];
  const swing: THREE.Group[] = [];
  let vine = new THREE.Group();
  let tugEnds: [THREE.Vector3, THREE.Vector3] = [c.clone(), c.clone()];
  {
    // --- drum circle
    const f = new Frame(spots.drums, toCentre(spots.drums));
    const pos = [[-1.5, 0.15], [0, -0.45], [1.5, 0.15]];
    pos.forEach(([x, z], i) => {
      const p = f.p(x, 0, z);
      p.y = H(p.x, p.z);
      const wd = W();
      wd.setColor(...([[0.7, 0.45, 0.32], [0.55, 0.38, 0.3], [0.72, 0.5, 0.36]][i] as [number, number, number]));
      const r = i === 1 ? 0.55 : 0.46, h = i === 1 ? 0.95 : 0.82;
      cylinder(wd, new THREE.Matrix4().makeTranslation(p.x, p.y - 0.1, p.z), r * 0.85, r, h + 0.1, 14);
      const pl = Pl();
      pl.setColor(0.6, 0.5, 0.37);
      cylinder(pl, new THREE.Matrix4().makeTranslation(p.x, p.y + h, p.z), r + 0.02, r + 0.02, 0.04, 20);
      const br = Br();
      br.setColor(0.8, 0.72, 0.6);
      for (let k = 0; k < 10; k++) {
        const a0 = (k / 10) * Math.PI * 2, a1 = ((k + 0.5) / 10) * Math.PI * 2;
        br.log(p.clone().add(V3(Math.cos(a0) * (r + 0.02), h - 0.02, Math.sin(a0) * (r + 0.02))), p.clone().add(V3(Math.cos(a1) * r * 0.87, 0.05, Math.sin(a1) * r * 0.87)), 0.012, 0.012, 3, false);
      }
      // silver band (they glow with the beat in the minigame's world)
      Gl('silver').setColor(1.1, 1.4, 1.7);
      cup(bk.get('glowSilver'), new THREE.Matrix4().makeTranslation(p.x, p.y + h * 0.55, p.z), r * 0.93 + 0.012, r * 0.95 + 0.012, 0.04, 14, false);
      drums.push(p.clone().add(V3(0, h, 0)));
      circle(p, r + 0.05, 1.1);
    });
    post(f, -2.3, -1.4, 2.2, 0.06);
    post(f, 2.3, -1.4, 2.2, 0.06);
    sign(f, 0, 2.0, -1.36, 2.2, 4);
    Br().log(f.p(-2.35, 2.3, -1.4), f.p(2.35, 2.3, -1.4), 0.05, 0.05, 5);
    lantern(f.p(-2.3, 2.15, -1.25), 'amber');
    lantern(f.p(2.3, 2.15, -1.25), 'violet');
    light(f.p(0, 2.4, 0.3), [1, 0.66, 0.38], 15, 10);
    const host = f.p(2.2, 0, 0.9), play = f.p(0, 0, 1.5);
    booth.drums = { host: spotOf(host, f.p(0, 0, 0)), play: spotOf(play, f.p(0, 0, -0.45)), centre: f.p(0, 0, 0), frame: f };
  }
  {
    // --- lantern toss
    const f = new Frame(spots.toss, toCentre(spots.toss));
    for (const x of [-2.7, 2.7]) post(f, x, -1.6, 4.4, 0.1);
    const br = Br();
    br.setColor(0.6, 0.5, 0.4);
    br.log(f.p(-2.9, 4.25, -1.6), f.p(2.9, 4.25, -1.6), 0.08, 0.08, 6);
    const hang = [2.4, 3.0, 2.2, 3.35];
    [-1.75, -0.6, 0.55, 1.75].forEach((x, i) => {
      const council = i === 3;
      const bot = f.p(x, hang[i], -1.6);
      const L = 4.2 - hang[i];
      swing.push(
        loose(f.p(x, 4.2, -1.6), f.yaw, `festival-basket-${i}`, (b) => {
          const wb = b.get('branch');
          wb.setColor(0.45, 0.38, 0.32);
          for (let k = 0; k < 3; k++) {
            const a = (k / 3) * Math.PI * 2 + 0.4;
            wb.log(V3(0, -L + 0.86, 0), V3(Math.cos(a) * 0.36, -L + 0.36, Math.sin(a) * 0.36), 0.009, 0.009, 3, false);
          }
          wb.log(V3(0, 0, 0), V3(0, -L + 0.86, 0), 0.013, 0.013, 3, false);
          wb.setColor(...((council ? [0.85, 0.85, 0.9] : [0.78, 0.64, 0.46]) as [number, number, number]));
          const cp = new THREE.Matrix4().makeTranslation(0, -L, 0);
          cup(wb, cp, 0.27, 0.385, 0.36, 14);
          wb.setColor(...((council ? [0.6, 0.6, 0.66] : [0.45, 0.35, 0.25]) as [number, number, number]));
          const rim: THREE.Vector3[] = [];
          for (let k = 0; k <= 16; k++) rim.push(V3(Math.cos((k / 16) * Math.PI * 2) * 0.39, -L + 0.36, Math.sin((k / 16) * Math.PI * 2) * 0.39));
          wb.tube(rim, () => 0.022, { radial: 4 });
          if (!council) return;
          const gl = b.get('glowSilver');
          gl.setColor(1.6, 2.0, 2.5);
          cup(gl, new THREE.Matrix4().makeTranslation(0, -L + 0.28, 0), 0.372, 0.392, 0.035, 16, false);
          // ribbons
          for (let k = 0; k < 4; k++) {
            const a = (k / 4) * Math.PI * 2;
            gl.box(new THREE.Matrix4().makeTranslation(Math.cos(a) * 0.3, -L - 0.22, Math.sin(a) * 0.3), 0.035, 0.5, 0.008);
          }
        }),
      );
      baskets.push(bot.clone().add(V3(0, 0.2, 0)));
    });
    sign(f, 0, 4.72, -1.55, 2.2, 5);
    // throw line + crate of paper lanterns
    for (let k = 0; k < 9; k++) {
      const p = f.p(-2 + k * 0.5, 0, 2.4);
      p.y = H(p.x, p.z) + 0.04;
      St().setColor(0.8, 0.78, 0.74);
      stone(St(), p, 0.09, k);
    }
    const wd = W();
    wd.setColor(0.6, 0.48, 0.36);
    const crate = f.p(-2.6, 0, 1.7);
    crate.y = H(crate.x, crate.z);
    wd.box(new THREE.Matrix4().makeTranslation(crate.x, crate.y + 0.25, crate.z), 0.7, 0.5, 0.55, 0.5);
    for (let k = 0; k < 5; k++) {
      Cl().setColor(...([[0.95, 0.75, 0.45], [0.9, 0.55, 0.5], [0.75, 0.6, 0.95], [0.95, 0.85, 0.6], [0.7, 0.85, 0.95]][k] as [number, number, number]));
      ball(Cl(), crate.clone().add(V3((k - 2) * 0.13, 0.6 + (k % 2) * 0.08, (k % 2 ? 0.08 : -0.08))), 0.13, 1.15);
    }
    lantern(f.p(-2.7, 3.7, -1.42), 'amber');
    lantern(f.p(2.7, 3.7, -1.42), 'amber');
    for (const x of [-2.7, 2.7]) circle(f.p(x, 0, -1.6), 0.18, 5);
    light(f.p(0, 3.5, 0), [1, 0.66, 0.38], 16, 10);
    const host = f.p(-2.4, 0, 2.6), play = f.p(0, 0, 2.9);
    booth.toss = { host: spotOf(host, f.p(0, 0, 0)), play: spotOf(play, f.p(0, 0, -1.6)), centre: f.p(0, 0, 0), frame: f };
  }
  {
    // --- tug-of-vine
    const f = new Frame(spots.tug, toCentre(spots.tug));
    const a = f.p(-4.4, 0, 0), b = f.p(4.4, 0, 0);
    a.y = H(a.x, a.z);
    b.y = H(b.x, b.z);
    for (const p of [a, b]) {
      const br = Br();
      br.setColor(0.55, 0.45, 0.36);
      br.log(p.clone().add(V3(0, -0.4, 0)), p.clone().add(V3(0, 1.15, 0)), 0.12, 0.09, 6, true);
      circle(p, 0.2, 1.3);
    }
    vine = loose(f.p(0, 0, 0), f.yaw, 'festival-vine', (bb) => {
      const inv = new THREE.Matrix4().makeRotationY(f.yaw).setPosition(f.o).invert();
      const rope = catenary(a.clone().add(V3(0, 0.95, 0)), b.clone().add(V3(0, 0.95, 0)), 0.35, 18);
      rope.forEach((p) => {
        p.y = Math.max(p.y, H(p.x, p.z) + 0.08);
        p.applyMatrix4(inv);
      });
      const vb = bb.get('branch');
      vb.setColor(0.32, 0.42, 0.24);
      vb.tube(rope, () => 0.06, { radial: 6 });
      const gm = bb.get('glowMoss'), gs = bb.get('glowSilver');
      gm.setColor(0.35, 1.3, 1.0);
      rope.forEach((p, i) => i % 2 === 0 && ball(gm, p.clone().add(V3(0, 0.05, 0)), 0.05, 0.6));
      // a silver ribbon at the middle
      gs.setColor(1.3, 1.7, 2.1);
      gs.box(new THREE.Matrix4().makeTranslation(rope[9].x, rope[9].y - 0.18, rope[9].z), 0.05, 0.36, 0.01);
    });
    // a scuffed centre line
    for (let k = -3; k <= 3; k++) {
      const p = f.p(0, 0, k * 0.35);
      p.y = H(p.x, p.z) + 0.03;
      St().setColor(0.82, 0.8, 0.76);
      stone(St(), p, 0.08, k + 9);
    }
    post(f, 0, -2.0, 2.2, 0.06);
    sign(f, 0, 2.45, -1.96, 2.0, 6);
    lantern(f.p(0, 3.0, -2.0), 'amber');
    light(f.p(0, 2.6, 0), [1, 0.66, 0.38], 15, 10);
    tugEnds = [f.p(-2.2, 0, 0.25), f.p(2.2, 0, 0.25)];
    const host = f.p(2.6, 0, 0.8), play = f.p(-2.0, 0, 0.8);
    booth.tug = { host: spotOf(host, play), play: spotOf(play, host), centre: f.p(0, 0, 0), frame: f };
  }

  // ======================================================================================= gratitude wall
  const wf = new Frame(spots.wall, toCentre(spots.wall));
  const noteGeo: { corners: THREE.Vector3[]; slot: number }[] = [];
  {
    for (const x of [-1.85, 1.85]) post(wf, x, 0, 3.0, 0.09);
    const wd = W();
    wd.setColor(0.6, 0.5, 0.4);
    for (let k = 0; k < 6; k++) wd.box(wf.m(0, 0.55 + k * 0.33, -0.02), 3.6, 0.31, 0.06, 0.5);
    hangBanner(wf.p(-1.95, 3.05, 0.08), wf.p(1.95, 3.05, 0.08), B.wall, 0.04);
    for (let k = 0; k < 26; k++) {
      const x = -1.55 + rnd() * 3.1, y = 0.65 + rnd() * 1.75;
      if (Math.abs(x - 0.75) < 0.25 && Math.abs(y - 1.45) < 0.25) continue; // leave a gap for the player's note
      const s = 0.2 + rnd() * 0.06, r = (rnd() - 0.5) * 0.4;
      const corner = (dx: number, dy: number) => wf.p(x + (dx * Math.cos(r) - dy * Math.sin(r)) * s, y + (dx * Math.sin(r) + dy * Math.cos(r)) * s, 0.025 + k * 0.0004);
      noteGeo.push({ corners: [corner(-0.5, -0.5), corner(0.5, -0.5), corner(0.5, 0.5), corner(-0.5, 0.5)], slot: Math.floor(rnd() * 16) });
    }
    lantern(wf.p(-1.85, 3.2, 0.1), 'amber');
    lantern(wf.p(1.85, 3.2, 0.1), 'amber');
    // a little desk with blank paper
    wd.setColor(0.66, 0.53, 0.41);
    wd.box(wf.m(-1.2, 0.8, 0.9), 0.8, 0.05, 0.5, 0.5);
    wd.box(wf.m(-1.2, 0.4, 0.9), 0.08, 0.8, 0.08, 0.5);
    Pl().setColor(0.9, 0.86, 0.76);
    Pl().box(wf.m(-1.2, 0.84, 0.9), 0.3, 0.03, 0.22);
    boxBlock(wf, 0, 0, 1.95, 0.25, 3);
    circle(wf.p(-1.2, 0, 0.9), 0.3, 1);
    light(wf.p(0, 2.6, 1.2), [1, 0.7, 0.42], 9, 7);
  }

  // ======================================================================================= ledger
  const lf = new Frame(spots.ledger, toCentre(spots.ledger));
  {
    const wd = W();
    wd.setColor(0.42, 0.3, 0.24);
    wd.box(lf.m(0, 0.86, 0), 1.7, 0.07, 0.85, 0.5);
    for (const x of [-0.75, 0.75]) for (const z of [-0.35, 0.35]) wd.box(lf.m(x, 0.42, z), 0.07, 0.86, 0.07, 0.5);
    const cl = Cl();
    cl.setColor(0.1, 0.09, 0.14);
    quad(cl, lf.p(-0.86, 0.08, 0.44), lf.p(0.86, 0.08, 0.44), lf.p(0.86, 0.88, 0.44), lf.p(-0.86, 0.88, 0.44));
    const sv = Gl('silver');
    sv.setColor(0.9, 1.1, 1.4);
    sv.box(lf.m(0, 0.3, 0.445), 1.6, 0.03, 0.01);
    // the book
    const pl = Pl();
    pl.setColor(0.35, 0.1, 0.12);
    pl.box(lf.m(0, 0.91, 0), 0.9, 0.03, 0.6);
    pl.setColor(0.9, 0.86, 0.76);
    pl.box(lf.m(-0.21, 0.94, 0, 0, 0, 0.08), 0.42, 0.03, 0.55);
    pl.box(lf.m(0.21, 0.94, 0, 0, 0, -0.08), 0.42, 0.03, 0.55);
    // ruled lines of names
    pl.setColor(0.25, 0.2, 0.2);
    for (let k = 0; k < 9; k++) {
      pl.box(lf.m(-0.21, 0.962 + 0.0, -0.22 + k * 0.05, 0, 0, 0.08), 0.32, 0.004, 0.006);
      if (k < 6) pl.box(lf.m(0.21, 0.962, -0.22 + k * 0.05, 0, 0, -0.08), 0.32, 0.004, 0.006);
    }
    // quill and ink
    pl.setColor(0.08, 0.08, 0.1);
    cylinder(pl, lf.m(0.6, 0.895, 0.2), 0.05, 0.04, 0.08, 8);
    pl.setColor(0.92, 0.92, 0.95);
    pl.log(lf.p(0.6, 0.97, 0.2), lf.p(0.48, 1.25, 0.05), 0.012, 0.004, 4, false);
    lantern(lf.p(-0.68, 1.05, 0.2), 'silver', 0.9);
    post(lf, -1.65, -0.9, 2.9, 0.06, [0.3, 0.28, 0.3]);
    post(lf, 1.65, -0.9, 2.9, 0.06, [0.3, 0.28, 0.3]);
    hangBanner(lf.p(-1.6, 2.75, -0.86), lf.p(1.6, 2.75, -0.86), B.ledger, 0.03);
    boxBlock(lf, 0, 0, 0.9, 0.48, 1.0);
    light(lf.p(0, 1.8, 0.6), [0.75, 0.85, 1], 9, 7);
  }

  // ======================================================================================= picnic tables
  const crowd: Spot[] = [];
  for (const [u, v] of [[-0.02 * R, 0.44 * R], [0.34 * R, 0.33 * R]]) {
    const p = site.at(u, v);
    if (site.index.clearance(p.x, p.z, 3, p.y) < 2) continue;
    const f = new Frame(p, axis);
    const wd = W();
    wd.setColor(0.7, 0.57, 0.44);
    wd.box(f.m(0, 0.76, 0), 0.9, 0.06, 2.4, 0.5);
    for (const z of [-1.0, 1.0]) wd.box(f.m(0, 0.37, z), 0.7, 0.74, 0.07, 0.5);
    for (const x of [-0.75, 0.75]) {
      wd.box(f.m(x, 0.44, 0), 0.3, 0.05, 2.3, 0.5);
      for (const z of [-0.95, 0.95]) wd.box(f.m(x, 0.21, z), 0.06, 0.42, 0.06, 0.5);
    }
    const pl = Pl();
    for (let k = 0; k < 6; k++) {
      const q = f.p((k % 2 ? 0.25 : -0.25), 0.79, -0.9 + Math.floor(k / 2) * 0.9);
      pl.setColor(0.82, 0.74, 0.62);
      cylinder(pl, new THREE.Matrix4().makeTranslation(q.x, q.y, q.z), 0.13, 0.13, 0.015, 10);
      pl.setColor(0.62, 0.45, 0.3);
      cup(pl, new THREE.Matrix4().makeTranslation(q.x + 0.12, q.y, q.z + 0.1), 0.035, 0.045, 0.09, 8);
    }
    lantern(f.p(0, 0.98, 0), 'amber', 0.9);
    boxBlock(f, 0, 0, 1.0, 1.25, 0.8);
    for (const x of [-0.85, 0.85]) for (const z of [-0.6, 0.6]) crowd.push({ pos: f.p(x, 0, z), yaw: Math.atan2(-x * f.x.x, -x * f.x.z) });
  }

  // ======================================================================================= perimeter
  const Rp = R + 1.3;
  const entranceAng = 0.34;
  const furniture = Object.values(spots).concat([fireAt]);
  const poles: { p: THREE.Vector3; top: THREE.Vector3; a: number }[] = [];
  {
    const step = 8.4 / Rp;
    for (let a = entranceAng; a < Math.PI * 2 - entranceAng + 1e-3; a += step) {
      const lu = Math.cos(a), lv = Math.sin(a);
      let p = site.at(lu * Rp, lv * Rp);
      // nudge inward if something's in the way
      for (let k = 0; k < 4 && site.index.clearance(p.x, p.z, 2, p.y) < 0.9; k++) p = site.at(lu * (Rp - 1 - k), lv * (Rp - 1 - k));
      if (furniture.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 2.6)) continue;
      const h = 4.5 + rnd() * 0.5;
      poles.push({ p, top: p.clone().add(V3(0, h, 0)), a });
    }
    for (const pl of poles) {
      const b = Br();
      b.setColor(0.6, 0.5, 0.4);
      b.log(pl.p.clone().add(V3(0, -0.4, 0)), pl.top.clone().add(V3(0, 0.25, 0)), 0.1, 0.075, 6, true);
      lantern(pl.top.clone().add(V3(0, 0.1, 0)), 'amber', 1.3);
      circle(pl.p, 0.16, 5);
    }
  }
  // bulb strings between neighbours, banners on every other span
  let bannerIdx = 0;
  const bulbString = (a: THREE.Vector3, b: THREE.Vector3, sag: number, ci: number) => {
    const n = Math.max(6, Math.round(a.distanceTo(b) / 0.8));
    const pts = catenary(a, b, sag, n);
    const br = Br();
    br.setColor(0.35, 0.3, 0.28);
    br.tube(pts, () => 0.012, { radial: 3 });
    pts.forEach((p, i) => {
      if (i === 0 || i === pts.length - 1) return;
      const k = (['amber', 'violet', 'silver', 'amber', 'moss'] as const)[(i + ci) % 5];
      bulb(Gl(k), p.clone().add(V3(0, -0.07, 0)), 0.065, 1.25);
    });
    return pts;
  };
  const bunting = (pts: THREE.Vector3[], ci: number) => {
    const cl = Cl();
    const cols: [number, number, number][] = [[0.42, 0.26, 0.66], [0.9, 0.86, 0.76], [0.22, 0.5, 0.5], [0.85, 0.42, 0.38], [0.8, 0.85, 0.92]];
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1];
      const m = p.clone().lerp(q, 0.5);
      const d = q.clone().sub(p).normalize();
      const n = V3(-d.z, 0, d.x);
      cl.setColor(...cols[(i + ci) % cols.length]);
      const a = p.clone().addScaledVector(d, 0.04).add(V3(0, -0.02, 0)), b = q.clone().addScaledVector(d, -0.04).add(V3(0, -0.02, 0));
      const tip = m.clone().add(V3(0, -0.42, 0));
      const ia = cl.v(a.x, a.y, a.z, n.x, 0, n.z), ib = cl.v(b.x, b.y, b.z, n.x, 0, n.z), it = cl.v(tip.x, tip.y, tip.z, n.x, 0, n.z);
      cl.tri(ia, it, ib);
    }
  };
  for (let i = 0; i < poles.length - 1; i++) {
    const A = poles[i], Bp = poles[i + 1];
    const span = A.p.distanceTo(Bp.p);
    if (span > 12.5) continue;
    bulbString(A.top, Bp.top, 0.7, i);
    if (i % 2 === 0 && span > 5) {
      const w = Math.min(5.2, span - 1.6);
      const mid = A.top.clone().lerp(Bp.top, 0.5);
      const d = Bp.top.clone().sub(A.top).setY(0).normalize();
      let left = mid.clone().addScaledVector(d, -w / 2).add(V3(0, -0.35, 0));
      let right = mid.clone().addScaledVector(d, w / 2).add(V3(0, -0.35, 0));
      // face the centre
      const across = right.clone().sub(left);
      const front = V3(-across.z, 0, across.x);
      if (front.dot(V3(c.x - mid.x, 0, c.z - mid.z)) < 0) [left, right] = [right, left];
      hangBanner(left, right, B.perimeter[bannerIdx++ % B.perimeter.length], 0.12);
    }
  }
  // strings from the stage's front posts out to the poles, and two spans across the plaza with bunting
  const nearestPole = (ang: number) => poles.reduce((best, p) => (Math.abs(angDiff(p.a, ang)) < Math.abs(angDiff(best.a, ang)) ? p : best), poles[0]);
  if (poles.length > 6) {
    const L = sf.p(-4.8, 3.95, 2.9), Rt = sf.p(4.8, 3.95, 2.9);
    // which side of the grove is the stage's local -x? (v sign)
    const lv = (L.x - c.x) * site.side.x + (L.z - c.z) * site.side.z;
    const leftSide = lv > 0 ? 1 : -1;
    for (const [from, sgn] of [[L, leftSide], [Rt, -leftSide]] as [THREE.Vector3, number][]) {
      for (const ang of [Math.PI - 0.9, Math.PI - 1.6]) {
        const target = nearestPole(sgn > 0 ? ang : Math.PI * 2 - ang);
        const pts = bulbString(from, target.top, 1.0, Math.round(ang * 3));
        bunting(pts, Math.round(ang * 2));
      }
    }
    // two long spans right over the plaza, hung from taller masts so they clear everyone's heads
    for (const ang of [1.3, 0.72]) {
      const A = nearestPole(ang), Bp = nearestPole(Math.PI * 2 - ang);
      if (A === Bp) continue;
      const tops = [A, Bp].map((pl) => {
        const t = pl.p.clone().add(V3(0, 7.4, 0));
        const b = Br();
        b.setColor(0.6, 0.5, 0.4);
        b.log(pl.top.clone(), t.clone().add(V3(0, 0.25, 0)), 0.075, 0.055, 6, true);
        lantern(t.clone().add(V3(0, 0.1, 0)), 'violet', 1.1);
        return t;
      });
      const pts = bulbString(tops[0], tops[1], 1.3, Math.round(ang * 5));
      bunting(pts, Math.round(ang * 7));
    }
  }

  // ======================================================================================= entrance arch
  let arch: Spot;
  let archT = 0.92;
  {
    // where the road crosses the grove's rim
    let best = 0, bestD = Infinity;
    for (let i = 0; i <= 200; i++) {
      const t = 0.6 + (i / 200) * 0.4;
      const p = site.road.getPointAt(t);
      const d = Math.abs(Math.hypot(p.x - c.x, p.z - c.z) - (R + 0.8));
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    archT = best;
    const p = site.road.getPointAt(best);
    const tan = site.road.getTangentAt(best).setY(0).normalize().negate(); // facing out of the grove, toward arrivals
    const f = new Frame(V3(p.x, H(p.x, p.z), p.z), tan);
    arch = { pos: f.o.clone(), yaw: f.yaw };
    for (const x of [-2.7, 2.7]) {
      post(f, x, 0, 5.0, 0.14);
      circle(f.p(x, 0, 0), 0.2, 5);
      const pp = f.p(x * 1.25, 0, 0.3);
      planter(pp.setY(H(pp.x, pp.z)), 1);
    }
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      pts.push(f.p(-2.7 + 5.4 * t, 5.0 + Math.sin(t * Math.PI) * 1.1, 0));
    }
    const br = Br();
    br.setColor(0.62, 0.52, 0.42);
    br.tube(pts, () => 0.12, { radial: 6 });
    // a second woven strand
    br.tube(pts.map((q, i) => q.clone().add(V3(0, Math.sin(i * 1.3) * 0.08, 0)).addScaledVector(f.z, Math.cos(i * 1.3) * 0.1)), () => 0.06, { radial: 4 });
    pts.forEach((q, i) => {
      if (i % 2) return;
      bulb(Gl(i % 4 ? 'silver' : 'amber'), q.clone().add(V3(0, -0.18, 0)), 0.08);
    });
    hangBanner(f.p(-2.35, 4.85, 0.06), f.p(2.35, 4.85, 0.06), B.entrance, 0.04);
    light(f.p(0, 4.2, 1.2), [1, 0.7, 0.42], 18, 11);
  }

  // ======================================================================================= the road
  const roadInfo = dressRoad(
    { site, H, rnd, Br, Cl, lantern, post: (f, x, z, h, r) => post(f, x, z, h, r), hangBanner, placard, bulbString, bunting, light, circle: (p, r, h) => circle(p, r, h) },
    archT,
  );
  const ribbon = roadRibbon(site, mesh0.at, Math.min(1, archT + 0.02));
  group.add(ribbon.mesh);

  // ======================================================================================= banners, signs, notes
  const bAtlas: Atlas = bannerAtlas();
  const sAtlas: Atlas = signAtlas();
  const notesTex = notesTexture();
  const bannerMat = new THREE.MeshStandardMaterial({ map: bAtlas.map, emissiveMap: bAtlas.emissive, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0, alphaTest: 0.45, roughness: 0.92, metalness: 0 });
  bannerMat.name = 'festival-banner';
  const signMat = new THREE.MeshStandardMaterial({ map: sAtlas.map, emissiveMap: sAtlas.emissive, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0, roughness: 0.85, metalness: 0 });
  signMat.name = 'festival-sign';
  const notesMat = new THREE.MeshStandardMaterial({ map: notesTex, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  notesMat.name = 'festival-notes';
  {
    const bb = new MeshBuilder();
    banners.forEach((bn, i) => banner(bb, bn.left, bn.right, bn.h, bAtlas.uv(bn.slot), bn.billow, i * 1.7));
    for (const pq of placards) quad(bb, pq.a, pq.b, pq.c, pq.d, bAtlas.uv(pq.slot));
    const m = new THREE.Mesh(bb.build({ colors: false }), bannerMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = 'festival-banners';
    noClip(m);
    group.add(m);
    const sb = new MeshBuilder();
    for (const s of signs) quad(sb, s.a, s.b, s.c, s.d, sAtlas.uv(s.slot));
    const sm = new THREE.Mesh(sb.build({ colors: false }), signMat);
    sm.receiveShadow = true;
    sm.name = 'festival-signs';
    group.add(sm);
    const nb = new MeshBuilder();
    for (const n of noteGeo) {
      const u0 = (n.slot % 4) / 4, v0 = 1 - (Math.floor(n.slot / 4) + 1) / 4;
      quad(nb, n.corners[0], n.corners[1], n.corners[2], n.corners[3], [u0 + 0.004, v0 + 0.004, u0 + 0.246, v0 + 0.246]);
    }
    const nm = new THREE.Mesh(nb.build({ colors: false }), notesMat);
    nm.name = 'festival-notes';
    nm.receiveShadow = true;
    noClip(nm);
    group.add(nm);
  }

  // ======================================================================================= release brazier
  const brazier = spots.release.clone();
  const brazierFire: THREE.ShaderMaterial[] = [];
  {
    const st = St();
    st.setColor(0.72, 0.7, 0.68);
    cylinder(st, new THREE.Matrix4().makeTranslation(brazier.x, brazier.y - 0.2, brazier.z), 0.45, 0.35, 0.95, 10);
    st.setColor(0.6, 0.6, 0.62);
    cup(st, new THREE.Matrix4().makeTranslation(brazier.x, brazier.y + 0.75, brazier.z), 0.3, 0.5, 0.22, 12);
    Gl('silver').setColor(1.3, 1.6, 2.0);
    cup(bk.get('glowSilver'), new THREE.Matrix4().makeTranslation(brazier.x, brazier.y + 0.95, brazier.z), 0.495, 0.5, 0.03, 16, false);
    for (let k = 0; k < 2; k++) {
      const m = fireMaterial(new THREE.Color(0.3, 0.55, 1.0), new THREE.Color(0.85, 0.95, 1.0), 0);
      m.uniforms.uPhase.value = k * 2.3;
      brazierFire.push(m);
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.3), m);
      pl.position.set(brazier.x, brazier.y + 1.55, brazier.z);
      pl.rotation.y = k * Math.PI * 0.5;
      pl.renderOrder = 4;
      pl.userData.noCameraClip = true;
      group.add(pl);
    }
    circle(brazier, 0.55, 1.2);
  }
  const brazierLight = light(brazier.clone().add(V3(0, 1.4, 0)), [0.6, 0.8, 1.0], 0, 9, 0.3);

  // ======================================================================================= crowd spots
  for (let k = 0; k < 22; k++) {
    // a loose audience in front of the stage, others mingling round the fire and stalls
    const u = -0.64 * R + 6.2 + rnd() * 6.5, v = (rnd() - 0.5) * 11;
    const p = site.at(u, v);
    if (Math.hypot(p.x - fireAt.x, p.z - fireAt.z) < 3.4 || Math.hypot(p.x - brazier.x, p.z - brazier.z) < 1.6) continue;
    crowd.push(spotOf(p, sf.p(0, 0, 0)));
  }

  // ======================================================================================= floor + light pools
  const glowSpots: GlowSpot[] = [];
  const pool = (p: THREE.Vector3, r: number, color: [number, number, number], k: number) => {
    const dx = p.x - c.x, dz = p.z - c.z;
    const u = dx * axis.x + dz * axis.z, v = dx * -axis.z + dz * axis.x;
    glowSpots.push({ u: 0.5 + u / (2 * Rg), v: 0.5 + v / (2 * Rg), r: r / (2 * Rg), color, k });
  };
  for (const s of sources) if (Math.hypot(s.pos.x - c.x, s.pos.z - c.z) < Rg + 2) pool(s.pos, s.distance * 0.85, [s.color.r, s.color.g, s.color.b], Math.min(0.85, 0.2 + (s as LightSource & { base: number }).base * 0.035));
  for (const p of poles) pool(p.p, 4.2, [1, 0.62, 0.28], 0.42);
  const lightTex = lightMapTexture(glowSpots);
  lightTex.channel = 1;
    groundTex.channel = 1;
  const floorMats = [groundTex, petalTex].map((map, i) => {
    const m = new THREE.MeshStandardMaterial({ map, emissiveMap: lightTex, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0, transparent: true, depthWrite: false, roughness: i ? 0.7 : 1, metalness: 0, vertexColors: i === 1, polygonOffset: true, polygonOffsetFactor: -2 - i, polygonOffsetUnits: -2 - i });
    m.name = i ? 'festival-petals' : 'festival-floor';
    // the baked light falls ON the ground: tint it by the ground's own colour
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= diffuseColor.rgb;');
    };
    m.customProgramCacheKey = () => 'festival-floor';
    const mesh = new THREE.Mesh(floorGeo, m);
    mesh.receiveShadow = true;
    mesh.renderOrder = -2 + i;
    mesh.position.y = 0.02 + i * 0.012;
    mesh.name = m.name;
    mesh.userData.noCameraClip = true;
    group.add(mesh);
    return m;
  });

  // ======================================================================================= flush
  const meshes = bk.flush(group, mats, { name: 'festival', noShadow: ['cloth'] });
  for (const k of ['cloth'] as MatKey[]) {
    const m = meshes[k];
    if (m) {
      m.castShadow = true;
      noClip(m);
    }
  }
  const spores = sporeField(c, R, H, quality === 'low' ? 120 : quality === 'medium' ? 220 : 340);
  group.add(spores.pts);
  world.scene.add(group);

  const glowBase = { amber: 1, violet: 1, silver: 1, moss: 1 };
  let effigyK = 1;
  const g: Grove = {
    group,
    mats,
    sources,
    lit: 0,
    setLit(k) {
      litLevel = THREE.MathUtils.clamp(k, 0, 1);
      g.lit = litLevel;
      glow.amber.intensity.value = glowBase.amber * (0.08 + 0.92 * litLevel);
      glow.violet.intensity.value = glowBase.violet * (0.08 + 0.92 * litLevel);
      glow.moss.intensity.value = glowBase.moss * (0.3 + 0.7 * litLevel);
      glow.silver.intensity.value = glowBase.silver * (0.08 + 0.92 * litLevel) * effigyK;
      bannerMat.emissiveIntensity = 1.5 * litLevel;
      signMat.emissiveIntensity = 1.3 * litLevel;
      for (const m of floorMats) m.emissiveIntensity = 2.2 * litLevel;
      spores.lit.value = litLevel;
      for (const m of fireMats) m.uniforms.uGain.value = 2.4 * Math.min(1, litLevel * 1.4);
      for (const s of sources) if (s !== brazierLight) s.intensity = (s as LightSource & { base: number }).base * litLevel;
    },
    setEffigy(k) {
      effigyK = k;
      g.setLit(litLevel);
    },
    setBrazier(k) {
      for (const m of brazierFire) m.uniforms.uGain.value = 2.2 * k;
      brazierLight.intensity = 20 * k;
    },
    anchors: {
      podium: { pos: sf.p(0, deckY, 1.15), yaw: sf.yaw },
      stageTop: sf.o.y + deckY,
      brazier: brazier.clone().add(V3(0, 1.0, 0)),
      brazierStand: spotOf(brazier.clone().addScaledVector(axis, 1.3), brazier),
      stall: stall as Record<StallId, { vendor: Spot; customer: Spot; counter: THREE.Vector3 }>,
      booth: booth as Record<BoothId, { host: Spot; play: Spot; centre: THREE.Vector3; frame: Frame }>,
      baskets,
      swing,
      vine,
      tugEnds,
      drums,
      wall: { read: spotOf(wf.p(0, 0, 1.5), wf.p(0, 0, 0)), pin: wf.p(0.75, 1.45, 0.04), frame: wf },
      ledger: { clerk: spotOf(lf.p(0, 0, -0.6), lf.p(0, 0, 1)), stand: spotOf(lf.p(0, 0, 1.3), lf.p(0, 0, 0)), book: lf.p(0, 0.95, 0) },
      seats,
      crowd,
      effigyTop,
      arch,
      archT,
      roadArches: roadInfo.archU,
    },
    dispose() {
      world.scene.remove(group);
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
      for (const m of [bannerMat, signMat, notesMat, ...fireMats, ...brazierFire, spores.pts.material as THREE.Material, glow.amber, glow.violet, glow.silver, glow.moss]) m.dispose();
      for (const m of floorMats) m.dispose();
      ribbon.dispose();
      for (const t of [bAtlas.map, bAtlas.emissive, sAtlas.map, sAtlas.emissive, notesTex, groundTex, petalTex, lightTex]) t.dispose();
      for (const b of blockers) world.collision.remove(b);
      for (const w of walkables) world.collision.remove(w);
    },
  };
  g.setLit(0);
  return g;
}

function angDiff(a: number, b: number) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
