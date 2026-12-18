// A "Space" is a walkable scene the player can be in: the open world, or the eastern caves.
// It wraps the World / CaveWorld query API so the player controller, NPCs and camera don't care which.
import * as THREE from 'three';
import type { CollisionWorld, SurfaceMaterial } from '../world/collision';
import type { CaveWorld, World } from '../world/types';

export interface Space {
  kind: 'world' | 'cave';
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  groundAt(x: number, y: number, z: number, stepUp?: number): number | null;
  /** footstep material at a point (null if unknown) */
  material(x: number, y: number, z: number): SurfaceMaterial | null;
  collide(pos: THREE.Vector3, radius: number, y?: number): void;
  /** analytic terrain height for camera clamping (null if not applicable) */
  terrainAt(x: number, z: number): number | null;
}

export function worldCollision(world: World): CollisionWorld | null {
  return world.collision ?? null;
}

export function worldSpace(world: World): Space {
  const col = worldCollision(world);
  return {
    kind: 'world',
    scene: world.scene,
    camera: world.camera,
    groundAt: (x, y, z, s) => world.groundAt(x, y, z, s),
    material(x, y, z) {
      if (col) return col.groundInfo(x, y, z, 0.3)?.material ?? null;
      return y < -8 ? 'stone' : 'dirt';
    },
    collide: (p, r, y) => world.collide(p, r, y),
    terrainAt: (x, z) => world.heightAt(x, z),
  };
}

export function caveSpace(cave: CaveWorld): Space {
  return {
    kind: 'cave',
    scene: cave.scene,
    camera: cave.camera,
    groundAt: (x, y, z, s) => cave.groundAt(x, y, z, s),
    material: () => 'stone',
    collide: (p, r, y) => cave.collide(p, r, y),
    terrainAt: () => null,
  };
}
