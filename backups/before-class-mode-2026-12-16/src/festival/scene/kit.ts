// Small geometry kit for the festival set, on top of the hero layer's MeshBuilder / Buckets (so the festival
// shares the village's wood, branch, cloth and glow materials: same look, no new shaders, few draw calls).
import * as THREE from 'three';
import type { MeshBuilder } from '../../world/hero/common/builder';
import { frameMatrix, trs } from '../../world/hero/common/builder';

const UP = new THREE.Vector3(0, 1, 0);

/** A local frame on the ground: x right, y up, z forward (the direction the structure faces). */
export class Frame {
  readonly x: THREE.Vector3;
  readonly z: THREE.Vector3;
  readonly base: THREE.Matrix4;
  constructor(
    readonly o: THREE.Vector3,
    forward: THREE.Vector3,
  ) {
    this.z = new THREE.Vector3(forward.x, 0, forward.z).normalize();
    this.x = new THREE.Vector3(this.z.z, 0, -this.z.x);
    this.base = frameMatrix(o, this.z, UP);
  }
  /** local → world point */
  p(lx: number, ly: number, lz: number) {
    return this.o.clone().addScaledVector(this.x, lx).addScaledVector(UP, ly).addScaledVector(this.z, lz);
  }
  /** local transform → world matrix */
  m(lx: number, ly: number, lz: number, rx = 0, ry = 0, rz = 0, s = 1) {
    return this.base.clone().multiply(trs(lx, ly, lz, rx, ry, rz, s));
  }
  /** local direction → world */
  d(lx: number, ly: number, lz: number) {
    return new THREE.Vector3().addScaledVector(this.x, lx).addScaledVector(UP, ly).addScaledVector(this.z, lz);
  }
  /** rotation for collision rects/boxes (their local x = this frame's x) */
  get rot() {
    return Math.atan2(this.x.z, this.x.x);
  }
  get yaw() {
    return Math.atan2(this.z.x, this.z.z);
  }
}

/** a hanging cord between a and b that sags by `sag` metres in the middle (n+1 points) */
export function catenary(a: THREE.Vector3, b: THREE.Vector3, sag: number, n = 10) {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = a.clone().lerp(b, t);
    p.y -= sag * 4 * t * (1 - t);
    out.push(p);
  }
  return out;
}

/** a low-poly glowing bulb / pod (HDR colour comes from the builder's current colour) */
export function bulb(b: MeshBuilder, at: THREE.Vector3, r: number, stretch = 1.3) {
  b.addGeometry(BULB, new THREE.Matrix4().compose(at, new THREE.Quaternion(), new THREE.Vector3(r, r * stretch, r)));
}
const BULB = new THREE.IcosahedronGeometry(1, 0);

/** a small rock */
export function stone(b: MeshBuilder, at: THREE.Vector3, r: number, seed: number) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(seed * 1.3, seed * 2.1, seed * 0.7));
  b.addGeometry(STONE, new THREE.Matrix4().compose(at, q, new THREE.Vector3(r * (1 + 0.3 * Math.sin(seed * 5)), r * 0.7, r)));
}
const STONE = new THREE.DodecahedronGeometry(1, 0);

/** an open-topped cylinder (cup, basket, drum shell) as a tube ring with a bottom disc */
export function cup(b: MeshBuilder, m: THREE.Matrix4, r0: number, r1: number, h: number, radial = 12, bottom = true) {
  const g = new THREE.CylinderGeometry(r1, r0, h, radial, 1, true);
  g.translate(0, h / 2, 0);
  b.addGeometry(g, m);
  if (bottom) {
    const d = new THREE.CircleGeometry(r0, radial);
    d.rotateX(-Math.PI / 2);
    d.translate(0, 0.005, 0);
    b.addGeometry(d, m);
  }
}

/** a solid cylinder (closed) */
export function cylinder(b: MeshBuilder, m: THREE.Matrix4, r0: number, r1: number, h: number, radial = 12) {
  const g = new THREE.CylinderGeometry(r1, r0, h, radial, 1, false);
  g.translate(0, h / 2, 0);
  b.addGeometry(g, m);
}

/** a sphere-ish lump */
export function ball(b: MeshBuilder, at: THREE.Vector3, r: number, sy = 1) {
  b.addGeometry(BALL, new THREE.Matrix4().compose(at, new THREE.Quaternion(), new THREE.Vector3(r, r * sy, r)));
}
const BALL = new THREE.SphereGeometry(1, 8, 6);

/** quad from four corners (a b c d counter-clockwise seen from the front), uv rectangle */
export function quad(b: MeshBuilder, a: THREE.Vector3, bb: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, uv: [number, number, number, number] = [0, 0, 1, 1]) {
  const n = new THREE.Vector3().subVectors(bb, a).cross(new THREE.Vector3().subVectors(d, a)).normalize();
  const i0 = b.v(a.x, a.y, a.z, n.x, n.y, n.z, uv[0], uv[1]);
  const i1 = b.v(bb.x, bb.y, bb.z, n.x, n.y, n.z, uv[2], uv[1]);
  const i2 = b.v(c.x, c.y, c.z, n.x, n.y, n.z, uv[2], uv[3]);
  const i3 = b.v(d.x, d.y, d.z, n.x, n.y, n.z, uv[0], uv[3]);
  b.quad(i0, i1, i2, i3);
}

/**
 * A cloth banner hanging from a cord between `left` and `right` (seen from the front, the side the normal
 * points to), `h` metres tall, gently billowed. uv = atlas slot rectangle.
 */
export function banner(b: MeshBuilder, left: THREE.Vector3, right: THREE.Vector3, h: number, uv: [number, number, number, number], billow = 0.12, seed = 0) {
  const nx = 12, ny = 3;
  const across = new THREE.Vector3().subVectors(right, left);
  const front = new THREE.Vector3(-across.z, 0, across.x).normalize();
  // two sheets, back to back, so the slogan reads the right way round from both sides
  for (const side of [1, -1]) {
    const base = b.count;
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const u = i / nx, v = j / ny;
        const p = left.clone().lerp(right, u);
        p.y -= v * h;
        // a little sag along the top cord and a billow that grows toward the hem
        p.y -= 0.12 * 4 * u * (1 - u);
        p.addScaledVector(front, billow * Math.sin(Math.PI * u) * (0.3 + v) + 0.04 * Math.sin(u * 9 + seed + v * 2) + side * 0.008);
        const tu = side > 0 ? u : 1 - u;
        b.v(p.x, p.y, p.z, front.x * side, 0, front.z * side, uv[0] + (uv[2] - uv[0]) * tu, uv[3] - (uv[3] - uv[1]) * v);
      }
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = base + j * (nx + 1) + i;
        const c = a + nx + 1;
        if (side > 0) b.quad(a, c, c + 1, a + 1);
        else b.quad(a, a + 1, c + 1, c);
      }
  }
}

/** Mark a subtree so cameras pass through it (thin cords, cloth) */
export function noClip(o: THREE.Object3D) {
  o.traverse((c) => (c.userData.noCameraClip = true));
  return o;
}
