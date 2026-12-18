// The cinematic Director: a declarative shot timeline evaluated against the song clock every frame.
// Shots own a camera function (pure, so we can evaluate any time for seeking / handoff), a "look"
// (time of day, grade, post FX, world effects — fully re-applied on every cut so seeking is exact),
// optional per-frame logic, DOF, handheld drift and beat-reactive FOV kicks.
import * as THREE from 'three';
import type { Engine } from '../../core/engine';
import type { GradeSettings } from '../../core/postfx';
import { GRADES } from '../../core/postfx';
import type { World } from '../../world/types';
import type { MusicHandle, SfxName, SfxOptions } from '../../audio/types';
import { SongClock } from './clock';
import type { BeatMap } from './beats';
import { vnoise } from './curves';

export type GradeSpec = keyof typeof GRADES | Partial<GradeSettings>;

export interface CamPose {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fov: number;
  /** radians */
  roll: number;
}

export interface ShotTime {
  /** song time */
  t: number;
  /** seconds since shot start */
  local: number;
  dur: number;
  /** 0..1 linear progress through the shot */
  u: number;
  dt: number;
}

export interface LookSpec {
  scene?: 'world' | 'stage';
  /** hours; [from, to] lerps across the shot (smoothstep) */
  tod?: number | [number, number];
  fog?: number | [number, number];
  grade?: GradeSpec;
  bloom?: number;
  vignette?: number;
  chroma?: number;
  silver?: number;
  /** [weight, exposure]; null = the world's own default */
  godRays?: [number, number] | null;
  mossGlow?: number;
  canyonStars?: number;
  villagers?: boolean;
  veins?: number;
  birds?: boolean;
  /** heart-stress overlay [amount, bpm] */
  stress?: [number, number];
}

export interface DofSpec {
  focus: number | 'look' | ((st: ShotTime, pose: CamPose) => number);
  range: number;
  bokeh: number;
}

export interface Shot<C> {
  id: string;
  start: number;
  end: number;
  look?: LookSpec;
  cam: (st: ShotTime, out: CamPose, ctx: C) => void;
  /** handheld drift amplitude in degrees (0 = locked off) */
  handheld?: number | ((st: ShotTime) => number);
  dof?: DofSpec | null;
  /** beat-reactive FOV punch in degrees */
  kick?: number;
  enter?(ctx: C, st: ShotTime): void;
  update?(ctx: C, st: ShotTime): void;
  exit?(ctx: C): void;
}

export interface CineEvent<C> {
  at: number;
  fn: (ctx: C) => void;
}

export interface CineCtxBase {
  engine: Engine;
  world: World;
  cam: THREE.PerspectiveCamera;
  reduceMotion: boolean;
  beats: BeatMap;
  /** current song time / frame dt (dt = 0 while paused) */
  t: number;
  dt: number;
  stageScene: THREE.Scene | null;
  setBirds?(visible: boolean): void;
  sfx(name: SfxName, opts?: SfxOptions): void;
}

export const DEFAULT_LOOK: Required<Omit<LookSpec, 'godRays'>> & { godRays: [number, number] | null } = {
  scene: 'world',
  tod: 5.6,
  fog: 1,
  grade: 'dawn',
  bloom: 1.15,
  vignette: 0.5,
  chroma: 0,
  silver: 0,
  godRays: null,
  mossGlow: 1,
  canyonStars: 0,
  villagers: true,
  veins: 0,
  birds: false,
  stress: [0, 70],
};

export interface DirectorOptions<C extends CineCtxBase> {
  ctx: C;
  shots: Shot<C>[];
  events: CineEvent<C>[];
  beats: BeatMap;
  /** song time at which onEnd fires */
  end: number;
  /** called every frame after the shot (global fades, overlay, letterbox...) */
  onFrame?: (ctx: C, t: number) => void;
  /** time was discontinuous this frame (stall / resync / seek): reset secondary motion (cloth, rigs, particles) */
  onJump?: (ctx: C) => void;
  onEnd?: () => void;
  /** (re)start the music at a song time; resolves with the handle or null if audio is unavailable */
  startMusic?: (at: number) => Promise<MusicHandle | null>;
  stopMusic?: () => void;
}

const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();

export class Director<C extends CineCtxBase> {
  readonly clock = new SongClock();
  readonly shots: Shot<C>[];
  private cur: Shot<C> | null = null;
  private lastT = -1;
  private pose: CamPose = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, roll: 0 };
  private ended = false;
  private applied: Record<string, unknown> = {};
  private baseGodRays: [number, number] | null = null;
  private musicToken = 0;

  constructor(private o: DirectorOptions<C>) {
    this.shots = [...o.shots].sort((a, b) => a.start - b.start);
    this.baseGodRays = readGodRays(o.ctx.engine);
  }

  get t() {
    return this.clock.t;
  }
  get shot() {
    return this.cur?.id ?? '';
  }
  get paused() {
    return this.clock.paused;
  }
  get finished() {
    return this.ended;
  }

  /** Begin at a song time. If `play` the music starts and drives the clock. */
  async start(at: number, play: boolean) {
    this.clock.set(at);
    this.lastT = at;
    this.clock.paused = !play;
    if (play) await this.playMusicFrom(at);
  }

  private async playMusicFrom(at: number): Promise<void> {
    const token = ++this.musicToken;
    this.clock.detach();
    if (!this.o.startMusic) return;
    this.clock.waitForMusic(3.5);
    let handle: MusicHandle | null = null;
    try {
      handle = await this.o.startMusic(at);
    } catch (e) {
      console.warn('[cine] music failed, running on the wall clock', e);
    }
    if (token !== this.musicToken) {
      // superseded by a newer seek
      return;
    }
    if (!handle) {
      this.clock.mode = 'wall';
      return;
    }
    if (this.clock.mode === 'wall' && Math.abs(this.clock.t - at) > 0.25) {
      // music arrived late — re-cue it at the current visual time instead of jumping the picture back
      this.o.stopMusic?.();
      return this.playMusicFrom(this.clock.t);
    }
    this.clock.attach(handle);
  }

  pause() {
    if (this.clock.paused) return;
    this.clock.paused = true;
    this.musicToken++;
    this.o.stopMusic?.();
    this.clock.detach();
  }
  resume() {
    if (!this.clock.paused) return;
    this.clock.paused = false;
    void this.playMusicFrom(this.clock.t);
  }
  seek(t: number) {
    this.clock.set(Math.max(0, t));
    this.lastT = this.clock.t;
    this.ended = false;
    this.cur?.exit?.(this.o.ctx);
    this.cur = null;
    if (!this.clock.paused) void this.playMusicFrom(this.clock.t);
  }

  shotAt(t: number): Shot<C> {
    const s = this.shots;
    for (let i = s.length - 1; i >= 0; i--) if (t >= s[i].start) return s[i];
    return s[0];
  }

  stTime(shot: Shot<C>, t: number, dt: number): ShotTime {
    const dur = shot.end - shot.start;
    const local = t - shot.start;
    return { t, local, dur, u: Math.min(1, Math.max(0, local / dur)), dt };
  }

  /** Pure evaluation of the base camera pose at a song time (no handheld). */
  evalPose(t: number, out: CamPose = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, roll: 0 }) {
    const shot = this.shotAt(t);
    out.roll = 0;
    shot.cam(this.stTime(shot, t, 0), out, this.o.ctx);
    return out;
  }

  update(rawDt: number) {
    const ctx = this.o.ctx;
    const t = this.clock.update(rawDt);
    // song-time animation is evaluated at t; anything integrated per frame never sees more than ~2 frames of dt
    const dt = this.clock.paused ? 0 : Math.min(rawDt, 1 / 30);
    ctx.t = t;
    ctx.dt = dt;
    if (this.clock.jumped && this.cur) this.o.onJump?.(ctx);

    const shot = this.shotAt(t);
    const st = this.stTime(shot, t, dt);
    if (shot !== this.cur) {
      this.cur?.exit?.(ctx);
      this.cur = shot;
      this.applyLook(shot, st, true);
      shot.enter?.(ctx, st);
    } else this.applyLook(shot, st, false);

    // one-shot accents (skipped when time jumps, e.g. seeking)
    if (!this.clock.skipEvents && t > this.lastT) {
      for (const e of this.o.events) if (e.at > this.lastT && e.at <= t) e.fn(ctx);
    }
    this.lastT = t;

    shot.update?.(ctx, st);
    this.pose.roll = 0;
    shot.cam(st, this.pose, ctx);
    this.applyCamera(shot, st);
    this.o.onFrame?.(ctx, t);

    if (!this.ended && t >= this.o.end && !this.clock.paused) {
      this.ended = true;
      this.o.onEnd?.();
    }
  }

  private applyCamera(shot: Shot<C>, st: ShotTime) {
    const { cam, reduceMotion, beats } = this.o.ctx;
    const p = this.pose;
    cam.position.copy(p.pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(p.look);
    let roll = p.roll;
    const hv = typeof shot.handheld === 'function' ? shot.handheld(st) : shot.handheld ?? 0;
    const hh = hv * (reduceMotion ? 0.35 : 1) * (Math.PI / 180);
    if (hh > 0) {
      const x = st.t;
      const yaw = (vnoise(x * 0.31, 1) * 0.75 + vnoise(x * 1.13, 2) * 0.25) * hh;
      const pitch = (vnoise(x * 0.27, 3) * 0.75 + vnoise(x * 1.31, 4) * 0.25) * hh * 0.8;
      roll += vnoise(x * 0.21, 5) * hh * 0.6;
      tmpE.set(pitch, yaw, 0, 'YXZ');
      cam.quaternion.multiply(tmpQ.setFromEuler(tmpE));
    }
    if (roll) cam.quaternion.multiply(tmpQ.setFromAxisAngle(AXIS_Z, roll));
    let fov = p.fov;
    if (shot.kick && !reduceMotion) fov -= shot.kick * beats.env(st.t, 0.11);
    if (Math.abs(cam.fov - fov) > 1e-4) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
    // depth of field
    const post = this.o.ctx.engine.post;
    if (shot.dof) {
      const d = shot.dof;
      const focus = d.focus === 'look' ? p.pos.distanceTo(p.look) : typeof d.focus === 'function' ? d.focus(st, p) : d.focus;
      post.setDOF(focus, d.range, d.bokeh);
    } else if (this.applied.dofOff !== true) {
      post.setDOF(200, 120, 0);
      this.applied.dofOff = true;
    }
    if (shot.dof) this.applied.dofOff = false;
  }

  /** Apply a shot's look. On a cut (`snap`) everything is set and damped values are snapped. */
  private applyLook(shot: Shot<C>, st: ShotTime, snap: boolean) {
    const L = { ...DEFAULT_LOOK, ...shot.look } as typeof DEFAULT_LOOK;
    const { engine, world } = this.o.ctx;
    const post = engine.post;
    const k = st.u * st.u * (3 - 2 * st.u);
    const tod = Array.isArray(L.tod) ? L.tod[0] + (L.tod[1] - L.tod[0]) * k : L.tod;
    const fog = Array.isArray(L.fog) ? L.fog[0] + (L.fog[1] - L.fog[0]) * k : L.fog;
    if (snap || Math.abs((this.applied.tod as number) - tod) > 0.002) {
      this.applied.tod = tod;
      safe(() => world.setTimeOfDay(tod, 0));
    }
    if (snap || Math.abs((this.applied.fog as number) - fog) > 0.002) {
      this.applied.fog = fog;
      safe(() => world.setFog(fog, 0));
    }
    if (!snap) return;
    // scene
    const scene = L.scene === 'stage' && this.o.ctx.stageScene ? this.o.ctx.stageScene : world.scene;
    if (engine.scene !== scene) {
      engine.scene = scene;
      post.setView(scene, this.o.ctx.cam);
    }
    post.setGrade(L.grade);
    post.setBloom(L.bloom);
    post.setVignette(L.vignette);
    post.setChromatic(L.chroma);
    post.setSilver(L.silver);
    post.setStress(L.stress[0], L.stress[1]);
    const gr = L.scene === 'stage' ? ([0, 0] as [number, number]) : L.godRays ?? this.baseGodRays;
    if (gr) post.setGodRaysStrength(gr[0], gr[1]);
    snapPost(engine);
    safe(() => world.setMossGlow(L.mossGlow));
    safe(() => world.setCanyonStars(L.canyonStars));
    safe(() => world.setAmbientVillagers(L.villagers));
    safe(() => world.motherTree?.setVeins(L.veins));
    this.o.ctx.setBirds?.(L.birds);
  }

  /** Run after the world's own update: re-assert per-shot overrides the world sets every frame (god rays). */
  lateUpdate() {
    const s = this.cur;
    if (!s) return;
    const L = s.look;
    if (L?.scene === 'stage') return;
    if (L?.godRays) this.o.ctx.engine.post.setGodRaysStrength(L.godRays[0], L.godRays[1]);
  }

  restoreGodRays() {
    if (this.baseGodRays) this.o.ctx.engine.post.setGodRaysStrength(this.baseGodRays[0], this.baseGodRays[1]);
  }
}

const AXIS_Z = new THREE.Vector3(0, 0, 1);

function safe(fn: () => void) {
  try {
    fn();
  } catch (e) {
    console.warn('[cine]', e);
  }
}

function readGodRays(engine: Engine): [number, number] | null {
  const m: any = (engine.post.godRays as any)?.godRaysMaterial;
  if (!m?.uniforms?.weight) return null;
  return [m.uniforms.weight.value, m.uniforms.exposure.value];
}

/** Snap damped post values to their targets (hard cuts must not drift for a second). */
export function snapPost(engine: Engine) {
  engine.post.snap();
}
