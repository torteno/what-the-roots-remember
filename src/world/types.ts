// WORLD API CONTRACT. Implemented by src/world/World.ts (createWorld). Consumed by story mode,
// cinematics and the class-mode projector view. Do not change signatures without updating docs/CONTRACTS.md.
import type * as THREE from 'three';
import type { AnchorName } from './layout';
import type { CollisionWorld } from './collision';
import type { WaterApi } from './env/water';

export type CharacterKind = 'protagonist' | 'elder' | 'child' | 'villager' | 'healer' | 'builder' | 'gatherer';
export type CharacterPose = 'idle' | 'walk' | 'run' | 'sit' | 'climb' | 'reach' | 'kneel' | 'fall' | 'hang' | 'cheer' | 'argue' | 'carry';

export interface CharacterRig {
  /** root object; position = feet. Facing = local +Z. */
  object: THREE.Group;
  kind: CharacterKind;
  setPose(pose: CharacterPose): void;
  /** advance procedural animation; speed in m/s drives walk/run cadence */
  update(dt: number, speed?: number): void;
  /** turn head (and body if needed) toward a world point; null = look forward */
  lookAt(target: THREE.Vector3 | null): void;
  /** emissive glow on hands/wrists (silver flower effect), 0..1 */
  setGlow(v: number, color?: THREE.ColorRepresentation): void;
  /** snap cloak / hood / hair / scarf to rest on the current pose (call on camera cuts, teleports, time jumps) */
  resetSecondary?(): void;
  dispose(): void;
}

export interface CharacterOptions {
  kind: CharacterKind;
  seed?: number; // varies clothing colours / proportions
  scale?: number; // children ~0.62
  name?: string;
}

export interface MotherTreeHandle {
  group: THREE.Group;
  /** 0..1 silver tungsten veins crawling through the bark */
  setVeins(v: number): void;
  /** 1 = full canopy, 0 = bare branches */
  setLeaves(v: number): void;
  /** 0..1 explosion of flowers + vines climbing the trunk (chapter IV bloom) */
  setBloom(v: number): void;
  /** 0..1 cracks / damage visible on the trunk (class mode integrity loss) */
  setDamage(v: number): void;
  /** brief shake of the whole tree + falling leaves (intensity 0..1) */
  shudder(intensity: number): void;
  /**
   * Play the climax: the trunk splits down its centre and the tree falls along MOTHER_TREE.fallDir.
   * Resolves when the dust settles. Callbacks fire at key beats for audio / camera shake.
   */
  playCollapse(opts?: { duration?: number; onSplit?: () => void; onTip?: () => void; onImpact?: () => void }): Promise<void>;
  /** current collapse progress 0..1 (0 = standing, 1 = on the ground) */
  readonly collapseProgress: number;
  /** jump straight to the fallen end state (epilogue) */
  setCollapsed(): void;
  /** restore the standing tree */
  reset(): void;
  /** world-space transform of the highest platform as the tree tips (for the escape sequence) */
  getTopPlatformMatrix(out: THREE.Matrix4): THREE.Matrix4;
}

/**
 * Animated story props. Contract names (owner in brackets):
 *  [hero] 'curtains' 0 closed→1 open · 'windowMoss' glow 0..1 · 'deskFlower' 1 fresh violet→0 wilted ·
 *  'deskSilverFlower' 0 hidden→1 full silver bloom · 'fallenBeam' 0 lying→1 lifted into place ·
 *  'apparatus' 0 none→1 tungsten strands woven round the roots, glowing · 'blueSeed' 0 hidden→0.5 planted→1 soil glowing ·
 *  'violetBasket' 1 full→0 empty · 'farmBeds' natural bloom growth 0..1
 *  [env]  'caveDoorOutside' 0 sealed→1 pried open
 */
export interface PropHandle {
  object: THREE.Object3D;
  set(v: number): void;
  readonly value: number;
}

export interface WorldEffects {
  /** 0..1 global tungsten corruption: moss dims, leaves fall, silver veins spread, colours desaturate */
  setCorruption(c: number): void;
  /** 0..1 silver flower clusters glowing on the canyon walls ("the canyon had grown its own stars") */
  setCanyonStars(s: number): void;
  /** 0..1 blue moss bioluminescence brightness multiplier (1 = normal) */
  setMossGlow(g: number): void;
  /** 0..1 dust cloud after the collapse */
  setDust(d: number): void;
  /** spawn a burst of particles at a point (petals, sparks, dust, leaves, silver) */
  burst(kind: 'petals' | 'silver' | 'dust' | 'leaves' | 'embers' | 'pollen', at: THREE.Vector3, count?: number, color?: THREE.ColorRepresentation): void;
  /** camera shake helper (the world owns it so everyone shares one) */
  shake(intensity: number, duration?: number): void;
}

export interface World extends WorldEffects {
  scene: THREE.Scene;
  /** the default camera for this world (story/cinematics may drive it or use their own) */
  camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight;
  /** walkable surfaces + blockers for the whole outdoor world (hero content registers into it) */
  collision: CollisionWorld;
  /** the ravine river: splash / wake / flow queries (cheap, CPU-side) */
  water: WaterApi;
  /** build all geometry; progress 0..1 */
  build(onProgress?: (p: number, label: string) => void): Promise<void>;
  /** call every frame (handled automatically if attached via attach()) */
  update(dt: number, t: number): void;
  /** register with the engine (setView + per-frame update). Returns detach fn. */
  attach(): () => void;

  // --- time & atmosphere
  /** hours 0..24 (5.5 pre-dawn blue hour, 6.8 sunrise, 12 noon, 18.5 sunset, 21 night). Smoothly animates if seconds > 0 */
  setTimeOfDay(hours: number, seconds?: number): void;
  readonly timeOfDay: number;
  /** fog density multiplier (1 = default) */
  setFog(mult: number, seconds?: number): void;

  // --- queries
  /** terrain height only */
  heightAt(x: number, z: number): number;
  /**
   * Highest walkable surface (terrain, platforms, bridges, stairs, ramps, fallen trunk...) whose top
   * is at or below y + stepUp at (x,z). Returns null if there is none (i.e. you'd fall).
   */
  groundAt(x: number, y: number, z: number, stepUp?: number): number | null;
  /** push a point out of solid obstacles (trunks, huts, rocks, railings) on the XZ plane. Mutates pos. */
  collide(pos: THREE.Vector3, radius: number, y?: number): void;
  anchors: Record<AnchorName | string, THREE.Vector3>;

  // --- content handles
  motherTree: MotherTreeHandle;
  createCharacter(opts: CharacterOptions): CharacterRig;
  /** ambient villagers wandering the village (count scales with quality); can be hidden for cutscenes */
  setAmbientVillagers(visible: boolean): void;
  /** silver flower that can be held / placed (chapter III onward) */
  createFlower(kind: 'violet' | 'red' | 'blue' | 'silver'): THREE.Object3D;

  /** animated story props by name (see PropHandle docs) */
  props: Record<string, PropHandle>;

  /** separate interior scene for the eastern caves (chapter II) */
  cave: CaveWorld;
}

export interface CaveWorld {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  build(): Promise<void>;
  update(dt: number, t: number): void;
  attach(): () => void;
  groundAt(x: number, y: number, z: number, stepUp?: number): number | null;
  collide(pos: THREE.Vector3, radius: number, y?: number): void;
  /** named points inside the cave: entrance, sealDoor, carvings, sulfurPool, veinChamber, exit */
  anchors: Record<string, THREE.Vector3>;
  /** glowing tungsten vein meshes the player can mine (index -> world position) */
  veins: { position: THREE.Vector3; mined: boolean; mesh: THREE.Object3D }[];
  mineVein(index: number): void;
  /** 0..1 how much the sealed door has been opened */
  setDoorOpen(v: number): void;
}
