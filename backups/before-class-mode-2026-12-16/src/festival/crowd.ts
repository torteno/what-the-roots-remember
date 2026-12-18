// The people of the festival who aren't story NPCs: families on the benches, watchers round the plaza, a ring
// dance about the bonfire (feet on the beat of the music), children tearing about with silver sparklers, and
// villagers lining the carriage road. Plain character rigs moved here, with distance LOD.
import * as THREE from 'three';
import { getCameraBVH } from '../core/bvh';
import { getEngine } from '../core/engine';
import type { CharacterKind, CharacterPose, CharacterRig, World } from '../world/types';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

/** 'race' / 'pull' = moved from outside (children running beside the carriage; a tug-of-vine team) */
type Act = 'sit' | 'stand' | 'dance' | 'kid' | 'road' | 'race' | 'pull';
export type Mood = 'mill' | 'listen' | 'cheer' | 'still';

interface RigX extends CharacterRig {
  setSitHeight?(h: number): void;
  attach?(o: THREE.Object3D, bone: string, offset?: THREE.Vector3): void;
}

export interface Extra {
  rig: RigX;
  act: Act;
  pos: THREE.Vector3;
  /** where they belong (shoves ease back to it) */
  home: THREE.Vector3;
  yaw: number;
  homeYaw: number;
  pose: CharacterPose;
  seed: number;
  timer: number;
  acc: number;
  frame: number;
  scale: number;
  /** dance slot (angle offset), kid heading, road chase speed */
  a: number;
  speed: number;
  target: THREE.Vector3;
  visible: boolean;
  /** this one never claps (the still faces in a cheering crowd) */
  quiet: boolean;
  cheerT: number;
  /** leaning back on a rope, radians */
  lean: number;
}

const ADULTS: CharacterKind[] = ['villager', 'gatherer', 'builder', 'villager', 'healer', 'gatherer'];

export class Crowd {
  readonly list: Extra[] = [];
  mood: Mood = 'mill';
  /** everyone looks here while listening */
  focus: THREE.Vector3 | null = null;
  /** continuous beat counter of the festival music */
  beat: () => number = () => performance.now() / 550;
  player: (() => THREE.Vector3) | null = null;
  /** the carriage, for roadside folk to turn toward */
  passing: THREE.Vector3 | null = null;
  ring: { c: THREE.Vector3; r: number; dir: number; angle: number } | null = null;
  /** a close camera: anyone standing this near to it isn't drawn */
  lens: { p: THREE.Vector3; r: number } | null = null;
  private off: (() => void) | null = null;
  private cam = V3();
  private tmp = V3();
  private hidden = false;

  constructor(
    private world: World,
    private heightAt: (x: number, z: number) => number,
    /** keep children off the furniture: returns the clearance at a point */
    private clear: (x: number, z: number) => number,
    private bounds: { c: THREE.Vector3; R: number },
  ) {}

  start() {
    if (this.off) return;
    this.off = getEngine().onUpdate((dt) => this.update(dt), 8);
  }

  private make(kind: CharacterKind, seed: number, act: Act, at: THREE.Vector3, yaw: number, scale?: number): Extra {
    const rig = this.world.createCharacter({ kind, seed, scale }) as RigX;
    this.world.scene.add(rig.object);
    getCameraBVH(this.world.scene).skip.add(rig.object);
    const x: Extra = {
      rig, act, pos: at.clone(), home: at.clone(), yaw, homeYaw: yaw, pose: 'idle', seed, timer: 1 + (seed % 7) * 0.6, acc: 0, frame: seed % 4,
      scale: rig.object.scale.y || 1, a: 0, speed: 0, target: at.clone(), visible: true, quiet: seed % 5 === 2, cheerT: 0, lean: 0,
    };
    rig.object.position.copy(at);
    rig.object.rotation.y = yaw;
    rig.resetSecondary?.();
    this.list.push(x);
    return x;
  }

  private pose(x: Extra, p: CharacterPose) {
    if (x.pose === p) return;
    x.pose = p;
    x.rig.setPose(p);
  }

  // ------------------------------------------------------------------ casting
  sit(at: THREE.Vector3, yaw: number, seed: number, seatH = 0.42) {
    const child = seed % 6 === 4;
    const x = this.make(child ? 'child' : ADULTS[seed % ADULTS.length], seed, 'sit', at, yaw, child ? 0.66 : undefined);
    x.rig.setSitHeight?.(seatH / x.scale);
    this.pose(x, 'sit');
    return x;
  }
  stand(at: THREE.Vector3, yaw: number, seed: number) {
    const child = seed % 7 === 3;
    const x = this.make(child ? 'child' : ADULTS[(seed * 3) % ADULTS.length], seed, 'stand', at, yaw, child ? 0.68 : undefined);
    return x;
  }
  /** one of the ring dancers; during speeches they stand at `at` in front of the stage */
  dancer(i: number, n: number, seed: number, at: THREE.Vector3, yaw: number) {
    const x = this.make(ADULTS[(seed * 5) % ADULTS.length], seed, 'dance', at, yaw);
    x.a = (i / n) * TAU;
    return x;
  }
  get dancers() {
    return this.list.filter((x) => x.act === 'dance').length;
  }
  kid(at: THREE.Vector3, seed: number, sparkler: THREE.Object3D | null) {
    const x = this.make('child', seed, 'kid', at, 0, 0.62 + (seed % 3) * 0.04);
    if (sparkler) x.rig.attach?.(sparkler, 'handR', V3(0, -0.04, 0.02));
    x.speed = 2.6 + (seed % 4) * 0.25;
    return x;
  }
  /** one of a tug-of-vine team */
  puller(at: THREE.Vector3, yaw: number, seed: number, kind: CharacterKind = seed % 2 ? 'builder' : 'gatherer') {
    const x = this.make(kind, seed, 'pull', at, yaw);
    this.pose(x, 'carry');
    return x;
  }
  /** a villager waiting beside the road */
  road(at: THREE.Vector3, yaw: number, seed: number, child = false) {
    const x = this.make(child ? 'child' : ADULTS[(seed * 7) % ADULTS.length], seed, 'road', at, yaw, child ? 0.66 : undefined);
    return x;
  }

  remove(x: Extra) {
    const i = this.list.indexOf(x);
    if (i >= 0) this.list.splice(i, 1);
    getCameraBVH(this.world.scene).skip.delete(x.rig.object);
    x.rig.object.removeFromParent();
    x.rig.dispose();
  }
  removeAct(a: Act) {
    for (const x of this.list.filter((e) => e.act === a)) this.remove(x);
  }

  setVisible(v: boolean) {
    this.hidden = !v;
    for (const x of this.list) x.rig.object.visible = v;
  }

  /** hands up for a few seconds (the quiet ones stay quiet) */
  cheer(seconds = 2.6) {
    for (const x of this.list) if (!x.quiet && x.act !== 'kid' && x.act !== 'race' && x.act !== 'pull') x.cheerT = seconds * (0.7 + ((x.seed * 37) % 60) / 100);
  }

  // ------------------------------------------------------------------ per frame
  private update(dt: number) {
    if (dt <= 0 || this.hidden) return;
    const cam = getEngine().camera;
    cam.getWorldPosition(this.cam);
    const me = this.player?.() ?? null;
    const beat = this.beat();
    if (this.ring) {
      // four phrases one way, four the other
      const phrase = Math.floor(beat / 32) % 2 === 0 ? 1 : -1;
      this.ring.dir = phrase;
      const v = this.mood === 'mill' || this.mood === 'cheer' ? 0.95 : 0;
      this.ring.angle += (v / this.ring.r) * phrase * dt;
    }
    for (const x of this.list) {
      this.behave(x, dt, beat, me);
      const o = x.rig.object;
      const d = this.cam.distanceTo(x.pos);
      o.visible = d < 170 && !(this.lens && Math.hypot(this.lens.p.x - x.pos.x, this.lens.p.z - x.pos.z) < this.lens.r);
      if (!o.visible) continue;
      // LOD: far folk animate at half / quarter rate
      x.acc += dt;
      x.frame++;
      const every = d > 60 ? 4 : d > 26 ? 2 : 1;
      o.position.copy(x.pos);
      o.rotation.set(0, x.yaw, 0);
      if (x.lean) o.rotateX(-x.lean);
      if (x.frame % every) continue;
      x.rig.update(x.acc, x.pose === 'walk' || x.pose === 'run' ? x.speed : 0);
      x.acc = 0;
    }
  }

  private turn(x: Extra, yaw: number, k: number, dt: number) {
    let d = yaw - x.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    x.yaw += d * (1 - Math.exp(-k * dt));
  }

  private behave(x: Extra, dt: number, beat: number, me: THREE.Vector3 | null) {
    x.timer -= dt;
    x.cheerT = Math.max(0, x.cheerT - dt);
    const listening = this.mood === 'listen' || this.mood === 'still';
    switch (x.act) {
      case 'sit': {
        if (listening && this.focus) x.rig.lookAt(this.focus);
        if (!listening && x.timer <= 0) {
          x.timer = 3 + ((x.seed * 13) % 5);
          const near = me && me.distanceTo(x.pos) < 6;
          x.rig.lookAt(near ? this.tmp.copy(me!).setY(me!.y + 1.5) : x.seed % 2 ? this.tmp.copy(this.ring?.c ?? x.pos).setY((this.ring?.c.y ?? x.pos.y) + 0.8) : null);
        }
        break;
      }
      case 'stand':
      case 'road': {
        const watch = x.act === 'road' ? this.passing : listening ? this.focus : null;
        if (watch) {
          const wy = Math.atan2(watch.x - x.pos.x, watch.z - x.pos.z);
          const dist = Math.hypot(watch.x - x.pos.x, watch.z - x.pos.z);
          if (x.act === 'stand' || dist < 34) {
            this.turn(x, wy, 3.2, dt);
            x.rig.lookAt(watch);
          }
          if (x.act === 'road') {
            const close = dist < 14 && !x.quiet;
            this.pose(x, close || x.cheerT > 0 ? 'cheer' : 'idle');
          } else this.pose(x, x.cheerT > 0 ? 'cheer' : 'idle');
        } else {
          this.turn(x, x.homeYaw + Math.sin(beat * 0.11 + x.seed) * 0.25, 2, dt);
          if (x.cheerT > 0) this.pose(x, 'cheer');
          else if (x.timer <= 0) {
            x.timer = 2.5 + ((x.seed * 7) % 6);
            const r = (x.seed * 31 + Math.floor(beat)) % 10;
            this.pose(x, x.quiet ? 'idle' : r < 3 ? 'argue' : r < 6 ? 'cheer' : 'idle');
            x.rig.lookAt(me && me.distanceTo(x.pos) < 5 ? this.tmp.copy(me).setY(me.y + 1.5) : null);
          }
        }
        this.giveWay(x, me, dt);
        // a small sway on the beat
        const sway = this.mood === 'mill' && !x.quiet ? Math.abs(Math.sin((beat * Math.PI) / 1 + x.seed)) * 0.025 : 0;
        x.pos.y = x.home.y + sway;
        break;
      }
      case 'dance': {
        if (listening) {
          // audience: hold the spot, face the stage
          x.pos.copy(x.home);
          if (this.focus) {
            this.turn(x, Math.atan2(this.focus.x - x.pos.x, this.focus.z - x.pos.z), 4, dt);
            x.rig.lookAt(this.focus);
          }
          this.pose(x, x.cheerT > 0 ? 'cheer' : 'idle');
          break;
        }
        const g = this.ring!;
        const ang = g.angle + x.a;
        const r = g.r + Math.sin((beat / 8) * Math.PI) * 0.35;
        const tx = g.c.x + Math.sin(ang) * r, tz = g.c.z + Math.cos(ang) * r;
        const far = Math.hypot(tx - x.pos.x, tz - x.pos.z) > 3;
        const k = far ? 1 : 1 - Math.exp(-9 * dt);
        x.pos.x += (tx - x.pos.x) * k;
        x.pos.z += (tz - x.pos.z) * k;
        x.pos.y = this.heightAt(x.pos.x, x.pos.z) + 0.02 + Math.pow(Math.abs(Math.sin(beat * Math.PI)), 1.6) * 0.16;
        // three phrases hands-up facing the fire, one linked round the ring
        x.rig.lookAt(this.tmp.copy(g.c).setY(g.c.y + 1.4));
        if (Math.floor(beat / 8) % 4 === 3) {
          this.turn(x, ang + (g.dir * Math.PI) / 2, 6, dt);
          x.speed = 1.5;
          this.pose(x, 'walk');
        } else {
          this.turn(x, ang + Math.PI + Math.sin(beat * Math.PI) * 0.22, 8, dt);
          this.pose(x, 'cheer');
        }
        break;
      }
      case 'race':
        this.pose(x, 'run');
        break;
      case 'pull':
        break;
      case 'kid': {
        if (listening) {
          if (this.focus) this.turn(x, Math.atan2(this.focus.x - x.pos.x, this.focus.z - x.pos.z), 4, dt);
          this.pose(x, x.seed % 2 ? 'idle' : 'cheer');
          break;
        }
        const dx = x.target.x - x.pos.x, dz = x.target.z - x.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.8 || x.timer < -9) {
          // next stop: somewhere open on the plaza, or straight at the player for a lap
          this.pose(x, 'cheer');
          if (x.timer <= 0) {
            x.timer = 0.6 + ((x.seed * 11) % 4) * 0.5;
            for (let k = 0; k < 14; k++) {
              const a = Math.random() * TAU, r = (0.35 + 0.45 * Math.random()) * this.bounds.R;
              const px = this.bounds.c.x + Math.sin(a) * r, pz = this.bounds.c.z + Math.cos(a) * r;
              if (this.clear(px, pz) < 0.7) continue;
              if (!this.openLine(x.pos.x, x.pos.z, px, pz)) continue;
              x.target.set(px, 0, pz);
              break;
            }
            x.timer = 3;
          }
          break;
        }
        this.pose(x, 'run');
        this.turn(x, Math.atan2(dx, dz), 7, dt);
        const st = Math.min(d, x.speed * dt);
        x.pos.x += (dx / d) * st;
        x.pos.z += (dz / d) * st;
        x.pos.y = this.heightAt(x.pos.x, x.pos.z);
        if (me && Math.hypot(me.x - x.pos.x, me.z - x.pos.z) < 0.7) x.target.copy(x.pos);
        break;
      }
    }
  }

  private openLine(ax: number, az: number, bx: number, bz: number) {
    for (let i = 1; i < 10; i++) if (this.clear(ax + ((bx - ax) * i) / 10, az + ((bz - az) * i) / 10) < 0.45) return false;
    return true;
  }

  /** step aside for the player, then back */
  private giveWay(x: Extra, me: THREE.Vector3 | null, dt: number) {
    let tx = x.home.x, tz = x.home.z;
    if (me) {
      const dx = x.pos.x - me.x, dz = x.pos.z - me.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.95 && d > 1e-3 && Math.abs(me.y - x.pos.y) < 1.5) {
        tx = x.pos.x + (dx / d) * 0.6;
        tz = x.pos.z + (dz / d) * 0.6;
      }
    }
    const k = 1 - Math.exp(-5 * dt);
    x.pos.x += (tx - x.pos.x) * k;
    x.pos.z += (tz - x.pos.z) * k;
  }

  dispose() {
    this.off?.();
    this.off = null;
    for (const x of [...this.list]) this.remove(x);
  }
}
