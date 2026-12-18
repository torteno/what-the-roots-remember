// Lightweight collision for a 3D-but-mostly-walking game: walkable surfaces + blockers.
// Shared by world-environment and hero-structure builders; queried by the player controller and NPCs.
// No physics engine: the player snaps to the highest walkable surface below their feet.

export type SurfaceMaterial = 'dirt' | 'moss' | 'wood' | 'stone' | 'bark';

interface Common {
  id?: number;
  material?: SurfaceMaterial;
  enabled?: boolean;
  tag?: string;
}

export type Walkable = Common &
  (
    | { kind: 'disc'; x: number; z: number; y: number; r: number }
    /** ring platform around a trunk; optional angular range (radians, atan2(z,x)) */
    | { kind: 'annulus'; x: number; z: number; y: number; r0: number; r1: number; a0?: number; a1?: number }
    /** oriented flat rectangle: centre, half width (local x), half depth (local z), rotation around Y */
    | { kind: 'rect'; cx: number; cz: number; y: number; hw: number; hd: number; rot: number }
    /** sloped walkway / bridge / stair flight from A to B */
    | { kind: 'ramp'; ax: number; ay: number; az: number; bx: number; by: number; bz: number; halfWidth: number }
    /** arbitrary surface (fallen trunk, cave floor, tilting platform). Return null where not walkable. */
    | { kind: 'custom'; minX: number; maxX: number; minZ: number; maxZ: number; heightAt: (x: number, z: number) => number | null }
  );

export type Blocker = Common &
  (
    | { kind: 'circle'; x: number; z: number; r: number; y0: number; y1: number }
    | { kind: 'box'; cx: number; cz: number; hw: number; hd: number; rot: number; y0: number; y1: number }
    /** capsule-ish wall/railing segment */
    | { kind: 'segment'; ax: number; az: number; bx: number; bz: number; r: number; y0: number; y1: number }
  );

export interface GroundHit {
  y: number;
  material: SurfaceMaterial;
  tag?: string;
}

const CELL = 24;
const key = (cx: number, cz: number) => cx * 73856093 ^ cz * 19349663;

function bounds(s: Walkable | Blocker): [number, number, number, number] {
  switch (s.kind) {
    case 'disc':
      return [s.x - s.r, s.x + s.r, s.z - s.r, s.z + s.r];
    case 'annulus':
      return [s.x - s.r1, s.x + s.r1, s.z - s.r1, s.z + s.r1];
    case 'rect':
    case 'box': {
      const cx = s.cx, cz = s.cz;
      const r = Math.hypot(s.hw, s.hd);
      return [cx - r, cx + r, cz - r, cz + r];
    }
    case 'ramp':
      return [Math.min(s.ax, s.bx) - s.halfWidth, Math.max(s.ax, s.bx) + s.halfWidth, Math.min(s.az, s.bz) - s.halfWidth, Math.max(s.az, s.bz) + s.halfWidth];
    case 'custom':
      return [s.minX, s.maxX, s.minZ, s.maxZ];
    case 'circle':
      return [s.x - s.r, s.x + s.r, s.z - s.r, s.z + s.r];
    case 'segment':
      return [Math.min(s.ax, s.bx) - s.r, Math.max(s.ax, s.bx) + s.r, Math.min(s.az, s.bz) - s.r, Math.max(s.az, s.bz) + s.r];
  }
}

function angleIn(a: number, a0: number, a1: number) {
  const TAU = Math.PI * 2;
  const n = (v: number) => ((v % TAU) + TAU) % TAU;
  const s = n(a0), e = n(a1), x = n(a);
  return s <= e ? x >= s && x <= e : x >= s || x <= e;
}

function surfaceY(s: Walkable, x: number, z: number): number | null {
  switch (s.kind) {
    case 'disc':
      return (x - s.x) ** 2 + (z - s.z) ** 2 <= s.r * s.r ? s.y : null;
    case 'annulus': {
      const d = Math.hypot(x - s.x, z - s.z);
      if (d < s.r0 || d > s.r1) return null;
      if (s.a0 !== undefined && s.a1 !== undefined && !angleIn(Math.atan2(z - s.z, x - s.x), s.a0, s.a1)) return null;
      return s.y;
    }
    case 'rect': {
      const dx = x - s.cx, dz = z - s.cz;
      const c = Math.cos(-s.rot), sn = Math.sin(-s.rot);
      const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
      return Math.abs(lx) <= s.hw && Math.abs(lz) <= s.hd ? s.y : null;
    }
    case 'ramp': {
      const abx = s.bx - s.ax, abz = s.bz - s.az;
      const len2 = abx * abx + abz * abz || 1e-6;
      const t = ((x - s.ax) * abx + (z - s.az) * abz) / len2;
      if (t < -0.02 || t > 1.02) return null;
      const tc = Math.min(1, Math.max(0, t));
      const px = s.ax + abx * tc, pz = s.az + abz * tc;
      if ((x - px) ** 2 + (z - pz) ** 2 > s.halfWidth * s.halfWidth) return null;
      return s.ay + (s.by - s.ay) * tc;
    }
    case 'custom':
      if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) return null;
      return s.heightAt(x, z);
  }
}

export class CollisionWorld {
  terrain: ((x: number, z: number) => number) | null = null;
  terrainMaterial: (x: number, z: number, y: number) => SurfaceMaterial = (_x, _z, y) => (y < -8 ? 'stone' : 'dirt');
  private walk: Walkable[] = [];
  private block: Blocker[] = [];
  private wGrid = new Map<number, Walkable[]>();
  private bGrid = new Map<number, Blocker[]>();
  private nextId = 1;

  addWalkable(w: Walkable): Walkable {
    w.id = this.nextId++;
    w.enabled ??= true;
    w.material ??= 'wood';
    this.walk.push(w);
    this.insert(this.wGrid, w);
    return w;
  }

  addBlocker(b: Blocker): Blocker {
    b.id = this.nextId++;
    b.enabled ??= true;
    this.block.push(b);
    this.insert(this.bGrid, b);
    return b;
  }

  remove(s: Walkable | Blocker) {
    s.enabled = false;
  }

  /** Remove/disable everything with a tag (e.g. 'motherTree' after the collapse). */
  setTagEnabled(tag: string, enabled: boolean) {
    for (const s of this.walk) if (s.tag === tag) s.enabled = enabled;
    for (const s of this.block) if (s.tag === tag) s.enabled = enabled;
  }

  private insert<T extends Walkable | Blocker>(grid: Map<number, T[]>, s: T) {
    const [x0, x1, z0, z1] = bounds(s);
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = key(cx, cz);
        let arr = grid.get(k);
        if (!arr) grid.set(k, (arr = []));
        arr.push(s);
      }
  }

  /** Highest walkable surface whose top is at or below y + stepUp. */
  groundAt(x: number, y: number, z: number, stepUp = 0.6): number | null {
    return this.groundInfo(x, y, z, stepUp)?.y ?? null;
  }

  groundInfo(x: number, y: number, z: number, stepUp = 0.6): GroundHit | null {
    let best: GroundHit | null = null;
    const lim = y + stepUp;
    if (this.terrain) {
      const ty = this.terrain(x, z);
      if (ty <= lim) best = { y: ty, material: this.terrainMaterial(x, z, ty) };
    }
    const arr = this.wGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (arr)
      for (const s of arr) {
        if (!s.enabled) continue;
        const sy = surfaceY(s, x, z);
        if (sy === null || sy > lim) continue;
        if (!best || sy > best.y) best = { y: sy, material: s.material ?? 'wood', tag: s.tag };
      }
    return best;
  }

  /** Push pos out of blockers on the XZ plane. y (feet height) filters blockers by vertical range. */
  collide(pos: { x: number; y: number; z: number }, radius: number, y = pos.y) {
    const arr = this.bGrid.get(key(Math.floor(pos.x / CELL), Math.floor(pos.z / CELL)));
    if (!arr) return;
    for (let iter = 0; iter < 2; iter++)
      for (const b of arr) {
        if (!b.enabled) continue;
        if (y + 1.6 < b.y0 || y > b.y1) continue;
        if (b.kind === 'circle') {
          const dx = pos.x - b.x, dz = pos.z - b.z;
          const d = Math.hypot(dx, dz);
          const min = b.r + radius;
          if (d < min && d > 1e-5) {
            pos.x = b.x + (dx / d) * min;
            pos.z = b.z + (dz / d) * min;
          }
        } else if (b.kind === 'segment') {
          const abx = b.bx - b.ax, abz = b.bz - b.az;
          const len2 = abx * abx + abz * abz || 1e-6;
          const t = Math.min(1, Math.max(0, ((pos.x - b.ax) * abx + (pos.z - b.az) * abz) / len2));
          const px = b.ax + abx * t, pz = b.az + abz * t;
          const dx = pos.x - px, dz = pos.z - pz;
          const d = Math.hypot(dx, dz);
          const min = b.r + radius;
          if (d < min && d > 1e-5) {
            pos.x = px + (dx / d) * min;
            pos.z = pz + (dz / d) * min;
          }
        } else {
          const c = Math.cos(-b.rot), s = Math.sin(-b.rot);
          const dx = pos.x - b.cx, dz = pos.z - b.cz;
          const lx = dx * c - dz * s, lz = dx * s + dz * c;
          const qx = Math.max(-b.hw, Math.min(b.hw, lx)), qz = Math.max(-b.hd, Math.min(b.hd, lz));
          let ox = lx - qx, oz = lz - qz;
          let d = Math.hypot(ox, oz);
          let nlx = lx, nlz = lz;
          if (d < 1e-5) {
            // inside: push out along the smallest penetration axis
            const px = b.hw - Math.abs(lx), pz = b.hd - Math.abs(lz);
            if (px < pz) nlx = Math.sign(lx || 1) * (b.hw + radius);
            else nlz = Math.sign(lz || 1) * (b.hd + radius);
          } else if (d < radius) {
            nlx = qx + (ox / d) * radius;
            nlz = qz + (oz / d) * radius;
          } else continue;
          const c2 = Math.cos(b.rot), s2 = Math.sin(b.rot);
          pos.x = b.cx + nlx * c2 - nlz * s2;
          pos.z = b.cz + nlx * s2 + nlz * c2;
        }
      }
  }

  /** debug: counts */
  get counts() {
    return { walkables: this.walk.length, blockers: this.block.length };
  }
}
