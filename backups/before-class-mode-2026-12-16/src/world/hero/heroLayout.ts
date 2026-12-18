// Hero-layer layout constants derived from the shared layout contract (src/world/layout.ts).
// Everything that two hero builders must agree on (bridge attachment angles, village trees,
// paths, root directions) lives here.
import * as THREE from 'three';
import { ANCHORS, HOME_TREE, LEAP, MOTHER_TREE, TO_HOME, V } from '../layout';

export const DEG = Math.PI / 180;
export const angOf = (x: number, z: number) => Math.atan2(z, x);

// ------------------------------------------------------------------ Mother Tree frame
/** horizontal fall direction */
export const FALL = MOTHER_TREE.fallDir.clone().setY(0).normalize();
/** hinge rotation axis (up × fall): rotating +θ about it tips the crown toward FALL */
export const HINGE_AXIS = new THREE.Vector3(FALL.z, 0, -FALL.x).normalize();
/** split plane normal == hinge axis; half A is on the +axis side */
export const SPLIT_ANGLE = angOf(HINGE_AXIS.x, HINGE_AXIS.z);
export const HALF_A_RANGE: [number, number] = [SPLIT_ANGLE - Math.PI / 2, SPLIT_ANGLE + Math.PI / 2];
export const HALF_B_RANGE: [number, number] = [SPLIT_ANGLE + Math.PI / 2, SPLIT_ANGLE + Math.PI * 1.5];
/** which half (0 = A, 1 = B) a tree-local point belongs to */
export const halfOf = (x: number, z: number) => (x * HINGE_AXIS.x + z * HINGE_AXIS.z >= -1e-4 ? 0 : 1);

export const SPLIT_Y = MOTHER_TREE.splitHeight;
export const HINGE_R = 9.6;
export const HINGE = new THREE.Vector3(FALL.x * HINGE_R, SPLIT_Y, FALL.z * HINGE_R);

/**
 * Collision tag shared by every fallen-state proxy of the Mother Tree (lying trunk, upright decks, crown
 * limbs on the ground, torn root plate, stump top). Enabled by setCollapsed() and at the end of
 * playCollapse(); disabled while standing / falling. Story can test it cheaply:
 *   world.collision.groundInfo(x, y, z)?.tag === 'fallen'  → standing on the fallen tree
 *   world.collide(p, r, y)                                 → pushed out of it like any wall
 */
export const FALLEN_TAG = 'fallen';

/** bark radius of the Mother Tree (no flare) */
export const mtR = (y: number) => MOTHER_TREE.radiusAt(y);
export const MT_DECK = MOTHER_TREE.platforms.map((p) => ({ name: p.name, y: p.y, r0: mtR(p.y) * 0.97, r1: mtR(p.y) + p.outer }));

/** stair centreline radius when hugging the Mother Tree trunk */
export const MT_STAIR_W = 2.1;
export const mtStairR = (y: number) => mtR(y) * 1.09 + 0.35 + MT_STAIR_W / 2;

export const HOME_ANGLE = angOf(TO_HOME.x, TO_HOME.z); // ~150°

/** grand stair from the ground to the lower deck (free-standing, outside the deck) */
// starts at 160° (away from the offering shrine at ~112°) and climbs CCW to ~225°, under the bridge to
// village tree 3 (196°) with head-room and short of the bridge to village tree 2 (236°)
export const GRAND_STAIR = { r: MT_DECK[0].r1 + 1.75, a0: 160 * DEG, slope: 0.6 };

/** bridge attachment angles on the Mother Tree decks */
export const MT_LINKS = {
  homeBridge: { deck: 1, angle: HOME_ANGLE - 24 * DEG },
  vt: [] as { deck: number; angle: number; tree: number }[],
};

// ------------------------------------------------------------------ village trees (upper phase)
export interface VillageTreeDef {
  pos: THREE.Vector3;
  height: number;
  baseR: number;
  platforms: { y: number; outer: number }[];
}
const vt = (ang: number, r: number, height: number, baseR: number, plats: [number, number][]): VillageTreeDef => ({
  pos: V(Math.cos(ang * DEG) * r, 0, Math.sin(ang * DEG) * r),
  height,
  baseR,
  platforms: plats.map(([y, outer]) => ({ y, outer })),
});
export const VILLAGE_TREES: VillageTreeDef[] = [
  // heights kept well under the Mother Tree's (~150 m) so she dominates every skyline
  vt(96, 60, 74, 3.6, [[16, 5.5], [34, 4.2]]),
  vt(38, 64, 66, 3.4, [[18, 5.2]]),
  vt(-124, 64, 72, 3.8, [[15, 5.6], [30, 4.0]]),
  vt(196, 68, 68, 3.5, [[20, 5.0]]),
  vt(122, 80, 66, 3.3, [[22, 4.8]]),
];
/** sequoia radius profile (like layout's radiusAt) */
export const seqR = (baseR: number, height: number) => (y: number) => baseR * Math.pow(1 - Math.min(1, y / height), 0.85) + 0.35;

/** upper-phase bridges: [from, to] where an end is {tree: index|-1 (Mother)|-2 (Home), platform index} */
export interface BridgeEnd {
  tree: number; // -1 Mother Tree, -2 Home Tree, >=0 village tree
  deck: number;
}
export const UPPER_BRIDGES: [BridgeEnd, BridgeEnd][] = [
  [{ tree: -1, deck: 0 }, { tree: 0, deck: 0 }],
  [{ tree: -1, deck: 0 }, { tree: 1, deck: 0 }],
  [{ tree: -1, deck: 0 }, { tree: 2, deck: 0 }],
  [{ tree: -1, deck: 0 }, { tree: 3, deck: 0 }],
  [{ tree: 2, deck: 0 }, { tree: 3, deck: 0 }],
  [{ tree: -2, deck: 0 }, { tree: 4, deck: 0 }],
  [{ tree: 0, deck: 0 }, { tree: 4, deck: 0 }],
];
for (const [a, b] of UPPER_BRIDGES)
  if (a.tree === -1) {
    const t = VILLAGE_TREES[b.tree];
    MT_LINKS.vt.push({ deck: a.deck, angle: angOf(t.pos.x, t.pos.z), tree: b.tree });
  }

// ------------------------------------------------------------------ Home Tree
export const HOME_DECK = { y: HOME_TREE.homePlatformY, r1: 12.2 };
export const HOME_UPPER = { y: HOME_TREE.upperPlatformY, r1: 11.4 };
/** direction from the Home Tree toward the Mother Tree */
export const HOME_FACE = angOf(-TO_HOME.x, -TO_HOME.z); // ~ -30°
export const HOUSE = { r0: 0, r1: 8.6, a0: HOME_FACE - 62 * DEG, a1: HOME_FACE + 62 * DEG, wallH: 3.1 };

// ------------------------------------------------------------------ village paths (xz polylines)
const ring = (r: number, n = 40) => Array.from({ length: n + 1 }, (_, i) => V(Math.cos((i / n) * Math.PI * 2) * r, 0, Math.sin((i / n) * Math.PI * 2) * r));
const at = (a: number, r: number) => V(Math.cos(a * DEG) * r, 0, Math.sin(a * DEG) * r);
export const RING_PATH_R = 31;
export const PATHS: THREE.Vector3[][] = [
  ring(RING_PATH_R),
  [at(-99, RING_PATH_R), V(-7, 0, -38), ANCHORS.farms.clone()],
  [at(-27, RING_PATH_R), V(38, 0, -19), ANCHORS.fallenBeam.clone(), V(54, 0, -18)],
  [at(-12, RING_PATH_R), V(46, 0, -9), ANCHORS.canyonPathStart.clone(), V(78, 0, -12), V(ANCHORS.canyonOverlook.x - 4, 0, -10)],
  [V(60, 0, -12), V(72, 0, -22), V(ANCHORS.cascadeTop.x - 4, 0, -30)],
  [at(50, RING_PATH_R), ANCHORS.healersArgument.clone(), V(34, 0, 40), V(42, 0, 48)],
  [at(150, RING_PATH_R), V(-28, 0, 20), ANCHORS.homeStairsBase.clone()],
  [at(116, RING_PATH_R), V(-18, 0, 38), ANCHORS.scrapedKnee.clone(), V(-30, 0, 55)],
  [at(47, RING_PATH_R), V(15, 0, 17)], // to the flower gatherers between the roots
  [at(112, RING_PATH_R), V(-6.5, 0, 17.5)], // to the offering shrine
  [at(GRAND_STAIR.a0 / DEG - 4, RING_PATH_R), at(GRAND_STAIR.a0 / DEG - 4, GRAND_STAIR.r + 1.5)], // to the Mother Tree's grand stair
  [at(-150, RING_PATH_R), V(-42, 0, -26), V(-58, 0, -32)],
];
export function distToPaths(x: number, z: number) {
  let best = Infinity;
  for (const p of PATHS)
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      const abx = b.x - a.x, abz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz || 1)));
      best = Math.min(best, Math.hypot(x - a.x - abx * t, z - a.z - abz * t));
    }
  return best;
}

// ------------------------------------------------------------------ Mother Tree roots
export interface RootDef {
  a: number; // degrees
  len: number;
  r0: number;
  arch?: [number, number, number];
}
/** main surface roots; long ones arch over the ring path */
export const MT_ROOTS: RootDef[] = [
  { a: -160, len: 15, r0: 2.6 },
  { a: -128, len: 30, r0: 3.0, arch: [0.6, 5.2, 0.22] },
  { a: -78, len: 14, r0: 2.6 },
  { a: -46, len: 15, r0: 2.8 },
  { a: -4, len: 11, r0: 2.2 },
  { a: 20, len: 15, r0: 2.6 },
  { a: 34, len: 13, r0: 2.3 },
  { a: 62, len: 28, r0: 2.9, arch: [0.6, 5.2, 0.22] },
  { a: 92, len: 14, r0: 2.5 },
  { a: 130, len: 14, r0: 2.6 },
  { a: 143, len: 18, r0: 2.6 }, // short: a long one here landed on the Home Tree path (blocked the way out)
  { a: 212, len: 12, r0: 2.4 },
  { a: 250, len: 15, r0: 2.7 },
];

/** the crack in the soil between two roots that receives the blue seed (Epilogue) */
export const SEED_ANGLE = 136.5 * DEG;

export const LEAP_DIR = LEAP.branchEnd.clone().sub(LEAP.branchStart).setY(0).normalize();
