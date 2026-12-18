// THE HOME TREE (105 m) at HOME_TREE.pos: the protagonist's house on the home platform (y 24),
// spiral stairs from the ground, a stair up to the leap-landing platform (y 54), and a gently
// sloping woven bridge from the home deck to the Mother Tree's middle platform (snaps in the fall).
import * as THREE from 'three';
import { ANCHORS, HOME_TREE, LEAP } from '../../layout';
import { mulberry32 } from '../../../core/math';
import type { PropHandle } from '../../types';
import { barkTube, Buckets } from '../common/buckets';
import { smoothPath } from '../common/builder';
import type { HeroMaterials } from '../common/materials';
import type { LightPool } from '../common/lights';
import type { Clump } from '../trees/foliage';
import { buildSequoia } from '../trees/sequoia';
import { buildRingPlatform } from '../structures/platform';
import { buildHelixStairs } from '../structures/stairs';
import { addRoute, arcPts, stairPts } from '../common/routes';
import { BreakableBridge } from '../structures/breakable';
import { DEG, HOME_DECK, HOME_FACE, HOME_UPPER, HOUSE, MT_DECK, MT_LINKS, angOf } from '../heroLayout';
import { buildHouse } from './house';
import type { HeroContext } from '../index';

const H = HOME_TREE.pos;
const hr = HOME_TREE.radiusAt;
const P = (a: number, r: number, y: number) => new THREE.Vector3(H.x + Math.cos(a) * r, y, H.z + Math.sin(a) * r);

export interface HomeTreeResult {
  props: Record<string, PropHandle>;
  anchors: Record<string, THREE.Vector3>;
  bridges: BreakableBridge[];
  /** angle on the home deck where other bridges may attach (for the upper-phase network) */
  deckPoint: (towards: THREE.Vector3) => THREE.Vector3;
}

export function buildHomeTree(ctx: HeroContext, bk: Buckets, mats: HeroMaterials, clumps: Clump[], lights: LightPool): HomeTreeResult {
  const rnd = mulberry32(105);
  const col = ctx.collision;
  const sink = bk.sink;
  const anchors: Record<string, THREE.Vector3> = {};
  const stairA0 = angOf(ANCHORS.homeStairsBase.x - H.x, ANCHORS.homeStairsBase.z - H.z);

  // trunk, roots, crown
  buildSequoia(
    sink,
    { pos: H, height: HOME_TREE.height, radiusAt: hr, flare: 2.4, crownStart: 58, seed: 4.2, radial: ctx.quality.shaderDetail >= 0.5 ? 56 : 40, avoidArcs: [[HOME_FACE - 0.35, stairA0 + 0.75]], tag: 'homeTree', heightAt: ctx.heightAt },
    clumps,
    rnd,
    col,
  );

  // ground → home deck stairs: a gentle 1.5-turn spiral hugging the trunk, arriving on the back of the
  // deck (~200°), well clear of the house door and the bridges
  const g0 = ctx.heightAt(ANCHORS.homeStairsBase.x, ANCHORS.homeStairsBase.z);
  const r0 = Math.hypot(ANCHORS.homeStairsBase.x - H.x, ANCHORS.homeStairsBase.z - H.z);
  const rAt = (y: number) => Math.max(r0 - y * 0.12, hr(y) * 1.1 + 1.4);
  const S = buildHelixStairs(sink, { center: H, y0: g0, y1: HOME_DECK.y, a0: stairA0, dir: 1, rAt, width: 1.9, slope: 0.37, rng: rnd, tag: 'homeTree', trunkR: (y) => hr(y) * 1.05 }, col);
  const holeA0 = Math.atan2(S.at(HOME_DECK.y - 2.3).z - H.z, S.at(HOME_DECK.y - 2.3).x - H.x);
  const hole = { a0: holeA0, a1: S.a1 - 0.02, rOut: rAt(HOME_DECK.y) + 1.25 };
  anchors.homeStairsTop = S.top.clone();
  anchors.homeStairsBottom = S.base.clone();

  // bridge to the Mother Tree's middle deck
  const mtA = MT_LINKS.homeBridge.angle;
  const mtEnd = new THREE.Vector3(Math.cos(mtA) * (MT_DECK[1].r1 - 0.35), MT_DECK[1].y, Math.sin(mtA) * (MT_DECK[1].r1 - 0.35));
  // lands radially on the veranda in front of the house (straight toward the Mother Tree end)
  const bridgeHomeA = angOf(mtEnd.x - H.x, mtEnd.z - H.z);
  const homeEnd = P(bridgeHomeA, HOME_DECK.r1 - 0.3, HOME_DECK.y);
  const bridges: BreakableBridge[] = [];
  addRoute('homeBridge', [mtEnd, mtEnd.clone().lerp(homeEnd, 0.5).add(new THREE.Vector3(0, 0.6, 0)), homeEnd]);
  bridges.push(new BreakableBridge(ctx.scene, mats, { points: [mtEnd, mtEnd.clone().lerp(homeEnd, 0.5).add(new THREE.Vector3(0, 0.6, 0)), homeEnd], width: 1.9, sag: 0.25, rng: rnd, glow: true }, col));
  anchors.bridgeHomeToMother = homeEnd.clone();
  anchors.bridgeMotherEnd = mtEnd.clone();

  // home deck (with veranda around the house) + railing gaps for bridges
  const towardVT = (p: THREE.Vector3) => angOf(p.x - H.x, p.z - H.z);
  const extraGaps: [number, number][] = [];
  const deckPoint = (towards: THREE.Vector3) => {
    const a = towardVT(towards);
    extraGaps.push([a - 0.11, a + 0.11]);
    return P(a, HOME_DECK.r1 - 0.3, HOME_DECK.y);
  };
  // reserve the gap toward village tree 4 (built later by the village module)
  const homeDeckRail: [number, number][] = [[bridgeHomeA - 0.11, bridgeHomeA + 0.11]];
  const ls = buildRingPlatform(
    sink,
    { center: H, y: HOME_DECK.y, r0: hr(HOME_DECK.y) * 0.97, r1: HOME_DECK.r1, trunkR: hr, rng: rnd, tag: 'homeTree', lanternEvery: 3, glow: 'glowAmber', hole, railGaps: homeDeckRail.concat([[95.5 * DEG - 0.11, 95.5 * DEG + 0.11]]) },
    col,
  );
  ls.slice(0, 3).forEach((l) => lights.add({ pos: l.pos, color: new THREE.Color(1, 0.7, 0.4), intensity: 2.5, distance: 8 }));

  // house
  const house = buildHouse(ctx, bk, mats, lights);
  Object.assign(anchors, house.anchors);

  // home deck → upper (leap landing) platform
  const S2 = buildHelixStairs(sink, { center: H, y0: HOME_DECK.y, y1: HOME_UPPER.y, a0: 104 * DEG, dir: 1, rAt: (y) => hr(y) * 1.1 + 1.25, width: 1.6, slope: 0.78, rng: rnd, tag: 'homeTree', trunkR: (y) => hr(y) * 1.05 }, col);
  const hole2A0 = Math.atan2(S2.at(HOME_UPPER.y - 2.3).z - H.z, S2.at(HOME_UPPER.y - 2.3).x - H.x);
  const hole2 = { a0: hole2A0, a1: S2.a1 - 0.02, rOut: hr(HOME_UPPER.y) * 1.1 + 1.25 + 1.05 };
  buildRingPlatform(
    sink,
    { center: H, y: HOME_UPPER.y, r0: hr(HOME_UPPER.y) * 0.97, r1: HOME_UPPER.r1, trunkR: hr, rng: rnd, tag: 'homeTree', lanternEvery: 3, glow: 'glowMoss', hole: hole2, railGaps: [[HOME_FACE - 0.22, HOME_FACE + 0.22]] },
    col,
  );
  anchors.homeUpperStairsBase = S2.base.clone();
  anchors.leapLanding = LEAP.landing.clone();
  // debug walk routes (see common/routes.ts)
  {
    const ang = (p: THREE.Vector3) => Math.atan2(p.z - H.z, p.x - H.x);
    const door = house.anchors.homeDoor;
    const fwd = (a0: number, a1: number) => {
      let d = (((a1 - a0) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      if (d > Math.PI * 1.5) d -= Math.PI * 2;
      return a0 + d;
    };
    const ad = ang(door);
    const aTop = S.a1 + 0.2;
    addRoute('homeExit', [house.anchors.homeDoorInside, door, P(ad, 9.5, HOME_DECK.y)], arcPts(H, 9.5, HOME_DECK.y, ad, fwd(ad, aTop)), [P(aTop, rAt(HOME_DECK.y), HOME_DECK.y)], stairPts(S, HOME_DECK.y, g0));
    const bed = house.anchors.homeBed, inside = house.anchors.homeDoorInside;
    const ab = ang(bed), ai = ang(inside);
    addRoute('bedToDoor', [bed], arcPts(H, 5.9, HOME_DECK.y, ab, ab + Math.atan2(Math.sin(ai - ab), Math.cos(ai - ab))), [inside, door]);
    const ring = (deg: number) => new THREE.Vector3(Math.cos(deg * DEG) * 31, 0, Math.sin(deg * DEG) * 31);
    addRoute('homeToVillage', [S.base, ANCHORS.homeStairsBase, new THREE.Vector3(-28, 0, 20), ring(150), ring(140), ring(125), ring(110), ring(95)]);
    const rU = (y: number) => hr(y) * 1.1 + 1.25;
    const aS2 = 104 * DEG - 0.15;
    const aU = S2.a1 + 0.2;
    addRoute('homeUp', [door], arcPts(H, 6.3, HOME_DECK.y, ad, fwd(ad, aS2)), [P(aS2, rU(HOME_DECK.y), HOME_DECK.y)], stairPts(S2, HOME_DECK.y, HOME_UPPER.y), [P(aU, rU(HOME_UPPER.y), HOME_UPPER.y)], arcPts(H, 9.5, HOME_UPPER.y, aU, fwd(aU, ang(LEAP.landing))), [LEAP.landing]);
  }
  anchors.homeUpperDeck = P(HOME_FACE + 0.6, 8, HOME_UPPER.y);
  // the branch the narrator catches: juts out from the landing edge toward the Mother Tree
  {
    const st = P(HOME_FACE + 0.08, hr(HOME_UPPER.y - 1) * 0.8, HOME_UPPER.y - 0.9);
    const path = smoothPath([st, P(HOME_FACE + 0.05, HOME_UPPER.r1 + 1.5, HOME_UPPER.y - 0.6), P(HOME_FACE, HOME_UPPER.r1 + 4.2, HOME_UPPER.y - 0.2)], 10);
    barkTube(bk.get('bark'), path, (t) => 0.55 * (1 - t * 0.6), { radial: 7, seed: 9, capEnd: true });
    anchors.leapCatchBranch = path[path.length - 3].clone();
  }
  void HOUSE;
  return { props: house.props, anchors, bridges, deckPoint };
}
