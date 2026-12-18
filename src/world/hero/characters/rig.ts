// CharacterRig implementation: one SkinnedMesh per character (1 draw call), procedural poses with
// 0.25 s cross-fades, head look-at, cloth hem / tail secondary motion, cane planting, glow.
import * as THREE from 'three';
import type { CharacterKind, CharacterOptions, CharacterPose, CharacterRig } from '../../types';
import { POSES, smooth, type AnimCtx } from './anim';
import { bindLayout, buildBodyGeometry } from './build';
import { createCharacterMaterial, type CharUniforms } from './material';
import { B, BONE_COUNT, HEM_COUNT, makeSpec, P_CARRY, P_HX, P_HY, P_HZ, POSE_LEN, type CharacterSpec } from './spec';

const FADE = 0.25;
const TAU = Math.PI * 2;

interface GeoEntry {
  geo: THREE.BufferGeometry;
  refs: number;
}
const geoCache = new Map<string, GeoEntry>();

function acquireGeometry(spec: CharacterSpec, detail: number): { geo: THREE.BufferGeometry; key: string } {
  const key = `${spec.kind}:${spec.seed}:${detail}`;
  let e = geoCache.get(key);
  if (!e) {
    e = { geo: buildBodyGeometry(spec, detail), refs: 0 };
    geoCache.set(key, e);
  }
  e.refs++;
  return { geo: e.geo, key };
}
function releaseGeometry(key: string) {
  const e = geoCache.get(key);
  if (!e) return;
  if (--e.refs <= 0) {
    e.geo.dispose();
    geoCache.delete(key);
  }
}

interface Layer {
  pose: CharacterPose;
  w: number;
  lt: number;
  buf: Float32Array;
}

export type BoneName = 'hips' | 'spine' | 'chest' | 'neck' | 'head' | 'handL' | 'handR' | 'footL' | 'footR' | 'carry';

// secondary motion (cloak/hood hems, scarf tails, braids) runs on a fixed clock so stalls, dt spikes and
// slow devices can never feed the springs one huge step
const SEC_H = 1 / 60;
const SEC_MAX_STEPS = 4;
const MAX_SPEED = 9; // m/s, plausible character ground speed (input clamp)
const MAX_YAW_RATE = 6; // rad/s
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _e = new THREE.Euler();
const _down = new THREE.Vector3(0, -1, 0);

export class Rig implements CharacterRig {
  readonly object = new THREE.Group();
  readonly kind: CharacterKind;
  readonly spec: CharacterSpec;
  readonly mesh: THREE.SkinnedMesh;
  readonly bones: THREE.Bone[] = [];
  readonly uniforms: CharUniforms;
  /** true while update() fully animates (crowd LOD may skip) */
  private geoKey: string;
  private layers: Layer[] = [];
  private target: CharacterPose = 'idle';
  private final = new Float32Array(POSE_LEN);
  private ctx: AnimCtx;
  private v = 0;
  private lookTarget: THREE.Vector3 | null = null;
  private lookYaw = 0;
  private lookPitch = 0;
  private gazeYaw = 0;
  private gazePitch = 0;
  private gazeT = 0;
  private gazeTY = 0;
  private gazeTP = 0;
  private drag = new THREE.Vector2();
  private dragV = new THREE.Vector2();
  private prevPos = new THREE.Vector3();
  private prevYaw = 0;
  private hasPrev = false;
  private velLocal = new THREE.Vector3();
  private yawRate = 0;
  private primed = false;
  private secAcc = 0; // fixed-step accumulator (s)
  private dragPrev = new THREE.Vector2(); // spring state one step back, for render interpolation
  private dragOut = new THREE.Vector2();
  // motion measured since the last fixed step (local frame, unscaled units)
  private motAcc = new THREE.Vector3();
  private motYaw = 0;
  private motT = 0;
  private glow = 0;
  private hemDepth: number;
  private hemFlare: number;
  private bindPos: THREE.Vector3[] = [];
  private halo: THREE.Sprite | null = null;
  private openFront: boolean;

  constructor(opts: CharacterOptions, detail = 1) {
    this.kind = opts.kind;
    const seed = opts.seed ?? 1;
    const spec = (this.spec = makeSpec(opts.kind, seed, opts.scale));
    const { geo, key } = acquireGeometry(spec, detail);
    this.geoKey = key;
    const { material, uniforms } = createCharacterMaterial();
    this.uniforms = uniforms;
    if (spec.O.heart) uniforms.uHeart.value = 1;

    const { parent, abs } = bindLayout(spec);
    for (let b = 0; b < BONE_COUNT; b++) {
      const bone = new THREE.Bone();
      bone.name = `b${b}`;
      const p = parent[b];
      bone.position.copy(abs[b]);
      if (p >= 0) bone.position.sub(abs[p]);
      this.bindPos.push(bone.position.clone());
      this.bones.push(bone);
    }
    for (let b = 1; b < BONE_COUNT; b++) this.bones[parent[b]].add(this.bones[b]);
    const mesh = (this.mesh = new THREE.SkinnedMesh(geo, material));
    mesh.add(this.bones[0]);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(this.bones));
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 1.7);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    for (const b of this.bones) b.matrixAutoUpdate = false;
    // arms twist about their own long axis first (anatomical order)
    for (const b of [B.armL, B.armR]) this.bones[b].rotation.order = 'XZY';
    this.object.add(mesh);
    this.object.scale.setScalar(spec.scale);
    this.object.name = opts.name ?? `character:${opts.kind}`;

    const P = spec.P;
    const deepest = Math.min(spec.O.hemY, spec.O.over === 'cloak' ? 0.3 : spec.O.over === 'mantle' ? 0.42 : 9);
    this.hemDepth = Math.max(0.25, P.hipY - deepest);
    this.openFront = spec.O.over === 'cloak' || spec.O.over === 'mantle';
    this.hemFlare = Math.atan2(Math.max(0.02, spec.O.flare - P.hipR), P.hipY - spec.O.hemY);

    this.ctx = {
      t: (seed % 97) * 1.37,
      lt: 0,
      v: 0,
      phase: (seed * 0.137) % 1,
      run: 0,
      stride: 0,
      beta: 0.58,
      climbPhase: 0,
      sitH: 0.45,
      seed: ((seed * 9301 + 49297) % 233280) / 233280,
      P: spec.P,
      S: spec.S,
    };
    this.layers.push({ pose: 'idle', w: 1, lt: 0, buf: new Float32Array(POSE_LEN) });
    this.setGlow(0);
    if (spec.O.heart) {
      // soft violet aura round the heart flower: peeks around the silhouette when seen from behind
      const halo = (this.halo = new THREE.Sprite(haloMaterial()));
      halo.position.set(0.05, P.chestY + 0.06 - P.chestY, 0.1);
      halo.scale.setScalar(0.62);
      halo.renderOrder = 2;
      this.bones[B.chest].add(halo);
      halo.updateMatrix();
    }
    this.update(0, 0);
  }

  // ------------------------------------------------------------------------------- public API
  setPose(pose: CharacterPose) {
    if (!(pose in POSES)) return;
    if (pose === this.target) return;
    this.target = pose;
    const existing = this.layers.find((l) => l.pose === pose);
    if (!existing) this.layers.push({ pose, w: 0, lt: 0, buf: new Float32Array(POSE_LEN) });
    else existing.lt = 0;
  }

  get pose() {
    return this.target;
  }

  /** seat height (m, unscaled) used by the 'sit' pose: 0.45 bench (default), 0 = on the ground */
  setSitHeight(h: number) {
    this.ctx.sitH = h;
  }

  lookAt(target: THREE.Vector3 | null) {
    if (!target) this.lookTarget = null;
    else (this.lookTarget ??= new THREE.Vector3()).copy(target);
  }

  setGlow(v: number, color?: THREE.ColorRepresentation) {
    this.glow = Math.max(0, Math.min(1, v));
    this.uniforms.uGlow.value = this.glow;
    if (color !== undefined) this.uniforms.uGlowColor.value.set(color);
    const s = Math.max(1e-4, Math.min(1, this.glow * 5));
    for (const b of [B.wristL, B.wristR]) {
      this.bones[b].scale.setScalar(s);
      this.bones[b].updateMatrix();
    }
  }

  /** protagonist heart-flower glow (default 1) */
  setHeartGlow(v: number) {
    this.uniforms.uHeart.value = this.spec.O.heart ? v : 0;
    if (this.halo) this.halo.visible = v > 0.01;
  }

  /** a named bone to parent props to (e.g. createFlower() into 'handR') */
  getBone(name: BoneName): THREE.Bone {
    return this.bones[B[name]];
  }

  /** parent an object to a bone (local offset in metres, unscaled character units) */
  attach(obj: THREE.Object3D, bone: BoneName = 'handR', offset?: THREE.Vector3) {
    this.getBone(bone).add(obj);
    if (offset) obj.position.copy(offset);
    obj.matrixAutoUpdate = true;
  }

  dispose() {
    this.object.removeFromParent();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.skeleton.dispose();
    releaseGeometry(this.geoKey);
  }

  // ------------------------------------------------------------------------------- update
  update(dt: number, speed?: number) {
    if (!(dt > 0) || !Number.isFinite(dt)) dt = 0; // NaN / negative / Infinity → treat as paused
    // a paused frame (dt = 0) changes nothing once the rig is initialised
    if (dt === 0 && this.primed) return;
    const first = !this.primed;
    const c = this.ctx;
    const scale = this.object.scale.x || 1;
    if (speed === undefined) speed = this.target === 'walk' ? 1.4 : this.target === 'run' ? 4.5 : this.target === 'climb' ? 0.5 : 0;
    c.t += dt;
    const teleported = this.measureMotion(dt);

    // speed & gait
    const vLocal = Math.max(0, speed) / scale;
    this.v += (vLocal - this.v) * (1 - Math.exp(-10 * dt));
    if (first) this.v = vLocal;
    const P = c.P;
    const legL = P.thigh + P.shin;
    const legScale = legL / 0.83;
    const vn = this.v / Math.sqrt(legScale);
    const runT = this.target === 'run' ? smooth(0.6, 1.6, vn) : smooth(2.6, 3.4, vn);
    c.run += (runT - c.run) * (1 - Math.exp(-6 * dt));
    if (first) c.run = runT;
    const r = c.run;
    c.beta = r < 1e-3 ? 0.58 : 0.58 + (Math.max(0.2, Math.min(0.3, 0.34 - 0.017 * this.v)) - 0.58) * r;
    const walkCad = (1.6 + 0.42 * Math.min(this.v, 2.6)) / Math.sqrt(legScale);
    const runCad = (2.3 + 0.14 * this.v) / Math.sqrt(legScale);
    const natural = (walkCad + (runCad - walkCad) * r) / 2;
    const eMax = legL * (0.9 + 0.12 * r) * c.S.stride;
    const freq = Math.max(natural, (this.v * c.beta) / eMax, 0.3);
    c.stride = (this.v * c.beta) / freq;
    c.phase = (c.phase + freq * dt) % 1;
    c.v = this.v;
    c.climbPhase = (c.climbPhase + (speed / scale) * dt / 0.7) % 1;

    // cross-fade weights
    const step = dt / FADE;
    for (const l of this.layers) {
      l.lt += dt;
      l.w = l.pose === this.target ? Math.min(1, l.w + step) : Math.max(0, l.w - step);
    }
    this.layers = this.layers.filter((l) => l.w > 0 || l.pose === this.target);
    let wsum = 0;
    for (const l of this.layers) wsum += smoothW(l.w);
    const f = this.final;
    f.fill(0);
    for (const l of this.layers) {
      const w = smoothW(l.w) / (wsum || 1);
      if (w <= 0) continue;
      c.lt = l.lt;
      POSES[l.pose](c, l.buf);
      for (let i = 0; i < POSE_LEN; i++) f[i] += l.buf[i] * w;
    }

    this.applyLook(dt, first);
    this.applyBones();
    this.primed = true;
    if (first || teleported) this.resetSecondary();
    else this.secondary(dt);
  }

  /**
   * Accumulates the root's motion for the secondary springs. Returns true when the root jumped further (or turned
   * more) than a character can in one frame: a teleport / camera cut, handled by snapping the springs to rest.
   */
  private measureMotion(dt: number): boolean {
    const o = this.object;
    const yaw = Math.atan2(2 * (o.quaternion.w * o.quaternion.y + o.quaternion.x * o.quaternion.z), 1 - 2 * (o.quaternion.y ** 2 + o.quaternion.x ** 2));
    let jump = false;
    if (this.hasPrev && dt > 0) {
      _v.copy(o.position).sub(this.prevPos);
      const horiz = Math.hypot(_v.x, _v.z);
      let dy = yaw - this.prevYaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      // a frame's worth of motion at the plausible limits (+ slack for controller pushes / damped turns)
      if (horiz > MAX_SPEED * dt * 1.25 + 0.05 || Math.abs(_v.y) > 30 * dt + 0.25 || Math.abs(dy) > MAX_YAW_RATE * dt * 1.25 + 1.2) jump = true;
      else {
        _v.y = 0;
        _v.applyAxisAngle(_v2.set(0, 1, 0), -yaw).divideScalar(o.scale.x || 1);
        this.motAcc.add(_v);
        this.motYaw += dy;
        this.motT += dt;
      }
    }
    this.prevPos.copy(o.position);
    this.prevYaw = yaw;
    this.hasPrev = true;
    return jump;
  }

  private applyLook(dt: number, snap = false) {
    const f = this.final;
    const c = this.ctx;
    let ty = 0, tp = 0, w = 0;
    if (this.lookTarget) {
      this.object.updateWorldMatrix(true, false);
      _v.copy(this.lookTarget);
      this.object.worldToLocal(_v);
      _v.y -= c.P.headY + 0.1;
      const yaw = Math.atan2(_v.x, _v.z);
      const pitch = -Math.atan2(_v.y, Math.hypot(_v.x, _v.z));
      const behind = 1 - smooth(1.9, 2.5, Math.abs(yaw));
      ty = Math.max(-1.25, Math.min(1.25, yaw)) * behind;
      tp = Math.max(-0.55, Math.min(0.6, pitch)) * behind;
      w = 1;
    } else {
      // idle look-around
      this.gazeT -= dt;
      if (this.gazeT <= 0) {
        const rnd = Math.random;
        this.gazeT = 2 + rnd() * 4.5;
        const centre = rnd() < 0.4;
        this.gazeTY = centre ? 0 : (rnd() - 0.5) * 1.3;
        this.gazeTP = centre ? 0 : (rnd() - 0.45) * 0.3;
      }
      const k = this.target === 'idle' || this.target === 'sit' || this.target === 'carry' ? 1 : this.target === 'walk' ? 0.4 : 0;
      ty = this.gazeTY * k * (1 - smooth(0.2, 1.2, this.v));
      tp = this.gazeTP * k;
    }
    void w;
    const lam = this.lookTarget ? 5 : 3;
    this.lookYaw += (ty - this.lookYaw) * (1 - Math.exp(-lam * dt));
    this.lookPitch += (tp - this.lookPitch) * (1 - Math.exp(-lam * dt));
    if (snap) {
      this.lookYaw = ty;
      this.lookPitch = tp;
    }
    const yw = this.lookYaw, pt = this.lookPitch;
    f[B.chest * 3 + 1] += yw * 0.22;
    f[B.neck * 3 + 1] += yw * 0.33;
    f[B.head * 3 + 1] += yw * 0.45;
    f[B.neck * 3] += pt * 0.4;
    f[B.head * 3] += pt * 0.6;
    this.gazeYaw = yw;
    this.gazePitch = pt;
  }

  private applyBones() {
    const f = this.final;
    const bones = this.bones;
    for (let b = 1; b < 20; b++) {
      const bone = bones[b];
      bone.rotation.set(f[b * 3], f[b * 3 + 1], f[b * 3 + 2]);
    }
    const hips = bones[B.hips];
    hips.position.set(this.bindPos[B.hips].x + f[P_HX], this.bindPos[B.hips].y + f[P_HY], this.bindPos[B.hips].z + f[P_HZ]);
    for (let b = 1; b < 20; b++) bones[b].updateMatrix();
    // props visibility
    const carry = Math.max(0, Math.min(1, f[P_CARRY]));
    const cs = carry < 0.02 ? 1e-4 : smooth(0, 1, carry);
    bones[B.carry].scale.setScalar(cs);
    bones[B.carry].updateMatrix();
    const bs = this.spec.O.basket ? Math.max(1e-4, 1 - cs) : 1;
    bones[B.back].scale.setScalar(bs);
    bones[B.back].updateMatrix();
  }

  /**
   * Snap cloak/hood hems, scarf tails, braids and every secondary spring to rest on the current pose (zero spring
   * velocity, motion estimates reset). Call on camera cuts and teleports; also done automatically when the root
   * jumps further than a character can move in one frame.
   */
  resetSecondary() {
    const o = this.object;
    this.prevPos.copy(o.position);
    this.prevYaw = Math.atan2(2 * (o.quaternion.w * o.quaternion.y + o.quaternion.x * o.quaternion.z), 1 - 2 * (o.quaternion.y ** 2 + o.quaternion.x ** 2));
    this.hasPrev = true;
    // assume the character keeps its gait (forward at the commanded speed) so a running cloak stays swept back
    this.velLocal.set(0, 0, this.v);
    this.yawRate = 0;
    this.motAcc.set(0, 0, 0);
    this.motYaw = 0;
    this.motT = 0;
    this.secAcc = 0;
    this.dragTarget(_v2);
    this.drag.set(_v2.x, _v2.y);
    this.dragV.set(0, 0);
    this.dragPrev.copy(this.drag);
    if (this.primed) this.poseSecondary(this.drag);
  }

  /** equilibrium of the drag spring for the current motion estimate (+ gentle wind flutter) */
  private dragTarget(out: THREE.Vector3 | THREE.Vector2) {
    const c = this.ctx;
    const kv = 0.1;
    let tx = -this.velLocal.x * kv - this.yawRate * 0.06;
    let tz = -this.velLocal.z * kv;
    const m = Math.hypot(tx, tz);
    if (m > 0.7) {
      tx *= 0.7 / m;
      tz *= 0.7 / m;
    }
    tx += 0.025 * Math.sin(c.t * 1.9 + c.seed * 7);
    tz += 0.02 * Math.sin(c.t * 2.7 + c.seed * 3);
    out.x = tx;
    out.y = tz;
    return out;
  }

  /** fixed-step (1/60 s, ≤ 4 steps per frame, leftover dropped) integration of the secondary springs */
  private secondary(dt: number) {
    this.secAcc += dt;
    let n = Math.floor(this.secAcc / SEC_H);
    if (n > SEC_MAX_STEPS) {
      n = SEC_MAX_STEPS;
      this.secAcc = 0; // drop the rest: never integrate a stall
    } else this.secAcc -= n * SEC_H;
    if (n > 0) {
      // clamped motion inputs, averaged over the time since the last step
      const sx = this.motT > 0 ? this.motAcc.x / this.motT : this.velLocal.x;
      const sz = this.motT > 0 ? this.motAcc.z / this.motT : this.velLocal.z;
      const vmax = MAX_SPEED / (this.object.scale.x || 1);
      const sm = Math.hypot(sx, sz);
      const sk = sm > vmax ? vmax / sm : 1;
      const yawS = this.motT > 0 ? Math.max(-MAX_YAW_RATE, Math.min(MAX_YAW_RATE, this.motYaw / this.motT)) : this.yawRate;
      this.motAcc.set(0, 0, 0);
      this.motYaw = 0;
      this.motT = 0;
      const av = 1 - Math.exp(-8 * SEC_H), ay = 1 - Math.exp(-6 * SEC_H);
      const k = 55, d = 8;
      for (let i = 0; i < n; i++) {
        this.velLocal.x += (sx * sk - this.velLocal.x) * av;
        this.velLocal.z += (sz * sk - this.velLocal.z) * av;
        this.yawRate += (yawS - this.yawRate) * ay;
        const t = this.dragTarget(_v2);
        this.dragPrev.copy(this.drag);
        // semi-implicit Euler at 1/60 s: stable for this stiffness/damping
        this.dragV.x += ((t.x - this.drag.x) * k - this.dragV.x * d) * SEC_H;
        this.dragV.y += ((t.y - this.drag.y) * k - this.dragV.y * d) * SEC_H;
        this.drag.x += this.dragV.x * SEC_H;
        this.drag.y += this.dragV.y * SEC_H;
        // hard safety rails
        const dm = Math.hypot(this.drag.x, this.drag.y);
        if (dm > 0.85) this.drag.multiplyScalar(0.85 / dm);
        const vm = Math.hypot(this.dragV.x, this.dragV.y);
        if (vm > 8) this.dragV.multiplyScalar(8 / vm);
        if (!Number.isFinite(this.drag.x + this.drag.y + this.dragV.x + this.dragV.y)) {
          this.drag.set(t.x, t.y);
          this.dragV.set(0, 0);
        }
      }
    }
    // render between the last two fixed steps
    this.dragOut.copy(this.dragPrev).lerp(this.drag, Math.min(1, this.secAcc / SEC_H));
    this.poseSecondary(this.dragOut);
  }

  /** hems, tail and cane from the current pose and a drag-spring state */
  private poseSecondary(drag: THREE.Vector2) {
    const f = this.final;
    const c = this.ctx;
    const P = c.P;
    const bones = this.bones;
    // add the locomotion bounce
    const bounce = c.run * 0.06 * Math.sin(TAU * c.phase * 2) * smooth(0.5, 3, c.v);

    // ---- leg points at hem depth (hips space)
    const Lh = this.hemDepth;
    const legQ = (side: number, out: THREE.Vector3) => {
      const t = side > 0 ? B.thighL : B.thighR;
      const tx_ = f[t * 3], tz_ = f[t * 3 + 2], sx = f[(t + 1) * 3];
      const a = Math.min(Lh, P.thigh), b = Math.max(0, Lh - P.thigh);
      out.set(
        side * P.hipW + (a + b) * Math.sin(tz_),
        P.jointY - P.hipY - Math.cos(tz_) * (a * Math.cos(tx_) + b * Math.cos(tx_ + sx)),
        -Math.cos(tz_) * (a * Math.sin(tx_) + b * Math.sin(tx_ + sx)),
      );
      return out;
    };
    const qL = legQ(1, _v), qR = legQ(-1, _v2.set(0, 0, 0));
    const qLx = qL.x, qLy = qL.y, qLz = qL.z;
    const qRx = qR.x, qRy = qR.y, qRz = qR.z;
    // gravity in hips space
    _e.set(f[B.hips * 3], f[B.hips * 3 + 1], f[B.hips * 3 + 2]);
    _q.setFromEuler(_e).invert();
    const g = _v.copy(_down).applyQuaternion(_q);
    const gx = g.x, gz = g.z;
    for (let i = 0; i < HEM_COUNT; i++) {
      const phi = (i / HEM_COUNT) * TAU;
      const dx = Math.sin(phi), dz = Math.cos(phi);
      const legR = 0.075 * P.limb;
      const thL = Math.atan2(qLx * dx + qLz * dz + legR, Math.max(0.05, -qLy));
      const thR = Math.atan2(qRx * dx + qRz * dz + legR, Math.max(0.05, -qRy));
      // open-fronted cloaks/mantles part around a raised knee instead of winging out
      const pushMax = this.openFront && dz > 0.3 ? 0.22 : 1.3;
      const push = Math.min(pushMax, Math.max(0, Math.max(thL, thR) - this.hemFlare - 0.02));
      const grav = Math.asin(Math.max(-1, Math.min(1, gx * dx + gz * dz))) * 0.85;
      const base = drag.x * dx + drag.y * dz + grav + bounce;
      const th = (base >= 0 ? base : Math.max(base, -0.1)) + push;
      const bone = bones[B.hem0 + i];
      bone.quaternion.setFromAxisAngle(_v2.set(-dz, 0, dx), th);
      bone.updateMatrix();
    }
    // ---- tail (scarf tails, braid): lag behind motion, hang with gravity
    const chestPitch = f[B.hips * 3] + f[B.spine * 3] + f[B.chest * 3];
    const tail = bones[B.tail];
    tail.rotation.set(-chestPitch * 0.85 - drag.y * 1.6 + 0.04 * Math.sin(c.t * 2.3 + c.seed * 5), 0, drag.x * 1.4);
    tail.updateMatrix();
    // ---- cane: keep it planted on the ground beside the walker
    if (this.spec.O.cane) this.updateCane();
  }

  private updateCane() {
    const f = this.final;
    const bones = this.bones;
    const chain = [B.hips, B.spine, B.chest, B.clavR, B.armR, B.foreR, B.handR];
    _q.identity();
    const pos = _v.set(0, 0, 0);
    for (const b of chain) {
      _v2.copy(bones[b].position).applyQuaternion(_q);
      pos.add(_v2);
      _q.multiply(bones[b].quaternion);
    }
    // grip offset
    _v2.copy(this.bindPos[B.cane]).applyQuaternion(_q);
    pos.add(_v2);
    const w = this.target === 'idle' || this.target === 'walk' || this.target === 'argue' || this.target === 'carry' || this.target === 'run' ? 1 : 0;
    const c = this.ctx;
    const tipZ = pos.z + 0.08 + (c.v > 0.05 ? c.stride * 0.5 * Math.cos(TAU * c.phase) * 0.8 : 0);
    const dir = _v2.set(pos.x - 0.04 - pos.x, 0.0 - pos.y, tipZ - pos.z).normalize();
    _q2.setFromUnitVectors(_down, dir);
    const handInv = _q.clone().invert();
    const desired = handInv.multiply(_q2);
    const cane = bones[B.cane];
    cane.quaternion.identity().slerp(desired, w);
    cane.updateMatrix();
    void f;
  }
}

let _haloMat: THREE.SpriteMaterial | null = null;
function haloMaterial() {
  if (_haloMat) return _haloMat;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(200,170,255,0.9)');
  gr.addColorStop(0.25, 'rgba(170,135,255,0.45)');
  gr.addColorStop(0.6, 'rgba(140,100,255,0.12)');
  gr.addColorStop(1, 'rgba(120,80,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _haloMat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
  return _haloMat;
}

function smoothW(w: number) {
  return w * w * (3 - 2 * w);
}
