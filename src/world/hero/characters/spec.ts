// Character specification: bone indices, body proportions and seeded outfits per kind.
import * as THREE from 'three';
import { Rng } from '../../../core/math';
import type { CharacterKind } from '../../types';

/** Bone indices (also skinIndex values). 1..19 are driven by poses. */
export const B = {
  root: 0,
  hips: 1,
  spine: 2,
  chest: 3,
  neck: 4,
  head: 5,
  clavL: 6,
  armL: 7,
  foreL: 8,
  handL: 9,
  clavR: 10,
  armR: 11,
  foreR: 12,
  handR: 13,
  thighL: 14,
  shinL: 15,
  footL: 16,
  thighR: 17,
  shinR: 18,
  footR: 19,
  hem0: 20, // 20..27 hem/cloak ring
  tail: 28,
  carry: 29,
  cane: 30,
  wristL: 31,
  wristR: 32,
  back: 33,
} as const;
export const HEM_COUNT = 8;
export const BONE_COUNT = 34;
/** pose buffer: rotations for bones 0..19 (xyz), then hips offset xyz, carry prop */
export const POSE_ROT = 20;
export const P_HX = 60, P_HY = 61, P_HZ = 62, P_CARRY = 63;
export const POSE_LEN = 64;

export interface Proportions {
  thigh: number;
  shin: number;
  ankleH: number;
  jointY: number; // hip joint height
  hipY: number;
  hipW: number;
  spineY: number;
  chestY: number;
  neckY: number;
  headY: number;
  headR: number;
  shoulderY: number;
  shoulderW: number;
  upperArm: number;
  foreArm: number;
  hand: number;
  hipR: number;
  waistR: number;
  chestR: number;
  depth: number; // z/x ratio of torso
  limb: number; // limb girth multiplier
  footLen: number;
}

export type HairStyle = 'short' | 'bun' | 'braid' | 'long' | 'pigtails' | 'crop' | 'topknot';
export type Headwear = 'none' | 'hood' | 'scarf' | 'crown';
export type Sleeve = 'long' | 'bell' | 'rolled' | 'short';
export type Lower = 'robe' | 'skirt' | 'tunic';
export type Over = 'cloak' | 'shawl' | 'mantle' | 'apron' | 'vest' | 'none';

export interface Outfit {
  skin: THREE.Color;
  blush: THREE.Color;
  hair: THREE.Color;
  hairStyle: HairStyle;
  headwear: Headwear;
  headwearColor: THREE.Color;
  beard: boolean;
  top: THREE.Color;
  topTrim: THREE.Color;
  sleeves: Sleeve;
  lower: Lower;
  lowerColor: THREE.Color;
  bands: THREE.Color[];
  hemY: number; // absolute y of the lower garment hem (local units)
  flare: number; // hem radius
  trousers: THREE.Color;
  boots: THREE.Color;
  wraps: THREE.Color | null;
  over: Over;
  overColor: THREE.Color;
  overLining: THREE.Color;
  overTrim: THREE.Color;
  belt: THREE.Color;
  sash: THREE.Color | null;
  satchel: THREE.Color | null;
  pouch: THREE.Color | null;
  basket: boolean;
  cane: boolean;
  armBands: THREE.Color | null;
  garland: THREE.Color[] | null;
  neckScarf: THREE.Color | null;
  heart: boolean;
  carryBig: boolean;
  /** layered shoulder capelet over the cloak (protagonist) */
  capelet: boolean;
  /** elder: hood down, bunched at the nape */
  hoodDown: boolean;
  /** small carved accessories (elder): wooden cup at the belt + seed pendant */
  elderKit: boolean;
  /** mouth curve: >0 smile */
  smile: number;
}

export interface KindStyle {
  /** forward stoop of the spine (rad) */
  stoop: number;
  /** resting arm abduction */
  armOut: number;
  /** idle style: 0 relaxed, 1 hands behind back, 2 hands clasped in front, 3 hands on hips, 4 cane */
  idle: number;
  /** energy multiplier for gestures / gait bounce */
  energy: number;
  /** stride multiplier (elder shuffles) */
  stride: number;
}

export interface CharacterSpec {
  kind: CharacterKind;
  seed: number;
  scale: number;
  P: Proportions;
  O: Outfit;
  S: KindStyle;
}

const C = (h: number) => new THREE.Color(h);

export const PAL = {
  moss: [0x5f7a3a, 0x4d6a34, 0x6d8a45, 0x3f5a2f],
  ochre: [0xc08a35, 0xb57a2b, 0xd09a45],
  rust: [0xa4502e, 0x8f4428, 0xb8603a],
  indigo: [0x34406e, 0x2d3a63, 0x404f86],
  linen: [0xd9cdb0, 0xe2d6bc, 0xcfc2a2],
  bark: [0x5a3e2b, 0x4a3324, 0x6b4a33],
  leather: [0x7a5134, 0x6a452c, 0x8a6040],
  madder: [0x9e3b32, 0xb0473a],
  teal: [0x2f6f6a, 0x3a7c74],
  plum: [0x6e4a6b, 0x7c5577],
  sand: [0xbfa47a, 0xc9b08a],
  saffron: [0xd9a23a, 0xe0b04a],
  charcoal: [0x3a3532, 0x46403b],
};
const SKIN = [0xf0c09a, 0xe4a77e, 0xd59064, 0xc27a4e, 0xa9633b, 0x8c4c2c, 0x703b22, 0x5a2f1d];
const HAIR = [0x1f1a17, 0x2b211b, 0x3b2a20, 0x5a3622, 0x7a3b22, 0x8f6a45, 0x2a2420];
const FLOWERS = [0xb79cff, 0xff7a6b, 0x6fb6ff, 0xf3e7c9, 0xf3c477, 0xe58fb6];

function pickC(r: Rng, arr: number[]) {
  return C(r.pick(arr));
}
function anyDye(r: Rng) {
  return pickC(r, r.pick([PAL.moss, PAL.ochre, PAL.rust, PAL.indigo, PAL.linen, PAL.teal, PAL.plum, PAL.sand, PAL.madder]));
}

function baseProportions(kind: CharacterKind, r: Rng): Proportions {
  const j = (v: number, a: number) => v * (1 + r.range(-a, a));
  let thigh = j(0.42, 0.04), shin = j(0.41, 0.04);
  const ankleH = 0.07;
  let headR = j(0.112, 0.04);
  let torso = j(1, 0.04);
  let shoulderW = j(0.185, 0.05);
  let limb = j(1, 0.06);
  let hipR = j(0.15, 0.06), waistR = j(0.13, 0.06), chestR = j(0.16, 0.06);
  let upperArm = 0.27, foreArm = 0.245, hand = 0.15;
  if (kind === 'child') {
    thigh = j(0.4, 0.04);
    shin = j(0.38, 0.04);
    headR = 0.168;
    torso = 0.86;
    shoulderW = 0.15;
    limb = 0.95;
    hipR = 0.13;
    waistR = 0.125;
    chestR = 0.135;
    upperArm = 0.21;
    foreArm = 0.19;
    hand = 0.125;
  } else if (kind === 'elder') {
    thigh *= 1.04;
    shin *= 1.04;
    headR *= 0.98;
    torso *= 1.04;
    limb *= 0.92;
    upperArm *= 1.04;
    foreArm *= 1.04;
  } else if (kind === 'builder') {
    shoulderW = j(0.225, 0.04);
    limb = j(1.28, 0.05);
    chestR = j(0.2, 0.04);
    waistR = j(0.16, 0.05);
    hipR = j(0.16, 0.04);
    headR *= 0.97;
  } else if (kind === 'protagonist') {
    thigh = 0.43;
    shin = 0.42;
    headR = 0.114;
    torso = 0.98;
    shoulderW = 0.18;
    limb = 0.95;
    hipR = 0.145;
    waistR = 0.125;
    chestR = 0.155;
  }
  const jointY = thigh + shin + ankleH;
  const hipY = jointY + 0.045;
  const spineY = hipY + 0.12 * torso;
  const chestY = hipY + 0.3 * torso;
  const neckY = hipY + 0.5 * torso;
  const headY = neckY + (kind === 'child' ? 0.06 : 0.085);
  return {
    thigh, shin, ankleH, jointY, hipY, hipW: kind === 'child' ? 0.08 : 0.095 * (hipR / 0.15),
    spineY, chestY, neckY, headY, headR,
    shoulderY: neckY - 0.07 * torso, shoulderW,
    upperArm, foreArm, hand,
    hipR, waistR, chestR, depth: kind === 'builder' ? 0.74 : 0.7, limb,
    footLen: kind === 'child' ? 0.2 : 0.23,
  };
}

export function makeSpec(kind: CharacterKind, seed: number, scale?: number): CharacterSpec {
  const r = new Rng(((seed * 2654435761) ^ (kind.length * 97 + kind.charCodeAt(0) * 7919)) >>> 0);
  const P = baseProportions(kind, r);
  const skin = pickC(r, SKIN);
  const O: Outfit = {
    skin,
    blush: skin.clone().lerp(C(0xd84a44), 0.34),
    hair: pickC(r, HAIR),
    hairStyle: r.pick(['short', 'bun', 'braid', 'long', 'crop', 'topknot'] as HairStyle[]),
    headwear: 'none',
    headwearColor: anyDye(r),
    beard: false,
    top: anyDye(r),
    topTrim: anyDye(r),
    sleeves: 'long',
    lower: r.pick(['robe', 'skirt', 'tunic'] as Lower[]),
    lowerColor: anyDye(r),
    bands: [anyDye(r), anyDye(r)],
    hemY: 0.3,
    flare: 0.3,
    trousers: pickC(r, [...PAL.bark, ...PAL.charcoal, ...PAL.sand, ...PAL.linen]),
    boots: pickC(r, PAL.leather),
    wraps: r.chance(0.5) ? pickC(r, PAL.linen) : null,
    over: r.pick(['shawl', 'vest', 'none', 'none'] as Over[]),
    overColor: anyDye(r),
    overLining: pickC(r, PAL.linen),
    overTrim: anyDye(r),
    belt: pickC(r, PAL.leather),
    sash: null,
    satchel: r.chance(0.25) ? pickC(r, PAL.leather) : null,
    pouch: r.chance(0.4) ? pickC(r, PAL.leather) : null,
    basket: false,
    cane: false,
    armBands: null,
    garland: r.chance(0.3) ? [C(r.pick(FLOWERS)), C(r.pick(FLOWERS)), C(r.pick(FLOWERS))] : null,
    neckScarf: null,
    heart: false,
    carryBig: false,
    capelet: false,
    hoodDown: false,
    elderKit: false,
    smile: r.range(-0.2, 0.8),
  };
  if (r.chance(0.3)) O.headwear = r.chance(0.6) ? 'scarf' : 'crown';
  const S: KindStyle = { stoop: 0, armOut: 0.09, idle: r.pick([0, 0, 1, 2]), energy: r.range(0.85, 1.15), stride: 1 };

  switch (kind) {
    case 'protagonist': {
      O.skin = C(0xd99a6e);
      O.blush = O.skin.clone().lerp(C(0xd84a44), 0.34);
      O.capelet = true;
      O.smile = 0.15;
      O.hair = C(0x3b2a20);
      O.hairStyle = 'short';
      O.headwear = 'hood';
      O.headwearColor = C(0x4f6e35);
      O.top = C(0xd9cdb0);
      O.topTrim = C(0x7a5134);
      O.lower = 'tunic';
      O.lowerColor = C(0xcdbf9e);
      O.bands = [C(0x5f7a3a), C(0xb79cff)];
      O.trousers = C(0x4a3a2c);
      O.boots = C(0x6a452c);
      O.wraps = C(0xbfae8c);
      O.over = 'cloak';
      O.overColor = C(0x4e6e34);
      O.overLining = C(0x2c3d24);
      O.overTrim = C(0xc9a55a);
      O.belt = C(0x6a452c);
      O.satchel = C(0x7a5134);
      O.pouch = C(0x6e4a6b);
      O.garland = null;
      O.heart = true;
      S.idle = 0;
      S.energy = 1;
      break;
    }
    case 'elder': {
      O.hair = C(0xe9e4da);
      O.hairStyle = 'long';
      O.headwear = 'none';
      O.beard = true;
      O.top = pickC(r, [...PAL.linen, ...PAL.sand]);
      O.topTrim = pickC(r, PAL.ochre);
      O.sleeves = 'bell';
      O.lower = 'robe';
      O.lowerColor = pickC(r, [...PAL.linen, ...PAL.sand]);
      O.bands = [pickC(r, PAL.rust), pickC(r, PAL.ochre)];
      O.over = 'mantle';
      O.overColor = pickC(r, [...PAL.rust, ...PAL.bark, ...PAL.indigo]);
      O.overLining = pickC(r, PAL.ochre);
      O.overTrim = pickC(r, PAL.saffron);
      O.cane = true;
      O.hoodDown = true;
      O.elderKit = true;
      O.smile = 0.05;
      if (seed < 50) {
        // the story's Elder: a fixed, dignified palette
        O.skin = C(0xc58358);
        O.blush = O.skin.clone().lerp(C(0xd84a44), 0.28);
        O.top = C(0xe2d6bc);
        O.topTrim = C(0xc08a35);
        O.lowerColor = C(0xd9cdb0);
        O.bands = [C(0x8f4428), C(0xc08a35)];
        O.overColor = C(0x2f3b66);
        O.overLining = C(0xb57a2b);
        O.overTrim = C(0xd9a23a);
        O.trousers = C(0x4a3324);
        O.boots = C(0x5a3e2b);
        O.garland = null;
      }
      O.satchel = null;
      O.pouch = null;
      O.garland = seed < 50 ? null : r.chance(0.4) ? [C(0xf3e7c9), C(0xb79cff), C(0x6fb6ff)] : null;
      S.stoop = 0.16;
      S.idle = 4;
      S.energy = 0.7;
      S.stride = 0.8;
      S.armOut = 0.12;
      break;
    }
    case 'child': {
      O.hairStyle = r.pick(['pigtails', 'crop', 'bun', 'short', 'topknot'] as HairStyle[]);
      O.headwear = r.chance(0.25) ? 'crown' : 'none';
      O.lower = 'tunic';
      O.top = pickC(r, [...PAL.ochre, ...PAL.teal, ...PAL.madder, ...PAL.saffron, ...PAL.moss]);
      O.lowerColor = O.top.clone().offsetHSL(0, 0, -0.04);
      O.neckScarf = pickC(r, [0xe0553a, 0xf2b630, 0x3f9be0, 0xd85aa0, 0x47b06a]);
      O.over = 'none';
      O.satchel = null;
      O.pouch = r.chance(0.3) ? pickC(r, PAL.leather) : null;
      O.garland = r.chance(0.25) ? [C(r.pick(FLOWERS)), C(r.pick(FLOWERS))] : null;
      S.energy = 1.35;
      S.idle = 0;
      S.armOut = 0.12;
      break;
    }
    case 'builder': {
      O.sleeves = 'rolled';
      O.lower = 'tunic';
      O.top = pickC(r, [...PAL.linen, ...PAL.sand, ...PAL.ochre]);
      O.lowerColor = O.top.clone().offsetHSL(0, 0, -0.06);
      O.armBands = C(0xb8392c);
      O.over = r.chance(0.7) ? 'apron' : 'vest';
      O.overColor = pickC(r, PAL.leather);
      O.overTrim = pickC(r, PAL.bark);
      O.headwear = r.chance(0.4) ? 'scarf' : 'none';
      O.headwearColor = C(0xa83a2c);
      O.hairStyle = r.pick(['crop', 'short', 'topknot', 'bun'] as HairStyle[]);
      O.garland = null;
      O.pouch = pickC(r, PAL.leather);
      S.idle = r.pick([0, 3, 3]);
      S.armOut = 0.16;
      break;
    }
    case 'gatherer': {
      O.lower = r.chance(0.7) ? 'skirt' : 'robe';
      O.basket = true;
      O.carryBig = true;
      O.headwear = r.chance(0.55) ? 'scarf' : O.headwear;
      O.hairStyle = r.pick(['bun', 'braid', 'long', 'topknot'] as HairStyle[]);
      O.over = r.chance(0.5) ? 'shawl' : 'none';
      O.satchel = null;
      O.garland = r.chance(0.5) ? [C(r.pick(FLOWERS)), C(r.pick(FLOWERS)), C(r.pick(FLOWERS))] : null;
      S.idle = r.pick([0, 2]);
      break;
    }
    case 'healer': {
      O.lower = 'robe';
      O.top = pickC(r, [...PAL.linen, ...PAL.sand]);
      O.lowerColor = O.top.clone().offsetHSL(0, 0, -0.03);
      O.bands = [C(0x3f6fb0), pickC(r, PAL.linen)];
      O.sash = C(0x3d74c4);
      O.satchel = pickC(r, PAL.leather);
      O.over = r.chance(0.5) ? 'shawl' : 'none';
      O.overColor = C(0x2f4f86);
      O.headwear = r.chance(0.5) ? 'scarf' : 'none';
      O.headwearColor = pickC(r, PAL.linen);
      O.hairStyle = r.pick(['bun', 'braid', 'long', 'short'] as HairStyle[]);
      O.garland = r.chance(0.3) ? [C(0x6fb6ff), C(0xf3e7c9), C(0x6fb6ff)] : null;
      S.idle = r.pick([2, 2, 0]);
      break;
    }
    case 'villager':
    default:
      break;
  }

  // lower garment geometry
  const hy = P.hipY;
  if (O.lower === 'robe') {
    O.hemY = 0.1;
    O.flare = r.range(0.27, 0.32);
  } else if (O.lower === 'skirt') {
    O.hemY = r.range(0.22, 0.3);
    O.flare = r.range(0.28, 0.33);
  } else {
    O.hemY = hy - r.range(0.3, 0.38) * (P.thigh / 0.42);
    O.flare = r.range(0.2, 0.24) * (P.hipR / 0.15);
  }
  if (kind === 'protagonist') {
    O.hemY = hy - 0.36;
    O.flare = 0.205;
  }
  if (kind === 'elder') O.flare = 0.29;
  if (kind === 'child') {
    O.smile = r.range(0.5, 1);
    O.hemY = hy - 0.28;
    O.flare = 0.19;
  }
  if (O.lower !== 'tunic') S.armOut = Math.max(S.armOut, 0.14);

  return {
    kind,
    seed,
    scale: scale ?? (kind === 'child' ? 0.7 : kind === 'elder' ? 1.03 : 1),
    P,
    O,
    S,
  };
}
