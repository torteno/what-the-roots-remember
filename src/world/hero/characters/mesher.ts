// Geometry toolkit for the procedural characters: parametric surfaces (lathes, ellipsoids, shells
// with thickness + rims) accumulated into ONE skinned, vertex-coloured BufferGeometry per character.
import * as THREE from 'three';

export type BoneW = [number, number][];
export type WeightFn = (p: THREE.Vector3) => BoneW;
export interface VInfo {
  u: number;
  v: number;
  /** 0 outer surface, 1 inner (lining), 2 rim strip */
  layer: number;
  n: THREE.Vector3;
}
export type ColorFn = (p: THREE.Vector3, info: VInfo, out: THREE.Color) => void;

export interface RawPart {
  P: number[];
  N: number[];
  UV: number[];
  L: number[];
  I: number[];
  nu: number;
  nv: number;
}

export interface PartOpts {
  color: THREE.ColorRepresentation | ColorFn;
  bone?: number;
  weights?: WeightFn;
  /** [wrist-glow mask, heart-glow mask] */
  emit?: [number, number];
  /** material flag: 0 cloth, 1 skin, 2 self-lit (eye catchlights) */
  mat?: number;
  /** clamp vertices below this y (flat soles) */
  floorY?: number;
}

const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _e = new THREE.Vector3();

export class Mesher {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  si: number[] = [];
  sw: number[] = [];
  emit: number[] = [];
  idx: number[] = [];

  add(part: RawPart, o: PartOpts) {
    const base = this.pos.length / 3;
    const count = part.P.length / 3;
    const constCol = typeof o.color === 'function' ? null : new THREE.Color(o.color as THREE.ColorRepresentation);
    const info: VInfo = { u: 0, v: 0, layer: 0, n: _n };
    for (let i = 0; i < count; i++) {
      _p.set(part.P[i * 3], part.P[i * 3 + 1], part.P[i * 3 + 2]);
      _n.set(part.N[i * 3], part.N[i * 3 + 1], part.N[i * 3 + 2]);
      if (o.floorY !== undefined && _p.y < o.floorY) {
        _p.y = o.floorY;
        _n.lerp(_e.set(0, -1, 0), 0.6).normalize();
      }
      this.pos.push(_p.x, _p.y, _p.z);
      this.nor.push(_n.x, _n.y, _n.z);
      if (constCol) _c.copy(constCol);
      else {
        info.u = part.UV[i * 2];
        info.v = part.UV[i * 2 + 1];
        info.layer = part.L[i];
        (o.color as ColorFn)(_p, info, _c);
      }
      this.col.push(_c.r, _c.g, _c.b);
      const w: BoneW = o.weights ? o.weights(_p) : [[o.bone ?? 0, 1]];
      pushWeights(w, this.si, this.sw);
      const e = o.emit ?? [0, 0];
      this.emit.push(e[0], e[1], o.mat ?? 0);
    }
    for (const k of part.I) this.idx.push(k + base);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    // safety net: never ship a zero-length normal
    for (let i = 0; i < this.nor.length; i += 3) {
      const l = Math.hypot(this.nor[i], this.nor[i + 1], this.nor[i + 2]);
      if (l < 1e-6) {
        this.nor[i] = 0;
        this.nor[i + 1] = 1;
        this.nor[i + 2] = 0;
      } else if (Math.abs(l - 1) > 1e-3) {
        this.nor[i] /= l;
        this.nor[i + 1] /= l;
        this.nor[i + 2] /= l;
      }
    }
    g.setAttribute('aEmit', new THREE.Float32BufferAttribute(this.emit, 3));
    g.setIndex(this.idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.6);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(-1.2, -0.2, -1.2), new THREE.Vector3(1.2, 2.6, 1.2));
    return g;
  }
}

const _wm = new Map<number, number>();
function pushWeights(w: BoneW, si: number[], sw: number[]) {
  _wm.clear();
  for (const [b, x] of w) if (x > 1e-4) _wm.set(b, (_wm.get(b) ?? 0) + x);
  const arr = [..._wm.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  let sum = 0;
  for (const e of arr) sum += e[1];
  if (sum <= 0) {
    arr.length = 0;
    arr.push([0, 1]);
    sum = 1;
  }
  for (let i = 0; i < 4; i++) {
    si.push(arr[i] ? arr[i][0] : 0);
    sw.push(arr[i] ? arr[i][1] / sum : 0);
  }
}

// ----------------------------------------------------------------------------------- surfaces

export interface SurfaceOpts {
  closedU?: boolean;
  /** explicit v samples (length nv+1), default uniform */
  vs?: number[];
  /** outward reference: a point or a function of the vertex returning a point inside the surface */
  center?: THREE.Vector3 | ((p: THREE.Vector3) => THREE.Vector3);
}

/** Parametric grid surface (u around, v along). Normals smooth, oriented outward from `center`. */
export function surface(nu: number, nv: number, fn: (u: number, v: number, out: THREE.Vector3) => void, o: SurfaceOpts = {}): RawPart {
  const P: number[] = [];
  const UV: number[] = [];
  const L: number[] = [];
  const v3 = new THREE.Vector3();
  for (let j = 0; j <= nv; j++) {
    const v = o.vs ? o.vs[j] : j / nv;
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      fn(u, v, v3);
      P.push(v3.x, v3.y, v3.z);
      UV.push(u, v);
      L.push(0);
    }
  }
  const I: number[] = [];
  const row = nu + 1;
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * row + i, b = a + 1, c = a + row + 1, d = a + row;
      I.push(a, d, b, b, d, c);
    }
  const N = computeNormals(P, I);
  // collapsed rows (poles / lathe caps): use the averaged normal of the neighbouring row
  for (const [j, nj] of [[0, 1], [nv, nv - 1]] as const) {
    let degenerate = true;
    for (let i = 0; i <= nu && degenerate; i++) {
      const a = (j * row + i) * 3, b = (j * row + ((i + 1) % (nu + 1))) * 3;
      if (Math.abs(P[a] - P[b]) + Math.abs(P[a + 1] - P[b + 1]) + Math.abs(P[a + 2] - P[b + 2]) > 1e-7) degenerate = false;
    }
    if (!degenerate) continue;
    let ax = 0, ay = 0, az = 0;
    for (let i = 0; i <= nu; i++) {
      const k = (nj * row + i) * 3;
      ax += N[k];
      ay += N[k + 1];
      az += N[k + 2];
    }
    const l = Math.hypot(ax, ay, az) || 1;
    for (let i = 0; i <= nu; i++) {
      const k = (j * row + i) * 3;
      N[k] = ax / l;
      N[k + 1] = ay / l;
      N[k + 2] = az / l;
    }
  }
  if (o.closedU) {
    for (let j = 0; j <= nv; j++) {
      const a = j * row, b = j * row + nu;
      for (let k = 0; k < 3; k++) {
        const m = (N[a * 3 + k] + N[b * 3 + k]) / 2;
        N[a * 3 + k] = N[b * 3 + k] = m;
      }
    }
    normalizeAll(N);
  }
  const part: RawPart = { P, N, UV, L, I, nu, nv };
  if (o.center) orient(part, o.center);
  return part;
}

function computeNormals(P: number[], I: number[]): number[] {
  const N = new Array(P.length).fill(0);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    _a.set(P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]);
    _b.set(P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]);
    _a.cross(_b);
    for (const k of [a, b, c]) {
      N[k * 3] += _a.x;
      N[k * 3 + 1] += _a.y;
      N[k * 3 + 2] += _a.z;
    }
  }
  normalizeAll(N);
  return N;
}

function normalizeAll(N: number[]) {
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]);
    if (l > 1e-9) {
      N[i] /= l;
      N[i + 1] /= l;
      N[i + 2] /= l;
    } else N[i + 1] = 1;
  }
}

function orient(part: RawPart, center: THREE.Vector3 | ((p: THREE.Vector3) => THREE.Vector3)) {
  let vote = 0;
  const p = new THREE.Vector3();
  for (let i = 0; i < part.P.length; i += 3) {
    p.set(part.P[i], part.P[i + 1], part.P[i + 2]);
    const c = typeof center === 'function' ? center(p) : center;
    vote += (p.x - c.x) * part.N[i] + (p.y - c.y) * part.N[i + 1] + (p.z - c.z) * part.N[i + 2];
  }
  if (vote < 0) flip(part);
}

export function flip(part: RawPart) {
  for (let i = 0; i < part.N.length; i++) part.N[i] = -part.N[i];
  for (let t = 0; t < part.I.length; t += 3) {
    const x = part.I[t + 1];
    part.I[t + 1] = part.I[t + 2];
    part.I[t + 2] = x;
  }
}

/** Concatenate raw parts */
export function merge(...parts: RawPart[]): RawPart {
  const out: RawPart = { P: [], N: [], UV: [], L: [], I: [], nu: 0, nv: 0 };
  for (const p of parts) {
    const base = out.P.length / 3;
    out.P.push(...p.P);
    out.N.push(...p.N);
    out.UV.push(...p.UV);
    out.L.push(...p.L);
    for (const k of p.I) out.I.push(k + base);
  }
  return out;
}

/**
 * Give a grid surface thickness: adds an inner (lining) layer offset along -normal, and rim strips
 * along the chosen open edges so cloth reads as a solid layer from any angle.
 */
export function shell(s: RawPart, thick: number, rims: { u0?: boolean; u1?: boolean; v0?: boolean; v1?: boolean } = {}): RawPart {
  const n = s.P.length / 3;
  const row = s.nu + 1;
  const inner: RawPart = { P: [], N: [], UV: [...s.UV], L: new Array(n).fill(1), I: [], nu: s.nu, nv: s.nv };
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      inner.P.push(s.P[i * 3 + k] - s.N[i * 3 + k] * thick);
      inner.N.push(-s.N[i * 3 + k]);
    }
  }
  for (let t = 0; t < s.I.length; t += 3) inner.I.push(s.I[t], s.I[t + 2], s.I[t + 1]);

  const rim: RawPart = { P: [], N: [], UV: [], L: [], I: [], nu: 0, nv: 0 };
  const edge = (ids: number[], awayFrom: number[]) => {
    const base = rim.P.length / 3;
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k], q = awayFrom[k];
      _e.set(s.P[i * 3] - s.P[q * 3], s.P[i * 3 + 1] - s.P[q * 3 + 1], s.P[i * 3 + 2] - s.P[q * 3 + 2]);
      if (_e.lengthSq() < 1e-12) _e.set(s.N[i * 3], s.N[i * 3 + 1], s.N[i * 3 + 2]);
      if (_e.lengthSq() < 1e-12) _e.set(0, 1, 0);
      _e.normalize();
      for (const layer of [0, 1]) {
        const src = layer === 0 ? s.P : inner.P;
        rim.P.push(src[i * 3], src[i * 3 + 1], src[i * 3 + 2]);
        rim.N.push(_e.x, _e.y, _e.z);
        rim.UV.push(s.UV[i * 2], s.UV[i * 2 + 1]);
        rim.L.push(2);
      }
    }
    for (let k = 0; k < ids.length - 1; k++) {
      const a = base + k * 2, b = a + 1, c = a + 3, d = a + 2;
      addTri(rim, a, b, c);
      addTri(rim, a, c, d);
    }
  };
  const col = (i: number) => Array.from({ length: s.nv + 1 }, (_, j) => j * row + i);
  const rw = (j: number) => Array.from({ length: row }, (_, i) => j * row + i);
  if (rims.v1) edge(rw(s.nv), rw(s.nv - 1));
  if (rims.v0) edge(rw(0), rw(1));
  if (rims.u0) edge(col(0), col(1));
  if (rims.u1) edge(col(s.nu), col(s.nu - 1));
  return merge(s, inner, rim);
}

/** add a triangle choosing winding to agree with the vertex normals */
function addTri(part: RawPart, a: number, b: number, c: number) {
  const P = part.P, N = part.N;
  _a.set(P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]);
  _b.set(P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]);
  _a.cross(_b);
  const d = _a.x * (N[a * 3] + N[b * 3] + N[c * 3]) + _a.y * (N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]) + _a.z * (N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]);
  if (d >= 0) part.I.push(a, b, c);
  else part.I.push(a, c, b);
}

// ----------------------------------------------------------------------------------- shapes

export interface LatheRing {
  y: number;
  rx: number;
  rz: number;
  /** centre offset */
  x?: number;
  z?: number;
}

/** Catmull-Rom sampled profile → function of v in [0,1] */
export function profile(rings: LatheRing[]): (v: number, out: LatheRing) => LatheRing {
  const n = rings.length;
  return (v, out) => {
    const f = Math.min(n - 1.0001, Math.max(0, v * (n - 1)));
    const i = Math.floor(f);
    const t = f - i;
    const p0 = rings[Math.max(0, i - 1)], p1 = rings[i], p2 = rings[Math.min(n - 1, i + 1)], p3 = rings[Math.min(n - 1, i + 2)];
    const cr = (a: number, b: number, c: number, d: number) =>
      0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
    out.y = cr(p0.y, p1.y, p2.y, p3.y);
    out.rx = Math.max(0, cr(p0.rx, p1.rx, p2.rx, p3.rx));
    out.rz = Math.max(0, cr(p0.rz, p1.rz, p2.rz, p3.rz));
    out.x = cr(p0.x ?? 0, p1.x ?? 0, p2.x ?? 0, p3.x ?? 0);
    out.z = cr(p0.z ?? 0, p1.z ?? 0, p2.z ?? 0, p3.z ?? 0);
    return out;
  };
}

export interface LatheOpts {
  phi0?: number;
  phi1?: number;
  vs?: number[];
  /** modify the point (phi: angle, 0 = front +Z) */
  deform?: (out: THREE.Vector3, u: number, v: number, phi: number, ring: LatheRing) => void;
}

/** Revolve a profile around a vertical axis. phi = 0 faces +Z (front). */
export function lathe(prof: (v: number, out: LatheRing) => LatheRing, nu: number, nv: number, o: LatheOpts = {}): RawPart {
  const phi0 = o.phi0 ?? 0, phi1 = o.phi1 ?? Math.PI * 2;
  const closed = Math.abs(phi1 - phi0 - Math.PI * 2) < 1e-6;
  const ring: LatheRing = { y: 0, rx: 0, rz: 0 };
  const axis = new THREE.Vector3();
  return surface(
    nu,
    nv,
    (u, v, out) => {
      prof(v, ring);
      const phi = phi0 + (phi1 - phi0) * u;
      out.set((ring.x ?? 0) + ring.rx * Math.sin(phi), ring.y, (ring.z ?? 0) + ring.rz * Math.cos(phi));
      o.deform?.(out, u, v, phi, ring);
    },
    {
      closedU: closed,
      vs: o.vs,
      center: (p) => {
        // nearest axis point: re-evaluate profile is costly; approximate with the profile's mean centre
        axis.set(0, p.y, 0);
        return axis;
      },
    },
  );
}

/** Lathe about an arbitrary vertical axis at (cx, cz). */
export function latheAt(cx: number, cz: number, prof: (v: number, out: LatheRing) => LatheRing, nu: number, nv: number, o: LatheOpts = {}): RawPart {
  const part = lathe(prof, nu, nv, o);
  // orientation was computed about x=z=0: recompute about the real axis
  for (let i = 0; i < part.P.length; i += 3) {
    part.P[i] += cx;
    part.P[i + 2] += cz;
  }
  return part;
}

/** Ellipsoid (optionally deformed / rotated). */
export function ellipsoid(
  c: THREE.Vector3,
  r: THREE.Vector3,
  nu = 12,
  nv = 8,
  deform?: (p: THREE.Vector3, u: number, v: number) => void,
  rot?: THREE.Euler,
): RawPart {
  const q = rot ? new THREE.Quaternion().setFromEuler(rot) : null;
  return surface(
    nu,
    nv,
    (u, v, out) => {
      const phi = u * Math.PI * 2, th = v * Math.PI;
      out.set(Math.sin(th) * Math.sin(phi) * r.x, Math.cos(th) * r.y, Math.sin(th) * Math.cos(phi) * r.z);
      deform?.(out, u, v);
      if (q) out.applyQuaternion(q);
      out.add(c);
    },
    { closedU: true, center: c },
  );
}

/**
 * Tube along a polyline of points with per-point radius (elliptical ry/rx ratio via flat).
 * Ends are capped with a small dome.
 */
export function tube(pts: THREE.Vector3[], radii: number[], nu = 8, flat = 1, up = new THREE.Vector3(0, 1, 0)): RawPart {
  const n = pts.length;
  const T: THREE.Vector3[] = [], Nn: THREE.Vector3[] = [], Bn: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const t = b.clone().sub(a).normalize();
    T.push(t);
    let nn = up.clone().sub(t.clone().multiplyScalar(up.dot(t)));
    if (nn.lengthSq() < 1e-6) nn = new THREE.Vector3(1, 0, 0).sub(t.clone().multiplyScalar(t.x));
    nn.normalize();
    Nn.push(nn);
    Bn.push(t.clone().cross(nn));
  }
  // rows: cap(0) + n rings + cap(end)
  const rows = n + 2;
  return surface(
    nu,
    rows - 1,
    (u, v, out) => {
      const j = Math.round(v * (rows - 1));
      const phi = u * Math.PI * 2;
      if (j === 0 || j === rows - 1) {
        const k = j === 0 ? 0 : n - 1;
        const s = j === 0 ? -1 : 1;
        out.copy(pts[k]).addScaledVector(T[k], s * radii[k] * 0.55);
        return;
      }
      const k = j - 1;
      out
        .copy(pts[k])
        .addScaledVector(Bn[k], Math.cos(phi) * radii[k])
        .addScaledVector(Nn[k], Math.sin(phi) * radii[k] * flat);
    },
    {
      closedU: true,
      center: (p) => {
        // nearest polyline point
        let best = pts[0], bd = Infinity;
        for (const q of pts) {
          const d = q.distanceToSquared(p);
          if (d < bd) {
            bd = d;
            best = q;
          }
        }
        return best;
      },
    },
  );
}

/** Superellipsoid (rounded box) — satchels, pouches, apron panels. */
export function roundedBox(c: THREE.Vector3, r: THREE.Vector3, e = 0.35, nu = 12, nv = 8, rot?: THREE.Euler): RawPart {
  const sp = (x: number, p: number) => Math.sign(x) * Math.pow(Math.abs(x), p);
  return ellipsoid(c, new THREE.Vector3(1, 1, 1), nu, nv, (p, u, v) => {
    const phi = u * Math.PI * 2, th = v * Math.PI;
    p.set(sp(Math.sin(th), e) * sp(Math.sin(phi), e) * r.x, sp(Math.cos(th), e) * r.y, sp(Math.sin(th), e) * sp(Math.cos(phi), e) * r.z);
  }, rot);
}

/** Transform every vertex of a part (positions + normals). */
export function transform(part: RawPart, m: THREE.Matrix4): RawPart {
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  for (let i = 0; i < part.P.length; i += 3) {
    _p.set(part.P[i], part.P[i + 1], part.P[i + 2]).applyMatrix4(m);
    _n.set(part.N[i], part.N[i + 1], part.N[i + 2]).applyMatrix3(nm).normalize();
    part.P[i] = _p.x;
    part.P[i + 1] = _p.y;
    part.P[i + 2] = _p.z;
    part.N[i] = _n.x;
    part.N[i + 1] = _n.y;
    part.N[i + 2] = _n.z;
  }
  return part;
}

// ----------------------------------------------------------------------------------- weights

export const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Vertical chain weights. bones listed bottom→top; splits[i] is the y between bones[i] and bones[i+1],
 * blended over ±blend[i].
 */
export function vchain(y: number, bones: number[], splits: number[], blend: number[]): BoneW {
  const out: BoneW = [];
  let rem = 1;
  for (let i = 0; i < bones.length; i++) {
    if (i === bones.length - 1) {
      out.push([bones[i], rem]);
      break;
    }
    // weight of everything above this split
    const above = smooth(splits[i] - blend[i], splits[i] + blend[i], y);
    const wi = rem * (1 - above);
    out.push([bones[i], wi]);
    rem -= wi;
    if (rem <= 1e-5) break;
  }
  return out;
}

/** blend two weight sets: (1-t)*a + t*b */
export function mixW(a: BoneW, b: BoneW, t: number): BoneW {
  const out: BoneW = [];
  for (const [k, w] of a) out.push([k, w * (1 - t)]);
  for (const [k, w] of b) out.push([k, w * t]);
  return out;
}
