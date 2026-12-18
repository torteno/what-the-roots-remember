// Third-person player: protagonist rig + walking/running + ground snapping + ledge guard + follow camera.
// The camera is a collision-aware orbit camera (terrain, trunks, walls via the space's collide()),
// with auto-framing, interior mode (tighter inside the Home Tree house) and smooth hand-off blends.
import * as THREE from 'three';
import { audio } from '../../audio';
import type { CameraBVH } from '../../core/bvh';
import { input } from '../../core/input';
import { clamp, damp, lerp } from '../../core/math';
import { save } from '../../core/save';
import { HOME_TREE } from '../../world/layout';
import type { CharacterPose, CharacterRig, World } from '../../world/types';
import type { Space } from '../spaces';
import { angleDiff, dampAngle } from '../util';

const HEAD = 1.55;
const RADIUS = 0.38;

export interface CameraPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  fov: number;
}

/** Riding a moving surface (the tipping Mother Tree platform in Chapter V). Positions are local to matrix(). */
export interface RideSurface {
  matrix(): THREE.Matrix4;
  /** local-space ground height at local (x,z), null = not walkable (edge) */
  heightAt(lx: number, lz: number): number | null;
}

export class PlayerController {
  rig: CharacterRig;
  space!: Space;
  readonly pos = new THREE.Vector3();
  yaw = 0;
  readonly vel = new THREE.Vector3();
  vy = 0;
  onGround = true;
  groundY = 0;
  speed = 0;
  sprinting = false;
  moving = false;
  /** accepts movement input */
  control = false;
  /** camera follows the player (false while the Director owns the camera) */
  cameraActive = true;
  canJump = true;
  canSprint = true;
  walkSpeed = 3.5;
  runSpeed = 6.2;
  /** external speed multiplier (heart stress) */
  speedMult = 1;
  /** allow walking off ledges higher than maxDrop */
  allowFall = false;
  maxDrop = 1.9;
  climbRate = 0;
  poseOverride: CharacterPose | null = null;
  /** free-fly debug camera */
  freeCam = false;
  ride: RideSurface | null = null;
  /** position driven by script (no gravity / collision) */
  kinematic = false;
  readonly rideLocal = new THREE.Vector3();

  // camera state
  camYaw = 0;
  camPitch = 0.2;
  private camDist = 4.6;
  private camAllowed = 4.6;
  private readonly pivot = new THREE.Vector3();
  private pivotInit = false;
  private lastLookInput = 0;
  private fovCur = 55;
  private blend: { from: CameraPose; t: number; dur: number } | null = null;
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly lookAtP = new THREE.Vector3();
  private stepDist = 0;
  private currentPose: CharacterPose = 'idle';
  private visualY = 0;
  private dragLook = new THREE.Vector2();
  private time = 0;
  private freePos = new THREE.Vector3();
  interiorFactor = 0;

  constructor(private world: World) {
    this.rig = this.makeRig();
    window.addEventListener('mousemove', this.onMouseMove);
  }

  private makeRig(): CharacterRig {
    try {
      return this.world.createCharacter({ kind: 'protagonist', seed: 7, name: 'You' });
    } catch (e) {
      console.warn('[story] createCharacter failed, using fallback rig', e);
      const o = new THREE.Group();
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1.0, 4, 8), new THREE.MeshStandardMaterial({ color: 0x8a6a4a }));
      m.position.y = 0.85;
      o.add(m);
      return { object: o, kind: 'protagonist', setPose() {}, update() {}, lookAt() {}, setGlow() {}, dispose: () => o.removeFromParent() };
    }
  }

  private onMouseMove = (e: MouseEvent) => {
    // drag-to-look fallback when the pointer isn't locked
    if (!input.pointerLocked && e.buttons & 1 && (e.target as HTMLElement)?.id === 'gl') this.dragLook.x += e.movementX, (this.dragLook.y += e.movementY);
  };

  setSpace(space: Space) {
    this.space = space;
    if (this.rig.object.parent !== space.scene) space.scene.add(this.rig.object);
  }

  get camera() {
    return this.space.camera;
  }

  /** place the player (feet) at a point, optionally facing a yaw; snaps the camera behind. */
  teleport(p: THREE.Vector3, yaw = this.yaw, snapCamera = true) {
    this.pos.copy(p);
    const g = this.space.groundAt(p.x, p.y + 0.5, p.z, 0.8);
    if (g !== null && Math.abs(g - p.y) < 1.5) this.pos.y = g;
    this.groundY = this.pos.y;
    this.visualY = this.pos.y;
    this.vy = 0;
    this.vel.set(0, 0, 0);
    this.onGround = true;
    this.yaw = yaw;
    this.ride = null;
    this.syncRig();
    // cloak / hood / hair to rest on the new spot (no swinging in from where she was)
    this.rig.resetSecondary?.();
    if (snapCamera) {
      this.camYaw = yaw;
      this.pivotInit = false;
    }
  }

  faceToward(p: THREE.Vector3, camToo = true) {
    this.yaw = Math.atan2(p.x - this.pos.x, p.z - this.pos.z);
    if (camToo) this.camYaw = this.yaw;
    this.syncRig();
  }

  /** point the camera toward a world point (keeps player facing) */
  lookCameraAt(p: THREE.Vector3, pitch?: number) {
    this.camYaw = Math.atan2(p.x - this.pos.x, p.z - this.pos.z);
    if (pitch !== undefined) this.camPitch = pitch;
  }

  get head() {
    return this.tmp2.set(this.pos.x, this.visualY + HEAD, this.pos.z);
  }
  headPos(out = new THREE.Vector3()) {
    return out.set(this.pos.x, this.visualY + HEAD, this.pos.z);
  }

  get isInterior() {
    if (this.space?.kind !== 'world') return false;
    const d = Math.hypot(this.pos.x - HOME_TREE.pos.x, this.pos.z - HOME_TREE.pos.z);
    return d < 12.5 && Math.abs(this.pos.y - HOME_TREE.homePlatformY) < 3.2;
  }

  setPose(p: CharacterPose | null) {
    this.poseOverride = p;
  }

  // ------------------------------------------------------------------ movement
  /** scripted walk direction (world XZ, length ≤ 1 = walk); used while control is off (auto-approach) */
  scriptMove: { x: number; z: number } | null = null;
  /** the real scene geometry (walls, roofs, rock, deck undersides, trunks) for the follow camera; null until built */
  bvh: CameraBVH | null = null;
  private armTmp = new THREE.Vector3();
  /** extra pitch while the space behind the player is too tight for the camera (it rises over the squeeze) */
  private camLift = 0;
  private camLiftTarget = 0;
  /** body meshes hidden while the lens is squeezed up against her head (else you look through the inside of the hood) */
  private hiddenBody: THREE.Object3D[] = [];

  update(dt: number) {
    this.time += dt;
    if (dt <= 0) return;
    const prevGround = this.groundY;

    let mx = 0,
      mz = 0;
    let wantSprint = false;
    if (this.control && !this.freeCam) {
      const f = this.tmp.set(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
      // right = f × up
      const rx = -f.z,
        rz = f.x;
      mx = f.x * input.move.y + rx * input.move.x;
      mz = f.z * input.move.y + rz * input.move.x;
      const len = Math.hypot(mx, mz);
      if (len > 1) (mx /= len), (mz /= len);
      wantSprint = this.canSprint && input.held('sprint') && len > 0.3;
    } else if (this.scriptMove) {
      mx = this.scriptMove.x;
      mz = this.scriptMove.z;
    }
    const inputLen = Math.hypot(mx, mz);
    this.sprinting = wantSprint;
    const maxSpeed = (wantSprint ? this.runSpeed : this.walkSpeed) * this.speedMult;
    const tvx = mx * maxSpeed,
      tvz = mz * maxSpeed;
    const accel = inputLen > 0.05 ? 10 : 12;
    this.vel.x = damp(this.vel.x, tvx, accel, dt);
    this.vel.z = damp(this.vel.z, tvz, accel, dt);
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    this.moving = this.speed > 0.25;

    if (inputLen > 0.05) {
      const targetYaw = Math.atan2(mx, mz);
      this.yaw = dampAngle(this.yaw, targetYaw, 12, dt);
    }

    if (this.kinematic) {
      // scripted motion: pos is driven externally
      this.groundY = this.pos.y;
      this.onGround = true;
      this.vy = 0;
    } else if (this.ride) this.updateRide(dt);
    else this.updateWalk(dt);

    // jump
    if (this.control && this.canJump && this.onGround && input.pressed('jump') && !this.ride && !this.kinematic) {
      this.vy = 5.2;
      this.onGround = false;
      audio.sfx('jump', { volume: 0.5 });
    }

    // climb rate for the heart (smoothed)
    const climb = (this.groundY - prevGround) / dt;
    this.climbRate = damp(this.climbRate, clamp(climb, -3, 3), 4, dt);

    // smooth visual y (stairs)
    this.visualY = this.onGround && !this.kinematic && !this.ride ? damp(this.visualY, this.pos.y, 18, dt) : this.pos.y;
    if (Math.abs(this.visualY - this.pos.y) > 1.2) this.visualY = this.pos.y;

    this.syncRig();
    this.updatePose(dt);
    this.footsteps(dt);
  }

  private updateWalk(dt: number) {
    const sp = this.space;
    const nx = this.pos.x + this.vel.x * dt;
    const nz = this.pos.z + this.vel.z * dt;
    if (this.speed > 0.001) {
      if (!this.tryMove(nx, nz)) if (!this.tryMove(nx, this.pos.z)) this.tryMove(this.pos.x, nz);
    }
    // vertical
    const g = sp.groundAt(this.pos.x, this.pos.y, this.pos.z, 0.65);
    if (this.vy > 0 || (g !== null && this.pos.y > g + 0.05)) {
      // airborne
      this.vy -= 22 * dt;
      this.pos.y += this.vy * dt;
      const g2 = sp.groundAt(this.pos.x, this.pos.y + Math.max(0, -this.vy * dt) + 0.05, this.pos.z, 0.3);
      if (g2 !== null && this.pos.y <= g2 && this.vy <= 0) {
        if (this.vy < -9) audio.sfx('land_hard', { volume: 0.6 });
        else if (!this.onGround && this.vy < -3) audio.sfx('land', { volume: 0.4 });
        this.pos.y = g2;
        this.vy = 0;
        this.onGround = true;
        this.groundY = g2;
      } else this.onGround = false;
    } else if (g !== null) {
      this.pos.y = g;
      this.groundY = g;
      this.onGround = true;
      this.vy = 0;
    }
    if (this.pos.y < -400) this.pos.y = this.groundY; // safety
  }

  /** move with collision + ledge guard; returns true if moved */
  private tryMove(nx: number, nz: number) {
    const sp = this.space;
    const p = this.tmp.set(nx, this.pos.y, nz);
    sp.collide(p, RADIUS, this.pos.y);
    const g = sp.groundAt(p.x, this.pos.y, p.z, 0.65);
    const refY = this.onGround ? this.pos.y : this.groundY;
    if (!this.allowFall) {
      if (g === null) return false;
      if (g < refY - this.maxDrop) return false;
    }
    this.pos.x = p.x;
    this.pos.z = p.z;
    return true;
  }

  /** riding a moving local surface (Chapter V escape) */
  private updateRide(dt: number) {
    const r = this.ride!;
    const m = r.matrix();
    const inv = new THREE.Matrix4().copy(m).invert();
    // world velocity → local delta (rotation only)
    const dWorld = this.tmp.set(this.vel.x * dt, 0, this.vel.z * dt);
    const dLocal = dWorld.clone().transformDirection(inv).multiplyScalar(dWorld.length());
    const nx = this.rideLocal.x + dLocal.x,
      nz = this.rideLocal.z + dLocal.z;
    let h = r.heightAt(nx, nz);
    if (h !== null) {
      this.rideLocal.x = nx;
      this.rideLocal.z = nz;
    } else {
      const hx = r.heightAt(nx, this.rideLocal.z);
      if (hx !== null) this.rideLocal.x = nx;
      else {
        const hz = r.heightAt(this.rideLocal.x, nz);
        if (hz !== null) this.rideLocal.z = nz;
      }
      h = r.heightAt(this.rideLocal.x, this.rideLocal.z);
    }
    this.rideLocal.y = h ?? this.rideLocal.y;
    this.pos.copy(this.rideLocal).applyMatrix4(m);
    this.groundY = this.pos.y;
    this.onGround = true;
    this.vy = 0;
  }

  startRide(r: RideSurface) {
    const inv = new THREE.Matrix4().copy(r.matrix()).invert();
    this.rideLocal.copy(this.pos).applyMatrix4(inv);
    const h = r.heightAt(this.rideLocal.x, this.rideLocal.z);
    if (h !== null) this.rideLocal.y = h;
    this.ride = r;
  }

  syncRig() {
    const o = this.rig.object;
    o.position.set(this.pos.x, this.visualY, this.pos.z);
    o.rotation.set(0, this.yaw, 0);
  }

  private updatePose(dt: number) {
    let pose: CharacterPose = this.poseOverride ?? (this.moving ? (this.speed > this.walkSpeed * 1.15 ? 'run' : 'walk') : 'idle');
    if (!this.poseOverride && !this.onGround && this.vy < -4) pose = 'fall';
    if (pose !== this.currentPose) {
      this.currentPose = pose;
      this.rig.setPose(pose);
    }
    this.rig.update(dt, this.poseOverride ? 0 : this.speed);
  }

  private footsteps(dt: number) {
    if (!this.onGround || !this.moving || this.poseOverride) {
      this.stepDist = Math.min(this.stepDist, 0.3);
      return;
    }
    this.stepDist += this.speed * dt;
    const stride = this.speed > this.walkSpeed * 1.15 ? 1.05 : 0.72;
    if (this.stepDist >= stride) {
      this.stepDist = 0;
      let mat = this.space.material(this.pos.x, this.pos.y + 0.1, this.pos.z) ?? 'dirt';
      if (mat === 'bark') mat = 'wood';
      const vol = this.speed > this.walkSpeed * 1.15 ? 0.5 : 0.32;
      audio.sfx(`footstep_${mat}` as 'footstep_wood', { volume: vol });
    }
  }

  // ------------------------------------------------------------------ camera
  /** smoothly blend from an arbitrary camera pose into the follow camera */
  blendFrom(pose: CameraPose, seconds = 1.2) {
    this.blend = { from: { position: pose.position.clone(), quaternion: pose.quaternion.clone(), fov: pose.fov }, t: 0, dur: Math.max(0.01, seconds) };
  }
  blendFromCurrent(seconds = 1.0) {
    const c = this.camera;
    this.blendFrom({ position: c.position, quaternion: c.quaternion, fov: c.fov }, seconds);
  }
  get blending() {
    return !!this.blend;
  }

  /** reset orbit state so the camera sits behind the player */
  snapCameraBehind(pitch = 0.2) {
    this.camYaw = this.yaw;
    this.camPitch = pitch;
    this.pivotInit = false;
  }

  updateCamera(dt: number, realDt: number) {
    const cam = this.camera;
    if (!cam) return;
    if (this.freeCam || !this.cameraActive) this.hideBody(false);
    if (this.freeCam) return this.updateFreeCam(realDt);
    if (!this.cameraActive) return;
    const s = save.settings;
    const sens = 0.0022 * (s.mouseSensitivity || 1);
    const lx = input.look.x + this.dragLook.x;
    const ly = input.look.y + this.dragLook.y;
    this.dragLook.set(0, 0);
    if (this.control || this.blend === null) {
      if (Math.abs(lx) + Math.abs(ly) > 0.5) this.lastLookInput = this.time;
      this.camYaw -= lx * sens;
      this.camPitch += ly * sens * (s.invertY ? -1 : 1);
    }

    const interior = this.isInterior;
    this.interiorFactor = damp(this.interiorFactor, interior ? 1 : 0, 3, realDt);
    const inF = this.interiorFactor;
    const minPitch = lerp(-0.35, -0.12, inF);
    const maxPitch = lerp(1.15, 0.62, inF);
    this.camPitch = clamp(this.camPitch, minPitch, maxPitch);

    // auto-framing: when moving and the player hasn't touched the camera for a while, drift behind
    if (this.control && this.moving && this.time - this.lastLookInput > 1.6 && !this.ride) {
      const fwd = Math.abs(input.move.y) > 0.2 ? 1 : 0.25;
      const d = angleDiff(this.camYaw, this.yaw);
      if (Math.abs(d) < 2.2) this.camYaw = dampAngle(this.camYaw, this.yaw, 0.9 * fwd, dt);
      this.camPitch = damp(this.camPitch, lerp(0.2, 0.18, inF), 0.6, dt);
    }

    // pivot (smoothed head position)
    const hx = this.pos.x,
      hy = this.visualY + lerp(HEAD + 0.1, HEAD + 0.05, inF),
      hz = this.pos.z;
    if (!this.pivotInit) {
      this.pivot.set(hx, hy, hz);
      this.pivotInit = true;
    } else {
      this.pivot.x = damp(this.pivot.x, hx, 14, realDt);
      this.pivot.z = damp(this.pivot.z, hz, 14, realDt);
      this.pivot.y = damp(this.pivot.y, hy, 7, realDt);
    }

    const baseDist = lerp(this.space.kind === 'cave' ? 3.6 : 4.7, 2.5, inF) + (this.sprinting ? 0.6 : 0);
    this.updateCamLift(baseDist, realDt);
    const viewPitch = Math.min(1.3, this.camPitch + this.camLift);
    const cp = Math.cos(viewPitch),
      spt = Math.sin(viewPitch);
    const dir = this.tmp.set(-Math.sin(this.camYaw) * cp, spt, -Math.cos(this.camYaw) * cp);
    // shoulder offset (right of the player)
    const sh = lerp(0.45, 0.3, inF);
    const rx = -Math.cos(this.camYaw),
      rz = Math.sin(this.camYaw);
    const origin = this.tmp2.set(this.pivot.x + rx * sh * 0.5, this.pivot.y, this.pivot.z + rz * sh * 0.5);

    // collision: march along the boom
    let allowed = baseDist;
    const steps = 10;
    const q = new THREE.Vector3();
    for (let i = 1; i <= steps; i++) {
      const f = (i / steps) * baseDist;
      q.set(origin.x + dir.x * f + rx * sh * 0.5 * (i / steps), origin.y + dir.y * f, origin.z + dir.z * f + rz * sh * 0.5 * (i / steps));
      let hit = false;
      const t = this.space.terrainAt(q.x, q.z);
      if (t !== null && q.y < t + 0.35) hit = true;
      if (!hit) {
        const before = q.clone();
        this.space.collide(q, 0.22, q.y - 0.8);
        if (before.distanceToSquared(q) > 0.0004) hit = true;
      }
      if (!hit && dir.y < 0.0) {
        // under a platform floor?
        const fl = this.space.groundAt(q.x, origin.y - 0.3, q.z, 0);
        if (fl !== null && fl > q.y - 0.2 && fl < origin.y - 0.6) hit = true;
      }
      if (hit) {
        allowed = Math.max(0.6, f - baseDist / steps);
        break;
      }
    }
    // the real geometry is a hard limit (the proxies above don't cover every wall, roof, rock face or deck)
    let hard = Infinity;
    if (this.bvh) {
      const end = this.armTmp.set(origin.x + dir.x * baseDist + rx * sh * 0.5, origin.y + dir.y * baseDist, origin.z + dir.z * baseDist + rz * sh * 0.5);
      const len = end.distanceTo(this.pivot);
      const d = this.armRoom(this.pivot, end, 0.3);
      if (d < len - 1e-3) hard = Math.max(0.15, (d / Math.max(len, 1e-3)) * baseDist);
      allowed = Math.min(allowed, hard);
    }
    this.camAllowed = allowed;
    // shrink fast, grow slowly (but never past the real geometry, not even for a frame)
    this.camDist = allowed < this.camDist ? damp(this.camDist, allowed, 20, realDt) : damp(this.camDist, allowed, 2.5, realDt);
    if (this.camDist > hard) this.camDist = hard;

    this.desired.set(origin.x + dir.x * this.camDist + rx * sh * 0.5, origin.y + dir.y * this.camDist, origin.z + dir.z * this.camDist + rz * sh * 0.5);
    const tY = this.space.terrainAt(this.desired.x, this.desired.z);
    if (tY !== null && this.desired.y < tY + 0.4) this.desired.y = tY + 0.4;
    if (this.bvh) {
      // final check on the exact pose (shoulder offset and terrain lift included): never inside or behind a surface
      const len = this.desired.distanceTo(this.pivot);
      const d = this.armRoom(this.pivot, this.desired, 0.3);
      if (d < len - 0.02) this.desired.sub(this.pivot).multiplyScalar(Math.max(0.15, d) / len).add(this.pivot);
      // and from the true (unsmoothed) head, which can lead the pivot round a corner for a frame or two
      const head = this.armTmp.set(hx, hy, hz);
      const len2 = this.desired.distanceTo(head);
      if (len2 > 0.45) {
        const d2 = this.armRoom(head, this.desired, 0.2);
        if (d2 < len2 - 0.02) this.desired.sub(head).multiplyScalar(Math.max(0.15, d2) / len2).add(head);
      }
    }

    const lens = Math.hypot(this.desired.x - hx, this.desired.y - hy, this.desired.z - hz);
    this.hideBody(!this.blend && lens < (this.hiddenBody.length ? 0.85 : 0.7));

    // look target: slightly ahead of the head
    this.lookAtP.set(origin.x - dir.x * 2, origin.y - 0.15 + (viewPitch > 0.5 ? -0.2 : 0), origin.z - dir.z * 2);

    const fovTarget = lerp(this.space.kind === 'cave' ? 58 : 55, 62, inF) + (this.sprinting && this.speed > this.walkSpeed ? 5 : 0);
    this.fovCur = damp(this.fovCur, fovTarget, 3, realDt);

    cam.position.copy(this.desired);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.lookAtP);
    let fov = this.fovCur;

    if (this.blend) {
      const b = this.blend;
      b.t += realDt;
      const k = clamp(b.t / b.dur);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      cam.position.lerpVectors(b.from.position, this.desired, e);
      // a blend that would carry the lens through a wall, rock or roof becomes a cut
      if (this.bvh && k < 0.98) {
        const len = cam.position.distanceTo(this.pivot);
        if (len > 0.5 && this.bvh.arm(this.pivot, cam.position, 0.15) < len - 0.15) {
          this.blend = null;
          cam.position.copy(this.desired);
          cam.lookAt(this.lookAtP);
          if (Math.abs(cam.fov - this.fovCur) > 0.01) {
            cam.fov = this.fovCur;
            cam.updateProjectionMatrix();
          }
          return;
        }
      }
      const qTarget = cam.quaternion.clone();
      cam.quaternion.copy(b.from.quaternion).slerp(qTarget, e);
      fov = lerp(b.from.fov, this.fovCur, e);
      if (k >= 1) this.blend = null;
    }
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  private hideBody(on: boolean) {
    if (on === this.hiddenBody.length > 0) return;
    if (on) {
      // meshes only: her lantern (a light on the rig) keeps burning
      this.rig.object.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && o.visible) this.hiddenBody.push(o);
      });
      for (const o of this.hiddenBody) o.visible = false;
    } else {
      for (const o of this.hiddenBody) o.visible = true;
      this.hiddenBody.length = 0;
    }
  }

  /** spring arm that slims down when she hugs a wall: a fat sweep starting against a surface reports no room at all,
   *  which would push the lens into her head. 0.16 m still keeps the near plane out of the geometry. */
  private armRoom(from: THREE.Vector3, to: THREE.Vector3, radius: number) {
    const d = this.bvh!.arm(from, to, radius);
    return d < 1.2 && d < from.distanceTo(to) - 1e-3 ? Math.max(d, this.bvh!.arm(from, to, 0.16)) : d;
  }

  /**
   * In a squeeze (a crevice between roots, a wall right behind her) the boom would push the lens into the back of her
   * head. Look for the lowest raised angle with room for it instead, and come back down once there is space again.
   */
  private updateCamLift(baseDist: number, dt: number) {
    if (!this.bvh) return;
    const want = Math.min(1.7, baseDist * 0.7);
    const reach = (lift: number) => {
      const p = Math.min(1.3, this.camPitch + lift),
        c = Math.cos(p);
      this.armTmp.set(this.pivot.x - Math.sin(this.camYaw) * c * baseDist, this.pivot.y + Math.sin(p) * baseDist, this.pivot.z - Math.cos(this.camYaw) * c * baseDist);
      return this.armRoom(this.pivot, this.armTmp, 0.3);
    };
    let best = 0;
    // hysteresis: needs a little more room to come down than it took to go up
    let bestR = reach(0);
    if (bestR < (this.camLiftTarget > 0 ? want + 0.4 : want)) {
      for (const l of [0.35, 0.7, 1.05]) {
        const r = reach(l);
        if (r > bestR + 0.25) {
          bestR = r;
          best = l;
        }
        if (r >= want) break;
      }
    }
    this.camLiftTarget = best;
    this.camLift = damp(this.camLift, best, best > this.camLift ? 7 : 2, dt);
  }

  private updateFreeCam(dt: number) {
    const cam = this.camera;
    const sens = 0.0022;
    this.camYaw -= input.look.x * sens;
    this.camPitch = clamp(this.camPitch + input.look.y * sens, -1.5, 1.5);
    const fwd = new THREE.Vector3(Math.sin(this.camYaw) * Math.cos(this.camPitch), -Math.sin(this.camPitch), Math.cos(this.camYaw) * Math.cos(this.camPitch));
    const right = new THREE.Vector3(-Math.cos(this.camYaw), 0, Math.sin(this.camYaw));
    const sp = (input.held('sprint') ? 40 : 12) * dt;
    if (this.freePos.lengthSq() === 0) this.freePos.copy(cam.position);
    this.freePos.addScaledVector(fwd, input.move.y * sp).addScaledVector(right, input.move.x * sp);
    if (input.keys.has('KeyQ')) this.freePos.y -= sp;
    if (input.keys.has('KeyE')) this.freePos.y += sp;
    cam.position.copy(this.freePos);
    cam.lookAt(this.freePos.clone().add(fwd));
  }

  setFreeCam(on: boolean) {
    this.freeCam = on;
    this.freePos.set(0, 0, 0);
    if (!on) this.blendFromCurrent(0.5);
  }

  dispose() {
    window.removeEventListener('mousemove', this.onMouseMove);
    this.rig.object.removeFromParent();
    try {
      this.rig.dispose();
    } catch {
      /* ignore */
    }
  }
}
