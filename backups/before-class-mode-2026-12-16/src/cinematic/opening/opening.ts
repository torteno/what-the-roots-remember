// THE OPENING — "What the Roots Remember", cut to the first ~84 s of the Badlands opening clip.
// Shot list, one-shot accents and text cards, all in song seconds (see src/badlandsMap.ts).
import * as THREE from 'three';
import { OPENING_HITS } from '../../badlandsMap';
import { ANCHORS, HOME_TREE, MOTHER_TREE, RIVER_Y, TO_HOME, canyonCenterX, canyonWallX, heightAt } from '../../world/layout';
import { U } from '../../world/uniforms';
import type { AmbienceProfile, MusicHandle } from '../../audio/types';
import type { CharacterPose, CharacterRig } from '../../world/types';
import type { CamPose, CineCtxBase, CineEvent, Shot, ShotTime } from '../core/director';
import type { CardGroup, TitleDef } from '../core/overlay';
import { E, Path, keysLinear, lerp, monotone, smooth, type EaseFn, type V3 } from '../core/curves';
import type { InsertStage, BloomKind } from '../sets/insertStage';
import type { Birds } from '../sets/birds';

export type RigName = 'protagonist' | 'child' | 'gathererA' | 'gathererB';

export interface OpeningCtx extends CineCtxBase {
  stage: InsertStage | null;
  birds: Birds | null;
  rigs: Partial<Record<RigName, CharacterRig>>;
  /** defensive story-prop setter (records the original value for restore) */
  prop(name: string, v: number): void;
  restoreProp(name: string): void;
  ambience(p: AmbienceProfile, xfade?: number): void;
  /** place + show a character (null hides it) */
  rig(name: RigName, at: THREE.Vector3 | null, face?: THREE.Vector3, pose?: CharacterPose): void;
  lights: { window: THREE.PointLight; cave: THREE.PointLight; caveGlow: THREE.Sprite };
  music(): MusicHandle | null;
  shake(intensity: number, duration?: number): void;
  data: Record<string, any>;
}

type S = Shot<OpeningCtx>;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ cut points (song seconds)
// Beat-quantised where the music has a downbeat; exact onsets where the analysis found a hit.
export const CUTS = {
  verse: OPENING_HITS.firstVocal, // 9.1  first vocal: canopy glide
  breath: 17.2, // the near-silent breath: windowsill
  village: 19.0, // vocal resumes
  canyonHomes: 22.639,
  villageTrack: 25.565,
  drop: OPENING_HITS.bassDrop, // 28.7 rocket up the trunk
  roots: 32.113, // phrase dip 32.2
  shrine: 34.992,
  violet: 37.384, // phrase dip 37.2
  red: 38.824,
  blue: 40.263,
  months: 41.657, // phrase dip 42.2 lands inside the time-lapse
  heart: 43.561,
  dive: OPENING_HITS.tension, // 47.0 low eerie passage
  cave: 50.991, // phrase dip 51.2
  omen: 55.589, // one-beat foreshadowing flash
  omenOut: 56.03,
  title: OPENING_HITS.titleHit, // 57.12
  orbit: 65.039, // dip 65.2
  musicFade: 77.0,
  letterboxOut: 82.0,
  handoff: OPENING_HITS.gameplayHandoff, // 84.0
};

// ------------------------------------------------------------------ helpers
type CamFn = (st: ShotTime, out: CamPose, ctx: OpeningCtx) => void;

interface TrackOpts {
  pos: V3[];
  look: V3[] | V3;
  ease?: EaseFn | readonly (readonly [number, number])[];
  lookEase?: EaseFn;
  fov?: number | [number, number];
  fovEase?: EaseFn;
  roll?: number | [number, number];
}
function track(o: TrackOpts): CamFn {
  const pp = new Path(o.pos);
  const lookArr: V3[] = isList(o.look) ? o.look : [o.look as V3];
  const lp = new Path(lookArr);
  const ease: EaseFn = typeof o.ease === 'function' ? o.ease : o.ease ? monotone(o.ease) : E.inOutSine;
  const lookEase = o.lookEase ?? ease;
  const fe = o.fovEase ?? E.inOutSine;
  return (st, out) => {
    pp.at(ease(st.u), out.pos);
    lp.at(lookEase(st.u), out.look);
    out.fov = typeof o.fov === 'number' ? o.fov : o.fov ? lerp(o.fov[0], o.fov[1], fe(st.u)) : 50;
    out.roll = typeof o.roll === 'number' ? o.roll : o.roll ? lerp(o.roll[0], o.roll[1], E.inOutSine(st.u)) : 0;
  };
}

const isList = (l: V3[] | V3): l is V3[] => Array.isArray(l) && (Array.isArray(l[0]) || l[0] instanceof THREE.Vector3);
const anchor = (ctx: OpeningCtx, name: string, fallback: THREE.Vector3) => (ctx.world.anchors?.[name] as THREE.Vector3 | undefined)?.clone() ?? fallback.clone();
const groundY = (x: number, z: number) => heightAt(x, z);
const LAT = V(-TO_HOME.z, 0, TO_HOME.x); // horizontal, perpendicular to TO_HOME
const OUT = TO_HOME.clone().negate(); // from the Home Tree window toward the Mother Tree
const faceDir = (d: THREE.Vector3) => Math.atan2(d.x, d.z);

// ------------------------------------------------------------------ the film
export function buildOpening(ctx: OpeningCtx) {
  const W = anchor(ctx, 'homeWindow', ANCHORS.homeWindow); // bedroom window (centre)
  const spawn = anchor(ctx, 'playerSpawn', ANCHORS.playerSpawn);
  const FP = ANCHORS.firePits[1].clone();
  const G = anchor(ctx, 'flowerGatherers', ANCHORS.flowerGatherers);
  const SH = anchor(ctx, 'offeringShrine', ANCHORS.offeringShrine);
  const G1 = anchor(ctx, 'npcGatherer1', G.clone().add(V(0.4, 0, -2.6)));
  const G2 = anchor(ctx, 'npcGatherer2', G.clone().add(V(-0.3, 0, 0.4)));
  const GM = G1.clone().lerp(G2, 0.5);
  const CHILD = anchor(ctx, 'npcShrineChild', SH.clone().add(V(1.2, 0, -1.8)));
  const WV = anchor(ctx, 'homeWindowView', W.clone().addScaledVector(TO_HOME, 1.8));
  const OV = anchor(ctx, 'canyonOverlook', ANCHORS.canyonOverlook);
  const CE = anchor(ctx, 'caveEntrance', ANCHORS.caveEntrance);
  const floorY = homeFloor(W);
  ctx.lights.window.position.copy(W).addScaledVector(OUT, 0.15).add(V(0, -0.55, 0));
  ctx.lights.cave.position.copy(CE).add(V(-2.2, 2.2, 0));
  // the glow sits just BEHIND the sealing stones, so it only leaks through the cracks between them (in front of them
  // it fills the arch like a lit screen). Facing comes from the world's anchors, so it follows the door if it moves.
  const doorOut = anchor(ctx, 'caveDoorFront', CE.clone().add(V(-3.2, 0, 0))).clone().sub(CE).setY(0).normalize();
  ctx.lights.caveGlow.position.copy(CE).addScaledVector(doorOut, -0.85).add(V(0, 1.7, 0));

  // P_root: where the village track ends and the rocket begins (buttress roots, shrine side)
  const BV = anchor(ctx, 'motherTreeBaseView', V(-34, 3, 30));
  const rootDir = BV.clone().setY(0).normalize();
  const P_ROOT = rootDir.clone().multiplyScalar(37);
  P_ROOT.y = groundY(P_ROOT.x, P_ROOT.z) + 3.2;
  const ROOT_LOOK = V(0, 30, 0);

  const OMEN = rootDir.clone().applyAxisAngle(V(0, 1, 0), 0.5).multiplyScalar(31);
  OMEN.y = groundY(OMEN.x, OMEN.z) + 2.4;
  const shots: S[] = [];

  // ---- 0 – 9.1  black premise → extreme macro: glowing blue moss and dew on sequoia bark
  shots.push({
    id: 'macro',
    start: 0,
    end: CUTS.verse,
    look: { scene: 'stage', grade: { exposure: 1.0, saturation: 1.1, contrast: 1.12, tint: 0xd6eaff, lift: 0x000206 }, bloom: 1.05, vignette: 0.72, villagers: false },
    handheld: 0.22,
    cam: track({
      pos: [[-2.6, 0.9, 0.62], [-1.6, 0.74, 0.4], [-0.7, 0.62, 0.22]],
      look: [[1.4, 0.18, 0.04], [1.7, 0.14, -0.02], [2.0, 0.1, -0.06]],
      ease: E.inOutSine,
      fov: [36, 31],
      roll: [0.07, 0.03],
    }),
    dof: { focus: (st, p) => p.pos.distanceTo(p.look) * lerp(0.78, 1, smooth(6.4, 8.2, st.t)), range: 0.65, bokeh: 3.2 },
    enter: (c) => {
      c.stage?.setMode('macro');
      c.ambience('forest_dawn', 4);
    },
    update: (c, st) => c.stage?.setGlow(0.55 + 0.55 * smooth(4.6, 8.6, st.t)),
  });

  // ---- 9.1 – 17.2  blue hour: low aerial glide over the sequoia canopy; the Mother Tree's crown rises
  shots.push({
    id: 'canopy',
    start: CUTS.verse,
    end: CUTS.breath,
    look: { tod: [5.55, 5.68], fog: [1.7, 1.35], grade: { exposure: 1.08, saturation: 0.94, contrast: 1.06, tint: 0xcfe0ff, lift: 0x02050c }, bloom: 1.25, vignette: 0.55, villagers: false },
    handheld: 0.35,
    cam: track({
      pos: [[-305, 112, 142], [-232, 115, 101], [-168, 119, 66], [-118, 124, 41]],
      look: [[-190, 72, 84], [-80, 102, 30], [0, 126, 0]],
      ease: [[0, 0], [1, 1]],
      lookEase: E.inOutSine,
      fov: [44, 38],
      roll: [-0.025, 0.012],
    }),
  });

  // ---- 17.2 – 19.0  the breath: hard cut to the windowsill; the moss brightens in the silence
  shots.push({
    id: 'windowsill',
    start: CUTS.breath,
    end: CUTS.village,
    look: { tod: 5.72, fog: 1.25, grade: { exposure: 1.12, saturation: 0.96, contrast: 1.08, tint: 0xd2e4ff, lift: 0x01030a }, bloom: 1.1, vignette: 0.7 },
    handheld: 0.18,
    cam: track({
      pos: [WV.clone().add(V(0, -0.22, 0)), WV.clone().lerp(W, 0.2).add(V(0, -0.24, 0))],
      look: [WV.clone().add(V(0, -0.22, 0)).addScaledVector(W.clone().sub(WV), 14).add(V(0, 1.5, 0))],
      fov: [46, 43],
    }),
    dof: { focus: (_st, p) => p.pos.distanceTo(W) * 0.95, range: 1.2, bokeh: 2.6 },
    enter: (c) => {
      c.prop('curtains', 1);
      c.lights.window.visible = true;
    },
    update: (c, st) => {
      const v = 0.3 + 0.7 * E.inOutSine(smooth(17.45, 18.7, st.t));
      c.prop('windowMoss', v);
      c.lights.window.intensity = 0.8 * v;
      c.world.setMossGlow(0.55 + 0.2 * v);
    },
    exit: (c) => {
      c.restoreProp('curtains');
      c.lights.window.intensity = 0;
    },
  });

  // ---- 19.0 – 22.6  the village waking: crane up from a fire pit past platforms and branch bridges
  shots.push({
    id: 'villageCrane',
    start: CUTS.village,
    end: CUTS.canyonHomes,
    look: { tod: 5.78, fog: 1.25, grade: { exposure: 1.06, saturation: 1.02, contrast: 1.06, tint: 0xe6e6ff, lift: 0x02040a }, bloom: 1.3, vignette: 0.55, villagers: true },
    handheld: 0.4,
    cam: track({
      pos: [FP.clone().add(V(-13, 2.2, -12)), FP.clone().add(V(-18.5, 9, -18)), FP.clone().add(V(-26, 24, -25))],
      look: [FP.clone().add(V(0, 1.2, 0)), V(-16, 12, -10), V(-8, 24, -4)],
      fov: [50, 46],
    }),
    enter: (c) => c.ambience('village', 2),
  });

  // ---- 22.6 – 25.6  homes clinging to the canyon wall (lateral truck along the west wall)
  shots.push({
    id: 'canyonHomes',
    start: CUTS.canyonHomes,
    end: CUTS.villageTrack,
    look: { tod: 5.85, fog: 1.2, grade: { exposure: 1.05, saturation: 1.0, contrast: 1.08, tint: 0xdfe4ff, lift: 0x02040a }, bloom: 1.35, vignette: 0.55 },
    handheld: 0.4,
    cam: (st, out) => {
      const z = lerp(-18, 20, E.inOutSine(st.u));
      out.pos.set(canyonCenterX(z) - 14, -27 + 3 * st.u, z);
      const zl = z + 7;
      out.look.set(canyonWallX(zl, -26, 'west') + 1, -26 + 2 * st.u, zl);
      out.fov = 34;
      out.roll = 0;
    },
  });

  // ---- 25.6 – 28.7  ground-level push through the village to the Mother Tree's buttress roots
  shots.push({
    id: 'villageTrack',
    start: CUTS.villageTrack,
    end: CUTS.drop,
    look: { tod: 5.9, fog: 1.2, grade: { exposure: 1.05, saturation: 1.02, contrast: 1.07, tint: 0xe8e8ff, lift: 0x02040a }, bloom: 1.3, vignette: 0.58, villagers: true },
    handheld: 0.45,
    cam: track({
      pos: [BV.clone().add(V(0, 0.4, 0)), BV.clone().lerp(P_ROOT, 0.55).add(V(0, 0.6, 0)), P_ROOT],
      look: [V(0, 26, 0), ROOT_LOOK],
      ease: [[0, 0], [0.7, 0.8], [1, 1]],
      fov: [52, 58],
    }),
  });

  // ---- 28.7 – 32.1  BASS DROP: rocket up the trunk from the roots to above the crown
  const theta0 = Math.atan2(P_ROOT.z, P_ROOT.x);
  const climb = monotone([[0, 0], [0.08, 0.008], [0.42, 0.4], [0.78, 0.86], [1, 1]], 0, 0.25);
  shots.push({
    id: 'rocket',
    start: CUTS.drop,
    end: CUTS.roots,
    look: { tod: [5.95, 6.02], fog: 1.15, grade: { exposure: 1.24, saturation: 1.08, contrast: 1.08, tint: 0xf0ecff, lift: 0x03060c }, bloom: 1.4, vignette: 0.6, villagers: true, birds: true },
    handheld: 0.55,
    kick: 1.4,
    cam: (st, out) => {
      const p = climb(st.u);
      const y = lerp(P_ROOT.y, 192, Math.pow(p, 1.05));
      const top = smooth(0.62, 1, p);
      const r0 = Math.hypot(P_ROOT.x, P_ROOT.z);
      const r = lerp(r0, 34, smooth(0, 0.2, p)) + 36 * smooth(48, 84, y) - 16 * smooth(150, 185, y);
      const th = theta0 - 1.05 * E.inOutSine(p);
      out.pos.set(Math.cos(th) * r, y, Math.sin(th) * r);
      const ahead = y + 30 * (1 - top);
      const ly = lerp(ROOT_LOOK.y, ahead, smooth(0, 0.14, p));
      out.look.set(0, lerp(ly, 128, top), 0);
      out.fov = lerp(58, 74, smooth(0.05, 0.4, p)) - 10 * smooth(0.7, 1, p);
      out.roll = 0.06 * Math.sin(p * Math.PI);
    },
  });

  // ---- 32.1 – 35.0  roots under every path: low slider past the buttress roots to the gatherers
  shots.push({
    id: 'roots',
    start: CUTS.roots,
    end: CUTS.shrine,
    look: { tod: 6.02, fog: 1.1, grade: { exposure: 1.06, saturation: 1.06, contrast: 1.08, tint: 0xf3ecff, lift: 0x02030a }, bloom: 1.35, vignette: 0.6, villagers: true },
    handheld: 0.4,
    kick: 0.6,
    cam: track({
      pos: [GM.clone().add(V(8.6, 1.15, 6.4)), GM.clone().add(V(5.6, 1.25, 3.9))],
      look: [GM.clone().add(V(-0.3, 1.0, -0.4)), GM.clone().add(V(-0.8, 1.1, -0.9))],
      ease: E.linear,
      fov: 42,
    }),
    dof: { focus: 'look', range: 3, bokeh: 2.2 },
    enter: (c) => {
      const toTree = G.clone().negate().setY(0).normalize();
      c.rig('gathererA', G1, toTree, 'kneel');
      c.rig('gathererB', G2, toTree, 'reach');
    },
    exit: (c) => {
      c.rig('gathererA', null);
      c.rig('gathererB', null);
    },
  });

  // ---- 35.0 – 37.4  "every hand": a child's offering at the trunk, tilt up the bark
  const shrineN = CHILD.clone().negate().setY(0).normalize();
  const childBear = Math.atan2(CHILD.z, CHILD.x);
  const polar = (a: number, r: number, h: number) => {
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    return V(x, groundY(x, z) + h, z);
  };
  const childAt = CHILD.clone();
  const shrinePerp = V(-shrineN.z, 0, shrineN.x);
  shots.push({
    id: 'shrine',
    start: CUTS.shrine,
    end: CUTS.violet,
    look: { tod: 6.04, fog: 1.1, grade: { exposure: 1.06, saturation: 1.06, contrast: 1.08, tint: 0xf3ecff, lift: 0x02030a }, bloom: 1.35, vignette: 0.62, villagers: true },
    handheld: 0.4,
    kick: 0.6,
    cam: track({
      // the child stands in a notch between buttress roots, open only outward; shrine cloth sits just to her right
      pos: [polar(childBear - 0.2, 18.4, 1.05), polar(childBear - 0.16, 17.1, 0.95)],
      look: [childAt.clone().addScaledVector(shrineN, 0.5).add(V(0, 0.62, 0)), childAt.clone().addScaledVector(shrineN, 2.2).add(V(0, 3.6, 0))],
      lookEase: E.inOutCubic,
      fov: [46, 50],
    }),
    dof: { focus: (_st, p) => p.pos.distanceTo(childAt) + 0.3, range: 2.4, bokeh: 2 },
    enter: (c) => c.rig('child', childAt.clone().setY(groundY(childAt.x, childAt.z)), shrineN, 'reach'),
    exit: (c) => c.rig('child', null),
  });

  // ---- 37.4 – 41.7  the three blooms (insert stage), one per three beats
  const bloomShot = (id: BloomKind, start: number, end: number, yaw: number): S => ({
    id,
    start,
    end,
    look: { scene: 'stage', grade: { exposure: 1.1, saturation: 1.14, contrast: 1.06, tint: 0xf2eeff, lift: 0x02030a }, bloom: 1.55, vignette: 0.7, villagers: false },
    handheld: 0.3,
    kick: 0.5,
    cam: (st, out, c) => {
      const s = c.stage?.bloomSize ?? 0.35;
      c.stage?.bloomCenter(id, out.look);
      const a = yaw + 0.16 * (st.u - 0.5);
      const d = s * lerp(2.6, 2.2, E.outCubic(st.u));
      out.pos.set(out.look.x + Math.sin(a) * d, out.look.y + s * 0.38, out.look.z + Math.cos(a) * d);
      out.fov = 34;
      out.roll = 0;
    },
    dof: { focus: 'look', range: 0.1, bokeh: 4.5 },
    enter: (c) => {
      c.stage?.setMode('bed');
      c.stage?.setTimelapse(0);
    },
  });
  shots.push(bloomShot('violet', CUTS.violet, CUTS.red, -0.42), bloomShot('red', CUTS.red, CUTS.blue, 0.12), bloomShot('blue', CUTS.blue, CUTS.months, 0.5));

  // ---- 41.7 – 43.6  "They take months to grow": pull back, time-lapse light sweeps the bed
  shots.push({
    id: 'months',
    start: CUTS.months,
    end: CUTS.heart,
    look: { scene: 'stage', grade: { exposure: 1.08, saturation: 1.1, contrast: 1.06, tint: 0xf4efff, lift: 0x02030a }, bloom: 1.45, vignette: 0.66, villagers: false },
    handheld: 0.2,
    cam: (st, out, c) => {
      const s = c.stage?.bloomSize ?? 0.35;
      const k = E.inOutCubic(st.u);
      out.look.set(0.05 * s, s * lerp(0.6, 0.45, k), -0.2 * s);
      out.pos.set(lerp(0.4, 0.1, k) * s, s * lerp(0.75, 2.3, k), s * lerp(2.4, 6.6, k));
      out.fov = lerp(36, 40, k);
      out.roll = 0;
    },
    dof: { focus: 'look', range: 0.5, bokeh: 2.6 },
    enter: (c) => c.stage?.setMode('bed'),
    update: (c, st) => c.stage?.setTimelapse(Math.max(0.0001, st.u)),
    exit: (c) => c.stage?.setTimelapse(0),
  });

  // ---- 43.6 – 47.0  the protagonist kneels at the bedroom window, hand to chest; heartbeat
  const kneelAt = W.clone().addScaledVector(TO_HOME, 0.62).setY(floorY);
  shots.push({
    id: 'heart',
    start: CUTS.heart,
    end: CUTS.dive,
    look: { tod: 6.08, fog: 1.2, grade: { exposure: 1.0, saturation: 0.9, contrast: 1.12, tint: 0xd9e5ff, lift: 0x01030a }, bloom: 1.4, vignette: 0.74, stress: [0.28, 62], villagers: true },
    handheld: 0.5,
    cam: track({
      pos: [kneelAt.clone().addScaledVector(LAT, 2.1).addScaledVector(TO_HOME, 0.2).add(V(0, 1.02, 0)), kneelAt.clone().addScaledVector(LAT, 1.9).addScaledVector(OUT, 0.05).add(V(0, 0.98, 0))],
      look: [kneelAt.clone().add(V(0, 0.74, 0)).addScaledVector(TO_HOME, 0.15), kneelAt.clone().add(V(0, 0.76, 0))],
      fov: [42, 38],
    }),
    dof: { focus: (_st, p) => p.pos.distanceTo(kneelAt) + 0.05, range: 1.3, bokeh: 3 },
    enter: (c) => {
      c.prop('curtains', 1);
      c.prop('windowMoss', 1);
      c.lights.window.visible = true;
      c.lights.window.intensity = 5;
      c.rig('protagonist', kneelAt, OUT.clone().multiplyScalar(0.77).addScaledVector(LAT, 0.64).normalize(), 'kneel');
    },
    update: (c, st) => {
      c.lights.window.intensity = 0.9 + 0.9 * c.beats.env(st.t, 0.18);
    },
    exit: (c) => {
      c.restoreProp('curtains');
      c.lights.window.intensity = 0;
      c.rig('protagonist', null);
    },
  });

  // ---- 47.0 – 51.0  low, eerie: over the rim and down into the canyon, toward the far wall
  const cx = (z: number) => canyonCenterX(z);
  shots.push({
    id: 'dive',
    start: CUTS.dive,
    end: CUTS.cave,
    look: { tod: 6.12, fog: [1.15, 1.35], grade: { exposure: 0.94, saturation: 0.78, contrast: 1.14, tint: 0xc8d8ff, lift: 0x01030a }, bloom: 1.2, vignette: 0.76, villagers: false },
    handheld: 0.6,
    cam: track({
      // over the rim, out above the canyon and down toward the sealed door on the far floor (its glow is the focus)
      // straight down the canyon from just south of the high bridge, sinking toward the door at its end
      pos: [V(cx(17), -14, 17), V(cx(2), -42, 2), V(cx(-20) + 2, -71, -20), V(cx(-33) + 3, -84, -33)],
      look: [CE.clone().add(V(-4, 14, 0)), CE.clone().add(V(0, 4, 0))],
      ease: [[0, 0], [0.22, 0.12], [0.75, 0.85], [1, 1]],
      lookEase: E.inOutSine,
      fov: [52, 40],
      roll: [0, -0.05],
    }),
    enter: (c) => {
      c.ambience('canyon', 2);
      c.lights.cave.visible = true;
      c.lights.caveGlow.visible = true;
    },
    update: (c, st) => caveLightPulse(c, st.t),
  });

  // ---- 51.0 – 55.6  the sealed eastern caves: low over the river to the stone door; silver leaks
  const caveTrack: CamFn = track({
    pos: [V(cx(-51) - 7, RIVER_Y + 3.4, -51), CE.clone().add(V(-13, 2.6, 2.5)), CE.clone().add(V(-7.5, 2.1, 0.6))],
    look: [CE.clone().add(V(0, 3.2, 0)), CE.clone().add(V(0, 2.4, 0))],
    fov: [42, 37],
  });
  const caveLook = { tod: 6.12, fog: 1.35, grade: { exposure: 0.95, saturation: 0.74, contrast: 1.16, tint: 0xc6d6ff, lift: 0x01030a }, bloom: 1.35, vignette: 0.8, villagers: false };
  shots.push({
    id: 'cave',
    start: CUTS.cave,
    end: CUTS.omen,
    look: caveLook,
    handheld: 0.5,
    cam: caveTrack,
    dof: { focus: 'look', range: 6, bokeh: 1.6 },
    enter: (c) => {
      c.prop('caveDoorOutside', 0);
      c.lights.cave.visible = true;
      c.lights.caveGlow.visible = true;
    },
    update: (c, st) => caveLightPulse(c, st.t),
  });

  // ---- 55.6 – 56.0  ONE BEAT: the Mother Tree with silver veins (foreshadowing)
  shots.push({
    id: 'omen',
    start: CUTS.omen,
    end: CUTS.omenOut,
    look: { tod: 6.12, fog: 1.2, grade: 'silver', silver: 1, chroma: 0.006, bloom: 1.9, vignette: 0.88, veins: 1, villagers: false },
    handheld: 1.4,
    cam: track({ pos: [OMEN.clone(), OMEN.clone().multiplyScalar(0.96).setY(OMEN.y + 0.4)], look: [[0, 52, 0], [0, 56, 0]], fov: 60, roll: [0.05, 0.03] }),
  });

  // ---- 56.0 – 57.1  back to the sealed door, closer; the world sucks to black before the hit
  shots.push({
    id: 'door',
    start: CUTS.omenOut,
    end: CUTS.title,
    look: caveLook,
    handheld: 0.4,
    // long lens from outside the door's root tangle: tight on the door without parking the lens in the rocks
    cam: track({ pos: [CE.clone().add(V(-21, 4.2, 7.6)), CE.clone().add(V(-18.8, 3.9, 6.7))], look: [CE.clone().add(V(0, 2.6, -0.6))], fov: [20, 17] }),
    dof: { focus: 'look', range: 3, bokeh: 1.8 },
    update: (c, st) => caveLightPulse(c, st.t),
    exit: (c) => {
      c.lights.cave.intensity = 0;
      c.lights.caveGlow.visible = false;
      c.restoreProp('caveDoorOutside');
    },
  });

  // ---- 57.12 – 65.0  TITLE: white flash → sunrise; the Mother Tree over the canyon, god rays through the crown
  shots.push({
    id: 'title',
    start: CUTS.title,
    end: CUTS.orbit,
    look: { tod: 7.4, fog: 0.55, grade: { exposure: 1.12, saturation: 1.12, contrast: 1.06, tint: 0xfff0dc, lift: 0x03020a }, bloom: 1.55, vignette: 0.52, godRays: [0.75, 0.62], villagers: true, birds: true },
    handheld: 0.3,
    cam: (st, out, c) => {
      const az = sunAzimuth(c);
      const k = E.outCubic(st.u);
      // low and far, down-sun: below the village canopy (66–92 m) so her crown (66–160 m) towers over it,
      // the sun (el ≈ 17° at 7.4 h) sitting behind the mid-crown for the god rays
      const D = lerp(260, 234, k);
      out.pos.set(Math.cos(az + Math.PI + 0.07) * D, 0, Math.sin(az + Math.PI + 0.07) * D);
      out.pos.y = groundY(out.pos.x, out.pos.z) + lerp(26, 33, k);
      out.look.set(0, lerp(96, 103, k), 0);
      out.fov = lerp(38, 36, k);
      out.roll = 0;
    },
    enter: (c) => c.ambience('forest_dawn', 1.5),
    update: (c, st) => c.engine.post.setBloom(lerp(2.3, 1.45, smooth(57.12, 59.5, st.t))),
  });

  // ---- 65.0 – 84.0  sweeping orbit in morning light → glide to the Home Tree → push in to the window
  const thetaH = Math.atan2(TO_HOME.z, TO_HOME.x);
  const orbTheta0 = thetaH - 2.4;
  const orbitPts: THREE.Vector3[] = [];
  const N = 9;
  for (let i = 0; i <= N; i++) {
    const s = i / N;
    const th = lerp(orbTheta0, thetaH, s);
    const r = lerp(128, 24, smooth(0.3, 1, s));
    const y = lerp(96, 42, smooth(0, 0.75, s));
    orbitPts.push(V(Math.cos(th) * r, y, Math.sin(th) * r));
  }
  const FINAL = W.clone().addScaledVector(OUT, 2.5).setY(W.y - 0.05);
  const FINAL_LOOK = W.clone().addScaledVector(TO_HOME, 4).setY(W.y - 0.3);
  const gl = (d: number, y: number, lat = 0) => TO_HOME.clone().multiplyScalar(d).addScaledVector(LAT, lat).setY(y);
  const glidePts = [gl(27, 37.5, 0.6), gl(30.6, 30.2, 0.35), gl(32.4, 26.6, 0.08), FINAL];
  const finalPath = new Path([...orbitPts, ...glidePts]);
  const pathU = monotone([[CUTS.orbit, 0], [75.5, 0.72], [79.5, 0.93], [CUTS.handoff, 1]], undefined, 0);
  const lookY = keysLinear([[CUTS.orbit, 98], [72, 82], [75.5, 58]], E.inOutSine);
  const lookBlend = keysLinear([[CUTS.orbit, 0], [74.2, 0], [78.6, 1]], E.inOutSine);
  const lookIn = keysLinear([[CUTS.orbit, 0], [78.6, 0], [83.6, 1]], E.inOutSine);
  const tmpA = new THREE.Vector3();
  shots.push({
    id: 'orbitHome',
    start: CUTS.orbit,
    end: CUTS.handoff + 2,
    look: { tod: 7.05, fog: 0.9, grade: { exposure: 1.08, saturation: 1.1, contrast: 1.05, tint: 0xfff3e4, lift: 0x02020a }, bloom: 1.3, vignette: 0.5, godRays: [0.42, 0.5], villagers: true, birds: true },
    handheld: (st) => 0.45 * (1 - smooth(78, 83.5, st.t)),
    cam: (st, out) => {
      finalPath.at(pathU(Math.min(st.t, CUTS.handoff)), out.pos);
      const tc = Math.min(st.t, CUTS.handoff);
      tmpA.set(0, lookY(tc), 0);
      out.look.copy(tmpA).lerp(W, lookBlend(tc)).lerp(FINAL_LOOK, lookIn(tc));
      out.fov = lerp(48, 52, smooth(74, 82, tc));
      out.roll = 0;
    },
    enter: (c) => {
      c.rig('protagonist', spawn.clone().setY(floorY), OUT, 'idle');
    },
    update: (c, st) => {
      const t = st.t;
      // morning light softens toward the cool blue of the bedroom as we arrive (moss reads again)
      const k = smooth(75.5, 83.5, t);
      c.world.setTimeOfDay(lerp(7.05, 6.45, k), 0);
      c.world.setMossGlow(1 + 0.35 * k);
      c.prop('windowMoss', lerp(0.55, 1, smooth(76, 80, t)) * (1 - smooth(82.6, 84, t)) + (c.data.windowMossOrig ?? 0.3) * smooth(82.6, 84, t));
    },
    exit: (c) => c.rig('protagonist', null),
  });

  // ------------------------------------------------------------------ one-shot accents
  const rm = ctx.reduceMotion;
  const events: CineEvent<OpeningCtx>[] = [
    { at: 4.6, fn: (c) => c.sfx('wind_gust', { volume: 0.25 }) },
    { at: 17.5, fn: (c) => c.sfx('shimmer', { volume: 0.35 }) },
    { at: 19.25, fn: (c) => c.world.burst('embers', FP.clone().add(V(0, 0.8, 0)), 40) },
    { at: 20.6, fn: (c) => c.world.burst('embers', FP.clone().add(V(0, 0.8, 0)), 30) },
    { at: CUTS.drop, fn: (c) => { c.sfx('whoosh', { volume: 1 }); c.shake(rm ? 0.08 : 0.32, 0.7); c.engine.post.setChromatic(rm ? 0.001 : 0.0045); } },
    { at: CUTS.drop + 0.35, fn: (c) => c.engine.post.setChromatic(0) },
    { at: 30.55, fn: (c) => { c.sfx('leaves_rustle', { volume: 0.7 }); c.world.burst('leaves', V(Math.cos(theta0 + 0.6) * 30, 105, Math.sin(theta0 + 0.6) * 30), 60); } },
    { at: 32.3, fn: (c) => c.world.burst('pollen', G.clone().add(V(0, 1.2, 0)), 24) },
    { at: CUTS.violet + 0.05, fn: (c) => c.sfx('bloom', { volume: 0.35 }) },
    { at: CUTS.red + 0.05, fn: (c) => c.sfx('bloom', { volume: 0.35, pitch: 0.92 }) },
    { at: CUTS.blue + 0.05, fn: (c) => c.sfx('bloom', { volume: 0.35, pitch: 1.08 }) },
    ...[44.536, 45.488, 46.44].map((at) => ({ at, fn: (c: OpeningCtx) => c.sfx('heartbeat', { volume: 0.9, exact: true }) })),
    { at: CUTS.dive + 0.05, fn: (c) => c.sfx('wind_gust', { volume: 0.8 }) },
    ...[49.18, 51.479, 53.359, 55.147].map((at) => ({ at, fn: (c: OpeningCtx) => c.sfx('heartbeat', { volume: 0.75, pitch: 0.82, exact: true }) })),
    { at: 53.36, fn: (c) => c.sfx('rumble', { volume: 0.5 }) },
    { at: CUTS.omen, fn: (c) => { c.sfx('glitch', { volume: 0.6 }); c.sfx('tree_groan', { volume: 0.7 }); c.shake(rm ? 0.05 : 0.18, 0.4); } },
    { at: CUTS.title, fn: (c) => { c.sfx('title_hit', { volume: 1, exact: true }); c.world.burst('pollen', V(0, 95, 0), 80); } },
    { at: 66.4, fn: (c) => c.sfx('bird_chirp', { volume: 0.5 }) },
    { at: 69.9, fn: (c) => c.sfx('bird_chirp', { volume: 0.4, pitch: 1.1 }) },
    { at: 68.0, fn: (c) => c.world.burst('leaves', V(-30, 90, 40), 30) },
    { at: 73.1, fn: (c) => c.sfx('bird_chirp', { volume: 0.35, pitch: 0.95 }) },
    { at: CUTS.musicFade, fn: (c) => c.music()?.fadeTo(0, CUTS.handoff - CUTS.musicFade) },
    { at: 76.5, fn: (c) => c.sfx('wind_gust', { volume: 0.3 }) },
  ];

  return { shots, events, groups: CARDS, title: TITLE, end: CUTS.handoff, finalLook: FINAL_LOOK };
}

function homeFloor(W: THREE.Vector3) {
  return Math.abs(W.y - (HOME_TREE.homePlatformY + 1.6)) < 0.01 ? HOME_TREE.homePlatformY : W.y - 1.6;
}

function caveLightPulse(c: OpeningCtx, t: number) {
  const e = c.beats.env(t, 0.22);
  const swell = smooth(48, 55.5, t);
  c.lights.cave.intensity = (14 + 26 * swell) * (0.55 + 0.45 * e);
  c.lights.caveGlow.material.opacity = (0.35 + 0.5 * swell) * (0.6 + 0.4 * e);
}

function sunAzimuth(c: OpeningCtx) {
  const d = U.uSunDir.value;
  let az = Math.atan2(d.z, d.x);
  if (!Number.isFinite(az) || Math.hypot(d.x, d.z) < 0.05) az = 0;
  const lim = (52 * Math.PI) / 180;
  az = Math.max(-lim, Math.min(lim, az));
  const prev = c.data.sunAz as number | undefined;
  const v = prev === undefined || c.dt === 0 ? az : prev + (az - prev) * Math.min(1, c.dt * 6);
  c.data.sunAz = v;
  return v;
}

// ------------------------------------------------------------------ words on screen
// Lines are Owen MacDonald's (from "What the Roots Remember") or original in the same voice.
const CARDS: CardGroup[] = [
  {
    pos: 'center',
    lines: [
      { at: 0.95, until: 4.4, html: 'In a world that grew its civilisation from living things —', cls: 'premise', track: 0.14, fadeIn: 1.3, fadeOut: 1.0 },
      { at: 2.65, until: 4.4, html: '— not ores, not electricity.', cls: 'premise moss', track: 0.14, fadeIn: 1.1, fadeOut: 1.0 },
    ],
  },
  { pos: 'lower', lines: [{ at: 5.8, until: 8.85, html: 'Their lamps were moss. Their medicine, flowers.', cls: 'story', fadeIn: 1.1 }] },
  { pos: 'lower', lines: [{ at: 10.2, until: 16.6, html: 'The morning light arrived before the sun.', cls: 'story big', fadeIn: 1.5, fadeOut: 1.1 }] },
  { pos: 'lower', lines: [{ at: 24.9, until: 28.6, html: 'At the village’s centre stood the Mother Tree.', cls: 'story' }] },
  {
    pos: 'lower',
    lines: [
      { at: 32.3, until: 37.25, html: 'Its roots ran beneath every path and garden.', cls: 'story' },
      { at: 34.7, until: 37.25, html: 'The elders said it remembered every hand that had ever touched it.', cls: 'story small' },
    ],
  },
  {
    pos: 'lowerLeft',
    lines: [
      { at: 37.48, until: 43.45, html: '<span class="dot"></span><span><b>Violet</b> steadies a failing heart.</span>', cls: 'bloom violet', fadeIn: 0.6 },
      { at: 38.92, until: 43.45, html: '<span class="dot"></span><span><b>Red</b> strengthens the builders.</span>', cls: 'bloom red', fadeIn: 0.6 },
      { at: 40.36, until: 43.45, html: '<span class="dot"></span><span><b>Blue</b> closes wounds.</span>', cls: 'bloom blue', fadeIn: 0.6 },
      { at: 41.8, until: 43.45, html: 'They take months to grow.', cls: 'bloom note', fadeIn: 0.8 },
    ],
  },
  { pos: 'lower', lines: [{ at: 43.8, until: 47.6, html: 'My heart had never been particularly strong.', cls: 'story' }] },
  { pos: 'upper', lines: [{ at: 48.4, until: 52.8, html: 'Beyond the canyon, the eastern caves were sealed.', cls: 'story' }] },
  { pos: 'upper', lines: [{ at: 53.36, until: 55.55, html: 'For a reason.', cls: 'story big', fadeIn: 0.7, fadeOut: 0.5 }] },
  {
    pos: 'lower',
    lines: [
      { at: 66.0, until: 70.75, html: '“Just because something grows quickly doesn’t mean it can sustain itself.”', cls: 'quote' },
      { at: 66.7, until: 70.75, html: 'The Elder', cls: 'attrib' },
    ],
  },
  { pos: 'lower', lines: [{ at: 71.35, until: 75.7, html: '“Be careful what you ask of it.”', cls: 'quote', fadeIn: 1.2 }] },
];

const TITLE: TitleDef = {
  at: CUTS.title,
  until: 64.7,
  text: 'WHAT THE ROOTS REMEMBER',
  byHtml: 'from the story by <em>Owen MacDonald</em>',
  byAt: 58.35,
};

/** Global per-frame fades / flashes (song-time functions → exact when seeking). Returns [amount, colour]. */
export function globalFade(t: number, reduceMotion: boolean): [number, number] {
  const flash = reduceMotion ? 0.45 : 1;
  if (t < 4.5) return [1, 0x000000];
  if (t < 6.9) return [1 - E.inOutSine((t - 4.5) / 2.4), 0x000000];
  if (t >= CUTS.drop && t < CUTS.drop + 0.6) return [0.22 * flash * Math.exp(-(t - CUTS.drop) / 0.12), 0xffffff];
  if (t >= CUTS.omen && t < CUTS.omen + 0.5) return [0.6 * flash * Math.exp(-(t - CUTS.omen) / 0.13), 0xd8f4ff];
  if (t >= 56.45 && t < CUTS.title) return [0.95 * E.inQuad((t - 56.45) / (CUTS.title - 56.45)), 0x000000];
  if (t >= CUTS.title && t < CUTS.title + 1.6) return [Math.min(1, flash) * Math.exp(-(t - CUTS.title) / 0.26), 0xfffaf0];
  return [0, 0x000000];
}
