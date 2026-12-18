// CANYON WATER: assembles the river (flow field + wave sim + surface), the waterfall and the floaters,
// and exposes the water API used by gameplay/story:
//   world.water.disturb(pos, radius, strength)  splash/ripple (strength ~ splash height in metres)
//   world.water.heightAt(x, z)                   CPU estimate of the surface height (no GPU readback)
//   world.water.flowAt(x, z, out?)               current velocity (m/s, world xz)
//   world.water.depthAt(x, z)                    water depth over the river bed (0 = dry)
//   world.water.track(object)                    feet of a character: wakes + ripples while wading
// Characters made through world.createCharacter are tracked automatically.
import * as THREE from 'three';
import { clamp } from '../../../core/math';
import type { QualitySettings } from '../../../core/quality';
import { canyonCenterX } from '../../layout';
import { RIVER_SURFACE } from '../terrain';
import { Floaters } from './floaters';
import { RF, RiverField } from './riverField';
import { buildRiverSurface, type RiverSurface } from './riverSurface';
import { buildWaterfall, type Waterfall } from './waterfall';
import { SIM_SIZE, WaveSim, type Disturbance } from './waveSim';

export { buildRiverRocks, riverRocks } from './rocks';

export interface WaterApi {
  readonly surfaceY: number;
  disturb(pos: { x: number; z: number }, radius: number, strength: number): void;
  heightAt(x: number, z: number): number;
  flowAt(x: number, z: number, out?: THREE.Vector2): THREE.Vector2;
  depthAt(x: number, z: number): number;
  track(obj: THREE.Object3D): () => void;
}

interface Ring {
  x: number;
  z: number;
  r: number;
  s: number;
  t0: number;
}

interface Tracked {
  obj: THREE.Object3D;
  prev: THREE.Vector3;
  has: boolean;
  idle: number;
  ringAcc: number;
  ringT: number;
  stride: number;
}

const RING_SPEED = 1.6;
const MAX_RINGS = 24;

export class CanyonWater implements WaterApi {
  readonly group = new THREE.Group();
  readonly surfaceY = RIVER_SURFACE;
  readonly field: RiverField;
  readonly waterfallBase: THREE.Vector3;
  readonly waterfallTop: THREE.Vector3;
  /** exposed for debugging / timing probes */
  sim: WaveSim | null = null;
  private surface: RiverSurface;
  private fall: Waterfall;
  private floaters: Floaters;
  private queue: Disturbance[] = [];
  private frameSources: Disturbance[] = [];
  private rings: Ring[] = [];
  private tracked: Tracked[] = [];
  private waders: THREE.Vector3[] = [];
  private plunge = new THREE.Vector4();
  private time = 0;
  private srcDt = 0;
  private focus = new THREE.Vector2();
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private v2 = new THREE.Vector2();
  private enabled = true;

  constructor(q: QualitySettings, private renderer: THREE.WebGLRenderer) {
    this.group.name = 'canyonWater';
    this.field = new RiverField();
    this.fall = buildWaterfall(q);
    this.plunge.set(this.fall.land.x, this.fall.land.z, 2.6, 1);
    this.surface = buildRiverSurface(q, this.field, this.plunge);
    this.floaters = new Floaters(q, this);
    this.group.add(this.surface.mesh, this.fall.group, this.floaters.mesh);
    this.sim = new WaveSim(renderer, q, this.field);
    this.waterfallBase = new THREE.Vector3(this.fall.top.x - 3, RIVER_SURFACE, this.fall.top.z);
    this.waterfallTop = this.fall.top.clone();
  }

  // ------------------------------------------------------------------ API
  disturb(pos: { x: number; z: number }, radius: number, strength: number) {
    this.queue.push({ x: pos.x, z: pos.z, r: Math.max(0.15, radius), s: strength });
    if (Math.abs(strength) > 0.004) this.addRing(pos.x, pos.z, radius, strength);
  }

  depthAt(x: number, z: number) {
    return this.field.sample(this.field.depth, x, z);
  }

  flowAt(x: number, z: number, out = new THREE.Vector2()) {
    return out.set(this.field.sample(this.field.flowX, x, z), this.field.sample(this.field.flowZ, x, z));
  }

  heightAt(x: number, z: number) {
    const t = this.time;
    let h = RIVER_SURFACE + this.field.standingWave(x, z);
    // gentle swell
    h += 0.006 * Math.sin(0.9 * x + 1.3 * t) * Math.cos(0.7 * z - 1.1 * t);
    // expanding rings from recent splashes and wading (matches the sim's ripple speed)
    for (const r of this.rings) {
      const age = t - r.t0;
      const rho = RING_SPEED * age;
      const d = Math.hypot(x - r.x, z - r.z) - rho;
      const w = r.r + 0.25;
      if (Math.abs(d) > w * 3) continue;
      h += (r.s * Math.exp(-age * 1.1) * Math.exp(-(d * d) / (w * w)) * Math.cos(d * 5)) / (1 + rho * 0.8);
    }
    return h;
  }

  track(obj: THREE.Object3D) {
    const tr: Tracked = { obj, prev: new THREE.Vector3(), has: false, idle: 0, ringAcc: 0, ringT: 0, stride: 0 };
    this.tracked.push(tr);
    return () => {
      const i = this.tracked.indexOf(tr);
      if (i >= 0) this.tracked.splice(i, 1);
    };
  }

  /** A/B switch for timing (hides everything and stops the sim) */
  setEnabled(on: boolean) {
    this.enabled = on;
    this.group.visible = on;
  }

  setQuality(q: QualitySettings) {
    this.sim?.dispose();
    this.sim = new WaveSim(this.renderer, q, this.field);
    this.group.remove(this.surface.mesh);
    this.surface.dispose();
    this.surface = buildRiverSurface(q, this.field, this.plunge);
    this.group.add(this.surface.mesh);
  }

  private addRing(x: number, z: number, r: number, s: number) {
    if (this.rings.length >= MAX_RINGS) this.rings.shift();
    this.rings.push({ x, z, r, s, t0: this.time });
  }

  // ------------------------------------------------------------------ per frame
  update(dt: number, cam: THREE.Camera, drawingBufferHeight: number) {
    this.time += dt;
    if (!this.enabled) return;
    const t = this.time;
    while (this.rings.length && t - this.rings[0].t0 > 3.5) this.rings.shift();

    // where to run the sim: just ahead of the camera, over the water
    const cp = cam.getWorldPosition(this.tmp);
    const fw = cam.getWorldDirection(this.tmp2);
    const height = cp.y - RIVER_SURFACE;
    fw.y = 0;
    if (fw.lengthSq() < 1e-6) fw.set(0, 0, 1);
    fw.normalize();
    const ahead = clamp(8 + height * 0.3, 6, 18);
    let fz = cp.z + fw.z * ahead;
    const cxz = canyonCenterX(fz);
    const fx = clamp(cp.x + fw.x * ahead, cxz - 16, cxz + 22);
    fz = clamp(fz, RF.Z0 + 30, RF.Z1 - 30);
    this.focus.set(fx, fz);
    const nearRiver = Math.abs(cp.x - canyonCenterX(cp.z)) < 70 && cp.z > RF.Z0 && cp.z < RF.Z1;
    const simOn = nearRiver && height < 60 && height > -3;

    // sources this frame: explicit disturbances first, then waders, then the plunge pool
    // (only on frames the sim steps: at 120 fps or with the 30 Hz 'low' sim, other frames would lose them)
    const src = this.frameSources;
    src.length = 0;
    this.srcDt = Math.min(0.1, this.srcDt + dt);
    const emit = simOn && !!this.sim?.willStep(dt);
    const sdt = this.srcDt;
    if (emit) {
      this.srcDt = 0;
      for (const d of this.queue) src.push(d);
      this.waders.length = 0;
      for (const tr of this.tracked) this.wade(tr, sdt, src);
    } else if (!simOn) this.waders.length = 0;
    if (emit || !simOn) this.queue.length = 0;
    const L = this.fall.land;
    if (emit && Math.abs(L.x - fx) < SIM_SIZE * 0.6 && Math.abs(L.z - fz) < SIM_SIZE * 0.6) {
      const push = (RING_SPEED * sdt) / 0.65; // continuous source: share of the peak height per step
      for (let i = 0; i < 2; i++) {
        const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * 1.8;
        src.push({ x: L.x + Math.cos(a) * r, z: L.z + Math.sin(a) * r, r: 0.45 + Math.random() * 0.4, s: (Math.random() < 0.5 ? -1 : 1) * 0.1 * push });
      }
    }

    const sim = this.sim;
    if (sim) {
      sim.update(dt, simOn ? this.focus : null, src);
      this.surface.setSim(sim.surfaceTexture, sim.origin, SIM_SIZE, sim.strength);
    }
    this.floaters.update(dt, t, nearRiver && height < 45 ? this.focus : null, this.waders);
    const proj = (cam as THREE.PerspectiveCamera).projectionMatrix.elements[5];
    this.fall.setPointScale((drawingBufferHeight * proj) / 2);
  }

  /** wakes and ripples from a character's feet while they wade */
  private wade(tr: Tracked, dt: number, out: Disturbance[]) {
    if (!tr.obj.parent) return;
    const p = tr.obj.getWorldPosition(this.tmp2);
    const depth = this.depthAt(p.x, p.z);
    const inWater = depth > 0.05 && p.y < RIVER_SURFACE + 0.25 && p.y > RIVER_SURFACE - 1.6;
    if (!tr.has || dt <= 0) {
      tr.prev.copy(p);
      tr.has = true;
      return;
    }
    const vx = (p.x - tr.prev.x) / dt, vz = (p.z - tr.prev.z) / dt;
    tr.prev.copy(p);
    if (!inWater) return;
    this.waders.push(p.clone());
    let sp = Math.hypot(vx, vz);
    if (sp > 10) sp = 0; // teleported
    if (sp > 0.15) {
      const dx = vx / sp, dz = vz / sp;
      // target heights (m); the share per step keeps them the same at any sim rate
      const A = 0.022 + 0.022 * Math.min(sp, 3);
      const push = (RING_SPEED * dt) / 0.3;
      // bow wave pushed ahead of the shins, trough behind
      out.push({ x: p.x + dx * 0.3, z: p.z + dz * 0.3, r: 0.3, s: A * push });
      out.push({ x: p.x - dx * 0.28, z: p.z - dz * 0.28, r: 0.34, s: -0.6 * A * push });
      // each stride: a leg lifting out and plunging back in
      tr.stride += dt * sp * 1.4;
      if (tr.stride > 1) {
        tr.stride -= 1;
        const side = Math.random() < 0.5 ? -1 : 1;
        out.push({ x: p.x - dz * 0.16 * side + dx * 0.2, z: p.z + dx * 0.16 * side + dz * 0.2, r: 0.22, s: 0.04 });
      }
      tr.ringAcc = Math.max(tr.ringAcc, A * 0.4);
      tr.idle = 0;
    } else {
      // standing: small rings as weight shifts
      tr.idle += dt;
      if (tr.idle > 0.9) {
        tr.idle = 0;
        out.push({ x: p.x, z: p.z, r: 0.3, s: 0.012 });
        tr.ringAcc = 0.006;
      }
    }
    tr.ringT += dt;
    if (tr.ringT > 0.4) {
      tr.ringT = 0;
      if (tr.ringAcc > 0.005) this.addRing(p.x, p.z, 0.35, Math.min(0.04, tr.ringAcc));
      tr.ringAcc = 0;
    }
  }
}
