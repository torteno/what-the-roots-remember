// Village set pieces placed on the story anchors: fire pits, flower farms, the offering shrine,
// the healers' hut with the last violet basket, the builders' fallen beam, the tungsten apparatus
// at the roots, the Elder's blue seed, plus drying racks / baskets / fences.
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import { ANCHORS } from '../../layout';
import { U } from '../../uniforms';
import type { CollisionWorld } from '../../collision';
import type { PropHandle } from '../../types';
import { MeshBuilder, frameMatrix, smoothPath } from '../common/builder';
import type { Buckets, Sink } from '../common/buckets';
import type { HeroMaterials } from '../common/materials';
import type { LightPool } from '../common/lights';
import { softDotTexture } from '../common/textures';
import { createFieldMaterial, fieldHeadGeometry, flowerField, flowerTint, type FieldInstance, type FlowerKind } from '../flowers';
import { makeProp } from '../props';
import { buildLantern } from '../structures/platform';
import { DEG, MT_ROOTS, SEED_ANGLE } from '../heroLayout';
import { vineMaterial } from '../motherTree/bloom';
import { trunkSurfaceRadius } from '../trees/trunk';
import { writeHut, type Hut } from './huts';
import type { MTBuild } from '../motherTree/build';
import type { HeroContext } from '../index';

const up = new THREE.Vector3(0, 1, 0);
const ground = (ctx: HeroContext, x: number, z: number, dy = 0) => new THREE.Vector3(x, ctx.heightAt(x, z) + dy, z);

function stoneAt(sink: Sink, p: THREE.Vector3, s: THREE.Vector3, rnd: () => number) {
  const b = sink('stone', p);
  const v = 0.75 + rnd() * 0.35;
  b.setColor(v, v * 0.97, v * 0.93);
  const g = new THREE.IcosahedronGeometry(1, 1);
  b.addGeometry(g, new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(), rnd() * 6, rnd())), s));
  g.dispose();
}

// ------------------------------------------------------------------------------------------- fire
function fireMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uTime: U.uTime, uPhase: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uPhase; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      void main(){
        vec2 uv = vUv; float t = uTime * 2.2 + uPhase;
        float nn = n(vec2(uv.x * 5.0, uv.y * 3.0 - t * 1.6)) * 0.6 + n(vec2(uv.x * 11.0, uv.y * 7.0 - t * 2.7)) * 0.4;
        float w = (0.5 - abs(uv.x - 0.5)) * 2.0;
        float shape = smoothstep(0.0, 0.5, w - uv.y * 0.85 + nn * 0.45 - 0.15);
        shape *= smoothstep(1.0, 0.25, uv.y) * smoothstep(0.0, 0.08, uv.y);
        vec3 c = mix(vec3(1.0, 0.25, 0.04), vec3(1.0, 0.82, 0.42), shape);
        gl_FragColor = vec4(c * shape * 2.4, shape);
      }`,
  });
}

export function buildFirePits(ctx: HeroContext, bk: Buckets, lights: LightPool) {
  const rnd = mulberry32(88);
  const group = new THREE.Group();
  group.name = 'firePits';
  ctx.scene.add(group);
  const flameCount = ctx.quality.level === 'low' ? 1 : ctx.quality.level === 'medium' ? 2 : 3;
  const mat = fireMaterial();
  ANCHORS.firePits.forEach((p, i) => {
    const c = ground(ctx, p.x, p.z);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      stoneAt(bk.sink, c.clone().add(new THREE.Vector3(Math.cos(a) * 1.15, 0.1, Math.sin(a) * 1.15)), new THREE.Vector3(0.32, 0.22, 0.26).multiplyScalar(0.9 + rnd() * 0.4), rnd);
    }
    const br = bk.get('branch');
    br.setColor(0.45, 0.35, 0.3);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + rnd();
      br.log(c.clone().add(new THREE.Vector3(Math.cos(a) * 0.75, 0.08, Math.sin(a) * 0.75)), c.clone().add(new THREE.Vector3(-Math.cos(a) * 0.1, 0.45, -Math.sin(a) * 0.1)), 0.09, 0.07, 5, true);
    }
    // embers bed
    const g = bk.get('glowAmber');
    g.setColor(2.5, 0.8, 0.2);
    const eb = new THREE.CircleGeometry(0.7, 12);
    g.addGeometry(eb, new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(c.x, c.y + 0.06, c.z));
    eb.dispose();
    // seating logs around
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4 + rnd() * 0.3;
      const sc = c.clone().add(new THREE.Vector3(Math.cos(a) * 3.2, 0.25, Math.sin(a) * 3.2));
      const t = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      br.setColor(0.6, 0.5, 0.42);
      br.log(sc.clone().addScaledVector(t, -0.9), sc.clone().addScaledVector(t, 0.9), 0.26, 0.24, 7, true);
    }
    ctx.collision.addBlocker({ kind: 'circle', x: c.x, z: c.z, r: 1.3, y0: c.y - 1, y1: c.y + 0.6, tag: 'village' });
    if (i < flameCount) {
      for (let k = 0; k < 3; k++) {
        const pl = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.1), mat.clone());
        (pl.material as THREE.ShaderMaterial).uniforms.uPhase.value = k * 3.7 + i;
        (pl.material as THREE.ShaderMaterial).uniforms.uTime = U.uTime;
        pl.position.set(c.x, c.y + 1.0, c.z);
        pl.rotation.y = (k / 3) * Math.PI;
        pl.renderOrder = 4;
        group.add(pl);
      }
    }
    lights.add({ pos: c.clone().add(new THREE.Vector3(0, 1.4, 0)), color: new THREE.Color(1, 0.55, 0.22), intensity: 9, distance: 16, flicker: 0.6 });
  });
}

// ------------------------------------------------------------------------------------------- farms
export function buildFarms(ctx: HeroContext, bk: Buckets): { prop: PropHandle; anchors: Record<string, THREE.Vector3> } {
  const rnd = mulberry32(12);
  const F = ANCHORS.farms;
  const group = new THREE.Group();
  group.name = 'farms';
  ctx.scene.add(group);
  const kinds: FlowerKind[] = ['violet', 'red', 'blue'];
  const lists: FieldInstance[][] = [[], [], []];
  const rows = 7;
  const rowLen = 13;
  const dirA = 0.15; // slight rotation of the field
  const along = new THREE.Vector3(Math.cos(dirA), 0, Math.sin(dirA));
  const across = new THREE.Vector3(-along.z, 0, along.x);
  const anchors: Record<string, THREE.Vector3> = {};
  for (let r = 0; r < rows; r++) {
    const off = (r - (rows - 1) / 2) * 2.5;
    const c = F.clone().addScaledVector(across, off);
    c.y = ctx.heightAt(c.x, c.z);
    // raised bed: wooden border + dark soil
    const wd = bk.get('wood');
    wd.setColor(0.7, 0.6, 0.5);
    for (const s of [-1, 1]) wd.box(frameMatrix(c.clone().addScaledVector(across, s * 0.75).add(new THREE.Vector3(0, 0.12, 0)), along), 0.12, 0.3, rowLen, 0.5);
    for (const s of [-1, 1]) wd.box(frameMatrix(c.clone().addScaledVector(along, s * rowLen * 0.5).add(new THREE.Vector3(0, 0.12, 0)), across), 0.12, 0.3, 1.6, 0.5);
    const so = bk.get('plain');
    so.setColor(0.13, 0.09, 0.06);
    so.box(frameMatrix(c.clone().add(new THREE.Vector3(0, 0.14, 0)), along), 1.4, 0.2, rowLen - 0.1, 1);
    const kind = r % 3;
    for (let i = 0; i < 26; i++) {
      const p = c.clone().addScaledVector(along, (i / 25 - 0.5) * (rowLen - 1)).addScaledVector(across, (rnd() - 0.5) * 0.9);
      p.y = c.y + 0.42;
      lists[kind].push({ pos: p, scale: 0.9 + rnd() * 0.5, color: flowerTint(kinds[kind], rnd), birth: rnd() * 0.5 });
      // leafy base
      if (i % 2 === 0) {
        const pl = bk.get('plain');
        pl.setColor(0.18 + rnd() * 0.05, 0.32 + rnd() * 0.1, 0.12);
        const cone = new THREE.ConeGeometry(0.16, 0.3, 5);
        pl.addGeometry(cone, new THREE.Matrix4().makeTranslation(p.x, c.y + 0.35, p.z));
        cone.dispose();
      }
    }
    ctx.collision.addBlocker({ kind: 'box', cx: c.x, cz: c.z, hw: 0.8, hd: rowLen / 2, rot: -Math.atan2(along.z, along.x) + Math.PI / 2, y0: c.y - 1, y1: c.y + 0.35, tag: 'village' });
  }
  const mat = createFieldMaterial();
  lists.forEach((l, k) => {
    const im = flowerField(kinds[k], l, mat);
    im.name = 'farm-' + kinds[k];
    group.add(im);
  });
  anchors.farmsGather = F.clone().addScaledVector(across, 1.25);
  anchors.npcElderFarms = F.clone().addScaledVector(across, -9.5).addScaledVector(along, 3);
  anchors.npcElderFarms.y = ctx.heightAt(anchors.npcElderFarms.x, anchors.npcElderFarms.z);
  const prop = makeProp(
    group,
    (v) => {
      mat.grow.value = v;
      mat.size.value = 0.35 + 0.65 * v;
      mat.glow.value = 0.3 + 0.7 * v;
    },
    0.35,
  );
  return { prop, anchors };
}

// ------------------------------------------------------------------------------------------- shrine
export function buildShrine(ctx: HeroContext, bk: Buckets, lights: LightPool) {
  const rnd = mulberry32(15);
  const S = ANCHORS.offeringShrine;
  const c = ground(ctx, S.x, S.z);
  // flat stone dais + bowls + cairns + carved figures + fungus candles
  stoneAt(bk.sink, c.clone().add(new THREE.Vector3(0, -0.15, 0)), new THREE.Vector3(1.6, 0.35, 1.3), rnd);
  const pl = bk.get('plain');
  for (let k = 0; k < 3; k++) {
    const a = k * 2.1 + 0.3;
    const p = c.clone().add(new THREE.Vector3(Math.cos(a) * 0.7, 0.22, Math.sin(a) * 0.6));
    pl.setColor(0x8a5a3a);
    const bowl = new THREE.SphereGeometry(0.22, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    pl.addGeometry(bowl, new THREE.Matrix4().makeRotationX(Math.PI).setPosition(p.x, p.y + 0.22, p.z));
    bowl.dispose();
  }
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + rnd() * 0.4;
    const base = c.clone().add(new THREE.Vector3(Math.cos(a) * 2.4, 0, Math.sin(a) * 2.1));
    base.y = ctx.heightAt(base.x, base.z);
    let y = 0;
    for (let s = 0; s < 3 + Math.floor(rnd() * 3); s++) {
      const sz = 0.28 - s * 0.04;
      stoneAt(bk.sink, base.clone().add(new THREE.Vector3(0, y + sz * 0.5, 0)), new THREE.Vector3(sz * 1.3, sz * 0.55, sz), rnd);
      y += sz * 0.9;
    }
    // fungus candle beside each cairn
    const g = bk.get('glowAmber');
    g.setColor(2.6, 1.6, 0.7);
    const cg = new THREE.CylinderGeometry(0.05, 0.06, 0.25, 6);
    const cp = base.clone().add(new THREE.Vector3(0.35, 0.12, 0));
    g.addGeometry(cg, new THREE.Matrix4().makeTranslation(cp.x, cp.y, cp.z));
    cg.dispose();
    const m = bk.get('glowMoss');
    m.setColor(0.5, 1.8, 1.5);
    const cap = new THREE.SphereGeometry(0.09, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2);
    m.addGeometry(cap, new THREE.Matrix4().makeTranslation(cp.x, cp.y + 0.12, cp.z));
    cap.dispose();
  }
  // carved figures (small wooden totems)
  const wd = bk.get('wood');
  for (let k = 0; k < 5; k++) {
    const p = c.clone().add(new THREE.Vector3((rnd() - 0.5) * 1.8, 0.25, (rnd() - 0.5) * 1.2));
    wd.setColor(0.8, 0.65, 0.5);
    wd.log(p, p.clone().add(new THREE.Vector3(0, 0.25 + rnd() * 0.15, 0)), 0.05, 0.035, 6, true);
    const hd = new THREE.SphereGeometry(0.045, 6, 4);
    wd.addGeometry(hd, new THREE.Matrix4().makeTranslation(p.x, p.y + 0.45, p.z));
    hd.dispose();
  }
  // ribbon garland on two posts
  const br = bk.get('branch');
  const pa = c.clone().add(new THREE.Vector3(-1.8, 0, 1.4)), pb = c.clone().add(new THREE.Vector3(1.8, 0, 1.6));
  br.log(pa, pa.clone().add(new THREE.Vector3(0, 2.1, 0)), 0.07, 0.06, 6, true);
  br.log(pb, pb.clone().add(new THREE.Vector3(0, 2.1, 0)), 0.07, 0.06, 6, true);
  const cl = bk.get('cloth');
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 12; i++) pts.push(pa.clone().lerp(pb, i / 12).add(new THREE.Vector3(0, 2.0 - Math.sin((i / 12) * Math.PI) * 0.5, 0)));
  cl.setColor(0.8, 0.35, 0.4);
  cl.tube(pts, () => 0.03, { radial: 4 });
  for (let i = 1; i < 12; i += 2) {
    cl.setColor([0xb79cff, 0xff7a6b, 0x6fb6ff][i % 3]);
    cl.box(frameMatrix(pts[i].clone().add(new THREE.Vector3(0, -0.2, 0)), new THREE.Vector3(1, 0, 0)), 0.12, 0.4, 0.01, 1);
  }
  ctx.collision.addBlocker({ kind: 'circle', x: c.x, z: c.z, r: 1.4, y0: c.y - 1, y1: c.y + 0.4, tag: 'village' });
  lights.add({ pos: c.clone().add(new THREE.Vector3(0, 1.2, 0)), color: new THREE.Color(1, 0.7, 0.4), intensity: 3, distance: 8, flicker: 0.15 });
  return { shrineFront: c.clone().add(new THREE.Vector3(0.4, 0, -2.2)), npcShrineChild: ground(ctx, S.x + 1.2, S.z - 1.8) };
}

// ------------------------------------------------------------------------------------------- healers + basket
export function buildHealers(ctx: HeroContext, bk: Buckets, lights: LightPool) {
  const rnd = mulberry32(19);
  const Hh = ANCHORS.healersHut;
  const A = ANCHORS.healersArgument;
  const face = Math.atan2(A.z - Hh.z, A.x - Hh.x);
  const hut: Hut = { pos: ground(ctx, Hh.x, Hh.z), R: 4.2, wallH: 2.7, face, style: 0, doomed: false };
  writeHut(bk.sink, hut, rnd, lights);
  ctx.collision.addBlocker({ kind: 'circle', x: hut.pos.x, z: hut.pos.z, r: 4.3, y0: hut.pos.y - 1, y1: hut.pos.y + 4, tag: 'village' });
  // drying rack with herb bundles beside the hut
  const rackC = ground(ctx, Hh.x + Math.cos(face + 1.2) * 6, Hh.z + Math.sin(face + 1.2) * 6);
  writeRack(bk.sink, rackC, face + 1.2 + Math.PI / 2, rnd, ctx.collision);
  // table at the argument spot with the basket
  const tc = ground(ctx, A.x + Math.cos(face + Math.PI / 2) * 1.2, A.z + Math.sin(face + Math.PI / 2) * 1.2);
  const wd = bk.get('wood');
  const tf = new THREE.Vector3(Math.cos(face), 0, Math.sin(face));
  wd.setColor(0.75, 0.62, 0.5);
  wd.box(frameMatrix(tc.clone().add(new THREE.Vector3(0, 0.82, 0)), tf), 1.6, 0.08, 0.8, 0.5);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) wd.box(frameMatrix(tc.clone().add(new THREE.Vector3(0, 0.4, 0)).addScaledVector(tf, sz * 0.32).addScaledVector(new THREE.Vector3(-tf.z, 0, tf.x), sx * 0.7), tf), 0.07, 0.8, 0.07, 0.5);
  ctx.collision.addBlocker({ kind: 'box', cx: tc.x, cz: tc.z, hw: 0.8, hd: 0.4, rot: -face + Math.PI / 2, y0: tc.y - 1, y1: tc.y + 0.85, tag: 'village' });
  // the basket (woven lathe) + violet blooms
  const bc = tc.clone().add(new THREE.Vector3(0, 0.86, 0));
  const group = new THREE.Group();
  group.name = 'violetBasket';
  ctx.scene.add(group);
  const bb = new MeshBuilder();
  const prof = [new THREE.Vector2(0.18, 0), new THREE.Vector2(0.3, 0.06), new THREE.Vector2(0.34, 0.2), new THREE.Vector2(0.36, 0.26)];
  const lathe = new THREE.LatheGeometry(prof, 18);
  bb.addGeometry(lathe, new THREE.Matrix4().makeTranslation(bc.x, bc.y, bc.z));
  lathe.dispose();
  const bm = new THREE.Mesh(bb.build({ colors: false }), new THREE.MeshStandardMaterial({ color: 0x9a7a50, roughness: 0.95, side: THREE.DoubleSide }));
  bm.castShadow = true;
  group.add(bm);
  const fl: FieldInstance[] = [];
  for (let i = 0; i < 22; i++) {
    const a = i * 2.399, r = 0.26 * Math.sqrt((i + 0.5) / 22);
    fl.push({ pos: bc.clone().add(new THREE.Vector3(Math.cos(a) * r, 0.2 + (i % 3) * 0.025, Math.sin(a) * r)), scale: 0.75, color: flowerTint('violet', rnd), birth: 0, normal: new THREE.Vector3(Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4) });
  }
  const fmat = createFieldMaterial();
  const im = flowerField('violet', fl, fmat);
  group.add(im);
  void fieldHeadGeometry;
  const prop = makeProp(group, (v) => (im.count = Math.round(v * fl.length)), 1);
  const side = new THREE.Vector3(-tf.z, 0, tf.x);
  return {
    prop,
    anchors: {
      healersTable: tc.clone(),
      npcHealerA: ground(ctx, tc.x + side.x * 1.6 + tf.x * 0.9, tc.z + side.z * 1.6 + tf.z * 0.9),
      npcHealerB: ground(ctx, tc.x - side.x * 1.6 + tf.x * 0.9, tc.z - side.z * 1.6 + tf.z * 0.9),
      violetBasketPos: bc.clone(),
      healersDoor: ground(ctx, hut.pos.x + Math.cos(face) * 5.4, hut.pos.z + Math.sin(face) * 5.4),
    },
  };
}

/** drying rack: two posts, a line and hanging bundles; blocks like a low wall */
export function writeRack(sink: Sink, c: THREE.Vector3, ang: number, rnd: () => number, col?: CollisionWorld) {
  const d = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
  const br = sink('branch', c);
  br.setColor(0.7, 0.62, 0.52);
  const a = c.clone().addScaledVector(d, -1.4), b = c.clone().addScaledVector(d, 1.4);
  col?.addBlocker({ kind: 'segment', ax: a.x, az: a.z, bx: b.x, bz: b.z, r: 0.2, y0: c.y - 0.5, y1: c.y + 1.95, tag: 'village' });
  for (const p of [a, b]) br.log(p, p.clone().add(new THREE.Vector3(0, 1.9, 0)), 0.06, 0.05, 5, true);
  br.log(a.clone().add(new THREE.Vector3(0, 1.8, 0)), b.clone().add(new THREE.Vector3(0, 1.8, 0)), 0.04, 0.04, 5, false);
  const pl = sink('plain', c);
  const cols = [0x8a70b8, 0xb06050, 0x6080b0, 0x9a9060, 0x70905a];
  for (let i = 0; i < 9; i++) {
    const p = a.clone().lerp(b, (i + 0.5) / 9).add(new THREE.Vector3(0, 1.48, 0));
    pl.setColor(cols[i % cols.length]);
    const cone = new THREE.ConeGeometry(0.09 + rnd() * 0.04, 0.5, 6, 1, true);
    pl.addGeometry(cone, new THREE.Matrix4().makeRotationX(Math.PI).setPosition(p));
    cone.dispose();
  }
}

// ------------------------------------------------------------------------------------------- fallen beam
export function buildFallenBeam(ctx: HeroContext, bk: Buckets, mats: HeroMaterials) {
  const B = ANCHORS.fallenBeam;
  const c = ground(ctx, B.x, B.z);
  const ang = 0.4;
  const d = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
  const side = new THREE.Vector3(-d.z, 0, d.x);
  const liftY = 7.4;
  // scaffold: two A-frames of lashed poles, with a cross-member waiting for the beam
  const br = bk.get('branch');
  br.setColor(0.75, 0.68, 0.58);
  for (const s of [-1, 1]) {
    const fc = c.clone().addScaledVector(d, s * 5.2);
    const top = fc.clone().add(new THREE.Vector3(0, liftY + 0.6, 0));
    for (const k of [-1, 1]) {
      const foot = fc.clone().addScaledVector(side, k * 1.8);
      foot.y = ctx.heightAt(foot.x, foot.z) - 0.3;
      br.log(foot, top.clone().addScaledVector(side, k * 0.25), 0.16, 0.12, 6, true);
      ctx.collision.addBlocker({ kind: 'circle', x: foot.x, z: foot.z, r: 0.3, y0: foot.y, y1: foot.y + 3, tag: 'village' });
    }
    br.log(fc.clone().addScaledVector(side, -1.2).add(new THREE.Vector3(0, liftY - 0.6, 0)), fc.clone().addScaledVector(side, 1.2).add(new THREE.Vector3(0, liftY - 0.6, 0)), 0.12, 0.12, 6, true);
    // rope lashings
    const pl = bk.get('plain');
    pl.setColor(0.4, 0.32, 0.22);
    const tor = new THREE.TorusGeometry(0.2, 0.04, 4, 10);
    pl.addGeometry(tor, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(top.clone().add(new THREE.Vector3(0, -0.3, 0))));
    tor.dispose();
  }
  // tools + rope coils + baskets of stones (waiting builders)
  writeRack(bk.sink, c.clone().addScaledVector(side, 6), ang, mulberry32(4), ctx.collision);
  // the beam itself (animated prop)
  const beamGeo = new MeshBuilder();
  beamGeo.setColor(0.8, 0.7, 0.6);
  beamGeo.box(new THREE.Matrix4(), 0.95, 0.85, 12.5, 0.5);
  const beam = new THREE.Mesh(beamGeo.build(), mats.wood);
  beam.castShadow = beam.receiveShadow = true;
  const group = new THREE.Group();
  group.name = 'fallenBeam';
  group.add(beam);
  ctx.scene.add(group);
  const lying = new THREE.Matrix4().compose(c.clone().addScaledVector(side, -2.6).add(new THREE.Vector3(0, 0.42, 0)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.04, -ang + Math.PI / 2 + 0.25, 0.03)), new THREE.Vector3(1, 1, 1));
  const lifted = new THREE.Matrix4().compose(c.clone().add(new THREE.Vector3(0, liftY, 0)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -ang + Math.PI / 2, 0)), new THREE.Vector3(1, 1, 1));
  const pA = new THREE.Vector3(), qA = new THREE.Quaternion(), pB = new THREE.Vector3(), qB = new THREE.Quaternion(), s = new THREE.Vector3();
  lying.decompose(pA, qA, s);
  lifted.decompose(pB, qB, s);
  const blocker = ctx.collision.addBlocker({ kind: 'box', cx: pA.x, cz: pA.z, hw: 0.5, hd: 6.25, rot: -(-ang + Math.PI / 2 + 0.25) + 0, y0: c.y - 1, y1: c.y + 0.9, tag: 'fallenBeam' });
  const prop = makeProp(
    group,
    (v) => {
      const e = v * v * (3 - 2 * v);
      const arc = Math.sin(e * Math.PI) * 1.5;
      group.position.lerpVectors(pA, pB, e).add(new THREE.Vector3(0, arc, 0));
      group.quaternion.slerpQuaternions(qA, qB, e);
      blocker.enabled = v < 0.3;
    },
    0,
  );
  return {
    prop,
    beamMesh: beam,
    anchors: {
      npcBuilder1: ground(ctx, c.x + side.x * -4.4 + d.x * 2, c.z + side.z * -4.4 + d.z * 2),
      npcBuilder2: ground(ctx, c.x + side.x * -4.2 - d.x * 2.5, c.z + side.z * -4.2 - d.z * 2.5),
      npcBuilder3: ground(ctx, c.x + side.x * 3.5, c.z + side.z * 3.5),
      fallenBeamView: ground(ctx, c.x + side.x * -10, c.z + side.z * -10, 1.7),
    },
  };
}

// ------------------------------------------------------------------------------------------- root props (apparatus + blue seed)
export function buildRootProps(ctx: HeroContext, mt: MTBuild) {
  const rnd = mulberry32(61);
  const props: Record<string, PropHandle> = {};
  const anchors: Record<string, THREE.Vector3> = {};
  // --- apparatus: tungsten strands spiralling around the exposed roots by the gatherers
  const grow = { value: 0 };
  const smat = vineMaterial(grow, 0xc8d6e2, 0xa5f3fc);
  smat.metalness = 0.9;
  smat.roughness = 0.25;
  const vb = new MeshBuilder({ aVine: 4 });
  const ri = MT_ROOTS.findIndex((r) => r.a === 34), rj = MT_ROOTS.findIndex((r) => r.a === 62);
  const devA = 47 * DEG;
  const devR = trunkSurfaceRadius(mt.trunk, devA, 1) + 2.4;
  const dev = ground(ctx, Math.cos(devA) * devR, Math.sin(devA) * devR);
  for (const idx of [ri, rj]) {
    const S = mt.roots[idx];
    if (!S) continue;
    for (let strand = 0; strand < 3; strand++) {
      const pts: THREE.Vector3[] = [dev.clone().add(new THREE.Vector3(0, 0.9, 0))];
      const n = 40;
      for (let i = 0; i <= n; i++) {
        const t = 0.06 + (i / n) * 0.42;
        const f = t * (S.length - 1);
        const k = Math.min(S.length - 2, Math.floor(f));
        const u = f - k;
        const a = S[k], b = S[k + 1];
        const c = new THREE.Vector3(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * u);
        const r = (a.r + (b.r - a.r) * u) * 1.03;
        const ax = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize();
        const s1 = new THREE.Vector3().crossVectors(ax, up).normalize();
        const s2 = new THREE.Vector3().crossVectors(s1, ax).normalize();
        const ang = i * 0.55 + strand * 2.1;
        const p = c.addScaledVector(s1, Math.cos(ang) * r).addScaledVector(s2, Math.sin(ang) * r);
        if (p.y < ctx.heightAt(p.x, p.z) + 0.05) p.y = ctx.heightAt(p.x, p.z) + 0.05;
        pts.push(p);
      }
      const path = smoothPath(pts, 90);
      vb.tube(path, () => 0.035, {
        radial: 4,
        onVertex: (i, _a, _s, center) => vb.setExtra('aVine', center.x, center.y, center.z, (i / (path.length - 1)) * 0.95),
      });
    }
  }
  // the apparatus device: a wooden tripod loom with a stone bowl of tungsten and a spindle
  const dg = new THREE.Group();
  dg.name = 'apparatus';
  const dmat = new THREE.MeshStandardMaterial({ color: 0x7a5a40, roughness: 0.9 });
  const tb = new MeshBuilder();
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    tb.log(new THREE.Vector3(Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55), new THREE.Vector3(0, 1.15, 0), 0.04, 0.03, 5, true);
  }
  tb.log(new THREE.Vector3(-0.35, 0.95, 0), new THREE.Vector3(0.35, 0.95, 0), 0.05, 0.05, 6, true);
  const tripod = new THREE.Mesh(tb.build({ colors: false }), dmat);
  tripod.castShadow = true;
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.16, 12), new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: 0.9 }));
  bowl.position.y = 0.5;
  const dustMat = new THREE.MeshStandardMaterial({ color: 0xdfe8f0, metalness: 0.9, roughness: 0.3, emissive: 0xa5f3fc, emissiveIntensity: 0.2 });
  const dust = new THREE.Mesh(new THREE.CircleGeometry(0.19, 12), dustMat);
  dust.rotation.x = -Math.PI / 2;
  dust.position.y = 0.585;
  const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 10), new THREE.MeshStandardMaterial({ color: 0xd8e4ee, metalness: 1, roughness: 0.2, emissive: 0xa5f3fc, emissiveIntensity: 0.3 }));
  spindle.rotation.z = Math.PI / 2;
  spindle.position.y = 0.95;
  dg.add(tripod, bowl, dust, spindle);
  dg.position.copy(dev);
  dg.rotation.y = -devA;
  const strands = new THREE.Mesh(vb.build({ colors: false }), smat);
  strands.frustumCulled = false;
  const all = new THREE.Group();
  all.add(dg, strands);
  ctx.scene.add(all);
  ctx.collision.addBlocker({ kind: 'circle', x: dev.x, z: dev.z, r: 0.55, y0: dev.y - 1, y1: dev.y + 1.2, tag: 'village' });
  props.apparatus = makeProp(
    all,
    (v) => {
      all.visible = v > 0.001;
      grow.value = Math.min(1, v * 1.05);
      smat.emissiveIntensity = 0.25 + v * 1.6;
      (spindle.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.3 + v * 1.5;
      dustMat.emissiveIntensity = 0.2 + v;
    },
    0,
  );
  anchors.apparatusSpot = dev.clone();
  anchors.apparatusStand = ground(ctx, dev.x - Math.cos(devA) * 1.4 + Math.sin(devA) * 0.6, dev.z - Math.sin(devA) * 1.4 - Math.cos(devA) * 0.6);
  anchors.flowerPressRoot = mt.roots[ri] ? new THREE.Vector3(mt.roots[ri][4].x, mt.roots[ri][4].y + mt.roots[ri][4].r, mt.roots[ri][4].z) : dev.clone();
  for (let i = 0; i < 3; i++) {
    const a = (40 + i * 9) * DEG;
    const r = devR + 1.5 + (i % 2) * 1.6;
    anchors['npcGatherer' + (i + 1)] = ground(ctx, Math.cos(a) * r, Math.sin(a) * r);
  }

  // --- the Elder's blue seed in a crack between two roots (side away from the fall)
  const seedA = SEED_ANGLE;
  const seedR = trunkSurfaceRadius(mt.trunk, seedA, 0.5) + 1.2;
  const sp = ground(ctx, Math.cos(seedA) * seedR, Math.sin(seedA) * seedR, 0.02);
  const sg = new THREE.Group();
  sg.name = 'blueSeed';
  sg.position.copy(sp);
  const seedMat = new THREE.MeshStandardMaterial({ color: 0x3a6aa8, emissive: 0x6fb6ff, emissiveIntensity: 1.4, roughness: 0.4 });
  const seed = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), seedMat);
  seed.scale.set(1, 1.35, 1);
  seed.position.y = 0.03;
  // crack in the soil (dark sliver)
  const crack = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.12), new THREE.MeshStandardMaterial({ color: 0x0c0806, roughness: 1 }));
  crack.rotation.x = -Math.PI / 2;
  crack.rotation.z = seedA;
  crack.position.y = 0.012;
  const glowMat = new THREE.MeshBasicMaterial({ map: softDotTexture(), color: 0x4fa8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.04;
  const sprouts = new THREE.Group();
  const sprMat = new THREE.MeshStandardMaterial({ color: 0x5aa0e0, emissive: 0x4f9fff, emissiveIntensity: 0.9 });
  for (let i = 0; i < 9; i++) {
    const s = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.12 + rnd() * 0.08, 4), sprMat);
    const a = rnd() * 6.28, r = 0.1 + rnd() * 0.5;
    s.position.set(Math.cos(a) * r, 0.06, Math.sin(a) * r);
    sprouts.add(s);
  }
  sg.add(crack, seed, glow, sprouts);
  ctx.scene.add(sg);
  props.blueSeed = makeProp(
    sg,
    (v) => {
      sg.visible = v > 0.001;
      seed.visible = v > 0.05;
      seed.scale.setScalar(Math.min(1, v * 2.2)).multiply(new THREE.Vector3(1, 1.35, 1));
      seed.position.y = 0.03 - THREE.MathUtils.smoothstep(v, 0.3, 0.5) * 0.05;
      const g = THREE.MathUtils.smoothstep(v, 0.5, 1);
      glowMat.opacity = 0.15 * THREE.MathUtils.smoothstep(v, 0.35, 0.5) + g * 0.9;
      glow.scale.setScalar(0.4 + g * 0.9);
      sprouts.visible = g > 0.05;
      sprouts.scale.setScalar(Math.max(0.01, g));
    },
    0,
  );
  anchors.seedCrack = sp.clone();
  anchors.seedKneel = ground(ctx, sp.x + Math.cos(seedA) * 1.1, sp.z + Math.sin(seedA) * 1.1);
  return { props, anchors };
}

// ------------------------------------------------------------------------------------------- clutter
export function buildClutter(ctx: HeroContext, bk: Buckets, huts: Hut[]) {
  const rnd = mulberry32(99);
  for (const h of huts) {
    if (h.doomed && rnd() < 0.5) continue;
    const r = rnd();
    const a = h.face + (rnd() < 0.5 ? 1 : -1) * (1.1 + rnd() * 0.6);
    const p = ground(ctx, h.pos.x + Math.cos(a) * (h.R + 1.6), h.pos.z + Math.sin(a) * (h.R + 1.6));
    if (r < 0.35) writeRack(bk.sink, p, a + Math.PI / 2, rnd, ctx.collision);
    else if (r < 0.75) {
      // baskets
      for (let k = 0; k < 2 + Math.floor(rnd() * 2); k++) {
        const q = p.clone().add(new THREE.Vector3((rnd() - 0.5) * 1.2, 0, (rnd() - 0.5) * 1.2));
        const pl = bk.get('branch');
        pl.setColor(0.85, 0.72, 0.5);
        const s = 0.6 + rnd() * 0.5;
        const lathe = new THREE.LatheGeometry([new THREE.Vector2(0.15 * s, 0), new THREE.Vector2(0.24 * s, 0.1 * s), new THREE.Vector2(0.27 * s, 0.32 * s), new THREE.Vector2(0.25 * s, 0.36 * s)], 10);
        pl.addGeometry(lathe, new THREE.Matrix4().makeTranslation(q.x, q.y, q.z));
        lathe.dispose();
      }
    } else {
      // short branch fence arc
      const br = bk.get('branch');
      br.setColor(0.7, 0.6, 0.5);
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 4; k++) {
        const fa = a - 0.5 + k * 0.25;
        const q = ground(ctx, h.pos.x + Math.cos(fa) * (h.R + 2.4), h.pos.z + Math.sin(fa) * (h.R + 2.4));
        br.log(q.clone().add(new THREE.Vector3(0, -0.2, 0)), q.clone().add(new THREE.Vector3(0, 0.95, 0)), 0.05, 0.04, 5, true);
        pts.push(q.clone().add(new THREE.Vector3(0, 0.8, 0)));
      }
      br.tube(smoothPath(pts, 12), () => 0.035, { radial: 4 });
    }
  }
}
export { buildLantern };
