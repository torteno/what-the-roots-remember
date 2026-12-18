// Upper phase: big village sequoias carrying platforms, linked to each other, to the Home Tree and to
// the Mother Tree's lower deck by bridges of intertwined branches. Mother-Tree bridges snap in the fall.
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import type { Buckets } from '../common/buckets';
import type { HeroMaterials } from '../common/materials';
import type { LightPool } from '../common/lights';
import type { Clump } from '../trees/foliage';
import { buildSequoia } from '../trees/sequoia';
import { buildRingPlatform } from '../structures/platform';
import { buildHelixStairs } from '../structures/stairs';
import { buildBridge } from '../structures/bridge';
import { BreakableBridge } from '../structures/breakable';
import { MT_DECK, UPPER_BRIDGES, VILLAGE_TREES, angOf, seqR, type BridgeEnd } from '../heroLayout';
import type { HeroContext } from '../index';

export function buildVillageTrees(ctx: HeroContext, bk: Buckets, mats: HeroMaterials, clumps: Clump[], lights: LightPool, homeDeckPoint: (towards: THREE.Vector3) => THREE.Vector3) {
  const rnd = mulberry32(5150);
  const col = ctx.collision;
  const anchors: Record<string, THREE.Vector3> = {};
  // rail gaps per (tree, deck) toward bridge partners
  const centre = (e: BridgeEnd) => (e.tree === -1 ? new THREE.Vector3(0, 0, 0) : e.tree === -2 ? new THREE.Vector3(-38, 0, 22) : VILLAGE_TREES[e.tree].pos);
  const gaps = new Map<string, [number, number][]>();
  for (const [a, b] of UPPER_BRIDGES)
    for (const [e, o] of [[a, b], [b, a]] as const) {
      if (e.tree < 0) continue;
      const c = centre(e), oc = centre(o);
      const ang = angOf(oc.x - c.x, oc.z - c.z);
      const k = `${e.tree}:${e.deck}`;
      if (!gaps.has(k)) gaps.set(k, []);
      gaps.get(k)!.push([ang - 0.13, ang + 0.13]);
    }
  VILLAGE_TREES.forEach((t, i) => {
    const R = seqR(t.baseR, t.height);
    const toMother = angOf(-t.pos.x, -t.pos.z);
    const stairA0 = toMother + Math.PI * 0.75;
    buildSequoia(bk.sink, { pos: t.pos, height: t.height, radiusAt: R, flare: 2.0, crownStart: Math.max(42, t.platforms[t.platforms.length - 1].y + 14), seed: i * 3.3 + 1, radial: 40, avoid: [stairA0], tag: 'villageTree', heightAt: ctx.heightAt }, clumps, rnd, col);
    let prevY = ctx.heightAt(t.pos.x + Math.cos(stairA0) * (R(0) + 3.2), t.pos.z + Math.sin(stairA0) * (R(0) + 3.2));
    let a0 = stairA0;
    t.platforms.forEach((p, j) => {
      const rAt = (y: number) => Math.max(R(y) * 1.1 + 1.25, j === 0 ? R(0) + 3.2 - y * 0.08 : 0);
      const S = buildHelixStairs(bk.sink, { center: t.pos, y0: prevY, y1: p.y, a0, dir: 1, rAt, width: 1.6, slope: 0.62, rng: rnd, tag: 'villageTree', trunkR: (y) => R(y) * 1.04 }, col);
      const ha = S.at(p.y - 2.3);
      const hole = { a0: angOf(ha.x - t.pos.x, ha.z - t.pos.z), a1: S.a1 - 0.02, rOut: rAt(p.y) + 1.05 };
      const ls = buildRingPlatform(bk.sink, { center: t.pos, y: p.y, r0: R(p.y) * 0.97, r1: R(p.y) + p.outer, trunkR: R, rng: rnd, tag: 'villageTree', lanternEvery: 3, glow: j % 2 ? 'glowAmber' : 'glowMoss', hole, railGaps: gaps.get(`${i}:${j}`) ?? [] }, col);
      if (ls[0]) lights.add({ pos: ls[0].pos, color: new THREE.Color(0.5, 1, 0.9), intensity: 1.5, distance: 7 });
      if (j === 0) anchors[`villageTree${i + 1}Stairs`] = S.base.clone();
      anchors[`villageTree${i + 1}Deck${j + 1}`] = new THREE.Vector3(t.pos.x + Math.cos(a0 + 1) * (R(p.y) + p.outer * 0.6), p.y, t.pos.z + Math.sin(a0 + 1) * (R(p.y) + p.outer * 0.6));
      prevY = p.y;
      a0 = S.a1 + 0.5;
    });
  });
  // bridges
  const endPoint = (e: BridgeEnd, other: BridgeEnd) => {
    const oc = centre(other);
    if (e.tree === -2) return homeDeckPoint(oc);
    if (e.tree === -1) {
      const a = angOf(oc.x, oc.z);
      const d = MT_DECK[e.deck];
      return new THREE.Vector3(Math.cos(a) * (d.r1 - 0.35), d.y, Math.sin(a) * (d.r1 - 0.35));
    }
    const t = VILLAGE_TREES[e.tree];
    const R = seqR(t.baseR, t.height);
    const p = t.platforms[e.deck];
    const a = angOf(oc.x - t.pos.x, oc.z - t.pos.z);
    return new THREE.Vector3(t.pos.x + Math.cos(a) * (R(p.y) + p.outer - 0.35), p.y, t.pos.z + Math.sin(a) * (R(p.y) + p.outer - 0.35));
  };
  const breakable: BreakableBridge[] = [];
  UPPER_BRIDGES.forEach(([a, b], k) => {
    const pa = endPoint(a, b), pb = endPoint(b, a);
    const mid = pa.clone().lerp(pb, 0.5);
    mid.y += 0.4;
    const spec = { points: [pa, mid, pb], width: 1.7, sag: 0.45, rng: rnd, glow: true };
    if (a.tree === -1) breakable.push(new BreakableBridge(ctx.scene, mats, spec, col));
    else buildBridge(bk.sink, { ...spec, tag: 'villageBridges' }, col);
    anchors[`upperBridge${k + 1}`] = mid.clone();
  });
  return { anchors, bridges: breakable };
}
