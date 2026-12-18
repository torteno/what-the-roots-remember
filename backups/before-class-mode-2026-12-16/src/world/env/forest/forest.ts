// FOREST: hundreds of giant sequoias + younger firs around the village and out to the horizon.
// Placement avoids the canyon, the village clearing, VILLAGE.keepClear, paths and anything the
// hero agent registered in the collision world. Rendering is LOD'd per frame:
//   near  (full trunk w/ branches + crown)   -> frustum culled, no shadow casting
//   mid   (reduced trunk + crown)            -> frustum culled
//   far   (baked impostor billboards)        -> one draw call, includes the horizon forest
//   shadow proxies (mid geometry, layer 1)   -> trees inside the shadow camera's frustum only
import * as THREE from 'three';
import { CANYON, canyonCenterX, HOME_TREE, MOTHER_TREE, VILLAGE, WORLD_BOUNDS, normalAt } from '../../layout';
import { fbm2, mulberry32 } from '../../../core/math';
import type { QualitySettings } from '../../../core/quality';
import type { CollisionWorld } from '../../collision';
import { terrainHeight } from '../terrain';
import type { PathNetwork } from '../paths';
import { getBarkTextures, getFoliageTexture } from '../textures';
import { buildFir, buildSequoia, type TreeGeoms } from './treeGeometry';
import { sunDirection } from '../timeOfDay';
import { createBarkMaterial, createFoliageMaterial } from './materials';
import { bakeImpostorAtlas, createImpostorMaterial } from './impostors';
import { SHADOW_LAYER } from '../shadows';

interface Tree {
  x: number;
  y: number;
  z: number;
  s: number;
  v: number; // variant index
  tint: number;
  r: number; // bounding radius
  cy: number; // bounding centre height
  m: Float32Array; // instance matrix
  real: boolean; // has near/mid geometry (inside the world bounds)
}

interface Variant {
  near: TreeGeoms;
  mid: TreeGeoms;
  crownColor: THREE.Color;
  isFir: boolean;
}

class Bucket {
  trunk: THREE.InstancedMesh;
  crown: THREE.InstancedMesh;
  constructor(geo: TreeGeoms, trunkMat: THREE.Material, crownMat: THREE.Material, max: number, parent: THREE.Object3D, shadowProxy: boolean) {
    this.trunk = new THREE.InstancedMesh(geo.trunk, trunkMat, max);
    this.crown = new THREE.InstancedMesh(geo.crown, crownMat, max);
    for (const m of [this.trunk, this.crown]) {
      m.count = 0;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (shadowProxy) {
        m.layers.set(SHADOW_LAYER);
        m.castShadow = true;
      } else {
        m.receiveShadow = true;
        m.castShadow = false;
      }
      m.setColorAt(0, new THREE.Color(1, 1, 1));
      m.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      parent.add(m);
    }
  }
  write(list: Tree[], n: number) {
    const ta = this.trunk.instanceMatrix.array as Float32Array;
    const ca = this.crown.instanceMatrix.array as Float32Array;
    const tc = this.trunk.instanceColor!.array as Float32Array;
    const cc = this.crown.instanceColor!.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const t = list[i];
      ta.set(t.m, i * 16);
      ca.set(t.m, i * 16);
      tc[i * 3] = tc[i * 3 + 1] = tc[i * 3 + 2] = t.tint;
      cc[i * 3] = t.tint;
      cc[i * 3 + 1] = t.tint;
      cc[i * 3 + 2] = t.tint * 0.96;
    }
    this.trunk.count = this.crown.count = n;
    this.trunk.instanceMatrix.needsUpdate = this.crown.instanceMatrix.needsUpdate = true;
    this.trunk.instanceColor!.needsUpdate = this.crown.instanceColor!.needsUpdate = true;
  }
}

export class Forest {
  readonly group = new THREE.Group();
  private trees: Tree[] = [];
  private variants: Variant[] = [];
  private nearB: Bucket[] = [];
  private midB: Bucket[] = [];
  private proxyB: Bucket[] = [];
  private lists: Tree[][][] = []; // [lod][variant] -> trees
  private imp!: THREE.Mesh;
  private impOffset!: THREE.InstancedBufferAttribute;
  private impParams!: THREE.InstancedBufferAttribute;
  private frustum = new THREE.Frustum();
  private pm = new THREE.Matrix4();
  private sphere = new THREE.Sphere();
  private lastImpPos = new THREE.Vector3(1e9, 0, 0);
  private nearDist = 120;
  private midDist = 330;
  barkMat: THREE.MeshStandardMaterial;
  crownMats: THREE.MeshStandardMaterial[] = [];

  constructor(
    private q: QualitySettings,
    private collision: CollisionWorld,
    private paths: PathNetwork,
  ) {
    this.group.name = 'forest';
    this.barkMat = createBarkMaterial();
    const lod = q.level === 'low' ? 0.65 : q.level === 'medium' ? 1 : q.level === 'high' ? 1.35 : 1.6;
    this.nearDist = 115 * lod;
    this.midDist = 320 * lod;
  }

  /** Trees blocking the player (for collision registration by the caller) */
  get instances() {
    return this.trees;
  }

  build(renderer: THREE.WebGLRenderer) {
    const q = this.q;
    const foliage = getFoliageTexture();
    // ---- variants
    const seqH = [64, 80, 92];
    seqH.forEach((h, i) => {
      const near = buildSequoia({ height: h, baseRadius: h / 19, seed: 101 + i * 17, radial: 18, rings: 20, branches: true, clumps: 34, cardsPerClump: 7 });
      const mid = buildSequoia({ height: h, baseRadius: h / 19, seed: 101 + i * 17, radial: 8, rings: 7, branches: false, clumps: 26, cardsPerClump: 4 });
      this.variants.push({ near, mid, crownColor: new THREE.Color(0x5f7a4c), isFir: false });
    });
    [18, 30].forEach((h, i) => {
      const near = buildFir(h, 300 + i * 13, 9, 5);
      const mid = buildFir(h, 300 + i * 13, 6, 4);
      this.variants.push({ near, mid, crownColor: new THREE.Color(0x4e6e58), isFir: true });
    });
    for (const v of this.variants) {
      const m = createFoliageMaterial({ map: foliage, color: v.crownColor, alphaTest: 0.5, sway: v.isFir ? 0.35 : 0.9, translucency: 0.55 });
      this.crownMats.push(m);
    }

    // ---- placement
    this.place();

    // ---- buckets
    const nV = this.variants.length;
    const proxyTrunk = new THREE.MeshBasicMaterial();
    const proxyCrown = new THREE.MeshBasicMaterial({ map: foliage, alphaTest: 0.5, side: THREE.DoubleSide });
    const countV = new Array(nV).fill(0);
    for (const t of this.trees) if (t.real) countV[t.v]++;
    for (let v = 0; v < nV; v++) {
      const V = this.variants[v];
      this.nearB.push(new Bucket(V.near, this.barkMat, this.crownMats[v], countV[v] + 1, this.group, false));
      this.midB.push(new Bucket(V.mid, this.barkMat, this.crownMats[v], countV[v] + 1, this.group, false));
      this.proxyB.push(new Bucket(V.mid, proxyTrunk, proxyCrown, countV[v] + 1, this.group, true));
    }
    for (let l = 0; l < 3; l++) this.lists.push(Array.from({ length: nV }, () => []));

    // ---- impostors
    const albedoTrunk = new THREE.MeshBasicMaterial({ map: getBarkTextures().map, color: 0xb08a7a });
    const sizes: THREE.Vector2[] = [];
    const bake = this.variants.map((v, i) => {
      const w = (v.near.radius + 2) * 2.3;
      sizes.push(new THREE.Vector2(w, v.near.height * 1.02));
      return {
        trunk: v.near.trunk,
        crown: v.near.crown,
        trunkMat: albedoTrunk,
        crownMat: new THREE.MeshBasicMaterial({ map: foliage, color: v.crownColor, alphaTest: 0.5, side: THREE.DoubleSide }),
        width: w,
        height: v.near.height * 1.02,
      };
    });
    const atlas = bakeImpostorAtlas(renderer, bake, foliage);
    const quad = new THREE.PlaneGeometry(1, 1);
    quad.translate(0, 0.5, 0);
    const ig = new THREE.InstancedBufferGeometry();
    ig.index = quad.index;
    ig.setAttribute('position', quad.attributes.position);
    ig.setAttribute('uv', quad.attributes.uv);
    const max = this.trees.length;
    this.impOffset = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.impParams = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    ig.setAttribute('iOffset', this.impOffset);
    ig.setAttribute('iParams', this.impParams);
    ig.instanceCount = 0;
    this.imp = new THREE.Mesh(ig, createImpostorMaterial(atlas.albedo, atlas.normal, sizes));
    this.imp.frustumCulled = false;
    this.imp.name = 'treeImpostors';
    this.group.add(this.imp);
    void q;
  }

  private ok(x: number, z: number, clear: number): boolean {
    const r = Math.hypot(x, z);
    if (r < Forest.VILLAGE_CLEAR) return false;
    for (const [cx, cz, cr] of VILLAGE.keepClear) if (Math.hypot(x - cx, z - cz) < cr + clear) return false;
    if (Math.hypot(x - HOME_TREE.pos.x, z - HOME_TREE.pos.z) < 30) return false;
    if (Math.abs(x - canyonCenterX(z)) < CANYON.topHalfWidth + 10) return false;
    if (this.paths.pathAt(x, z) > 0.04) return false;
    // hero structures (huts, village trees, stairs...) registered as blockers
    const p = { x, y: terrainHeight(x, z), z };
    this.collision.collide(p, clear);
    if (Math.abs(p.x - x) + Math.abs(p.z - z) > 0.01) return false;
    return true;
  }

  /**
   * Camera space around the village. The menu backdrop, the opening and the classroom projector all
   * orbit the Mother Tree (rings at r 96/118/140/150/190, heights 16-64 m), so inside ORBIT_ZONE only
   * low firs are allowed (tops under ~14 m), never on a camera ring. The village (hut ring r 26-78)
   * plus a margin stays completely free of forest trees.
   */
  static readonly VILLAGE_CLEAR = 95;
  static readonly ORBIT_ZONE = 205;
  private static readonly CAMERA_RINGS = [96, 118, 140, 150, 190];

  private onCameraRing(r: number, margin: number): boolean {
    for (const cr of Forest.CAMERA_RINGS) if (Math.abs(r - cr) < margin) return true;
    return false;
  }

  /** Opening title camera: opposite the 6.8h sun, ~205-265 m out, looking up at the crown. */
  private inTitleCorridor(x: number, z: number, crown: number): boolean {
    const s = sunDirection(6.8);
    const az = Math.atan2(s.z, s.x);
    const ax = -Math.cos(az), az2 = -Math.sin(az);
    const along = x * ax + z * az2;
    const lat = Math.abs(-x * az2 + z * ax);
    return along > 195 && along < 275 && lat < crown + 6;
  }

  private place() {
    const rnd = mulberry32(8080);
    const add = (x: number, z: number, v: number, s: number, real: boolean) => {
      const V = this.variants[v];
      const y = terrainHeight(x, z) - 0.6 * s;
      const rot = rnd() * Math.PI * 2;
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot),
        new THREE.Vector3(s, s, s),
      );
      const H = V.near.height * s;
      this.trees.push({
        x, y, z, s, v,
        tint: 0.82 + rnd() * 0.3,
        r: Math.max(H * 0.55, V.near.radius * s),
        cy: y + H * 0.5,
        m: new Float32Array(m.elements),
        real,
      });
    };
    const nrm = new THREE.Vector3();
    const B = WORLD_BOUNDS;
    // giant sequoias: jittered grid, clustered into groves by noise
    const SP = 23 / Math.sqrt(Math.max(0.5, Math.min(1.2, this.q.density + 0.35)));
    for (let z = -1150; z < 1150; z += SP)
      for (let x = -1150; x < 1250; x += SP) {
        const px = x + (rnd() - 0.5) * SP * 0.9, pz = z + (rnd() - 0.5) * SP * 0.9;
        const inB = px > B.minX + 10 && px < B.maxX - 10 && pz > B.minZ + 10 && pz < B.maxZ - 10;
        const far = !inB;
        if (far && rnd() < 0.45) continue; // horizon forest is thinner (saves fill)
        const grove = fbm2(px / 260, pz / 260, 3);
        if (grove < -0.12 + rnd() * 0.25) continue;
        normalAt(px, pz, nrm);
        const h = terrainHeight(px, pz);
        const east = px > canyonCenterX(pz);
        if (nrm.y < 0.82 || h > 150) continue;
        if (east && rnd() < 0.65) continue;
        if (!this.ok(px, pz, 6)) continue;
        if (Math.hypot(px, pz) > 1250) continue;
        // giants stay outside the camera orbit zone and off the title camera's line of sight
        if (Math.hypot(px, pz) < Forest.ORBIT_ZONE + 12 || this.inTitleCorridor(px, pz, 16)) continue;
        add(px, pz, Math.floor(rnd() * 3), 0.72 + rnd() * 0.42, !far);
      }
    // younger firs fill gaps; more on the eastern plateau and the canyon rim
    const SF = 15 / Math.sqrt(Math.max(0.5, Math.min(1.2, this.q.density + 0.35)));
    for (let z = -1000; z < 1000; z += SF)
      for (let x = -1000; x < 1150; x += SF) {
        const px = x + (rnd() - 0.5) * SF, pz = z + (rnd() - 0.5) * SF;
        const inB = px > B.minX && px < B.maxX && pz > B.minZ && pz < B.maxZ;
        if (!inB && rnd() < 0.7) continue;
        if (rnd() < 0.55) continue;
        normalAt(px, pz, nrm);
        if (nrm.y < 0.72 || terrainHeight(px, pz) > 175) continue;
        if (!this.ok(px, pz, 2.5)) continue;
        const fr = Math.hypot(px, pz);
        const inOrbit = fr < Forest.ORBIT_ZONE + 6;
        if (fr < Forest.VILLAGE_CLEAR) continue;
        if (inOrbit && (rnd() < 0.6 || this.onCameraRing(fr, 9))) continue;
        // keep fir trunks clear of sequoia trunks
        let clash = false;
        for (let i = this.trees.length - 1; i >= 0 && i > this.trees.length - 400; i--) {
          const t = this.trees[i];
          if (!this.variants[t.v].isFir && Math.abs(t.x - px) < 9 && Math.abs(t.z - pz) < 9) {
            clash = true;
            break;
          }
        }
        if (clash) continue;
        let fv = 3 + (rnd() < 0.5 ? 0 : 1);
        let fs = 0.6 + rnd() * 0.7;
        if (inOrbit || this.inTitleCorridor(px, pz, 6)) {
          // only low firs under the orbiting cameras (tops below ~14 m)
          fv = 3;
          fs = Math.min(fs, 0.75);
        }
        add(px, pz, fv, fs, inB);
      }
  }

  /** Register trunk blockers so the player can't walk through trees. */
  registerCollision() {
    for (const t of this.trees) {
      if (!t.real) continue;
      const V = this.variants[t.v];
      const r = V.isFir ? 0.5 * t.s : (V.near.height / 19) * t.s * 1.25;
      this.collision.addBlocker({ kind: 'circle', x: t.x, z: t.z, r, y0: t.y - 2, y1: t.y + 40, tag: 'forest' });
    }
  }

  update(cam: THREE.PerspectiveCamera, shadowCam: THREE.Camera | null) {
    cam.updateMatrixWorld();
    this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pm);
    const cp = cam.position;
    const nV = this.variants.length;
    for (const L of this.lists) for (const a of L) a.length = 0;
    const near2 = this.nearDist ** 2, mid2 = this.midDist ** 2;
    const updImp = cp.distanceToSquared(this.lastImpPos) > 64;
    let ni = 0;
    const off = this.impOffset.array as Float32Array;
    const par = this.impParams.array as Float32Array;
    // shadow frustum
    let sf: THREE.Frustum | null = null;
    if (shadowCam) {
      this.pm.multiplyMatrices(shadowCam.projectionMatrix, shadowCam.matrixWorldInverse);
      sf = new THREE.Frustum().setFromProjectionMatrix(this.pm);
    }
    for (const t of this.trees) {
      const dx = t.x - cp.x, dz = t.z - cp.z;
      const d2 = dx * dx + dz * dz;
      this.sphere.center.set(t.x, t.cy, t.z);
      this.sphere.radius = t.r;
      if (t.real && d2 < mid2) {
        if (this.frustum.intersectsSphere(this.sphere)) this.lists[d2 < near2 ? 0 : 1][t.v].push(t);
        if (sf && sf.intersectsSphere(this.sphere)) this.lists[2][t.v].push(t);
      } else if (updImp) {
        off[ni * 3] = t.x;
        off[ni * 3 + 1] = t.y;
        off[ni * 3 + 2] = t.z;
        par[ni * 4] = t.s;
        par[ni * 4 + 1] = t.v;
        par[ni * 4 + 2] = t.tint;
        ni++;
      }
    }
    for (let v = 0; v < nV; v++) {
      this.nearB[v].write(this.lists[0][v], this.lists[0][v].length);
      this.midB[v].write(this.lists[1][v], this.lists[1][v].length);
      this.proxyB[v].write(this.lists[2][v], this.lists[2][v].length);
    }
    if (updImp) {
      this.lastImpPos.copy(cp);
      const g = this.imp.geometry as THREE.InstancedBufferGeometry;
      g.instanceCount = ni;
      this.impOffset.needsUpdate = true;
      this.impParams.needsUpdate = true;
    }
  }

  setShadows(on: boolean) {
    for (const b of this.proxyB) b.trunk.visible = b.crown.visible = on;
  }
}
