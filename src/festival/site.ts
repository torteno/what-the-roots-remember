// SITE — where the Silver Festival happens. A natural clearing in the west forest at the end of the old trail,
// found at runtime from the world's own blockers (so it adapts to each quality level's tree layout), the
// festival's layout inside it, and the carriage road from the edge of the village.
//
// Layout frame: `axis` points from the grove centre toward the entrance (the village side); `side` is
// `axis` turned 90° to the left. at(u, v) = centre + axis·u + side·v, snapped to the terrain.
import * as THREE from 'three';
import type { Story } from '../story/runtime';

export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export interface Circ {
  x: number;
  z: number;
  r: number;
  y0: number;
  y1: number;
  tag?: string;
}

/** a spatial hash of every outdoor blocker, as circles (boxes and segments are sampled) */
export class BlockerIndex {
  private cells = new Map<number, Circ[]>();
  private static readonly C = 16;
  readonly all: Circ[] = [];

  constructor(s: Story, ignoreTags: string[] = ['festival']) {
    const col = s.world.collision as unknown as { block?: unknown[] };
    const list = Array.isArray(col?.block) ? col.block : [];
    for (const raw of list) {
      const b = raw as Record<string, number | string | boolean | undefined>;
      if (!b || b.enabled === false || ignoreTags.includes(String(b.tag ?? ''))) continue;
      const y0 = Number(b.y0 ?? -1e3), y1 = Number(b.y1 ?? 1e3), tag = b.tag as string | undefined;
      if (b.kind === 'circle') this.add({ x: +b.x!, z: +b.z!, r: +b.r!, y0, y1, tag });
      else if (b.kind === 'segment') {
        const ax = +b.ax!, az = +b.az!, bx = +b.bx!, bz = +b.bz!, r = +b.r!;
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / Math.max(0.6, r)));
        for (let i = 0; i <= n; i++) this.add({ x: ax + ((bx - ax) * i) / n, z: az + ((bz - az) * i) / n, r, y0, y1, tag });
      } else if (b.kind === 'box') {
        const cx = +b.cx!, cz = +b.cz!, hw = +b.hw!, hd = +b.hd!, rot = +b.rot!;
        const c = Math.cos(rot), sn = Math.sin(rot);
        const long = Math.max(hw, hd), short = Math.min(hw, hd);
        const n = Math.max(1, Math.ceil((long - short) / Math.max(0.5, short)));
        for (let i = 0; i <= n; i++) {
          const t = n ? -1 + (2 * i) / n : 0;
          const lx = hw >= hd ? t * (hw - short) : 0;
          const lz = hw >= hd ? 0 : t * (hd - short);
          this.add({ x: cx + lx * c - lz * sn, z: cz + lx * sn + lz * c, r: short * 1.15, y0, y1, tag });
        }
      }
    }
  }

  private key(cx: number, cz: number) {
    return cx * 73856093 ^ cz * 19349663;
  }

  private add(c: Circ) {
    if (!isFinite(c.x) || !isFinite(c.z) || !isFinite(c.r)) return;
    this.all.push(c);
    const C = BlockerIndex.C;
    for (let i = Math.floor((c.x - c.r) / C); i <= Math.floor((c.x + c.r) / C); i++)
      for (let j = Math.floor((c.z - c.r) / C); j <= Math.floor((c.z + c.r) / C); j++) {
        const k = this.key(i, j);
        let a = this.cells.get(k);
        if (!a) this.cells.set(k, (a = []));
        a.push(c);
      }
  }

  /** blockers whose circles come within `range` of (x, z) and stand at ground height y */
  near(x: number, z: number, range: number, y = 0): Circ[] {
    const C = BlockerIndex.C;
    const out = new Set<Circ>();
    for (let i = Math.floor((x - range) / C); i <= Math.floor((x + range) / C); i++)
      for (let j = Math.floor((z - range) / C); j <= Math.floor((z + range) / C); j++)
        for (const c of this.cells.get(this.key(i, j)) ?? []) if (c.y0 < y + 2.5 && c.y1 > y - 0.5) out.add(c);
    return [...out];
  }

  /** distance from (x, z) to the nearest blocker's edge (capped at `max`) */
  clearance(x: number, z: number, max = 40, y = 0): number {
    let best = max;
    for (const c of this.near(x, z, max, y)) best = Math.min(best, Math.hypot(c.x - x, c.z - z) - c.r);
    return best;
  }
}

export interface FestSite {
  c: THREE.Vector3;
  R: number;
  axis: THREE.Vector3;
  side: THREE.Vector3;
  /** a point in the grove's frame (u toward the entrance, v to the left), on the terrain */
  at(u: number, v: number, lift?: number): THREE.Vector3;
  /** yaw that faces from a toward b */
  yaw(a: THREE.Vector3, b: THREE.Vector3): number;
  /** the carriage road: village pickup → the grove (a smooth curve on the terrain) */
  road: THREE.CatmullRomCurve3;
  roadLength: number;
  pickup: THREE.Vector3;
  pickupYaw: number;
  /** where the carriage stops inside the grove */
  stop: THREE.Vector3;
  spots: {
    stage: THREE.Vector3;
    stageFront: THREE.Vector3;
    effigy: THREE.Vector3;
    bonfire: THREE.Vector3;
    cakes: THREE.Vector3;
    nuts: THREE.Vector3;
    drinks: THREE.Vector3;
    tea: THREE.Vector3;
    elder: THREE.Vector3;
    drums: THREE.Vector3;
    toss: THREE.Vector3;
    tug: THREE.Vector3;
    wall: THREE.Vector3;
    ledger: THREE.Vector3;
    release: THREE.Vector3;
  };
  index: BlockerIndex;
}

/** the clearing we want: open at every quality level, so classmates' worlds agree on where the grove is */
const PREFER = V3(-181, 0, 67);
const GROVE_R = 18;
/** the old trail squeezes between two huts near (-71, 26): the carriage goes round them to the north */
const ROAD_START = V3(-59, 0, 18.5);
const ROAD_VIA = [V3(-67.5, 0, 15), V3(-79, 0, 14.5), V3(-101, 0, 18), V3(-120, 0, 21), V3(-140, 0, 29), V3(-156, 0, 45)];

/** terrain height (the festival stands on open forest floor; walkables are only used for the village end) */
function ground(s: Story, x: number, z: number) {
  return s.world.heightAt(x, z);
}

/** Find the clearing. Deterministic for a given world. */
export function findSite(s: Story): FestSite {
  const idx = new BlockerIndex(s);
  const h = (x: number, z: number) => ground(s, x, z);
  let best = { x: PREFER.x, z: PREFER.z, cl: idx.clearance(PREFER.x, PREFER.z, 36, h(PREFER.x, PREFER.z)), score: 0 };
  if (best.cl < GROVE_R + 1) {
    // something grew there after all: look for the nearest open, level ground in the west forest
    best.score = -Infinity;
    for (let x = -250; x <= -135; x += 3)
      for (let z = -80; z <= 130; z += 3) {
        if (Math.hypot(x, z) <= 125) continue;
        const cl = idx.clearance(x, z, 36, h(x, z));
        if (cl < 17) continue;
        const slope = Math.abs(h(x + 12, z) - h(x - 12, z)) + Math.abs(h(x, z + 12) - h(x, z - 12));
        if (slope > 4.5) continue;
        const score = Math.min(cl, GROVE_R + 4) - 0.25 * Math.hypot(x - PREFER.x, z - PREFER.z) - slope * 1.6;
        if (score > best.score) best = { x, z, cl, score };
      }
  }
  const c = V3(best.x, h(best.x, best.z), best.z);
  const R = Math.max(15, Math.min(GROVE_R, best.cl - 2));

  // the road arrives from the last trail point: the grove opens toward it
  const lastVia = ROAD_VIA[ROAD_VIA.length - 1];
  const axis = V3(lastVia.x - c.x, 0, lastVia.z - c.z).normalize();
  const side = V3(-axis.z, 0, axis.x);
  const at = (u: number, v: number, lift = 0) => {
    const p = c.clone().addScaledVector(axis, u).addScaledVector(side, v);
    p.y = h(p.x, p.z) + lift;
    return p;
  };
  const yaw = (a: THREE.Vector3, b: THREE.Vector3) => Math.atan2(b.x - a.x, b.z - a.z);

  // keep each furniture spot clear of trunks/logs: slide it toward the centre until it is
  const clearSpot = (u: number, v: number, need: number) => {
    let p = at(u, v);
    for (let i = 0; i < 12; i++) {
      if (idx.clearance(p.x, p.z, need + 1, p.y) >= need) return p;
      u *= 0.92;
      v *= 0.92;
      p = at(u, v);
    }
    return p;
  };

  const spots = {
    stage: clearSpot(-0.74 * R, 0, 5),
    stageFront: at(-0.74 * R + 6, 0),
    effigy: at(-0.74 * R - 5.4, 0),
    bonfire: at(0.14 * R, 0),
    cakes: clearSpot(-0.28 * R, 0.76 * R, 2.2),
    nuts: clearSpot(0.12 * R, 0.84 * R, 2.2),
    drinks: clearSpot(0.5 * R, 0.68 * R, 2.2),
    tea: clearSpot(-0.64 * R, 0.82 * R, 1.6),
    elder: clearSpot(-0.5 * R, 1.16 * R, 1.2),
    drums: clearSpot(-0.42 * R, -0.66 * R, 2.4),
    toss: clearSpot(0.08 * R, -0.82 * R, 2.8),
    tug: clearSpot(0.58 * R, -0.62 * R, 2.8),
    wall: clearSpot(0.84 * R, 0.36 * R, 1.6),
    ledger: clearSpot(0.88 * R, -0.28 * R, 1.4),
    release: at(-0.74 * R + 6.4, 0),
  };

  // ---- the road: pickup at the village's west edge → the old trail → the grove entrance
  const entrance = at(R + 6, 0);
  const stop = at(0.66 * R, 0);
  const ctrl = [ROAD_START.clone(), ...ROAD_VIA.map((v) => v.clone()), entrance, stop];
  const road = relaxRoad(s, idx, ctrl);
  const pickup = road.getPointAt(0);
  const t0 = road.getTangentAt(0);
  return {
    c,
    R,
    axis,
    side,
    at,
    yaw,
    road,
    roadLength: road.getLength(),
    pickup,
    pickupYaw: Math.atan2(t0.x, t0.z),
    stop: road.getPointAt(1),
    spots,
    index: idx,
  };
}

/**
 * A carriage-wide road through the given control points: sampled every 2 m, pushed out of trunks, roots,
 * huts and logs, smoothed, and snapped to the terrain. The two end points never move.
 */
function relaxRoad(s: Story, idx: BlockerIndex, ctrl: THREE.Vector3[]) {
  const base = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal', 0.5);
  const n = Math.max(8, Math.ceil(base.getLength() / 2));
  const pts = base.getSpacedPoints(n).map((p) => V3(p.x, 0, p.z));
  const CLEAR = 2.7;
  for (let it = 0; it < 40; it++) {
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i];
      let px = 0, pz = 0;
      for (const c of idx.near(p.x, p.z, c_range(CLEAR), s.world.heightAt(p.x, p.z))) {
        const dx = p.x - c.x, dz = p.z - c.z;
        const d = Math.hypot(dx, dz) || 1e-4;
        const need = c.r + CLEAR;
        if (d < need) {
          px += (dx / d) * (need - d);
          pz += (dz / d) * (need - d);
        }
      }
      p.x += px * 0.5;
      p.z += pz * 0.5;
    }
    // smooth (keeps the road from zig-zagging round every trunk)
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1], b = pts[i + 1], p = pts[i];
      p.x += ((a.x + b.x) / 2 - p.x) * 0.35;
      p.z += ((a.z + b.z) / 2 - p.z) * 0.35;
    }
  }
  const thin: THREE.Vector3[] = [];
  for (let i = 0; i < pts.length; i += 3) thin.push(pts[i]);
  if (thin[thin.length - 1] !== pts[pts.length - 1]) thin.push(pts[pts.length - 1]);
  for (const p of thin) p.y = s.world.heightAt(p.x, p.z);
  const curve = new THREE.CatmullRomCurve3(thin, false, 'centripetal', 0.5);
  curve.arcLengthDivisions = 400;
  return curve;
}
const c_range = (clear: number) => clear + 8;
