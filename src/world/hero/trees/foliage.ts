// Foliage clumps: dense "cloud" clumps of alpha-tested needle-spray cards with spherical normals,
// instanced by the hundred. Leaf thinning / wind / shake / corruption live in the material.
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import type { FoliageMaterial } from '../common/materials';

const _tmp = new THREE.Vector3();

/** Unit clump (radius ~1, flattened) made of `cards` crossed sprays. */
export function clumpGeometry(cards: number, seed = 1): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const P: number[] = [], N: number[] = [], UV: number[] = [], C: number[] = [], A: number[] = [], I: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let k = 0; k < cards; k++) {
    // card centre inside a flattened ellipsoid, biased toward the shell
    let c: THREE.Vector3;
    do c = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1);
    while (c.lengthSq() > 1);
    c.multiplyScalar(0.45 + 0.55 * Math.sqrt(c.length()));
    c.y *= 0.55;
    const n = c.clone().normalize().add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5 + 0.3, rnd() - 0.5).multiplyScalar(1.3)).normalize();
    const t = new THREE.Vector3().crossVectors(Math.abs(n.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : up, n).normalize();
    const bt = new THREE.Vector3().crossVectors(n, t).normalize();
    const s = 0.42 + rnd() * 0.32;
    const rnd01 = rnd();
    const ao = 0.42 + 0.58 * Math.min(1, c.length() * 1.1) * (0.85 + 0.15 * (c.y + 0.6));
    const base = P.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const px = c.x + (u - 0.5) * s * t.x + (v - 0.3) * s * bt.x;
      const py = c.y + (u - 0.5) * s * t.y + (v - 0.3) * s * bt.y;
      const pz = c.z + (u - 0.5) * s * t.z + (v - 0.3) * s * bt.z;
      P.push(px, py, pz);
      _tmp.set(px * 0.7 + c.x * 0.3, py * 0.7 + c.y * 0.3 + 0.25, pz * 0.7 + c.z * 0.3).normalize();
      N.push(_tmp.x, _tmp.y, _tmp.z);
      UV.push(u, v);
      C.push(ao, ao, ao);
      A.push(c.x, c.y, c.z, rnd01);
    }
    I.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('aCard', new THREE.Float32BufferAttribute(A, 4));
  g.setIndex(I);
  g.computeBoundingSphere();
  return g;
}

export interface Clump {
  pos: THREE.Vector3;
  /** radius in metres (xz); y is flattened by the template */
  size: number;
  rot: number;
  tint: THREE.Color;
  /** vertical squash multiplier */
  sy?: number;
}

/** Instanced clumps with shadow casting through the alpha-tested depth material. */
export function clumpMesh(geo: THREE.BufferGeometry, mat: FoliageMaterial, list: Clump[], cast = true): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  list.forEach((c, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), c.rot);
    s.set(c.size, c.size * (c.sy ?? 1), c.size);
    m.compose(c.pos, q, s);
    im.setMatrixAt(i, m);
    im.setColorAt(i, c.tint);
  });
  im.count = list.length;
  im.castShadow = cast;
  im.receiveShadow = true;
  im.customDepthMaterial = mat.depthMat;
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.computeBoundingSphere();
  im.frustumCulled = true;
  return im;
}

/** Natural dark sequoia greens with variation. */
export function foliageTint(rnd: () => number, light = 0): THREE.Color {
  const c = new THREE.Color().setHSL(0.27 + rnd() * 0.06, 0.32 + rnd() * 0.2, 0.2 + rnd() * 0.1 + light);
  return c;
}
