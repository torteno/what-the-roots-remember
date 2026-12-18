// CHARACTERS — stylised procedural humanoids (one skinned draw call each), procedural animation
// and the ambient village crowd.
//
// createCharacter(opts) → CharacterRig (see ../../types.ts). The returned object is a `Rig` and also offers:
//   rig.getBone('handR' | 'handL' | 'head' | 'chest' | 'hips' | ...) → THREE.Bone to parent props to
//   rig.attach(obj, 'handR', offset?)   rig.setSitHeight(h) (0.45 bench default, 0 = ground)
//   rig.setHeartGlow(v) (protagonist's violet heart flower, default 1)   rig.pose (current target pose)
//   rig.resetSecondary(): snap cloak/hood hems, scarf tails and braids to rest — call on camera cuts and teleports.
//   update(dt) is robust to stalls/spikes (secondary motion runs at a fixed 1/60 s, ≤ 4 steps/frame), auto-snaps on
//   jumps larger than a frame's worth of motion (9 m/s, 6 rad/s), and update(0) (paused) changes nothing.
// Root = feet, facing local +Z. update(dt, speed) — speed in world m/s drives walk/run cadence
// (defaults: walk 1.4, run 4.5, climb 0.5 when omitted). 'hang' keeps the hands ≈2.2 m above the root.
import * as THREE from 'three';
import type { QualitySettings } from '../../../core/quality';
import type { CollisionWorld } from '../../collision';
import type { CharacterOptions, CharacterRig } from '../../types';
import { buildAmbientCrowd } from './crowd';
import { Rig } from './rig';

export { Rig } from './rig';

export function createCharacter(opts: CharacterOptions): Rig & CharacterRig {
  return new Rig(opts);
}

export interface AmbientCrowdContext {
  scene: THREE.Scene;
  collision: CollisionWorld;
  heightAt: (x: number, z: number) => number;
  quality: QualitySettings;
  /** number of villagers (already scaled for quality by the caller, or 0 for none) */
  count: number;
  /** walkable polylines (world space) villagers stroll along; may be empty → crowd picks its own around the clearing */
  paths: THREE.Vector3[][];
}

export interface AmbientCrowd {
  group: THREE.Group;
  update(dt: number, t: number): void;
  setVisible(v: boolean): void;
  /** react to corruption 0..1 (e.g. wrist glow, fewer idle chats) */
  setCorruption?(c: number): void;
}

export function createAmbientCrowd(ctx: AmbientCrowdContext): AmbientCrowd {
  return buildAmbientCrowd(ctx);
}
