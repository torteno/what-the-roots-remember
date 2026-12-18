// MOTHER TREE — geometry. 150 m sequoia at the origin, built as:
//   group ─ stump (trunk below the snap line, roots, grand stair)            [never moves]
//         └ pivot (hinge on the fall side) ─ upper ─ halfA / halfB           [falls in the climax]
// Each half carries its trunk half (with heartwood cut face), limbs, crown clumps, platform pieces,
// stairs and lanterns, so the trunk can visibly split down its centre and the decks break apart.
import * as THREE from 'three';
import type { Blocker, CollisionWorld } from '../../collision';
import { LEAP, MOTHER_TREE } from '../../layout';
import { mulberry32 } from '../../../core/math';
import { smoothPath } from '../common/builder';
import { barkTube, Buckets, type Sink } from '../common/buckets';
import { createBarkMaterial, createFoliageMaterial, type BarkMaterial, type FoliageMaterial, type HeroMaterials } from '../common/materials';
import { buildRingPlatform, type LanternSpot } from '../structures/platform';
import { buildHelixStairs } from '../structures/stairs';
import { buildTrunk, buildSnapCap, trunkSurfaceRadius, type TrunkSpec } from '../trees/trunk';
import { buildRoot, registerRootCollision, type RootSample } from '../trees/roots';
import { clumpGeometry, clumpMesh, foliageTint, type Clump } from '../trees/foliage';
import { dressDecks } from './dressing';
import { addRoute, arcPts, stairPts, sweep } from '../common/routes';
import {
  DEG, FALLEN_TAG, GRAND_STAIR, HALF_A_RANGE, HALF_B_RANGE, HINGE, HOME_ANGLE, LEAP_DIR, MT_DECK, MT_LINKS, MT_ROOTS, MT_STAIR_W,
  SPLIT_Y, halfOf, mtR, mtStairR,
} from '../heroLayout';
import type { HeroContext } from '../index';

export interface MTBuild {
  group: THREE.Group;
  stump: THREE.Group;
  pivot: THREE.Group;
  upper: THREE.Group;
  halves: [THREE.Group, THREE.Group];
  barkMat: BarkMaterial;
  foliageMat: FoliageMaterial;
  crowns: THREE.InstancedMesh[];
  /** tree-local clump centres (for falling-leaf spawns) */
  clumps: THREE.Vector3[];
  trunk: TrunkSpec;
  /** ring layout of the trunk mesh above the snap line */
  upperMesh: Pick<TrunkSpec, 'y0' | 'y1' | 'rings' | 'ringPow'>;
  roots: RootSample[][];
  /** ground-level blockers of each root (same order as `roots`) */
  rootBlockers: Blocker[][];
  lanterns: (LanternSpot & { half: number })[];
  anchors: Record<string, THREE.Vector3>;
  /** jagged snap line offset by angle */
  jag: (a: number) => number;
  deckInfo: { y: number; r0: number; r1: number; hole?: { a0: number; a1: number; rOut: number } }[];
  /** tree-local limb centrelines (coarse) + base radius: collision proxies for the fallen crown */
  limbs: { pts: THREE.Vector3[]; r0: number }[];
}

const jag = (a: number) => 0.9 * Math.sin(3 * a + 1.3) + 0.55 * Math.sin(7 * a + 0.4) + 0.3 * Math.sin(13 * a + 2.1);

export function buildMotherTree(ctx: HeroContext, mats: HeroMaterials): MTBuild {
  const q = ctx.quality;
  const col = ctx.collision;
  const rnd = mulberry32(150);
  const group = new THREE.Group();
  group.name = 'MotherTree';
  const stump = new THREE.Group();
  stump.name = 'MotherTree-stump';
  const pivot = new THREE.Group();
  pivot.name = 'MotherTree-pivot';
  pivot.position.copy(HINGE);
  const upper = new THREE.Group();
  upper.position.copy(HINGE).negate();
  const halves: [THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group()];
  halves[0].name = 'MotherTree-halfA';
  halves[1].name = 'MotherTree-halfB';
  group.add(stump, pivot);
  pivot.add(upper);
  upper.add(...halves);

  const barkMat = createBarkMaterial(q.shaderDetail, 'bark-mother');
  barkMat.barkUniforms.uSplitY.value = SPLIT_Y;
  barkMat.barkUniforms.uSplitH.value = 75;
  barkMat.barkUniforms.uCorrVeins.value = 0.18;
  barkMat.barkUniforms.uGroundY.value = 1.2;
  barkMat.barkUniforms.uLife.value = 1;
  // split plane normal in tree-local xz = hinge axis
  const ax = new THREE.Vector3(MOTHER_TREE.fallDir.z, 0, -MOTHER_TREE.fallDir.x).normalize();
  barkMat.barkUniforms.uSplitAxis.value.set(ax.x, ax.z);
  const foliageMat = createFoliageMaterial('foliage-mother');
  foliageMat.foliageUniforms.uThin.value = 0.35;

  const sb = new Buckets(); // stump
  const hb: [Buckets, Buckets] = [new Buckets(), new Buckets()];
  const sinkStump: Sink = (k) => sb.get(k);
  const sinkUpper: Sink = (k, at) => hb[at ? halfOf(at.x, at.z) : 0].get(k);

  // ------------------------------------------------------------ trunk
  const radial = q.shaderDetail >= 0.85 ? 128 : q.shaderDetail >= 0.5 ? 104 : 80;
  const trunk: TrunkSpec = {
    base: new THREE.Vector3(0, 0, 0),
    y0: -2.5,
    y1: SPLIT_Y,
    radiusAt: mtR,
    flare: 6.4,
    flareDecay: 5.2,
    lobes: MT_ROOTS.map((r) => ({ a: r.a * DEG, w: Math.min(1, r.r0 / 3), s: 0.2 })),
    radial,
    rings: 20,
    ringPow: 1.3,
    seed: 3.7,
  };
  buildTrunk(sb.get('bark'), { ...trunk, jagTop: jag });
  buildSnapCap(sb.get('bark'), trunk, SPLIT_Y, jag, 1, rnd);
  const halfRanges = [HALF_A_RANGE, HALF_B_RANGE];
  const upperMesh = { y0: SPLIT_Y, y1: MOTHER_TREE.height + 1, rings: 72, ringPow: 1.15 };
  for (let h = 0; h < 2; h++)
    buildTrunk(hb[h].get('bark'), { ...trunk, ...upperMesh, range: halfRanges[h], radial: radial / 2, jagBottom: jag });
  buildSnapCap(hb[0].get('bark'), trunk, SPLIT_Y, jag, -1, rnd);
  // trunk blockers (bands)
  col.addBlocker({ kind: 'circle', x: 0, z: 0, r: 12.2, y0: -6, y1: 3.5, tag: 'motherTreeStump' });
  col.addBlocker({ kind: 'circle', x: 0, z: 0, r: 10.8, y0: 3.5, y1: SPLIT_Y, tag: 'motherTreeStump' });
  // the bark is fluted: each band is as wide as its proudest flute, so a head never brushes the surface
  const bandR = (y: number) => {
    let r = 0;
    for (let k = 0; k < 48; k++) r = Math.max(r, trunkSurfaceRadius(trunk, (k / 48) * Math.PI * 2, y));
    return r + 0.07;
  };
  for (let y = SPLIT_Y; y < 150; y += 4)
    col.addBlocker({ kind: 'circle', x: 0, z: 0, r: y < MT_DECK[2].y + 4 ? Math.max(bandR(y), bandR(y + 2)) : mtR(y + 4) * 0.97, y0: y, y1: y + 4, tag: 'motherTree' });
  // stump top walkable (after the fall people can climb onto it… it's 9 m high, mostly decorative)
  col.addWalkable({ kind: 'disc', x: 0, z: 0, y: SPLIT_Y + 0.3, r: 9.4, material: 'bark', tag: FALLEN_TAG, enabled: false });

  // ------------------------------------------------------------ roots
  const roots: RootSample[][] = [];
  const rootBlockers: Blocker[][] = [];
  const rootRadial = q.shaderDetail >= 0.5 ? 10 : 7;
  MT_ROOTS.forEach((r, i) => {
    const a = r.a * DEG;
    const startR = trunkSurfaceRadius(trunk, a, 3) - 2.2;
    const S = buildRoot(sinkStump, trunk.base, { angle: a, length: r.len, r0: r.r0, startR, startY: 3.4, arch: r.arch, seed: i * 1.7 + 0.3, wander: 1 }, ctx.heightAt, rootRadial);
    roots.push(S);
    rootBlockers.push(registerRootCollision(col, S, ctx.heightAt, 'motherTreeRoots'));
  });
  // secondary roots between the main ones
  for (let i = 0; i < MT_ROOTS.length; i++) {
    const a0 = MT_ROOTS[i].a, a1 = MT_ROOTS[(i + 1) % MT_ROOTS.length].a + (i === MT_ROOTS.length - 1 ? 360 : 0);
    const a = ((a0 + a1) / 2 + (rnd() - 0.5) * 8) * DEG;
    const startR = trunkSurfaceRadius(trunk, a, 2) - 1.2;
    const S = buildRoot(sinkStump, trunk.base, { angle: a, length: 6 + rnd() * 4, r0: 1.1 + rnd() * 0.5, startR, startY: 1.8, seed: 40 + i, wander: 0.6, sink: 0.5 }, ctx.heightAt, 7, 5);
    roots.push(S);
    rootBlockers.push(registerRootCollision(col, S, ctx.heightAt, 'motherTreeRoots'));
  }

  // ------------------------------------------------------------ limbs + crown
  const clumps: Clump[][] = [[], []];
  const clumpPts: THREE.Vector3[] = [];
  const addClump = (p: THREE.Vector3, size: number) => {
    const h = halfOf(p.x, p.z);
    clumps[h].push({ pos: p, size, rot: rnd() * Math.PI * 2, tint: foliageTint(rnd, p.y > 120 ? 0.02 : 0), sy: 0.85 + rnd() * 0.3 });
    clumpPts.push(p);
  };
  // Ancient, colossal crown: heavy elbowed limbs that run out almost level, then turn up toward the
  // light, each carrying a broad layered pad of foliage. Read from the menu orbit (~150 m) as one mass.
  const dense = q.density >= 0.9 ? 2 : q.density >= 0.6 ? 1 : 0;
  const nLimbs = [30, 38, 44][dense];
  const padN = [4, 6, 7][dense];
  const up = new THREE.Vector3(0, 1, 0);
  const jit = (s: number) => new THREE.Vector3((rnd() - 0.5) * s, 0, (rnd() - 0.5) * s);
  const limbs: MTBuild['limbs'] = [];
  for (let i = 0; i < nLimbs; i++) {
    const t = i / (nLimbs - 1);
    const y = 66 + Math.pow(t, 0.85) * 76 + rnd() * 3;
    let a = i * 2.399 + rnd() * 0.5;
    // keep the leap sightline (walkway toward the Home Tree) clear of low limbs
    if (y < 86) {
      const d = Math.atan2(Math.sin(a - HOME_ANGLE), Math.cos(a - HOME_ANGLE));
      if (Math.abs(d) < 0.4) a += (d < 0 ? -1 : 1) * 0.55;
    }
    const len = THREE.MathUtils.lerp(40, 13, Math.pow(t, 0.8)) * (0.8 + rnd() * 0.4);
    const r0 = THREE.MathUtils.lerp(2.9, 0.9, t) * (0.85 + rnd() * 0.3);
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const start = new THREE.Vector3(dir.x * mtR(y) * 0.8, y, dir.z * mtR(y) * 0.8);
    const rise = 0.25 + rnd() * 0.3;
    const ctrl = [
      start,
      start.clone().addScaledVector(dir, len * 0.28).addScaledVector(up, len * 0.02),
      start.clone().addScaledVector(dir, len * 0.58).add(jit(4)).addScaledVector(up, len * (rise * 0.22 - 0.03)),
      start.clone().addScaledVector(dir, len * 0.84).add(jit(5)).addScaledVector(up, len * rise * 0.55),
      start.clone().addScaledVector(dir, len).add(jit(6)).addScaledVector(up, len * rise * 0.9),
    ];
    const path = smoothPath(ctrl, 18);
    limbs.push({ pts: path.filter((_, k) => k % 3 === 0 || k === path.length - 1), r0 });
    barkTube(sinkUpper('bark', start), path, (tt) => r0 * (1 - tt * 0.85) + 0.15, { radial: 9, seed: 100 + i, vd: (s) => 8 + y + s, capEnd: true });
    for (let k = Math.floor(path.length * 0.45); k < path.length - 1; k += 3) {
      addClump(path[k].clone().add(jit(3)).add(new THREE.Vector3(0, 1.2 + rnd() * 1.5, 0)), 5 + rnd() * 3);
    }
    // the broad pad at the limb tip (flattened, slightly domed)
    const tip = path[path.length - 1];
    const padR = len * 0.2 + 2;
    for (let j = 0; j < padN; j++) {
      const pa = rnd() * Math.PI * 2, pr = Math.sqrt(rnd()) * padR;
      addClump(tip.clone().add(new THREE.Vector3(Math.cos(pa) * pr, 0.8 + rnd() * 2.2 - (pr / padR) * 1.6, Math.sin(pa) * pr)), 5.2 + rnd() * 3);
    }
    // sub-branches, each with a small pad
    for (const f of [0.42, 0.62, 0.8]) {
      const k = Math.floor(path.length * f);
      const sa = a + (rnd() < 0.5 ? -1 : 1) * (0.6 + rnd() * 0.7);
      const sd = new THREE.Vector3(Math.cos(sa), 0.3 + rnd() * 0.35, Math.sin(sa)).normalize();
      const sl = len * (0.28 + rnd() * 0.2);
      const sp = smoothPath([path[k], path[k].clone().addScaledVector(sd, sl * 0.5), path[k].clone().addScaledVector(sd, sl).add(new THREE.Vector3(0, -sl * 0.08, 0))], 8);
      barkTube(sinkUpper('bark', path[k]), sp, (tt) => r0 * 0.42 * (1 - tt * 0.8) + 0.1, { radial: 6, seed: 200 + i * 3 + f, vd: (s) => 8 + y + len * f + s });
      const se = sp[sp.length - 1];
      for (let j = 0; j < Math.max(2, padN - 4); j++) addClump(se.clone().add(jit(sl * 0.35)).add(new THREE.Vector3(0, 0.8 + rnd() * 1.4, 0)), 4.5 + rnd() * 2.5);
    }
  }
  // crown dome
  for (let i = 0; i < 34; i++) {
    const a = rnd() * Math.PI * 2;
    const y = 134 + rnd() * 22;
    const r = (1 - (y - 134) / 25) * 14 + 1;
    addClump(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), 6 + rnd() * 3);
  }
  // clumps hugging the upper trunk (epicormic sprouts)
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2;
    const y = 72 + rnd() * 56;
    const r = mtR(y) + 1.5;
    addClump(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), 3.5 + rnd() * 2);
  }
  // dead snag spire at the very top
  barkTube(hb[0].get('bark'), smoothPath([new THREE.Vector3(0, 146, 0), new THREE.Vector3(0.6, 152, 0.3), new THREE.Vector3(0.3, 158, 0.9)], 8), (t) => 0.7 * (1 - t) + 0.05, { radial: 6, seed: 7, vd: (s) => 154 + s });

  // dense foliage sprays: the crown must read as one lush mass, not individual cards
  const cards = [32, 46, 58][dense];
  const cgeo = clumpGeometry(cards, 11);
  const crowns = clumps.map((list, h) => {
    const im = clumpMesh(cgeo, foliageMat, list, q.shadows);
    im.name = 'MotherTree-crown-' + h;
    halves[h].add(im);
    return im;
  });

  // ------------------------------------------------------------ platforms + stairs
  const lanterns: MTBuild['lanterns'] = [];
  const breaks = [HALF_A_RANGE[0], HALF_A_RANGE[1]];
  const anchors: Record<string, THREE.Vector3> = {};
  const deckInfo: MTBuild['deckInfo'] = [];
  const hw = MT_STAIR_W / 2;
  const C0 = new THREE.Vector3(0, 0, 0);
  const pushL = (ls: LanternSpot[]) => ls.forEach((l) => lanterns.push({ ...l, half: halfOf(l.pos.x, l.pos.z) }));

  // grand stair (ground → lower deck), free standing — part of the stump group (stays after the fall)
  const gy0 = ctx.heightAt(Math.cos(GRAND_STAIR.a0) * GRAND_STAIR.r, Math.sin(GRAND_STAIR.a0) * GRAND_STAIR.r) + 0.05;
  const S0 = buildHelixStairs(
    sinkStump,
    { center: C0, y0: gy0, y1: MT_DECK[0].y, a0: GRAND_STAIR.a0, dir: 1, rAt: () => GRAND_STAIR.r, width: 2.4, slope: GRAND_STAIR.slope, rng: rnd, tag: 'motherTreeStump', heightAt: ctx.heightAt, innerRail: true, innerRailStop: 0.9 },
    col,
  );
  const aLand = S0.a1;
  // landing from the stair head onto the deck rim
  {
    const rIn = MT_DECK[0].r1 - 0.8, rOut = GRAND_STAIR.r + 1.3;
    const rm = (rIn + rOut) / 2;
    const c = new THREE.Vector3(Math.cos(aLand) * rm, MT_DECK[0].y, Math.sin(aLand) * rm);
    col.addWalkable({ kind: 'rect', cx: c.x, cz: c.z, y: MT_DECK[0].y, hw: (rOut - rIn) / 2, hd: 1.3, rot: -aLand, material: 'wood', tag: 'motherTree' });
    const b = sb.get('wood');
    const m = new THREE.Matrix4().makeRotationY(-aLand).setPosition(c.x, MT_DECK[0].y - 0.06, c.z);
    b.setColor(0.9, 0.85, 0.8);
    b.box(m, rOut - rIn, 0.12, 2.6, 0.5);
  }
  anchors.motherTreeStairsBase = S0.base.clone();
  anchors.motherTreeStairsTop = S0.top.clone();

  // S1: lower deck → middle deck, hugging the trunk
  const s1a0 = 284 * DEG;
  const trunkR = (y: number) => mtR(y) * 1.04;
  const S1 = buildHelixStairs(sinkUpper, { center: C0, y0: MT_DECK[0].y, y1: MT_DECK[1].y, a0: s1a0, dir: 1, rAt: mtStairR, width: MT_STAIR_W, slope: 0.56, rng: rnd, tag: 'motherTree', trunkR }, col);
  const angAt = (S: typeof S1, y: number) => {
    const p = S.at(y);
    return Math.atan2(p.z, p.x);
  };
  const hole1 = { a0: angAt(S1, MT_DECK[1].y - 2.3), a1: S1.a1 - 0.02, rOut: mtStairR(MT_DECK[1].y) + hw + 0.35 };
  const s2a0 = S1.a1 + 22 * DEG;
  const S2 = buildHelixStairs(sinkUpper, { center: C0, y0: MT_DECK[1].y, y1: MT_DECK[2].y, a0: s2a0, dir: 1, rAt: mtStairR, width: MT_STAIR_W, slope: 0.58, rng: rnd, tag: 'motherTree', trunkR }, col);
  const hole2 = { a0: angAt(S2, MT_DECK[2].y - 2.3), a1: S2.a1 - 0.02, rOut: mtStairR(MT_DECK[2].y) + hw + 0.35 };
  anchors.motherTreeS1Base = S1.base.clone();
  anchors.motherTreeS2Base = S2.base.clone();
  anchors.motherTreeS2Top = S2.top.clone();

  const gap = (a: number, w = 0.075): [number, number] => [a - w, a + w];
  // lower deck
  pushL(
    buildRingPlatform(
      sinkUpper,
      {
        center: C0, y: MT_DECK[0].y, r0: MT_DECK[0].r0, r1: MT_DECK[0].r1, trunkR, rng: rnd, tag: 'motherTree', lanternEvery: 4, glow: 'glowMoss', breaks,
        railGaps: [gap(aLand, 0.085), ...MT_LINKS.vt.filter((l) => l.deck === 0).map((l) => gap(l.angle, 0.07))],
      },
      col,
    ),
  );
  deckInfo.push({ y: MT_DECK[0].y, r0: MT_DECK[0].r0, r1: MT_DECK[0].r1 });
  // middle deck
  pushL(
    buildRingPlatform(
      sinkUpper,
      { center: C0, y: MT_DECK[1].y, r0: MT_DECK[1].r0, r1: MT_DECK[1].r1, trunkR, rng: rnd, tag: 'motherTree', lanternEvery: 4, glow: 'glowAmber', breaks, hole: hole1, railGaps: [gap(MT_LINKS.homeBridge.angle, 0.075)] },
      col,
    ),
  );
  deckInfo.push({ y: MT_DECK[1].y, r0: MT_DECK[1].r0, r1: MT_DECK[1].r1, hole: hole1 });
  // highest deck
  pushL(
    buildRingPlatform(
      sinkUpper,
      { center: C0, y: MT_DECK[2].y, r0: MT_DECK[2].r0, r1: MT_DECK[2].r1, trunkR, rng: rnd, tag: 'motherTree', lanternEvery: 3, glow: 'glowMoss', breaks, hole: hole2, railGaps: [gap(HOME_ANGLE, 0.095)] },
      col,
    ),
  );
  deckInfo.push({ y: MT_DECK[2].y, r0: MT_DECK[2].r0, r1: MT_DECK[2].r1, hole: hole2 });
  const mid = (i: number, a: number) => new THREE.Vector3(Math.cos(a) * (MT_DECK[i].r0 + MT_DECK[i].r1) / 2, MT_DECK[i].y, Math.sin(a) * (MT_DECK[i].r0 + MT_DECK[i].r1) / 2);
  anchors.motherTreeLowerDeck = mid(0, aLand);
  anchors.motherTreeMiddleDeck = mid(1, MT_LINKS.homeBridge.angle);
  anchors.motherTreeHighestDeck = mid(2, HOME_ANGLE + 0.4);

  // debug walk route: ground → grand stair → lower deck → S1 → middle deck → S2 → highest deck → walkway
  {
    const mr = (i: number) => (MT_DECK[i].r0 + MT_DECK[i].r1) / 2;
    const at = (a: number, r: number, y: number) => new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    const arc = (i: number, a0: number, a1: number) => arcPts(C0, mr(i), MT_DECK[i].y, a0, a0 + sweep(a0, a1));
    const y0 = MT_DECK[0].y, y1 = MT_DECK[1].y, y2 = MT_DECK[2].y;
    addRoute(
      'mtClimb',
      stairPts(S0, gy0, y0),
      [at(aLand, MT_DECK[0].r1 - 0.5, y0)],
      arc(0, aLand, s1a0 - 0.15),
      [at(s1a0 - 0.15, mtStairR(y0), y0)],
      stairPts(S1, y0, y1),
      [at(S1.a1 + 0.2, mtStairR(y1), y1)],
      arc(1, S1.a1 + 0.2, s2a0 - 0.15),
      [at(s2a0 - 0.15, mtStairR(y1), y1)],
      stairPts(S2, y1, y2),
      [at(S2.a1 + 0.2, mtStairR(y2), y2)],
      arc(2, S2.a1 + 0.2, HOME_ANGLE),
      [LEAP.branchStart, LEAP.branchEnd],
    );
  }

  // ------------------------------------------------------------ life on the decks
  {
    const around = (a: number, w: number): [number, number] => [a - w, a + w];
    const brk = breaks.map((b) => around(b, 0.12));
    dressDecks(
      sinkUpper,
      col,
      rnd,
      [
        [around(aLand, 0.25), ...MT_LINKS.vt.filter((l) => l.deck === 0).map((l) => around(l.angle, 0.2)), [s1a0 - 0.2, s1a0 + 0.9], ...brk],
        [[hole1.a0 - 0.15, hole1.a1 + 0.15], [s2a0 - 0.2, s2a0 + 0.9], around(MT_LINKS.homeBridge.angle, 0.25), ...brk],
        [[hole2.a0 - 0.15, hole2.a1 + 0.15], around(HOME_ANGLE, 0.35), ...brk],
      ],
      trunkR,
    );
  }

  // ------------------------------------------------------------ branch walkway (highest deck → toward the Home Tree)
  {
    const wb = hb[0];
    const dir = LEAP_DIR;
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const yTop = LEAP.branchStart.y;
    // the supporting limb
    const limb: THREE.Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const d = THREE.MathUtils.lerp(mtR(55) * 0.7, 30, t);
      limb.push(new THREE.Vector3(dir.x * d, yTop - 1.2 - (1 - t) * 1.5 - Math.sin(t * Math.PI) * 0.2, dir.z * d));
    }
    barkTube(wb.get('bark'), limb, (t) => 1.9 * (1 - t * 0.6) + 0.2, { radial: 10, seed: 55, vd: (s) => 63 + s, capEnd: true });
    // planks laid across it
    const m = new THREE.Matrix4();
    const len = LEAP.branchStart.distanceTo(LEAP.branchEnd);
    for (let s = -1.2; s < len + 0.2; s += 0.42) {
      const p = LEAP.branchStart.clone().addScaledVector(dir, s);
      p.y = yTop - 0.06 + (rnd() - 0.5) * 0.03;
      m.lookAt(new THREE.Vector3(), side, new THREE.Vector3(0, 1, 0));
      m.setPosition(p);
      const b = wb.get('wood');
      const v = 0.75 + rnd() * 0.3;
      b.setColor(v, v * 0.94, v * 0.86);
      b.box(m, 0.36, 0.1, 2.3 + (rnd() - 0.5) * 0.15, 0.5);
    }
    // rope rails on posts
    for (const sgn of [-1, 1]) {
      const rail: THREE.Vector3[] = [];
      for (let s = 0; s <= len; s += len / 8) {
        const p = LEAP.branchStart.clone().addScaledVector(dir, s).addScaledVector(side, sgn * 1.1);
        wb.get('branch').log(new THREE.Vector3(p.x, yTop - 0.1, p.z), new THREE.Vector3(p.x, yTop + 1.05, p.z), 0.06, 0.05, 5, true);
        rail.push(new THREE.Vector3(p.x, yTop + 0.98, p.z));
      }
      wb.get('branch').tube(smoothPath(rail, 24), () => 0.05, { radial: 5 });
      const a = rail[0], bb = rail[rail.length - 1];
      col.addBlocker({ kind: 'segment', ax: a.x, az: a.z, bx: bb.x, bz: bb.z, r: 0.12, y0: yTop - 0.3, y1: yTop + 1.1, tag: 'motherTree' });
    }
    col.addWalkable({ kind: 'ramp', ax: LEAP.branchStart.x, ay: yTop, az: LEAP.branchStart.z, bx: LEAP.branchEnd.x, by: yTop, bz: LEAP.branchEnd.z, halfWidth: 1.15, material: 'wood', tag: 'motherTree' });
    anchors.walkwayStart = LEAP.branchStart.clone();
    anchors.walkwayEnd = LEAP.branchEnd.clone();
    anchors.motherTreeTop = LEAP.branchStart.clone().addScaledVector(dir, -1.5);
  }

  // ------------------------------------------------------------ flush
  sb.flush(stump, mats, { barkMat, name: 'mt-stump' });
  hb.forEach((b, h) => b.flush(halves[h], mats, { barkMat, name: 'mt-half' + h }));

  return { group, stump, pivot, upper, halves, barkMat, foliageMat, crowns, clumps: clumpPts, trunk, upperMesh, roots, rootBlockers, lanterns, anchors, jag, deckInfo, limbs };
}
