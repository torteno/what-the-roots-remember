// HOST CAMERA SIGHT-LINES — keeps the projector camera out of (and from behind) the forest.
//
// A coarse canopy height map (top of whatever stands at x,z: terrain, forest crowns, the Home Tree)
// is stamped once when the host view starts. Every camera shot then gets a per-azimuth plan:
// how many metres the camera must crane up from its nominal height to see the Mother Tree with no
// trunk or crown in the way, or "blocked" when that would need more than the shot allows. The
// HostVisuals orbit only travels inside clear arcs (easing back at their edges), and a per-frame
// ray check lifts the camera as a last resort.
//
// Tree data: the world's Forest keeps its placements on a private field; we read it defensively
// (duck-typed) and fall back to probing the public collision API when it is not there.
import * as THREE from 'three';
import type { World } from '../world/types';
import { heightAt, HOME_TREE, MOTHER_TREE } from '../world/layout';

const EXT = 320; // metres either side of the origin covered by the map
const CELL = 2.5;
const N = Math.ceil((EXT * 2) / CELL);
export const AZ_STEPS = 90; // 4° resolution

interface TreeLike {
  x: number;
  y: number;
  z: number;
  v: number;
  cy: number;
}

export interface SightTarget {
  /** world point the camera must see (the shot is planned against every target) */
  x: number;
  y: number;
  z: number;
}

export interface ShotGeom {
  r: number;
  h: number;
  /** extra metres the camera may crane up at an azimuth before that azimuth counts as blocked */
  maxLift: number;
  targets: SightTarget[];
  /** ignore samples this close to the Mother Tree's axis (the subject itself is not an occluder) */
  ignoreR?: number;
}

export class SightMap {
  private top = new Float32Array(N * N).fill(-1e9);
  readonly source: 'forest' | 'probe' | 'none';
  private v = new THREE.Vector3();

  constructor(private world: World) {
    const trees = readTrees(world);
    if (trees) {
      for (const t of trees.list) {
        const H = Math.max(6, (t.cy - t.y) * 2);
        const fir = trees.isFir ? trees.isFir(t.v) : H < 42;
        // the dense core of the crown; sparse outer twigs are allowed to brush the frame
        const crown = fir ? 0.24 * H + 0.6 : 0.1 * H + 2.4;
        this.stamp(t.x, t.z, crown, t.y + H);
      }
      this.source = 'forest';
    } else {
      this.source = this.probe() ? 'probe' : 'none';
    }
    // the Home Tree is a giant in its own right (not part of the forest)
    this.stamp(HOME_TREE.pos.x, HOME_TREE.pos.z, 12, HOME_TREE.height);
  }

  /** top of the occluders at x,z (terrain included) */
  at(x: number, z: number): number {
    const i = Math.floor((x + EXT) / CELL), j = Math.floor((z + EXT) / CELL);
    const g = heightAt(x, z);
    if (i < 0 || j < 0 || i >= N || j >= N) return g;
    return Math.max(g, this.top[j * N + i]);
  }

  /** straight line a→b clears every occluder by `pad` metres */
  clear(a: { x: number; y: number; z: number }, b: SightTarget, pad = 1.5, ignoreR = 19): boolean {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const steps = Math.max(2, Math.ceil(len / (CELL * 0.9)));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const x = a.x + dx * t, y = a.y + dy * t, z = a.z + dz * t;
      if (ignoreR > 0 && t > 0.3 && x * x + z * z < ignoreR * ignoreR) break; // reached the subject
      if (y < this.at(x, z) + pad) return false;
    }
    return true;
  }

  /** the camera itself is not inside a hut, rock or trunk (collision world) */
  free(x: number, y: number, z: number): boolean {
    const p = this.v.set(x, y, z);
    this.world.collide(p, 2.2, y - 1.2);
    return Math.abs(p.x - x) < 0.01 && Math.abs(p.z - z) < 0.01;
  }

  /**
   * Lift needed at each of AZ_STEPS azimuths for a shot (Infinity = not clear even 160 m up).
   * Azimuth a puts the camera at (cos a · r, h, sin a · r).
   */
  plan(s: ShotGeom): Float32Array {
    const out = new Float32Array(AZ_STEPS);
    const cap = Math.max(s.maxLift, 160);
    for (let k = 0; k < AZ_STEPS; k++) {
      const a = (k / AZ_STEPS) * Math.PI * 2;
      const x = Math.cos(a) * s.r, z = Math.sin(a) * s.r;
      const g = heightAt(x, z) + 2.5;
      let lift = Infinity;
      for (let l = 0; l <= cap; l += l < 12 ? 3 : 6) {
        const y = Math.max(s.h + l, g);
        if (y < this.at(x, z) + 2) continue;
        if (l === 0 && !this.free(x, y, z)) break; // standing in a hut/rock: never use this azimuth
        if (s.targets.every((t) => this.clear({ x, y, z }, t, 1.5, s.ignoreR ?? 19))) {
          lift = Math.max(0, y - s.h);
          break;
        }
      }
      out[k] = lift;
    }
    return out;
  }

  // ---------------------------------------------------------------------------------------------
  private stamp(x: number, z: number, r: number, top: number) {
    const i0 = Math.max(0, Math.floor((x - r + EXT) / CELL)), i1 = Math.min(N - 1, Math.floor((x + r + EXT) / CELL));
    const j0 = Math.max(0, Math.floor((z - r + EXT) / CELL)), j1 = Math.min(N - 1, Math.floor((z + r + EXT) / CELL));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const cx = (i + 0.5) * CELL - EXT, cz = (j + 0.5) * CELL - EXT;
        if ((cx - x) ** 2 + (cz - z) ** 2 > (r + CELL * 0.5) ** 2) continue;
        const k = j * N + i;
        if (this.top[k] < top) this.top[k] = top;
      }
  }

  /** fallback: find trunks through the collision world and assume a tall sequoia on each */
  private probe(): boolean {
    let hits = 0;
    const p = new THREE.Vector3();
    for (let z = -260; z <= 260; z += 3)
      for (let x = -260; x <= 260; x += 3) {
        const d2 = x * x + z * z;
        if (d2 < 22 * 22 || d2 > 260 * 260) continue;
        const g = heightAt(x, z);
        p.set(x, g + 12, z);
        this.world.collide(p, 0.01, g + 12);
        if (p.x !== x || p.z !== z) {
          this.stamp(x, z, 8, g + 85);
          hits++;
        }
      }
    return hits > 0;
  }
}

function readTrees(world: World): { list: TreeLike[]; isFir?: (v: number) => boolean } | null {
  const f = (world as unknown as { forest?: { trees?: unknown; variants?: unknown } }).forest;
  const list = f?.trees;
  if (!Array.isArray(list) || !list.length) return null;
  const t0 = list[0] as Partial<TreeLike>;
  if (typeof t0.x !== 'number' || typeof t0.cy !== 'number' || typeof t0.y !== 'number') return null;
  const variants = Array.isArray(f?.variants) ? (f!.variants as { isFir?: unknown }[]) : null;
  const isFir = variants && typeof variants[0]?.isFir === 'boolean' ? (v: number) => !!variants[v]?.isFir : undefined;
  return { list: list as TreeLike[], isFir };
}

// ------------------------------------------------------------------------------------------------ helpers
export function azIndex(az: number): number {
  const t = (((az / (Math.PI * 2)) % 1) + 1) % 1;
  return Math.floor(t * AZ_STEPS) % AZ_STEPS;
}

/** linear-interpolated lift at an azimuth (Infinity if either neighbour is blocked) */
export function liftAt(plan: Float32Array, az: number): number {
  const t = ((((az / (Math.PI * 2)) % 1) + 1) % 1) * AZ_STEPS;
  const i = Math.floor(t) % AZ_STEPS, j = (i + 1) % AZ_STEPS;
  const a = plan[i], b = plan[j];
  if (!isFinite(a) || !isFinite(b)) return Infinity;
  const f = t - Math.floor(t);
  return a + (b - a) * f;
}

/**
 * Best azimuth to start a shot from: the clear azimuth nearest to `from` inside an arc at least
 * `minArc` radians wide (so the orbit has room to drift), preferring `prefer` when given.
 */
export function pickAzimuth(plan: Float32Array, limit: number, from: number, prefer?: { az: number; spread: number }, minArc = 0.35): number | null {
  const ok = (k: number) => plan[(k + AZ_STEPS) % AZ_STEPS] <= limit;
  const step = (Math.PI * 2) / AZ_STEPS;
  const need = Math.max(1, Math.round(minArc / step / 2));
  let best: number | null = null;
  let bestCost = Infinity;
  for (let k = 0; k < AZ_STEPS; k++) {
    let roomy = true;
    for (let d = -need; d <= need && roomy; d++) roomy = ok(k + d);
    if (!roomy) continue;
    const az = (k + 0.5) * step;
    let cost = angDist(az, from);
    if (prefer) cost += Math.max(0, angDist(az, prefer.az) - prefer.spread) * 4;
    if (cost < bestCost) {
      bestCost = cost;
      best = az;
    }
  }
  if (best === null && minArc > 0.05) return pickAzimuth(plan, limit, from, prefer, minArc / 3);
  return best;
}

export function angDist(a: number, b: number): number {
  const d = (((a - b) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2);
  return Math.abs(d - Math.PI);
}

/** the trunk lying across the village after the fall — what the ruin shots look at */
export function fallenTargets(): SightTarget[] {
  const f = MOTHER_TREE.fallDir;
  return [30, 60, 95].map((d) => ({ x: f.x * d, y: heightAt(f.x * d, f.z * d) + 8, z: f.z * d }));
}
