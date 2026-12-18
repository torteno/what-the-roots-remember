// Small shared helpers for story mode: cancellation, disposable scopes, vector helpers.
import * as THREE from 'three';

/** Thrown into awaiting chapter code when the chapter is restarted / quit. Never shown to the player. */
export class Cancelled extends Error {
  constructor() {
    super('story:cancelled');
  }
}
export const isCancelled = (e: unknown): e is Cancelled => e instanceof Cancelled;

/** A bag of cleanup functions (NPCs, interactables, update hooks) disposed when a chapter ends. */
export class Scope {
  private fns: (() => void)[] = [];
  add<T extends (() => void) | null | undefined>(fn: T): T {
    if (fn) this.fns.push(fn);
    return fn;
  }
  dispose() {
    const fns = this.fns.reverse();
    this.fns = [];
    for (const f of fns) {
      try {
        f();
      } catch (e) {
        console.warn('[story] dispose failed', e);
      }
    }
  }
}

export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Horizontal (xz) distance. */
export function flatDist(a: THREE.Vector3, b: THREE.Vector3) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Yaw (rotation about +Y) that makes local +Z face from `from` toward `to`. */
export function yawTo(from: THREE.Vector3, to: THREE.Vector3) {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

/** Shortest signed angle difference a→b. */
export function angleDiff(a: number, b: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Damp an angle toward a target along the shortest path. */
export function dampAngle(cur: number, target: number, lambda: number, dt: number) {
  return cur + angleDiff(cur, target) * (1 - Math.exp(-lambda * dt));
}

/** Point offset from `base` toward `toward` by `dist` metres (xz only), keeping base.y. */
export function offsetToward(base: THREE.Vector3, toward: THREE.Vector3, dist: number) {
  const d = V3(toward.x - base.x, 0, toward.z - base.z);
  if (d.lengthSq() < 1e-6) d.set(0, 0, 1);
  d.normalize().multiplyScalar(dist);
  return base.clone().add(d);
}

/** World position of an object (new vector). */
export function worldPos(o: THREE.Object3D) {
  o.updateWorldMatrix(true, false);
  return o.getWorldPosition(new THREE.Vector3());
}

export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const pick = <T>(arr: readonly T[]) => arr[Math.floor(Math.random() * arr.length)];
