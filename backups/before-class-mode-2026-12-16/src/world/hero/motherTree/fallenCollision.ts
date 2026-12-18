// Collision proxies for the FALLEN Mother Tree: cheap analytic shapes, never per-triangle (the lying
// tree is ~190k triangles). All shapes carry FALLEN_TAG and start disabled; the Mother Tree handle
// enables them on setCollapsed() and when playCollapse() settles, and disables them on reset().
//
//   lying trunk   chain of segment capsules along the trunk axis (+ the stair helix that hugs it) and a
//                 walkable curved top
//   decks         the three ring decks now stand upright across the trunk like walls: one slab each
//   crown limbs   short capsules wherever a heavy limb lies within reach of the ground
//   root plate    lobed ring following the buttress flare of the stump, plus the walkable stump top
//
// Everything over the canyon (terrain far below) or high in the air is skipped: nothing at ground level
// (the player, NPCs, the follow camera ~6 m up the boom) can touch it.
import * as THREE from 'three';
import type { CollisionWorld } from '../../collision';
import { FALLEN_TAG, HINGE, HINGE_AXIS, MT_STAIR_W, SPLIT_Y, mtR, mtStairR } from '../heroLayout';
import { trunkSurfaceRadius } from '../trees/trunk';
import type { MTBuild } from './build';

export { FALLEN_TAG };

/** final resting pose of the upper tree (computed in motherTree/index.ts) */
export interface FallenPose {
  /** world-space centre of the butt (snap end) of the lying trunk */
  Bw: THREE.Vector3;
  /** world-space top of the lying trunk */
  topFinal: THREE.Vector3;
  /** world position of the pivot group in the final pose */
  pivotFinal: THREE.Vector3;
  /** pivot rotation in the final pose */
  qF: THREE.Quaternion;
}

/** how high above the local ground something can still be bumped into (player + follow camera) */
const REACH = 6.5;
/** terrain lower than this is the canyon: no proxies there */
const LAND_Y = -4;

export function registerFallenCollision(col: CollisionWorld, B: MTBuild, heightAt: (x: number, z: number) => number, pose: FallenPose) {
  const { Bw, topFinal, pivotFinal, qF } = pose;
  /** tree-local point (upper part) → world, in the fallen pose */
  const toWorld = (p: THREE.Vector3) => p.clone().sub(HINGE).applyQuaternion(qF).add(pivotFinal);
  let count = 0;

  /** a capsule from a to b (world) of radius r; kept only if it is over land and within reach of the ground */
  const capsule = (a: THREE.Vector3, b: THREE.Vector3, r: number, y1Cap = Infinity) => {
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    const g = Math.min(heightAt(a.x, a.z), heightAt(mx, mz), heightAt(b.x, b.z));
    if (heightAt(mx, mz) < LAND_Y) return;
    const lo = Math.min(a.y, b.y) - r, hi = Math.max(a.y, b.y) + r;
    if (lo > g + REACH || hi < g - 0.3) return; // floating overhead, or buried
    col.addBlocker({ kind: 'segment', ax: a.x, az: a.z, bx: b.x, bz: b.z, r, y0: lo - 2, y1: Math.min(hi, y1Cap), tag: FALLEN_TAG, enabled: false });
    count++;
  };

  // ---------------------------------------------------------------- lying trunk
  const ax = new THREE.Vector3().subVectors(topFinal, Bw);
  const len = ax.length();
  const L = 150 - SPLIT_Y;
  const yDeck0 = B.deckInfo[0].y, yDeck2 = B.deckInfo[B.deckInfo.length - 1].y;
  /** blocker radius at tree-local height y: bark, widened to the outer edge of the stair helix between decks */
  const trunkR = (y: number) => {
    let r = mtR(y) * 0.97;
    if (y > yDeck0 - 1 && y < yDeck2 + 1) r = Math.max(r, mtStairR(y) + MT_STAIR_W / 2);
    if (y < SPLIT_Y + 6) r += 1 - (y - SPLIT_Y) / 6; // the torn butt flares
    return r;
  };
  const n = 36;
  for (let i = 0; i < n; i++) {
    const f0 = i / n, f1 = (i + 1) / n, fm = (f0 + f1) / 2;
    const r = trunkR(SPLIT_Y + fm * L);
    const a = Bw.clone().addScaledVector(ax, f0), b = Bw.clone().addScaledVector(ax, f1);
    // the axis runs (nearly) level, so the capsule's vertical extent is the bark itself: cap the top
    // at half the radius above the axis so the walkable crest below stays reachable
    const yAxis = Bw.y + ax.y * fm;
    a.y = b.y = yAxis;
    capsule(a, b, r, yAxis + mtR(SPLIT_Y + fm * L) * 0.5);
  }
  // walkable crest (people standing on the lying trunk, e.g. after climbing from the stump)
  {
    const dirXZ = new THREE.Vector2(ax.x, ax.z);
    const lxz = dirXZ.length();
    dirXZ.divideScalar(lxz);
    const pad = 14;
    col.addWalkable({
      kind: 'custom', material: 'bark', tag: FALLEN_TAG, enabled: false,
      minX: Math.min(Bw.x, topFinal.x) - pad, maxX: Math.max(Bw.x, topFinal.x) + pad,
      minZ: Math.min(Bw.z, topFinal.z) - pad, maxZ: Math.max(Bw.z, topFinal.z) + pad,
      heightAt: (x, z) => {
        const dx = x - Bw.x, dz = z - Bw.z;
        const s = dx * dirXZ.x + dz * dirXZ.y;
        if (s < 0 || s > lxz) return null;
        const d = Math.abs(-dx * dirXZ.y + dz * dirXZ.x);
        const f = s / lxz;
        const r = mtR(SPLIT_Y + f * L) + (f < 0.08 ? 1 - f / 0.08 : 0);
        if (d > r * 0.85) return null;
        return Bw.y + ax.y * f + Math.sqrt(r * r - d * d);
      },
    });
  }

  // ---------------------------------------------------------------- upright decks
  // Each ring deck now stands on edge across the trunk, its top face (and the pods, stalls and rails
  // standing on it) pointing along the fall. One oriented slab per deck, as wide as the disc's chord
  // at the height people move at.
  const up = new THREE.Vector3(0, 1, 0);
  const nW = up.clone().applyQuaternion(qF); // deck normal in the fallen pose (≈ fall direction)
  const nH = new THREE.Vector2(nW.x, nW.z).normalize();
  const rot = Math.atan2(HINGE_AXIS.z, HINGE_AXIS.x); // slab length runs across the fall
  for (const d of B.deckInfo) {
    const c = toWorld(new THREE.Vector3(0, d.y, 0));
    const g = heightAt(c.x, c.z);
    if (g < LAND_Y) continue;
    // the disc's in-plane "vertical" is the old fall direction, tilted by the trunk's slope; ~1
    const hc = THREE.MathUtils.clamp(c.y, g, g + REACH);
    const dy = hc - c.y;
    if (Math.abs(dy) >= d.r1) continue;
    const half = Math.sqrt(d.r1 * d.r1 - dy * dy);
    const thick = 5; // deck planks + rails + the pods / stalls standing on its top face
    col.addBlocker({
      kind: 'box', cx: c.x + nH.x * (thick / 2 - 0.6), cz: c.z + nH.y * (thick / 2 - 0.6), hw: half, hd: thick / 2, rot,
      y0: -10, y1: c.y + d.r1, tag: FALLEN_TAG, enabled: false,
    });
    count++;
  }

  // ---------------------------------------------------------------- crown limbs lying on the ground
  for (const limb of B.limbs) {
    const P = limb.pts.map(toWorld);
    const step = 3; // ~4-5 m pieces
    for (let k = 0; k + 1 < P.length; k += step) {
      const k1 = Math.min(P.length - 1, k + step);
      const t = k / (P.length - 1);
      capsule(P[k], P[k1], limb.r0 * (1 - t * 0.85) + 0.3);
    }
  }

  // ---------------------------------------------------------------- torn root plate (stump flare)
  // A lobed ring that follows the buttress flare at knee height, so nobody walks into the lobes between
  // the root collision arcs. Kept just inside the bark so the Elder can still kneel against it.
  {
    const N = 40;
    const rAt = (a: number) => Math.max(trunkSurfaceRadius(B.trunk, a, 0.8), trunkSurfaceRadius(B.trunk, a, 2.5)) - 0.6;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
      const r0 = rAt(a0), r1 = rAt(a1);
      col.addBlocker({
        kind: 'segment', ax: Math.cos(a0) * r0, az: Math.sin(a0) * r0, bx: Math.cos(a1) * r1, bz: Math.sin(a1) * r1, r: 0.6,
        y0: -6, y1: SPLIT_Y + 1, tag: FALLEN_TAG, enabled: false,
      });
      count++;
    }
  }
  return count;
}
