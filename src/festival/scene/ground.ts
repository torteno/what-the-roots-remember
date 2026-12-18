// The RENDERED ground under the festival. The terrain mesh is a grid (src/world/env/terrain.ts) that cuts the
// corners of the analytic height function, so anything laid on heightAt() shows bits of terrain through it.
// This reproduces the mesh's own triangles (same grid, same alternating diagonals), so floors fit exactly.
import * as THREE from 'three';

const TILE = 40, ORIGIN = -1240;

export class MeshGround {
  constructor(
    private H: (x: number, z: number) => number,
    /** finest grid spacing: 2.5 on low quality, 1.25 otherwise */
    private base: number,
  ) {}

  spacing(x: number, z: number) {
    const cx = ORIGIN + (Math.floor((x - ORIGIN) / TILE) + 0.5) * TILE, cz = ORIGIN + (Math.floor((z - ORIGIN) / TILE) + 0.5) * TILE;
    return Math.hypot(cx, cz) < 105 ? this.base : this.base * 2;
  }

  at = (x: number, z: number) => {
    const sp = this.spacing(x, z);
    const gx = (x - ORIGIN) / sp, gz = (z - ORIGIN) / sp;
    const a = Math.floor(gx), b = Math.floor(gz), fx = gx - a, fz = gz - b;
    const h = (i: number, j: number) => this.H(ORIGIN + (a + i) * sp, ORIGIN + (b + j) * sp);
    if ((a + b) & 1) {
      if (fx + fz <= 1) return h(0, 0) * (1 - fx - fz) + h(1, 0) * fx + h(0, 1) * fz;
      return h(1, 1) * (fx + fz - 1) + h(0, 1) * (1 - fx) + h(1, 0) * (1 - fz);
    }
    if (fz >= fx) return h(0, 0) * (1 - fz) + h(0, 1) * (fz - fx) + h(1, 1) * fx;
    return h(0, 0) * (1 - fx) + h(1, 0) * (fx - fz) + h(1, 1) * fz;
  };

  /** a disc of ground (rounded up to whole cells), coplanar with the terrain mesh */
  disc(cx: number, cz: number, R: number, vertex: (x: number, z: number, d: number) => void) {
    const sp = this.spacing(cx, cz), sub = sp > 3 ? 4 : 2, s = sp / sub;
    const ids = new Map<string, number>();
    const pos: number[] = [], idx: number[] = [];
    const put = (i: number, j: number) => {
      const k = i + ',' + j;
      let id = ids.get(k);
      if (id === undefined) {
        const x = ORIGIN + i * s, z = ORIGIN + j * s;
        id = pos.length / 3;
        ids.set(k, id);
        pos.push(x, this.at(x, z), z);
        vertex(x, z, Math.hypot(x - cx, z - cz));
      }
      return id;
    };
    const i0 = Math.floor((cx - R - ORIGIN) / s), i1 = Math.ceil((cx + R - ORIGIN) / s), j0 = Math.floor((cz - R - ORIGIN) / s), j1 = Math.ceil((cz + R - ORIGIN) / s);
    for (let j = j0; j < j1; j++)
      for (let i = i0; i < i1; i++) {
        if (Math.hypot(ORIGIN + (i + 0.5) * s - cx, ORIGIN + (j + 0.5) * s - cz) > R + s) continue;
        const v = put(i, j), e = put(i + 1, j), n = put(i, j + 1), ne = put(i + 1, j + 1);
        if ((Math.floor(i / sub) + Math.floor(j / sub)) & 1) idx.push(v, n, e, e, n, ne);
        else idx.push(v, n, ne, v, ne, e);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
}
