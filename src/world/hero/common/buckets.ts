// Buckets: one MeshBuilder per material key, flushed into one Mesh per material.
import * as THREE from 'three';
import { MeshBuilder } from './builder';
import { meshOf, type HeroMaterials } from './materials';

export type MatKey = 'bark' | 'wood' | 'branch' | 'roof' | 'wall' | 'stone' | 'cloth' | 'plain' | 'glowMoss' | 'glowAmber' | 'glowSilver' | 'glowViolet';

export const BARK_SPEC = { aFiber: 3, aBark: 4 };

/** Something that hands out the right builder for a material at a given point (e.g. by tree half). */
export type Sink = (k: MatKey, at?: THREE.Vector3) => MeshBuilder;

export class Buckets {
  readonly map = new Map<MatKey, MeshBuilder>();
  get(k: MatKey): MeshBuilder {
    let b = this.map.get(k);
    if (!b) this.map.set(k, (b = new MeshBuilder(k === 'bark' ? BARK_SPEC : {})));
    return b;
  }
  get sink(): Sink {
    return (k) => this.get(k);
  }
  /** Build meshes into `group`. `barkMat` overrides the shared bark material (e.g. Mother Tree's own). */
  flush(group: THREE.Object3D, mats: HeroMaterials, opts: { barkMat?: THREE.Material; noShadow?: MatKey[]; name?: string } = {}) {
    const out: Partial<Record<MatKey, THREE.Mesh>> = {};
    for (const [k, b] of this.map) {
      if (b.isEmpty()) continue;
      const mat = k === 'bark' ? (opts.barkMat ?? mats.bark) : (mats[k] as THREE.Material);
      const glow = k.startsWith('glow');
      const cast = !glow && !(opts.noShadow ?? []).includes(k);
      const m = meshOf(b.build(), mat, cast, !glow, `${opts.name ?? 'hero'}-${k}`);
      group.add(m);
      out[k] = m;
    }
    this.map.clear();
    return out;
  }
}

const _c = new THREE.Vector3();
/**
 * Bark-shaded tube (roots, branches, hut roots): fills aFiber (seamless virtual cylinder) and aBark.
 * vd(s) gives the vein distance at arc length s.
 */
export function barkTube(
  b: MeshBuilder,
  path: THREE.Vector3[],
  radius: number[] | ((t: number, i: number) => number),
  opts: { radial?: number; vd?: (s: number) => number; moss?: number; ao?: (s: number, t: number) => number; seed?: number; capEnd?: boolean; capStart?: boolean } = {},
) {
  const seed = opts.seed ?? Math.random() * 100;
  const ox = seed * 13.1, oz = seed * 7.3, oy = seed * 31.7;
  const n = path.length;
  return b.tube(path, radius, {
    radial: opts.radial ?? 8,
    seam: false,
    capEnd: opts.capEnd,
    capStart: opts.capStart,
    onVertex: (i, a, s, _center, r) => {
      const rr = Math.max(r, 0.05);
      b.setExtra('aFiber', Math.cos(a) * rr + ox, s + oy, Math.sin(a) * rr + oz);
      b.setExtra('aBark', opts.vd ? opts.vd(s) : 0, opts.moss ?? 0, 0, opts.ao ? opts.ao(s, i / (n - 1)) : 1);
    },
  });
}
export { _c as _tmpVec };
