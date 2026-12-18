// Surface roots: sinuous tapered tubes radiating from the buttress lobes, diving into the soil.
// Some arch high enough to walk beneath. Each root registers a walkable top surface and blockers.
import * as THREE from 'three';
import type { Blocker, CollisionWorld } from '../../collision';
import { noise2 } from '../../../core/math';
import { smoothPath } from '../common/builder';
import { barkTube, type Sink } from '../common/buckets';

export interface RootSpec {
  angle: number;
  length: number;
  r0: number;
  /** start radius from the trunk axis and start height */
  startR: number;
  startY: number;
  /** optional arch: [t centre 0..1, height (m), width t] */
  arch?: [number, number, number];
  wander?: number;
  seed: number;
  /** how far below ground the centreline sinks (fraction of radius) */
  sink?: number;
}

export interface RootSample {
  x: number;
  y: number;
  z: number;
  r: number;
}

/** Centreline samples of a root (world space). */
export function rootSamples(center: THREE.Vector3, spec: RootSpec, heightAt: (x: number, z: number) => number, n = 30): RootSample[] {
  const out: RootSample[] = [];
  const dir = new THREE.Vector2(Math.cos(spec.angle), Math.sin(spec.angle));
  const side = new THREE.Vector2(-dir.y, dir.x);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const d = spec.startR + spec.length * t;
    const w = (spec.wander ?? 1) * (noise2(spec.seed * 3.1, t * 2.2) * 3.2 * t + noise2(spec.seed * 7.7, t * 6) * 0.9 * t);
    const x = center.x + dir.x * d + side.x * w;
    const z = center.z + dir.y * d + side.y * w;
    const r = Math.max(0.18, spec.r0 * Math.pow(1 - t, 0.85) + 0.18);
    const g = heightAt(x, z);
    // emerge from the buttress high, then settle half-buried, then dive
    const sink = spec.sink ?? 0.35;
    let y = g + r * (0.55 - sink) - t * t * r * 1.2;
    y = THREE.MathUtils.lerp(center.y + spec.startY, y, THREE.MathUtils.smoothstep(t, 0, 0.22));
    if (spec.arch) {
      const [tc, h, tw] = spec.arch;
      const k = Math.max(0, 1 - ((t - tc) / tw) ** 2);
      y += h * k * k * (3 - 2 * k);
    }
    out.push({ x, y, z, r });
  }
  return out;
}

/** Write root geometry (bark tube) into the sink. Returns the samples for collision. */
export function buildRoot(sink: Sink, center: THREE.Vector3, spec: RootSpec, heightAt: (x: number, z: number) => number, radial = 10, vdMax = 8) {
  const S = rootSamples(center, spec, heightAt, 34);
  const path = smoothPath(S.map((s) => new THREE.Vector3(s.x, s.y, s.z)), 46);
  const radii = path.map((_, i) => {
    const t = i / (path.length - 1);
    return Math.max(0.16, spec.r0 * Math.pow(1 - t, 0.85) + 0.16);
  });
  const L = spec.length;
  const b = sink('bark', path[0]);
  barkTube(b, path, radii, {
    radial,
    seed: spec.seed,
    moss: 0.45,
    vd: (s) => vdMax * (1 - Math.min(1, s / L)),
    ao: (_s, t) => 0.75 + 0.25 * Math.min(1, t * 3),
    capEnd: true,
  });
  return S;
}

/** Register walkable top surface + blockers for a root (tagged). Returns the blockers. */
export function registerRootCollision(col: CollisionWorld, S: RootSample[], heightAt: (x: number, z: number) => number, tag: string): Blocker[] {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of S) {
    minX = Math.min(minX, s.x - s.r);
    maxX = Math.max(maxX, s.x + s.r);
    minZ = Math.min(minZ, s.z - s.r);
    maxZ = Math.max(maxZ, s.z + s.r);
  }
  col.addWalkable({
    kind: 'custom',
    minX,
    maxX,
    minZ,
    maxZ,
    material: 'bark',
    tag,
    heightAt: (x, z) => {
      let best: number | null = null;
      for (let i = 0; i < S.length - 1; i++) {
        const a = S[i], b = S[i + 1];
        const abx = b.x - a.x, abz = b.z - a.z;
        const l2 = abx * abx + abz * abz || 1e-6;
        const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / l2));
        const px = a.x + abx * t, pz = a.z + abz * t;
        const d2 = (x - px) ** 2 + (z - pz) ** 2;
        const r = a.r + (b.r - a.r) * t;
        if (d2 > r * r * 0.7) continue;
        const y = a.y + (b.y - a.y) * t + Math.sqrt(r * r - d2);
        if (best === null || y > best) best = y;
      }
      return best;
    },
  });
  // blockers where the root is too tall to step over but low enough to bump into
  const out: Blocker[] = [];
  for (let i = 0; i < S.length - 1; i += 1) {
    const a = S[i], b = S[i + 1];
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    const g = heightAt(mx, mz);
    const top = (a.y + b.y) / 2 + (a.r + b.r) / 2;
    const bot = (a.y + b.y) / 2 - (a.r + b.r) / 2;
    if (top - g < 0.55) continue;
    out.push(col.addBlocker({ kind: 'segment', ax: a.x, az: a.z, bx: b.x, bz: b.z, r: Math.min(a.r, b.r) * 0.8, y0: Math.max(g - 0.5, bot), y1: top - 0.45, tag }));
  }
  return out;
}
