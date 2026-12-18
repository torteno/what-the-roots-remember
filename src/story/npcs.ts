// Story NPCs: spawned from world.createCharacter, placed at anchors with poses, head look-at toward the
// player when near, and simple scripted walking (ground-snapped, collision-aware).
import * as THREE from 'three';
import { getCameraBVH } from '../core/bvh';
import type { CharacterKind, CharacterPose, CharacterRig, World } from '../world/types';
import type { Space } from './spaces';
import { dampAngle, yawTo } from './util';

export interface NpcSpawn {
  id: string;
  kind: CharacterKind;
  name: string;
  at: THREE.Vector3;
  /** a point to face, or a yaw in radians */
  face?: THREE.Vector3 | number;
  pose?: CharacterPose;
  seed?: number;
  scale?: number;
  /** turn head toward the player when within range (default true) */
  lookAtPlayer?: boolean;
  /** dialogue blip pitch */
  voice?: number;
  /** keep feet at exactly at.y instead of snapping to ground */
  noSnap?: boolean;
}

export class Npc {
  readonly pos = new THREE.Vector3();
  yaw = 0;
  pose: CharacterPose = 'idle';
  lookAtPlayer = true;
  lookRange = 9;
  voice = 1;
  speed = 0;
  noSnap = false;
  /** explicit look target overriding the player */
  lookTarget: THREE.Vector3 | null = null;
  private walk: { target: THREE.Vector3; speed: number; resolve: () => void; pose: CharacterPose; endPose: CharacterPose; t: number; maxT: number; stuck: number } | null = null;
  private targetYaw: number | null = null;
  private readonly tmp = new THREE.Vector3();

  constructor(
    readonly id: string,
    readonly name: string,
    readonly rig: CharacterRig,
    private space: () => Space,
  ) {}

  get object() {
    return this.rig.object;
  }

  head(out = new THREE.Vector3()) {
    const s = this.rig.object.scale.y || 1;
    const sitting = this.pose === 'sit' ? 0.55 : this.pose === 'kneel' ? 0.62 : 1;
    return out.set(this.pos.x, this.pos.y + 1.58 * s * sitting, this.pos.z);
  }

  place(p: THREE.Vector3, face?: THREE.Vector3 | number) {
    this.pos.copy(p);
    this.snap();
    if (face !== undefined) this.yaw = typeof face === 'number' ? face : yawTo(this.pos, face);
    this.targetYaw = null;
    this.sync();
    this.rig.resetSecondary?.();
  }

  setPose(p: CharacterPose) {
    if (p === this.pose) return;
    this.pose = p;
    this.rig.setPose(p);
  }

  /** smoothly turn to face a point */
  face(p: THREE.Vector3 | number) {
    this.targetYaw = typeof p === 'number' ? p : yawTo(this.pos, p);
  }

  walkTo(target: THREE.Vector3, speed = 1.4, endPose: CharacterPose = 'idle'): Promise<void> {
    this.walk?.resolve();
    return new Promise<void>((resolve) => {
      const maxT = (this.pos.distanceTo(target) / Math.max(0.3, speed)) * 1.8 + 2;
      this.walk = { target: target.clone(), speed, resolve, pose: speed > 2.6 ? 'run' : 'walk', endPose, t: 0, maxT, stuck: 0 };
      this.setPose(this.walk.pose);
    });
  }

  stop() {
    if (this.walk) {
      const w = this.walk;
      this.walk = null;
      this.setPose(w.endPose);
      w.resolve();
    }
  }

  private snap() {
    if (this.noSnap) return;
    const g = this.space().groundAt(this.pos.x, this.pos.y + 1, this.pos.z, 1.2);
    if (g !== null && Math.abs(g - this.pos.y) < 6) this.pos.y = g;
  }

  update(dt: number, playerHead: THREE.Vector3 | null) {
    this.speed = 0;
    if (this.walk) {
      const w = this.walk;
      const d = this.tmp.set(w.target.x - this.pos.x, 0, w.target.z - this.pos.z);
      const dist = d.length();
      if (dist < 0.25) {
        this.walk = null;
        this.setPose(w.endPose);
        w.resolve();
      } else {
        const step = Math.min(dist, w.speed * dt);
        d.normalize();
        const before = this.pos.clone();
        this.pos.addScaledVector(d, step);
        this.space().collide(this.pos, 0.3, this.pos.y);
        // never soft-lock on a blocked path: if stalled or too slow, arrive anyway
        w.t += dt;
        w.stuck = this.pos.distanceTo(before) < step * 0.25 ? w.stuck + dt : 0;
        if (w.stuck > 0.8 || w.t > w.maxT) {
          this.pos.set(w.target.x, this.pos.y, w.target.z);
          this.snap();
        }
        this.snap();
        this.yaw = dampAngle(this.yaw, Math.atan2(d.x, d.z), 8, dt);
        this.speed = w.speed;
      }
    } else if (this.targetYaw !== null) {
      this.yaw = dampAngle(this.yaw, this.targetYaw, 5, dt);
      if (Math.abs(this.yaw - this.targetYaw) < 0.01) this.targetYaw = null;
    }
    // head look
    let look: THREE.Vector3 | null = this.lookTarget;
    if (!look && this.lookAtPlayer && playerHead && playerHead.distanceTo(this.pos) < this.lookRange) look = playerHead;
    this.rig.lookAt(look);
    this.sync();
    this.rig.update(dt, this.speed);
  }

  private sync() {
    this.rig.object.position.copy(this.pos);
    this.rig.object.rotation.set(0, this.yaw, 0);
  }

  dispose() {
    this.walk?.resolve();
    this.walk = null;
    this.rig.object.removeFromParent();
    try {
      this.rig.dispose();
    } catch {
      /* ignore */
    }
  }
}

export class NpcManager {
  private list = new Map<string, Npc>();

  constructor(
    private world: World,
    private space: () => Space,
  ) {}

  spawn(o: NpcSpawn): Npc {
    this.list.get(o.id)?.dispose();
    let rig: CharacterRig;
    try {
      rig = this.world.createCharacter({ kind: o.kind, seed: o.seed, scale: o.scale, name: o.name });
    } catch (e) {
      console.warn('[story] createCharacter failed', e);
      const g = new THREE.Group();
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1, 4, 8), new THREE.MeshStandardMaterial({ color: 0x9a7a5a }));
      m.position.y = 0.85;
      g.add(m);
      rig = { object: g, kind: o.kind, setPose() {}, update() {}, lookAt() {}, setGlow() {}, dispose: () => g.removeFromParent() };
    }
    if (o.scale && Math.abs(rig.object.scale.x - o.scale) > 0.01 && o.kind !== 'child') rig.object.scale.setScalar(o.scale);
    const sp = this.space();
    if (rig.object.parent !== sp.scene) sp.scene.add(rig.object);
    // characters never block cameras
    getCameraBVH(sp.scene).skip.add(rig.object);
    const n = new Npc(o.id, o.name, rig, this.space);
    n.noSnap = !!o.noSnap;
    n.lookAtPlayer = o.lookAtPlayer ?? true;
    n.voice = o.voice ?? (o.kind === 'child' ? 1.5 : o.kind === 'elder' ? 0.75 : 1);
    rig.setPose(o.pose ?? 'idle');
    n.pose = o.pose ?? 'idle';
    n.place(o.at, o.face);
    this.list.set(o.id, n);
    return n;
  }

  get(id: string) {
    return this.list.get(id) ?? null;
  }

  all() {
    return [...this.list.values()];
  }

  remove(id: string) {
    this.list.get(id)?.dispose();
    this.list.delete(id);
  }

  update(dt: number, playerHead: THREE.Vector3 | null) {
    for (const n of this.list.values()) n.update(dt, playerHead);
  }

  clear() {
    for (const n of this.list.values()) n.dispose();
    this.list.clear();
  }
}
