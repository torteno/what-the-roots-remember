// FLOATERS: leaves and twigs drifting on the river near the camera (silver petals as corruption
// rises). CPU-advected through the baked flow field, so they speed through the narrows, swing around
// rocks and get caught circling in the eddies behind them; they bob on the analytic wave height and
// are nudged aside by anyone wading.
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import type { QualitySettings } from '../../../core/quality';
import { canyonCenterX } from '../../layout';
import { U } from '../../uniforms';
import { FLOW_SIGN } from './riverField';

export interface FloaterHost {
  flowAt(x: number, z: number, out: THREE.Vector2): THREE.Vector2;
  depthAt(x: number, z: number): number;
  heightAt(x: number, z: number): number;
}

const LEAF_COLS = [0x6b5a2e, 0x7d5a2a, 0x4f5a2a, 0x8a6a34, 0x5e4a2c];
const TWIG_COL = 0x4a3d30;
const SILVER = new THREE.Color(0xcfd8e2);

/** a small bent leaf blade (unit length along +z) */
function leafGeometry() {
  const g = new THREE.BufferGeometry();
  // midrib raised slightly so it reads as a cupped leaf, not a flat card
  const v = [0, 0.012, -0.5, -0.32, 0, 0.02, 0, 0.03, 0.02, 0.32, 0, 0.02, 0, 0.008, 0.5];
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex([0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 3]);
  g.computeVertexNormals();
  return g;
}

interface F {
  x: number;
  z: number;
  yaw: number;
  spin: number;
  phase: number;
  twig: boolean;
  scale: number;
  stuck: number;
  baseCol: THREE.Color;
}

export class Floaters {
  readonly mesh: THREE.InstancedMesh;
  private items: F[] = [];
  private rnd = mulberry32(919);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  private v = new THREE.Vector2();
  private col = new THREE.Color();
  private lastC = -1;
  private seeded = false;

  constructor(q: QualitySettings, private host: FloaterHost) {
    const n = q.level === 'low' ? 24 : q.level === 'medium' ? 36 : q.level === 'high' ? 48 : 64;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0, side: THREE.DoubleSide });
    this.mesh = new THREE.InstancedMesh(leafGeometry(), mat, n);
    this.mesh.name = 'riverFloaters';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    for (let i = 0; i < n; i++) {
      const twig = i % 5 === 0;
      const c = new THREE.Color(twig ? TWIG_COL : LEAF_COLS[i % LEAF_COLS.length]);
      this.items.push({ x: 0, z: 0, yaw: 0, spin: 0, phase: this.rnd() * 6.28, twig, scale: twig ? 0.5 + this.rnd() * 0.4 : 0.09 + this.rnd() * 0.07, stuck: 0, baseCol: c });
      this.mesh.setColorAt(i, c);
    }
  }

  /** put a floater somewhere on the water around (or upstream of) the focus */
  private spawn(f: F, fx: number, fz: number, upstreamOnly: boolean) {
    for (let tries = 0; tries < 12; tries++) {
      const along = upstreamOnly ? -FLOW_SIGN * (14 + this.rnd() * 14) : (this.rnd() - 0.5) * 50;
      const z = fz + along;
      const x = canyonCenterX(z) + (this.rnd() - 0.5) * 16;
      if (this.host.depthAt(x, z) > 0.15) {
        f.x = x;
        f.z = z;
        f.yaw = this.rnd() * 6.28;
        f.spin = (this.rnd() - 0.5) * 0.6;
        f.stuck = 0;
        return;
      }
    }
  }

  /**
   * @param focus world xz the floaters gather around (null = hide)
   * @param waders feet positions of characters in the water (they push floaters aside)
   */
  update(dt: number, t: number, focus: THREE.Vector2 | null, waders: readonly THREE.Vector3[]) {
    this.mesh.visible = !!focus;
    if (!focus) {
      this.seeded = false;
      return;
    }
    if (!this.seeded) {
      for (const f of this.items) this.spawn(f, focus.x, focus.y, false);
      this.seeded = true;
    }
    const h = this.host;
    const v = this.v;
    for (let i = 0; i < this.items.length; i++) {
      const f = this.items[i];
      // eddies: spin with the local vorticity (curl of the flow)
      const e = 0.6;
      const dvzdx = h.flowAt(f.x + e, f.z, v).y - h.flowAt(f.x - e, f.z, v).y;
      const dvxdz = h.flowAt(f.x, f.z + e, v).x - h.flowAt(f.x, f.z - e, v).x;
      const curl = (dvzdx - dvxdz) / (2 * e);
      h.flowAt(f.x, f.z, v);
      let vx = v.x, vz = v.y;
      // a little wind drift + wander so they never move in lockstep
      vx += Math.sin(t * 0.7 + f.phase) * 0.04;
      vz += Math.cos(t * 0.5 + f.phase * 1.3) * 0.04;
      for (const w of waders) {
        const dx = f.x - w.x, dz = f.z - w.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 1.0 && d2 > 1e-4) {
          const k = ((1 - Math.sqrt(d2)) * 2.2) / Math.sqrt(d2);
          vx += dx * k;
          vz += dz * k;
        }
      }
      f.x += vx * dt;
      f.z += vz * dt;
      // twigs line up with the current, leaves turn freely
      const target = Math.atan2(vx, vz);
      f.yaw += (curl * -0.5 + f.spin * (f.twig ? 0.2 : 1)) * dt;
      if (f.twig) f.yaw += Math.sin(target - f.yaw) * Math.min(1, dt * 1.5);
      const sp = Math.hypot(vx, vz);
      f.stuck = h.depthAt(f.x, f.z) < 0.04 || sp < 0.03 ? f.stuck + dt : Math.max(0, f.stuck - dt);
      const far = Math.abs(f.z - focus.y) > 30 || Math.abs(f.x - focus.x) > 34;
      if (far || f.stuck > 6) this.spawn(f, focus.x, focus.y, !far || this.rnd() < 0.7);
      const y = h.heightAt(f.x, f.z) + 0.012 + Math.sin(t * 2.1 + f.phase) * 0.008;
      this.e.set(Math.sin(t * 1.7 + f.phase) * 0.12, f.yaw, Math.cos(t * 1.3 + f.phase) * 0.12);
      const sc = f.twig ? this.s.set(0.05, 0.05, f.scale) : this.s.set(f.scale * 0.8, f.scale, f.scale);
      this.m.compose(this.p.set(f.x, y, f.z), this.q.setFromEuler(this.e), sc);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    // corruption: more and more of the leaves become silver petals
    const c = U.uCorruption.value;
    if (Math.abs(c - this.lastC) > 0.02) {
      this.lastC = c;
      for (let i = 0; i < this.items.length; i++) {
        const f = this.items[i];
        const silver = !f.twig && (i * 0.618) % 1 < (c - 0.35) * 1.4;
        this.mesh.setColorAt(i, silver ? SILVER : this.col.copy(f.baseCol));
      }
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }
}
