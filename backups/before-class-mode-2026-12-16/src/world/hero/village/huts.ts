// Village huts: round cob huts with domed / conical / mushroom-cap roofs of bark shingles and moss,
// glowing amber round doors and windows, roots grown around their bases, lanterns.
// Huts in the Mother Tree's fall path are merged into a separate set with a "crushed" morph target.
import * as THREE from 'three';
import { mulberry32, noise2 } from '../../../core/math';
import { MeshBuilder, frameMatrix } from '../common/builder';
import { barkTube, Buckets, type Sink } from '../common/buckets';
import type { HeroMaterials } from '../common/materials';
import type { LightPool } from '../common/lights';
import { buildLantern } from '../structures/platform';
import { FALL, VILLAGE_TREES, distToPaths, mtR, SPLIT_Y } from '../heroLayout';
import { ANCHORS, VILLAGE, HOME_TREE } from '../../layout';
import type { RootSample } from '../trees/roots';
import type { HeroContext } from '../index';
import { smoothPath } from '../common/builder';

export interface Hut {
  pos: THREE.Vector3;
  R: number;
  wallH: number;
  face: number;
  style: 0 | 1 | 2;
  doomed: boolean;
}

/** is this point under the fallen Mother Tree (trunk or crown)? */
export function inFallPath(x: number, z: number, pad = 0) {
  const s = x * FALL.x + z * FALL.z;
  const lat = Math.abs(-x * FALL.z + z * FALL.x);
  if (s < 8 || s > 150) return false;
  const w = s < 95 ? mtR(SPLIT_Y + s) + 2 : 20;
  return lat < w + pad;
}

export function placeHuts(ctx: HeroContext, roots: RootSample[][], count: number, extraAvoid: [number, number, number][]): Hut[] {
  const rnd = mulberry32(777);
  const huts: Hut[] = [];
  const avoid: [number, number, number][] = [
    ...VILLAGE.keepClear,
    ...VILLAGE_TREES.map((t) => [t.pos.x, t.pos.z, 9] as [number, number, number]),
    ...ANCHORS.firePits.map((p) => [p.x, p.z, 6.5] as [number, number, number]),
    [HOME_TREE.pos.x, HOME_TREE.pos.z, 15],
    [ANCHORS.healersHut.x, ANCHORS.healersHut.z, 8],
    [ANCHORS.scrapedKnee.x, ANCHORS.scrapedKnee.z, 5],
    ...extraAvoid,
  ];
  for (let tries = 0; tries < 4000 && huts.length < count; tries++) {
    const a = rnd() * Math.PI * 2;
    const r = 37 + Math.sqrt(rnd()) * (VILLAGE.hutRingOuter - 37);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const R = 2.2 + rnd() * 1.6;
    if (avoid.some(([ax, az, ar]) => Math.hypot(x - ax, z - az) < ar + R + 1)) continue;
    if (distToPaths(x, z) < R + 2.2) continue;
    if (huts.some((h) => Math.hypot(x - h.pos.x, z - h.pos.z) < h.R + R + 2.6)) continue;
    const g = ctx.heightAt(x, z);
    if (g < -1.5) continue;
    let steep = false;
    for (const [dx, dz] of [[R, 0], [-R, 0], [0, R], [0, -R]]) if (Math.abs(ctx.heightAt(x + dx, z + dz) - g) > 0.9) steep = true;
    if (steep) continue;
    let nearRoot = false;
    for (const S of roots) for (const s of S) if (Math.hypot(x - s.x, z - s.z) < R + s.r + 1) nearRoot = true;
    if (nearRoot) continue;
    // face the nearest path (doors open onto the lanes)
    let best = 0, bd = Infinity;
    for (let k = 0; k < 16; k++) {
      const fa = (k / 16) * Math.PI * 2;
      const d = distToPaths(x + Math.cos(fa) * (R + 2), z + Math.sin(fa) * (R + 2));
      if (d < bd) (bd = d), (best = fa);
    }
    huts.push({ pos: new THREE.Vector3(x, g, z), R, wallH: 1.9 + rnd() * 0.8, face: best, style: Math.floor(rnd() * 3) as 0 | 1 | 2, doomed: inFallPath(x, z, R) });
  }
  return huts;
}

/** Write one hut into the sink. */
/** opts.deck: the hut stands on a wooden platform (no stone footing, no roots, wall starts at the deck). */
export function writeHut(sink: Sink, h: Hut, rnd: () => number, lights?: LightPool, opts: { deck?: boolean } = {}) {
  const { pos: C, R, wallH, face } = h;
  const onDeck = !!opts.deck;
  const at = (a: number, r: number, y: number) => new THREE.Vector3(C.x + Math.cos(a) * r, C.y + y, C.z + Math.sin(a) * r);
  // stone foundation
  const st = sink('stone', C);
  const n = onDeck ? 0 : Math.round(R * 4);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + rnd() * 0.2;
    const s = 0.35 + rnd() * 0.25;
    st.setColor(0.8 + rnd() * 0.3, 0.8 + rnd() * 0.25, 0.75 + rnd() * 0.2);
    const sg = new THREE.IcosahedronGeometry(1, 0);
    st.addGeometry(sg, new THREE.Matrix4().compose(at(a, R + 0.05, 0.05), new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(), rnd() * 6, rnd())), new THREE.Vector3(s * 1.4, s * 0.7, s)));
    sg.dispose();
  }
  // wall (lathe)
  const w = sink('wall', C);
  const segA = 22, segY = 6;
  const base = w.count;
  for (let j = 0; j <= segY; j++) {
    const t = j / segY;
    const y0w = onDeck ? 0 : -0.3;
    const y = y0w + t * (wallH - y0w);
    const rr = R * (1 + 0.05 * Math.sin(t * Math.PI)) - t * 0.05;
    for (let i = 0; i <= segA; i++) {
      const a = (i / segA) * Math.PI * 2;
      const c = 0.8 + 0.25 * noise2(C.x + a * 2, y + C.z) - 0.25 * Math.max(0, 1 - y / 0.5);
      w.setColor(c, c * 0.93, c * 0.85);
      const p = at(a, rr, y);
      w.v(p.x, p.y, p.z, Math.cos(a), 0, Math.sin(a), (a * R) / 2, y / 2);
    }
  }
  for (let j = 0; j < segY; j++)
    for (let i = 0; i < segA; i++) {
      const a0 = base + j * (segA + 1) + i;
      w.quad(a0, a0 + segA + 1, a0 + segA + 2, a0 + 1);
    }
  // roof
  const rf = sink('roof', C);
  const eaveR = R + 0.55 + rnd() * 0.3;
  const peak = wallH + R * (h.style === 1 ? 1.15 : h.style === 2 ? 0.75 : 0.9);
  const prof = (t: number) => {
    // t 0 eave → 1 apex: radius, height
    if (h.style === 0) return [eaveR * Math.cos((t * Math.PI) / 2), wallH - 0.15 + (peak - wallH) * Math.sin((t * Math.PI) / 2)];
    if (h.style === 1) return [eaveR * (1 - t), wallH - 0.2 + (peak - wallH) * Math.pow(t, 0.85)];
    const bulge = eaveR * (1.05 * Math.sin((1 - t) * Math.PI * 0.62) + 0.02);
    return [bulge, wallH - 0.25 + (peak - wallH) * Math.sin((t * Math.PI) / 2)];
  };
  // layered bark-shingle thatch: 4-6 overlapping tiers (readable silhouette, baked overlap shading),
  // each hut tinted between weathered bark brown and moss green
  const tiers = 4 + Math.floor(rnd() * 3);
  const mossy = rnd();
  const tint = mossy < 0.55 ? [1.0, 0.86, 0.7] : mossy < 0.85 ? [0.86, 0.9, 0.68] : [0.95, 0.8, 0.72];
  const shaped = (t: number): [number, number, number] => {
    const [rr, yy] = prof(t);
    const f = (t * tiers) % 1; // 0 at the bottom edge of a tier → 1 at its top
    const lap = (1 - f) * (1 - t * 0.7);
    return [rr * (1 + 0.075 * lap), yy - 0.1 * lap, f];
  };
  const rb = rf.count;
  const segR = tiers * 4;
  let slope = 0;
  for (let j = 0; j < 12; j++) {
    const [r0, y0] = prof(j / 12), [r1, y1] = prof((j + 1) / 12);
    slope += Math.hypot(r1 - r0, y1 - y0);
  }
  for (let j = 0; j <= segR; j++) {
    const t = j / segR;
    const [rr, yy, f] = shaped(Math.min(t, 0.9999));
    // profile tangent by central difference on the smooth profile (clamped: never a zero vector)
    const ta = Math.max(0, Math.min(0.97, t - 0.015)), tb = ta + 0.03;
    const [ra, ya] = prof(ta), [rb2, yb] = prof(tb);
    const lapTilt = (1 - f) * 0.35; // tier faces tilt outward at their lower edge
    for (let i = 0; i <= segA; i++) {
      const a = (i / segA) * Math.PI * 2;
      const lump = 1 + 0.05 * noise2(a * 3 + C.x, t * 4 + C.z);
      const p = at(a, rr * lump, yy);
      const dr = rb2 - ra, dy = yb - ya;
      const nrm = new THREE.Vector3(Math.cos(a) * dy, -dr, Math.sin(a) * dy);
      if (nrm.lengthSq() < 1e-10) nrm.set(0, 1, 0);
      nrm.normalize();
      if (nrm.y < 0) nrm.negate();
      nrm.x += Math.cos(a) * lapTilt;
      nrm.z += Math.sin(a) * lapTilt;
      nrm.normalize();
      if (t > 0.999) nrm.set(0, 1, 0);
      const c = (1.0 - 0.4 * f * f) * (0.85 + 0.18 * noise2(a * 5 + C.z, t * 3));
      rf.setColor(c * tint[0], c * tint[1], c * tint[2]);
      rf.v(p.x, p.y, p.z, nrm.x, nrm.y, nrm.z, (a * eaveR) / 2.4, ((1 - t) * slope) / 2.4);
    }
  }
  for (let j = 0; j < segR; j++)
    for (let i = 0; i < segA; i++) {
      const a0 = rb + j * (segA + 1) + i;
      rf.quad(a0, a0 + segA + 1, a0 + segA + 2, a0 + 1);
    }
  // eave underside ring (thick lip)
  const lip: THREE.Vector3[] = [];
  for (let i = 0; i <= segA; i++) lip.push(at((i / segA) * Math.PI * 2, eaveR - 0.05, prof(0)[1] - 0.05));
  const br = sink('branch', C);
  br.setColor(0.6, 0.5, 0.42);
  br.tube(lip, () => 0.12, { radial: 5 });
  // round glowing door + frame, round windows
  const g = sink('glowAmber', C);
  const dn = new THREE.Vector3(Math.cos(face), 0, Math.sin(face));
  const doorR = 0.62 + R * 0.06;
  const doorC = at(face, R * 1.02 + 0.03, doorR + 0.05);
  g.setColor(2.0, 1.15, 0.45);
  const disc = new THREE.CircleGeometry(doorR, 18);
  g.addGeometry(disc, frameMatrix(doorC, dn));
  br.setColor(0.55, 0.42, 0.32);
  const ring = new THREE.TorusGeometry(doorR + 0.05, 0.08, 5, 18);
  br.addGeometry(ring, frameMatrix(doorC.clone().addScaledVector(dn, 0.02), dn));
  // door slats (dark wood bars over the glow)
  for (let k = -2; k <= 2; k++) {
    const side = new THREE.Vector3(-dn.z, 0, dn.x);
    const p = doorC.clone().addScaledVector(side, k * doorR * 0.38).addScaledVector(dn, 0.03);
    br.box(frameMatrix(p, dn), 0.07, doorR * 2 * Math.sqrt(Math.max(0.05, 1 - (k * 0.38) ** 2)) * 0.95, 0.04, 1);
  }
  const nw = 1 + Math.floor(rnd() * 2);
  for (let k = 0; k < nw; k++) {
    const wa = face + (k === 0 ? 1.4 : -1.5) + (rnd() - 0.5) * 0.3;
    const wn = new THREE.Vector3(Math.cos(wa), 0, Math.sin(wa));
    const wc = at(wa, R * 1.03 + 0.02, wallH * 0.62);
    g.setColor(1.8, 1.05, 0.4);
    const wd = new THREE.CircleGeometry(0.24, 12);
    g.addGeometry(wd, frameMatrix(wc, wn));
    wd.dispose();
    const wr = new THREE.TorusGeometry(0.27, 0.05, 4, 12);
    br.addGeometry(wr, frameMatrix(wc, wn));
    wr.dispose();
  }
  disc.dispose();
  ring.dispose();
  // roots grown around the base
  const bkb = sink('bark', C);
  for (let k = 0; k < (onDeck ? 0 : 2); k++) {
    const a0 = face + 1.2 + k * 2.4 + rnd();
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const a = a0 + t * (1.2 + rnd() * 0.3);
      const rr = R + 0.25 + Math.sin(t * Math.PI) * 0.15;
      pts.push(at(a, rr, 0.15 + Math.sin(t * Math.PI) * (0.6 + rnd() * 0.5)));
    }
    pts.push(at(a0 + 1.5, R + 1.4, -0.2));
    barkTube(bkb, smoothPath(pts, 16), (t) => 0.22 * (1 - t * 0.6) + 0.05, { radial: 6, seed: C.x + k, moss: 0.6, vd: () => 2 });
  }
  // lantern by the door
  if (onDeck) {
    // no post to walk into on a narrow deck: a short bracket under the eave, above head height
    const la = face + 0.6;
    br.log(at(la, R - 0.1, wallH - 0.1), at(la, R + 0.34, wallH + 0.02), 0.045, 0.035, 5, true);
    buildLantern(sink, at(la, R + 0.3, wallH - 0.38), rnd() < 0.5 ? 'amber' : 'moss', rnd, 0.8);
  } else {
    const lp = at(face + 0.45, R + 0.5, 1.75);
    br.log(at(face + 0.45, R + 0.5, 0), at(face + 0.45, R + 0.5, 2.3), 0.05, 0.04, 5, true);
    buildLantern(sink, lp, rnd() < 0.5 ? 'amber' : 'moss', rnd);
  }
  lights?.add({ pos: doorC.clone().addScaledVector(dn, 1.2), color: new THREE.Color(1, 0.62, 0.3), intensity: 2.2, distance: 7, enabled: () => !h.doomed || true });
}

/**
 * Build all huts. Doomed huts go into a separate Buckets whose meshes get a "crushed" morph target.
 * Returns crush(v) to animate them.
 */
export function buildHuts(ctx: HeroContext, staticBk: Buckets, mats: HeroMaterials, huts: Hut[], lights: LightPool) {
  const rnd = mulberry32(31337);
  const doomedBk = new Buckets();
  for (const h of huts) writeHut(h.doomed ? doomedBk.sink : staticBk.sink, h, rnd, h.doomed ? undefined : lights);
  // collision for every hut (doomed ones get tag 'hutsDoomed', turned off when crushed flat)
  for (const h of huts) ctx.collision.addBlocker({ kind: 'circle', x: h.pos.x, z: h.pos.z, r: h.R + 0.1, y0: h.pos.y - 1, y1: h.pos.y + h.wallH + 1, tag: h.doomed ? 'hutsDoomed' : 'huts' });
  const group = new THREE.Group();
  group.name = 'huts-doomed';
  ctx.scene.add(group);
  const meshes = Object.values(doomedBk.flush(group, mats, { name: 'doomed' })) as THREE.Mesh[];
  const doomed = huts.filter((h) => h.doomed);
  for (const m of meshes) {
    const pos = m.geometry.attributes.position as THREE.BufferAttribute;
    const crushed = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      let hb = doomed[0], bd = Infinity;
      for (const h of doomed) {
        const d = (x - h.pos.x) ** 2 + (z - h.pos.z) ** 2;
        if (d < bd) (bd = d), (hb = h);
      }
      const hh = y - hb.pos.y;
      const k = Math.max(0, hh);
      const seed = hb.pos.x * 0.37 + hb.pos.z * 0.11;
      const tiltX = Math.sin(seed * 3.1) * 0.35, tiltZ = Math.cos(seed * 2.3) * 0.35;
      crushed[i * 3] = x + k * tiltX + (x - hb.pos.x) * 0.25 * Math.min(1, k / 2);
      crushed[i * 3 + 1] = hb.pos.y + Math.min(hh, k * 0.22 + Math.sin(x * 3 + z * 2) * 0.08);
      crushed[i * 3 + 2] = z + k * tiltZ + (z - hb.pos.z) * 0.25 * Math.min(1, k / 2);
    }
    m.geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(crushed, 3)];
    m.geometry.morphTargetsRelative = false;
    m.updateMorphTargets();
    m.morphTargetInfluences = [0];
  }
  let cur = 0, target = 0;
  return {
    huts,
    crush(instant: boolean) {
      target = 1;
      if (instant) cur = 1;
      ctx.collision.setTagEnabled('hutsDoomed', false);
      meshes.forEach((m) => (m.morphTargetInfluences![0] = cur));
    },
    reset() {
      target = cur = 0;
      ctx.collision.setTagEnabled('hutsDoomed', true);
      meshes.forEach((m) => (m.morphTargetInfluences![0] = 0));
    },
    update(dt: number) {
      if (cur === target) return;
      cur = Math.min(target, cur + dt * 5);
      meshes.forEach((m) => (m.morphTargetInfluences![0] = cur));
    },
  };
}
export type HutsSystem = ReturnType<typeof buildHuts>;
export { MeshBuilder };
