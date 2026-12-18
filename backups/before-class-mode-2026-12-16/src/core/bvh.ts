// Fast raycasts against the REAL scene geometry (three-mesh-bvh), for cameras that must never end up inside walls,
// roofs, rocks or trunks: the follow camera's spring arm, cutscene clear-shot checks and camera-path checks.
//
//   const bvh = getCameraBVH(scene);          // one per scene (space); cheap to call repeatedly
//   await bvh.build();                        // time-sliced; call after the space is built (and after big changes)
//   bvh.refresh();                            // pick up meshes added later (props, NPC houses...); time-sliced
//   const hit = bvh.ray(origin, dir, far);    // first solid hit or null
//   const d = bvh.arm(pivot, desired, 0.3);   // how far a camera of radius 0.3 can sit from pivot toward desired
//   const ok = bvh.pathClear(a, b, 0.25);     // is the straight camera move a→b free of solid geometry?
//
// What counts as solid: visible, non-skinned meshes with an opaque (or alpha >= 0.6) depth-writing material.
// Cut-out foliage (alphaTest), glowing strands (aVine), particles, water and anything with userData.noCameraClip
// are ignored, so the camera may pass through leaves but never through wood or stone.
import * as THREE from 'three';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree, type MeshBVH } from 'three-mesh-bvh';

let installed = false;
/** Patch three.js so any Mesh with a boundsTree raycasts through its BVH (others fall back to the normal path). */
export function installBVH() {
  if (installed) return;
  installed = true;
  const G = THREE.BufferGeometry.prototype as unknown as Record<string, unknown>;
  G.computeBoundsTree = computeBoundsTree;
  G.disposeBoundsTree = disposeBoundsTree;
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
}

type AnyGeo = THREE.BufferGeometry & { boundsTree?: unknown; computeBoundsTree?: (o?: object) => void };

export interface BVHHit {
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3 | null;
  object: THREE.Object3D;
}

function solidMaterial(m: THREE.Material | THREE.Material[] | undefined): boolean {
  const mat = Array.isArray(m) ? m[0] : m;
  if (!mat) return false;
  if (mat.depthWrite === false) return false;
  if (mat.transparent && mat.opacity < 0.6) return false;
  if ((mat.alphaTest ?? 0) > 0) return false; // cut-out leaves / grass cards
  if ((mat as THREE.Material & { wireframe?: boolean }).wireframe) return false;
  return true;
}

/** Is this mesh something a camera must not pass through? */
export function isCameraSolid(o: THREE.Object3D): o is THREE.Mesh {
  const m = o as THREE.Mesh;
  if (!m.isMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return false;
  if (o.userData?.noCameraClip || o.userData?.isCharacter) return false;
  const g = m.geometry as AnyGeo | undefined;
  if (!g || !g.getAttribute('position')) return false;
  if (g.getAttribute('aVine')) return false;
  const tris = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  if (tris < 2) return false;
  return solidMaterial(m.material);
}

function worldVisible(o: THREE.Object3D | null): boolean {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

const _sphere = new THREE.Sphere();
const _lray = new THREE.Ray();
const _im = new THREE.Matrix4();
const _wm = new THREE.Matrix4();
const _inv = new THREE.Matrix4();
const _nm = new THREE.Matrix3();
const _hp = new THREE.Vector3();
const _v = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3();

export class CameraBVH {
  /** meshes that block cameras (rebuilt by build/refresh) */
  readonly solids: THREE.Mesh[] = [];
  private known = new WeakSet<THREE.Object3D>();
  private building: Promise<void> | null = null;
  /** total triangles indexed (for the perf overlay / budget checks) */
  triangles = 0;
  /** ms spent building so far */
  buildMs = 0;
  /** extra roots whose subtrees are never solid (the player, NPCs, held props) */
  readonly skip = new Set<THREE.Object3D>();

  constructor(readonly root: THREE.Object3D) {
    installBVH();
  }

  /** Index every solid mesh under the root (time-sliced: never blocks a frame for more than `sliceMs`). */
  build(sliceMs = 8): Promise<void> {
    if (this.building) return this.building;
    this.building = this.scan(sliceMs).finally(() => (this.building = null));
    return this.building;
  }
  /** Pick up meshes added since the last build (same as build; only new meshes cost anything). */
  refresh(sliceMs = 8) {
    return this.build(sliceMs);
  }

  private async scan(sliceMs: number) {
    const todo: THREE.Mesh[] = [];
    this.root.traverse((o) => {
      if (this.known.has(o)) return;
      if (isCameraSolid(o)) todo.push(o);
    });
    let t0 = performance.now();
    for (const m of todo) {
      if (this.known.has(m)) continue;
      this.known.add(m);
      const g = m.geometry as AnyGeo;
      const s = performance.now();
      if (!g.boundsTree) {
        try {
          // indirect: no copy/re-ordering of the index (less memory on iPads, geometry stays untouched)
          g.computeBoundsTree?.({ indirect: true, maxLeafTris: 12 });
        } catch {
          continue;
        }
      }
      if (!g.boundingSphere) g.computeBoundingSphere();
      const im = m as THREE.InstancedMesh;
      if (im.isInstancedMesh && !im.boundingSphere) im.computeBoundingSphere();
      this.solids.push(m);
      this.triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
      this.buildMs += performance.now() - s;
      if (performance.now() - t0 > sliceMs) {
        await nextFrame();
        t0 = performance.now();
      }
    }
    // forget meshes that left the scene
    for (let i = this.solids.length - 1; i >= 0; i--) {
      let p: THREE.Object3D | null = this.solids[i];
      while (p && p !== this.root) p = p.parent;
      if (!p) this.solids.splice(i, 1);
    }
  }

  private isSkipped(o: THREE.Object3D) {
    if (!this.skip.size) return false;
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (this.skip.has(p)) return true;
    return false;
  }

  // ---- broad phase -------------------------------------------------------------------------------------------
  // Each candidate is a mesh, or one instance of an InstancedMesh (forest trunks, village props). Instance world
  // spheres are cached and only recomputed when the instance matrices or the mesh's world matrix change.
  private instCache = new WeakMap<THREE.InstancedMesh, { ver: number; mw: Float32Array; s: Float32Array }>();
  private candMesh: THREE.Mesh[] = [];
  private candInst: number[] = [];

  private instSpheres(m: THREE.InstancedMesh): Float32Array {
    let c = this.instCache.get(m);
    const mw = m.matrixWorld.elements;
    let stale = !c || c.ver !== m.instanceMatrix.version || c.s.length !== m.count * 4;
    if (c && !stale) for (let k = 0; k < 16; k++) if (c.mw[k] !== mw[k]) { stale = true; break; }
    if (stale) {
      const gs = m.geometry.boundingSphere!;
      const s = new Float32Array(m.count * 4);
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, _im);
        _wm.multiplyMatrices(m.matrixWorld, _im);
        _sphere.copy(gs).applyMatrix4(_wm);
        s[i * 4] = _sphere.center.x; s[i * 4 + 1] = _sphere.center.y; s[i * 4 + 2] = _sphere.center.z; s[i * 4 + 3] = _sphere.radius;
      }
      c = { ver: m.instanceMatrix.version, mw: new Float32Array(mw), s };
      this.instCache.set(m, c);
    }
    return c!.s;
  }

  /** squared distance from point c to segment a→b (dir normalised, length len) */
  private static segDist2(cx: number, cy: number, cz: number, a: THREE.Vector3, dir: THREE.Vector3, len: number) {
    const t = Math.max(0, Math.min(len, (cx - a.x) * dir.x + (cy - a.y) * dir.y + (cz - a.z) * dir.z));
    const px = a.x + dir.x * t - cx, py = a.y + dir.y * t - cy, pz = a.z + dir.z * t - cz;
    return px * px + py * py + pz * pz;
  }

  /** collect meshes/instances whose bounds touch the capsule a→b (radius `margin`) */
  private gather(a: THREE.Vector3, dir: THREE.Vector3, len: number, margin: number) {
    this.candMesh.length = 0;
    this.candInst.length = 0;
    for (const m of this.solids) {
      const im = m as THREE.InstancedMesh;
      if (im.isInstancedMesh) {
        const s = this.instSpheres(im);
        for (let i = 0; i < im.count; i++) {
          const r = s[i * 4 + 3] + margin;
          if (CameraBVH.segDist2(s[i * 4], s[i * 4 + 1], s[i * 4 + 2], a, dir, len) <= r * r) {
            this.candMesh.push(m);
            this.candInst.push(i);
          }
        }
      } else {
        _sphere.copy(m.geometry.boundingSphere!).applyMatrix4(m.matrixWorld);
        const r = _sphere.radius + margin;
        if (CameraBVH.segDist2(_sphere.center.x, _sphere.center.y, _sphere.center.z, a, dir, len) <= r * r) {
          this.candMesh.push(m);
          this.candInst.push(-1);
        }
      }
    }
  }

  // ---- narrow phase ------------------------------------------------------------------------------------------
  private narrow(origin: THREE.Vector3, dir: THREE.Vector3, far: number, near: number): BVHHit | null {
    let best: BVHHit | null = null;
    let bestT = far;
    for (let k = 0; k < this.candMesh.length; k++) {
      const m = this.candMesh[k];
      const inst = this.candInst[k];
      if (!worldVisible(m) || this.isSkipped(m)) continue;
      const bvh = (m.geometry as AnyGeo & { boundsTree?: MeshBVH }).boundsTree;
      if (inst >= 0) {
        (m as THREE.InstancedMesh).getMatrixAt(inst, _im);
        _wm.multiplyMatrices(m.matrixWorld, _im);
      } else _wm.copy(m.matrixWorld);
      _inv.copy(_wm).invert();
      _lray.origin.copy(origin).applyMatrix4(_inv);
      _lray.direction.copy(dir).transformDirection(_inv);
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material;
      let lp: THREE.Vector3 | null = null;
      let ln: THREE.Vector3 | null = null;
      if (bvh) {
        const h = bvh.raycastFirst(_lray, mat.side ?? THREE.FrontSide);
        if (h) {
          lp = h.point;
          ln = h.face?.normal ?? null;
        }
      } else continue;
      if (!lp) continue;
      _hp.copy(lp).applyMatrix4(_wm);
      const t = _v.copy(_hp).sub(origin).dot(dir);
      if (t < near || t > bestT) continue;
      bestT = t;
      let normal: THREE.Vector3 | null = null;
      if (ln) normal = ln.clone().applyMatrix3(_nm.getNormalMatrix(_wm)).normalize();
      best = { distance: t, point: _hp.clone(), normal, object: m };
    }
    return best;
  }

  /** First solid hit along a ray (origin + dir, dir normalised), up to `far`. */
  ray(origin: THREE.Vector3, dir: THREE.Vector3, far: number, near = 0): BVHHit | null {
    this.gather(origin, dir, far, 0);
    if (!this.candMesh.length) return null;
    return this.narrow(origin, dir, far, near);
  }

  /**
   * Spring arm: how far from `pivot` toward `desired` a camera of `radius` can sit without its near plane entering
   * solid geometry. One broad phase for the whole arm, then a centre ray plus four rays offset by `radius`
   * (a cheap sphere cast). Returns a distance in [0, |desired - pivot|].
   */
  arm(pivot: THREE.Vector3, desired: THREE.Vector3, radius = 0.3): number {
    _dir.copy(desired).sub(pivot);
    const len = _dir.length();
    if (len < 1e-4) return 0;
    _dir.divideScalar(len);
    this.gather(pivot, _dir, len + radius, radius);
    if (!this.candMesh.length) return len;
    _side.crossVectors(_dir, Math.abs(_dir.y) > 0.95 ? _v.set(1, 0, 0) : _v.set(0, 1, 0)).normalize();
    _up.crossVectors(_side, _dir).normalize();
    let best = len;
    for (const [sx, sy] of ARM_OFFS) {
      _a.copy(pivot).addScaledVector(_side, sx * radius * 0.7).addScaledVector(_up, sy * radius * 0.7);
      const h = this.narrow(_a, _dir, best + radius, 0);
      if (h) best = Math.min(best, Math.max(0, h.distance - radius));
    }
    return best;
  }

  /** True if a camera of `radius` can travel in a straight line from a to b without passing through geometry. */
  pathClear(a: THREE.Vector3, b: THREE.Vector3, radius = 0.25): boolean {
    _b.copy(b).sub(a);
    const len = _b.length();
    if (len < 1e-4) return true;
    return this.arm(a, b, radius) >= len - 1e-3;
  }
}

const ARM_OFFS: [number, number][] = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];

const byRoot = new WeakMap<THREE.Object3D, CameraBVH>();
/** The camera BVH for a scene (one per root, created on first use). */
export function getCameraBVH(root: THREE.Object3D): CameraBVH {
  let b = byRoot.get(root);
  if (!b) byRoot.set(root, (b = new CameraBVH(root)));
  return b;
}
