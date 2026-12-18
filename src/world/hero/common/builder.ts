// MeshBuilder: a fast, allocation-light geometry accumulator.
// Everything hand-crafted in the hero layer (planks, tubes, huts, stairs, bridges...) is written into
// a handful of builders and merged into ONE mesh per material, which keeps draw calls low on iGPUs.
import * as THREE from 'three';

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();

export interface TubeOptions {
  /** radial segments (default 8) */
  radial?: number;
  /** duplicate the seam column so UVs wrap cleanly (default true) */
  seam?: boolean;
  capStart?: boolean;
  capEnd?: boolean;
  /** uv scale: u around (per full turn), v per metre along */
  uScale?: number;
  vScale?: number;
  /** called before each vertex is written (set colour / extras per vertex) */
  onVertex?: (ring: number, angle: number, s: number, center: THREE.Vector3, radius: number, normal: THREE.Vector3) => void;
  /** optional initial normal for the frame (else chosen automatically) */
  up?: THREE.Vector3;
}

export class MeshBuilder {
  readonly P: number[] = [];
  readonly N: number[] = [];
  readonly UV: number[] = [];
  readonly C: number[] = [];
  readonly I: number[] = [];
  readonly E: Record<string, number[]> = {};
  /** current vertex colour (linear) */
  readonly color = new THREE.Color(1, 1, 1);
  /** current extra attribute values */
  readonly ext: Record<string, number[]> = {};

  constructor(readonly extraSpec: Record<string, number> = {}) {
    for (const [k, n] of Object.entries(extraSpec)) {
      this.E[k] = [];
      this.ext[k] = new Array(n).fill(0);
    }
  }

  get count() {
    return this.P.length / 3;
  }

  setColor(c: THREE.ColorRepresentation | number, g?: number, b?: number) {
    if (typeof c === 'number' && g !== undefined && b !== undefined) this.color.setRGB(c, g, b);
    else this.color.set(c as THREE.ColorRepresentation);
    return this;
  }

  setExtra(name: string, ...vals: number[]) {
    const e = this.ext[name];
    for (let i = 0; i < e.length; i++) e[i] = vals[i] ?? 0;
    return this;
  }

  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, w = 0): number {
    this.P.push(x, y, z);
    this.N.push(nx, ny, nz);
    this.UV.push(u, w);
    this.C.push(this.color.r, this.color.g, this.color.b);
    for (const k in this.ext) {
      const e = this.ext[k];
      const arr = this.E[k];
      for (let i = 0; i < e.length; i++) arr.push(e[i]);
    }
    return this.P.length / 3 - 1;
  }

  tri(a: number, b: number, c: number) {
    this.I.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number) {
    this.I.push(a, b, c, a, c, d);
  }

  /** Copy an existing three geometry (indexed or not) transformed by m. */
  addGeometry(geo: THREE.BufferGeometry, m?: THREE.Matrix4) {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const nor = geo.attributes.normal as THREE.BufferAttribute | undefined;
    const uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
    if (m) _nm.getNormalMatrix(m);
    const base = this.count;
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i);
      if (nor) _n.fromBufferAttribute(nor, i);
      else _n.set(0, 1, 0);
      if (m) {
        _v.applyMatrix4(m);
        _n.applyMatrix3(_nm).normalize();
      }
      this.v(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
    }
    // a mirroring transform (negative determinant) reverses the winding: swap two corners back
    const flip = !!m && m.determinant() < 0;
    const triCount = geo.index ? geo.index.count : pos.count;
    for (let i = 0; i < triCount; i += 3) {
      const i0 = geo.index ? geo.index.getX(i) : i, i1 = geo.index ? geo.index.getX(i + 1) : i + 1, i2 = geo.index ? geo.index.getX(i + 2) : i + 2;
      if (flip) this.I.push(base + i0, base + i2, base + i1);
      else this.I.push(base + i0, base + i1, base + i2);
    }
  }

  /**
   * Axis-aligned (in local space) box centred on the origin, transformed by m.
   * UVs are in metres (scaled by uvScale) so tiling textures keep a constant texel density.
   */
  box(m: THREE.Matrix4, sx: number, sy: number, sz: number, uvScale = 1) {
    _nm.getNormalMatrix(m);
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    // faces: +x -x +y -y +z -z ; each defined by normal and two tangent axes
    const faces: [number, number, number, number, number, number, number, number, number, number, number][] = [
      // nx ny nz, ux uy uz (u axis), vx vy vz (v axis), su, sv
      [1, 0, 0, 0, 0, -1, 0, 1, 0, sz, sy],
      [-1, 0, 0, 0, 0, 1, 0, 1, 0, sz, sy],
      [0, 1, 0, 1, 0, 0, 0, 0, -1, sx, sz],
      [0, -1, 0, 1, 0, 0, 0, 0, 1, sx, sz],
      [0, 0, 1, 1, 0, 0, 0, 1, 0, sx, sy],
      [0, 0, -1, -1, 0, 0, 0, 1, 0, sx, sy],
    ];
    for (const f of faces) {
      const [nx, ny, nz, ux, uy, uz, vx, vy, vz, su, sv] = f;
      const cx = nx * hx, cy = ny * hy, cz = nz * hz;
      const hu = su / 2, hv = sv / 2;
      _n.set(nx, ny, nz).applyMatrix3(_nm).normalize();
      const idx: number[] = [];
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        _v.set(cx + ux * a * hu + vx * b * hv, cy + uy * a * hu + vy * b * hv, cz + uz * a * hu + vz * b * hv).applyMatrix4(m);
        idx.push(this.v(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z, ((a + 1) / 2) * su * uvScale, ((b + 1) / 2) * sv * uvScale));
      }
      this.quad(idx[0], idx[1], idx[2], idx[3]);
    }
  }

  /** Flat quad from 4 corners (counter-clockwise when seen from the front). */
  quad4(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, uvs?: number[]) {
    _n.subVectors(b, a).cross(_v.subVectors(d, a)).normalize();
    const u = uvs ?? [0, 0, 1, 0, 1, 1, 0, 1];
    const i0 = this.v(a.x, a.y, a.z, _n.x, _n.y, _n.z, u[0], u[1]);
    const i1 = this.v(b.x, b.y, b.z, _n.x, _n.y, _n.z, u[2], u[3]);
    const i2 = this.v(c.x, c.y, c.z, _n.x, _n.y, _n.z, u[4], u[5]);
    const i3 = this.v(d.x, d.y, d.z, _n.x, _n.y, _n.z, u[6], u[7]);
    this.quad(i0, i1, i2, i3);
  }

  /**
   * Tube along a polyline with per-point radius. Parallel-transport frames (no twisting).
   * Returns the frames so callers can attach things along the tube.
   */
  tube(path: THREE.Vector3[], radius: number[] | ((t: number, i: number) => number), opts: TubeOptions = {}) {
    const radial = opts.radial ?? 8;
    const seam = opts.seam ?? true;
    const uScale = opts.uScale ?? 1;
    const vScale = opts.vScale ?? 1;
    const n = path.length;
    if (n < 2) return null;
    const T: THREE.Vector3[] = [];
    const Nn: THREE.Vector3[] = [];
    const B: THREE.Vector3[] = [];
    for (let i = 0; i < n; i++) {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)];
      T.push(new THREE.Vector3().subVectors(b, a).normalize());
    }
    // initial normal
    let n0: THREE.Vector3;
    if (opts.up) n0 = opts.up.clone();
    else {
      const t0 = T[0];
      n0 = Math.abs(t0.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    }
    n0.sub(T[0].clone().multiplyScalar(n0.dot(T[0]))).normalize();
    Nn.push(n0);
    B.push(new THREE.Vector3().crossVectors(T[0], n0).normalize());
    for (let i = 1; i < n; i++) {
      const prev = Nn[i - 1];
      const nn = prev.clone().sub(T[i].clone().multiplyScalar(prev.dot(T[i])));
      if (nn.lengthSq() < 1e-8) nn.copy(B[i - 1]).cross(T[i]);
      nn.normalize();
      Nn.push(nn);
      B.push(new THREE.Vector3().crossVectors(T[i], nn).normalize());
    }
    const cols = seam ? radial + 1 : radial;
    const base = this.count;
    let s = 0;
    const rad = typeof radius === 'function' ? (i: number) => radius(i / (n - 1), i) : (i: number) => radius[i];
    const nrm = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      if (i > 0) s += path[i].distanceTo(path[i - 1]);
      const r = rad(i);
      for (let j = 0; j < cols; j++) {
        const a = (j / radial) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        nrm.set(Nn[i].x * ca + B[i].x * sa, Nn[i].y * ca + B[i].y * sa, Nn[i].z * ca + B[i].z * sa);
        opts.onVertex?.(i, a, s, path[i], r, nrm);
        this.v(path[i].x + nrm.x * r, path[i].y + nrm.y * r, path[i].z + nrm.z * r, nrm.x, nrm.y, nrm.z, (j / radial) * uScale, s * vScale);
      }
    }
    for (let i = 0; i < n - 1; i++)
      for (let j = 0; j < radial; j++) {
        const j1 = seam ? j + 1 : (j + 1) % radial;
        const a = base + i * cols + j, b = base + i * cols + j1;
        const c = base + (i + 1) * cols + j1, d = base + (i + 1) * cols + j;
        // ring runs N→B (B = T×N, i.e. CCW about T): (a→b) × (a→d) points outward
        this.quad(a, b, c, d);
      }
    const cap = (i: number, flip: boolean) => {
      const r = rad(i);
      const t = T[i];
      const sign = flip ? -1 : 1;
      opts.onVertex?.(i, 0, s, path[i], 0, t);
      const c = this.v(path[i].x, path[i].y, path[i].z, t.x * sign, t.y * sign, t.z * sign, 0.5, 0.5);
      const ring: number[] = [];
      for (let j = 0; j < radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        nrm.set(Nn[i].x * ca + B[i].x * sa, Nn[i].y * ca + B[i].y * sa, Nn[i].z * ca + B[i].z * sa);
        opts.onVertex?.(i, a, s, path[i], r, nrm);
        ring.push(this.v(path[i].x + nrm.x * r, path[i].y + nrm.y * r, path[i].z + nrm.z * r, t.x * sign, t.y * sign, t.z * sign, 0.5 + 0.5 * ca, 0.5 + 0.5 * sa));
      }
      for (let j = 0; j < radial; j++) {
        const a = ring[j], b = ring[(j + 1) % radial];
        if (flip) this.tri(c, b, a);
        else this.tri(c, a, b);
      }
    };
    if (opts.capStart) cap(0, true);
    if (opts.capEnd) cap(n - 1, false);
    return { T, N: Nn, B };
  }

  /** Simple cylinder/log between two points. */
  log(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1 = r0, radial = 6, caps = true, uScale = 1, vScale = 1) {
    this.tube([a, b], [r0, r1], { radial, capStart: caps, capEnd: caps, uScale, vScale });
  }

  /** Append another builder's contents (same extra spec assumed). */
  append(o: MeshBuilder) {
    const base = this.count;
    this.P.push(...o.P);
    this.N.push(...o.N);
    this.UV.push(...o.UV);
    this.C.push(...o.C);
    for (const k in this.E) if (o.E[k]) this.E[k].push(...o.E[k]);
    for (const i of o.I) this.I.push(base + i);
  }

  build(opts: { colors?: boolean } = {}): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.UV, 2));
    if (opts.colors !== false) g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    for (const [k, n] of Object.entries(this.extraSpec)) g.setAttribute(k, new THREE.Float32BufferAttribute(this.E[k], n));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.I, 1) : new THREE.Uint16BufferAttribute(this.I, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }

  isEmpty() {
    return this.I.length === 0;
  }
}

/** Catmull-Rom resample of control points into n evenly-parametrised points. */
export function smoothPath(ctrl: THREE.Vector3[], n: number): THREE.Vector3[] {
  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal');
  return curve.getSpacedPoints(n - 1);
}

/** Matrix from position, a forward direction (local +Z) and up hint, plus scale. */
export function frameMatrix(pos: THREE.Vector3, forward: THREE.Vector3, up = new THREE.Vector3(0, 1, 0), scale = 1, out = new THREE.Matrix4()) {
  const z = forward.clone().normalize();
  const x = new THREE.Vector3().crossVectors(up, z);
  if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
  x.normalize();
  const y = new THREE.Vector3().crossVectors(z, x).normalize();
  out.makeBasis(x.multiplyScalar(scale), y.multiplyScalar(scale), z.multiplyScalar(scale));
  out.setPosition(pos);
  return out;
}

/** Compose a TRS matrix quickly. */
export function trs(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1, out = new THREE.Matrix4()) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  return out.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s));
}

/** Matrix for a box spanning from a to b (local Z along a→b), with given up hint. */
export function spanMatrix(a: THREE.Vector3, b: THREE.Vector3, up = new THREE.Vector3(0, 1, 0), out = new THREE.Matrix4()) {
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  return frameMatrix(mid, new THREE.Vector3().subVectors(b, a), up, 1, out);
}
