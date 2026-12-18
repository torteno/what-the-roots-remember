// WORLD LAYOUT CONTRACT — the single source of truth for where things are.
// Units: 1 = 1 metre. +Y up. The Mother Tree stands at the origin.
// North = -Z, South = +Z, East = +X (the canyon), West = -X (deep forest).
//
// Every module (world builder, story, cinematics, class-mode host camera) must use these
// numbers / helpers instead of hard-coding positions, so everything lines up.
import * as THREE from 'three';
import { clamp, fbm2, lerp, noise2, smoothstep } from '../core/math';

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- canyon
export const CANYON = {
  depth: 95, // floor is ~95 m below the forest floor
  floorHalfWidth: 18,
  topHalfWidth: 75,
  baseX: 175,
  amp: 25,
  freq: 1 / 140,
};

/** X coordinate of the canyon's centre line (river) at a given z. */
export function canyonCenterX(z: number): number {
  return CANYON.baseX + CANYON.amp * Math.sin(z * CANYON.freq) + 8 * Math.sin(z / 53 + 1.3);
}

export const RIVER_Y = -CANYON.depth + 0.8;

function terrace(t: number, steps: number): number {
  const s = t * steps;
  const f = Math.floor(s);
  const fr = s - f;
  // long gentle ledge, then a steep granite step
  const fr2 = fr < 0.62 ? (fr * 0.22) / 0.62 : 0.22 + ((fr - 0.62) / 0.38) * 0.78;
  return (f + fr2) / steps;
}

/**
 * Analytic terrain height (forest floor + clearing + canyon + backdrop mountains).
 * Deterministic and cheap: safe to call thousands of times per frame.
 */
export function heightAt(x: number, z: number): number {
  // rolling forest floor
  let h = 4.2 * fbm2(x / 150, z / 150, 4) + 0.7 * noise2(x / 21, z / 21) + 0.15 * noise2(x / 4.3, z / 4.3);
  // flat village clearing around the Mother Tree
  const r = Math.hypot(x, z);
  h *= smoothstep(52, 95, r);
  // the Mother Tree sits on a very slight mound
  h += 1.4 * (1 - smoothstep(0, 26, r));

  // far west: forest climbs into hills (backdrop)
  if (x < -220) h += Math.pow((-220 - x) / 120, 1.6) * 40 * (0.7 + 0.3 * fbm2(x / 90, z / 90, 3));
  // far north/south slopes
  const az = Math.abs(z);
  if (az > 320) h += Math.pow((az - 320) / 100, 1.5) * 25;

  const cx = canyonCenterX(z);
  // east of the canyon: the land rises into granite mountains (backdrop)
  const dEast = x - (cx + CANYON.topHalfWidth);
  if (dEast > 0) {
    const m = Math.min(170, dEast * 0.42 + 55 * Math.max(0, fbm2(x / 110, z / 110, 5)));
    h += m * smoothstep(0, 70, dEast);
  }

  // carve the canyon
  const d = Math.abs(x - cx);
  if (d < CANYON.topHalfWidth) {
    const t = clamp((d - CANYON.floorHalfWidth) / (CANYON.topHalfWidth - CANYON.floorHalfWidth));
    const wall = Math.pow(lerp(t, terrace(t, 7), 0.65), 0.55); // 0 = floor, 1 = rim
    const floorH = -CANYON.depth + 1.2 * noise2(x / 22, z / 22) + 0.4 * noise2(x / 5, z / 5);
    // small boulder noise on walls
    const wallNoise = 2.5 * noise2(x / 9, z / 9) * Math.sin(Math.PI * wall);
    h = lerp(floorH, h, wall) + wallNoise;
  }
  return h;
}

/** Approximate terrain normal via central differences. */
export function normalAt(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 0.75;
  const hx = heightAt(x + e, z) - heightAt(x - e, z);
  const hz = heightAt(x, z + e) - heightAt(x, z - e);
  return out.set(-hx, 2 * e, -hz).normalize();
}

/**
 * Find the x position on a canyon wall where the terrain reaches `targetY` at row z.
 * side 'west' = the village side (faces east), 'east' = far side (faces west).
 */
export function canyonWallX(z: number, targetY: number, side: 'west' | 'east' = 'west'): number {
  const cx = canyonCenterX(z);
  const s = side === 'west' ? -1 : 1;
  let lo = CANYON.floorHalfWidth;
  let hi = CANYON.topHalfWidth;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (heightAt(cx + s * mid, z) < targetY) lo = mid;
    else hi = mid;
  }
  return cx + s * ((lo + hi) / 2);
}

// ---------------------------------------------------------------- trees
export const MOTHER_TREE = {
  pos: V(0, 0, 0),
  height: 150,
  baseRadius: 10, // trunk radius just above the buttress flare
  flareRadius: 16, // radius of the buttress roots at ground level
  /** trunk radius at height y */
  radiusAt(y: number) {
    const t = clamp(y / 150);
    return 10 * Math.pow(1 - t, 0.85) + 0.6;
  },
  /** ring platforms wrapped around the trunk */
  platforms: [
    { name: 'lower', y: 14, outer: 9 }, // outer = how far the deck extends beyond the bark
    { name: 'middle', y: 32, outer: 8 },
    { name: 'highest', y: 58, outer: 7 },
  ],
  /** direction the tree falls in the climax (away from the Home Tree, toward the canyon) */
  fallDir: V(0.866, 0, -0.5).normalize(),
  /** height where the trunk splits/snaps */
  splitHeight: 9,
};

export const HOME_TREE = {
  pos: V(-38, 0, 22),
  height: 105,
  baseRadius: 4.6,
  flareRadius: 7.5,
  radiusAt(y: number) {
    const t = clamp(y / 105);
    return 4.6 * Math.pow(1 - t, 0.85) + 0.4;
  },
  /** the protagonist's house platform (wraps the trunk) */
  homePlatformY: 24,
  /** upper platform: the landing for the climax leap */
  upperPlatformY: 54,
};

/** unit vector from the Mother Tree toward the Home Tree (xz) */
export const TO_HOME = V(-38, 0, 22).normalize();

/**
 * The climax walkway: a thick branch from the Mother Tree's highest platform reaching toward
 * the Home Tree. The player sprints along it and leaps the gap to the Home Tree upper platform.
 */
export const LEAP = {
  branchStart: V(TO_HOME.x * 14, 58, TO_HOME.z * 14),
  branchEnd: V(TO_HOME.x * 28, 58, TO_HOME.z * 28),
  /** on the Home Tree upper platform, on the side facing the Mother Tree */
  landing: V(HOME_TREE.pos.x - TO_HOME.x * 9.5, HOME_TREE.upperPlatformY, HOME_TREE.pos.z - TO_HOME.z * 9.5),
};

// ---------------------------------------------------------------- named anchors
/**
 * Named points of interest. The world builder places geometry here; story & cinematics
 * place characters / cameras here. y values are "ground" heights at that spot.
 */
export const ANCHORS = {
  motherTree: V(0, 0, 0),
  homeTree: HOME_TREE.pos.clone(),
  /** inside the protagonist's room, beside the window (Home Tree platform, facing the Mother Tree) */
  playerSpawn: V(HOME_TREE.pos.x + TO_HOME.x * -1 * 7.2, HOME_TREE.homePlatformY, HOME_TREE.pos.z + TO_HOME.z * -1 * 7.2),
  /** the bedroom window with blue moss on the sill (looks toward the Mother Tree / village) */
  homeWindow: V(HOME_TREE.pos.x - TO_HOME.x * 8.2, HOME_TREE.homePlatformY + 1.6, HOME_TREE.pos.z - TO_HOME.z * 8.2),
  /** the cultivation desk inside the house */
  homeDesk: V(HOME_TREE.pos.x - TO_HOME.x * 6.0 + 1.6, HOME_TREE.homePlatformY, HOME_TREE.pos.z - TO_HOME.z * 6.0 + 0.8),
  /** stairs from the ground spiral up the Home Tree to the home platform */
  homeStairsBase: V(-38 + 8, 0, 22 + 2),

  /** women gathering flowers from the Mother Tree's roots */
  flowerGatherers: V(12, 0, 13),
  /** the place children leave offerings at the trunk */
  offeringShrine: V(-6, 0, 15),
  /** healers' hut; two healers argue over the last violet basket at the clearing's edge */
  healersHut: V(30, 0, 34),
  healersArgument: V(24, 0, 28),
  /** builders waiting beside a fallen crossbeam */
  fallenBeam: V(46, 0, -22),
  /** mother pressing blue petals on her son's scraped knee */
  scrapedKnee: V(-20, 0, 40),
  /** fire pits in the lower village */
  firePits: [V(18, 0, -30), V(-30, 0, -18), V(36, 0, 6)],
  /** flower farms (beds of violet/red/blue) */
  farms: V(-8, 0, -48),
  /** village paths (polyline through the clearing to the canyon rim) */
  canyonPathStart: V(60, 0, -10),
  /** viewpoint on the canyon rim (great for cinematics) */
  canyonOverlook: V(canyonWallX(-10, -2, 'west') - 6, 0, -10),
  /** top of the cascading bridges that zig-zag down the west canyon wall */
  cascadeTop: V(canyonWallX(-30, -3, 'west') - 3, 0, -30),
  /** canyon floor, by the river, below the cascade */
  canyonFloor: V(canyonCenterX(-55) - 10, RIVER_Y + 0.6, -55),
  /** the sealed entrance of the eastern caves (east wall, canyon floor, facing west) */
  caveEntrance: V(canyonWallX(-60, -88, 'east') + 1.5, -92, -60),
  /** far-side mountain viewpoint looking back west over canyon → village (cinematic) */
  eastVista: V(canyonCenterX(40) + 120, 0, 40),
};
// fix y of ground anchors to terrain
for (const k of Object.keys(ANCHORS) as (keyof typeof ANCHORS)[]) {
  const a = ANCHORS[k] as THREE.Vector3 | THREE.Vector3[];
  const fix = (v: THREE.Vector3) => {
    if (v.y === 0) v.y = heightAt(v.x, v.z);
  };
  if (Array.isArray(a)) a.forEach(fix);
  else if (k !== 'playerSpawn' && k !== 'homeWindow' && k !== 'homeDesk') fix(a);
}
ANCHORS.caveEntrance.y = heightAt(ANCHORS.caveEntrance.x, ANCHORS.caveEntrance.z);
ANCHORS.canyonFloor.y = heightAt(ANCHORS.canyonFloor.x, ANCHORS.canyonFloor.z);
ANCHORS.eastVista.y = heightAt(ANCHORS.eastVista.x, ANCHORS.eastVista.z) + 2;

export type AnchorName = keyof typeof ANCHORS;

/** Village layout radius bands (for procedural hut placement). */
export const VILLAGE = {
  clearingRadius: 58,
  hutRingInner: 26,
  hutRingOuter: 78,
  /** keep these circles free of huts (x, z, r) */
  keepClear: [
    [0, 0, 22], // Mother Tree + roots
    [-38, 22, 11], // Home Tree
    [46, -22, 10], // fallen beam work site
    [-8, -48, 16], // farms
    [24, 28, 7], // healers' argument
  ] as [number, number, number][],
};

/** World bounds (playable area is a subset of this). */
export const WORLD_BOUNDS = { minX: -450, maxX: 520, minZ: -450, maxZ: 450 };
