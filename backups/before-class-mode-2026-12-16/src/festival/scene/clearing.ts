// Sweep the festival floor and the procession road of ferns, grass tufts, fungi and small boulders while the
// festival is on. The undergrowth streams from fixed per-cell instance lists: the instances under the festival
// are sunk out of sight and put back afterwards.
import type { FestSite } from '../site';

interface Layer {
  cells: Map<number, Float32Array>;
  update(cam: unknown, frustum: unknown, force?: boolean): void;
  last?: { set(x: number, y: number, z: number): void };
}

export function sweepGround(world: object, site: FestSite, roadEndU = 1): () => void {
  const layers = (world as { undergrowth?: { layers?: Layer[] } }).undergrowth?.layers;
  if (!Array.isArray(layers)) return () => {};
  const { c, R, road, roadLength } = site;
  const n = Math.ceil(roadLength / 2);
  const track: { x: number; z: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const p = road.getPointAt((i / n) * roadEndU);
    track.push({ x: p.x, z: p.z });
  }
  const minX = Math.min(c.x - R, ...track.map((p) => p.x)) - 4, maxX = Math.max(c.x + R, ...track.map((p) => p.x)) + 4;
  const minZ = Math.min(c.z - R, ...track.map((p) => p.z)) - 4, maxZ = Math.max(c.z + R, ...track.map((p) => p.z)) + 4;
  const undo: [Float32Array, number, number][] = [];
  const touched = new Set<Layer>();
  for (const l of layers) {
    if (!(l?.cells instanceof Map)) continue;
    for (const arr of l.cells.values())
      for (let i = 0; i + 15 < arr.length; i += 16) {
        const x = arr[i + 12], z = arr[i + 14];
        if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
        const inGrove = Math.hypot(x - c.x, z - c.z) < R + 1.5;
        if (!inGrove && !track.some((p) => Math.abs(p.x - x) < 2.6 && Math.abs(p.z - z) < 2.6)) continue;
        undo.push([arr, i + 13, arr[i + 13]]);
        arr[i + 13] = -900;
        touched.add(l);
      }
  }
  const refresh = () => touched.forEach((l) => l.last?.set(1e9, 0, 0));
  refresh();
  return () => {
    for (const [arr, i, y] of undo) arr[i] = y;
    refresh();
  };
}
