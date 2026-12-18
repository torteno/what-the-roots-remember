// Dead-end pockets between neighbouring roots of the Mother Tree.
//
// Where two roots leave the trunk side by side they make a wedge that narrows to less than a body's
// width: walk in and there is no room to turn, for the player or for the follow camera. Each wedge is
// closed where it gets narrower than 2 * CLEAR by a low knot of roots (visible, so the stop makes sense)
// with blockers that fill the wedge behind it. Everywhere else the foot of the tree stays open.
import * as THREE from 'three';
import type { Blocker, CollisionWorld } from '../../collision';
import { mulberry32 } from '../../../core/math';
import { smoothPath } from '../common/builder';
import { barkTube, type Sink } from '../common/buckets';
import type { RootSample } from '../trees/roots';

/** half-width (m) a gap needs to stay open: room to walk in, turn round and keep a camera behind you */
const CLEAR = 1.5;
/** a wedge that reaches less than this far in front of the trunk is no trap: leave it open */
const MIN_DEPTH = 1;
/** radius of the trunk's own ground-level blocker */
const TRUNK_R = 12.2;
const TAU = Math.PI * 2;

type Seg = Extract<Blocker, { kind: 'segment' }>;

interface Root {
  segs: Seg[];
  /** direction of the centreline as seen from the trunk axis, at radius r */
  angleAt: (r: number) => number;
  /** how far out from the trunk axis it stands on the ground without a break (an arch ends it: you can walk under) */
  reach: number;
}

function nearestOn(s: Seg, x: number, z: number) {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1e-6)));
  const px = s.ax + dx * t, pz = s.az + dz * t;
  return { px, pz, d: Math.hypot(x - px, z - pz) - s.r };
}

function makeRoot(S: RootSample[], blockers: Seg[], heightAt: (x: number, z: number) => number): Root {
  // only what someone standing on the ground can bump into (arches are open underneath)
  const segs = blockers.filter((b) => {
    const g = heightAt((b.ax + b.bx) / 2, (b.az + b.bz) / 2);
    return g + 1.6 >= b.y0 && g <= b.y1;
  });
  const R = S.map((s) => Math.hypot(s.x, s.z)), A = S.map((s) => Math.atan2(s.z, s.x));
  const wrap = (a: number, ref: number) => a - Math.round((a - ref) / TAU) * TAU;
  for (let i = 1; i < A.length; i++) A[i] = wrap(A[i], A[i - 1]);
  const angleAt = (r: number) => {
    if (r <= R[0]) return A[0];
    for (let i = 1; i < R.length; i++) if (R[i] >= r) return A[i - 1] + ((A[i] - A[i - 1]) * (r - R[i - 1])) / (R[i] - R[i - 1] || 1e-6);
    return A[A.length - 1];
  };
  let reach = 0;
  for (let i = 0; i < segs.length; i++) {
    if (i && Math.hypot(segs[i].ax - segs[i - 1].bx, segs[i].az - segs[i - 1].bz) > 0.1) break;
    reach = Math.max(reach, Math.hypot(segs[i].bx, segs[i].bz));
  }
  return { segs, angleAt, reach };
}

/**
 * @param keep places that must stay reachable (shrine, seed crack, gatherers ...): a wedge that holds one
 *             is only ever closed behind it
 */
export function plugRootPockets(
  sink: Sink,
  col: CollisionWorld,
  roots: RootSample[][],
  blockers: Blocker[][],
  heightAt: (x: number, z: number) => number,
  keep: { x: number; z: number }[],
  strands: number,
  tag: string,
) {
  const list = roots.map((S, i) => makeRoot(S, blockers[i] as Seg[], heightAt));
  const norm = (a: number) => ((a % TAU) + TAU) % TAU;
  list.sort((a, b) => norm(a.angleAt(0)) - norm(b.angleAt(0)));
  const rnd = mulberry32(611);
  const n = list.length;
  const plugs: { x: number; z: number; width: number }[] = [];
  for (let i = 0; i < n; i++) {
    const A = list[i], B = list[(i + 1) % n];
    const around = [list[(i + n - 1) % n], A, B, list[(i + 2) % n]];
    const span = (r: number): [number, number] => {
      const a0 = A.angleAt(r);
      return [a0, a0 + norm(B.angleAt(r) - a0)];
    };
    let rMax = Math.min(32, A.reach, B.reach); // no wedge beyond the shorter root
    for (const k of keep) {
      const rk = Math.hypot(k.x, k.z), tol = 0.5 / rk, [a0, a1] = span(rk);
      if (norm(Math.atan2(k.z, k.x) - a0 + tol) < a1 - a0 + tol * 2) rMax = Math.min(rMax, rk - 1.4);
    }
    // walk inward until no spot across the gap has CLEAR metres of room
    for (let r = rMax; r > TRUNK_R + CLEAR + MIN_DEPTH; r -= 0.2) {
      const [a0, a1] = span(r);
      if (a1 - a0 > Math.PI) break; // the roots have crossed: no gap here
      let best = -Infinity, bx = 0, bz = 0;
      for (let k = 1; k < 14; k++) {
        const a = a0 + ((a1 - a0) * k) / 14;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        let d = r - TRUNK_R;
        for (const o of around) for (const s of o.segs) d = Math.min(d, nearestOn(s, x, z).d);
        if (d > best) (best = d), (bx = x), (bz = z);
      }
      if (best >= CLEAR) continue;
      // the knot runs from flank to flank through the narrowest open spot
      const side = (o: Root) => {
        let q = { px: bx, pz: bz, d: Infinity };
        for (const s of o.segs) {
          const c = nearestOn(s, bx, bz);
          if (c.d < q.d) q = c;
        }
        return q;
      };
      const ca = side(A), cb = side(B);
      if (!isFinite(ca.d) || !isFinite(cb.d)) break;
      // (if the gap was already shut by the roots themselves there is nothing to close)
      const width = Math.max(0, ca.d) + Math.max(0, cb.d);
      const block = (ax: number, az: number, cx: number, cz: number) => {
        const g = heightAt((ax + cx) / 2, (az + cz) / 2);
        // knee-to-chest high: too tall to hop, low enough that a camera can look over it
        col.addBlocker({ kind: 'segment', ax, az, bx: cx, bz: cz, r: 0.4, y0: g - 1, y1: g + 1.35, tag });
      };
      block(ca.px, ca.pz, cb.px, cb.pz);
      for (let q = r - 0.7; q > TRUNK_R; q -= 0.75) {
        const [b0, b1] = span(q);
        if (b1 - b0 > Math.PI) break;
        block(Math.cos(b0) * q, Math.sin(b0) * q, Math.cos(b1) * q, Math.sin(b1) * q);
      }
      if (width > 0.5) {
        plugs.push({ x: bx, z: bz, width });
        const ux = bx / r, uz = bz / r; // outward
        for (let s = 0; s < strands; s++) {
          const f = strands > 1 ? s / (strands - 1) : 0.5;
          const off = 0.15 - f * 1.1; // front strand low, the ones behind climb over it
          const h = 0.18 + f * 0.75;
          const flip = s % 2 === 1;
          const p0 = flip ? cb : ca, p1 = flip ? ca : cb;
          const ctrl: THREE.Vector3[] = [];
          for (let k = 0; k <= 5; k++) {
            const t = k / 5;
            const w = Math.sin(t * Math.PI);
            const x = p0.px + (p1.px - p0.px) * t + ux * (off + (rnd() - 0.5) * 0.5 * w);
            const z = p0.pz + (p1.pz - p0.pz) * t + uz * (off + (rnd() - 0.5) * 0.5 * w);
            ctrl.push(new THREE.Vector3(x, heightAt(x, z) + h + (rnd() - 0.35) * 0.35 * w + 0.15 * Math.sin(t * 5 + s * 2), z));
          }
          const path = smoothPath(ctrl, 11);
          const r0 = 0.27 - f * 0.08 + rnd() * 0.05;
          barkTube(sink('bark', path[0]), path, (t) => r0 * (1 - 0.35 * t), { radial: 5, seed: 300 + i * 7 + s, moss: 0.55, vd: () => 4, ao: () => 0.8 });
        }
      }
      break;
    }
  }
  return plugs;
}
