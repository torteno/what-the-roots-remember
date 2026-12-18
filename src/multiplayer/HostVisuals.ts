// HostVisuals — the projector's 3D: a slow cinematic orbit around the Mother Tree, one glowing lantern per player in
// its platforms and crown, integrity → corruption / veins / leaves / cracks / silver grade / adaptive score, and the
// collapse choreography. Used by HostScreen (projector) and SoloGroveScreen (as a backdrop).
import * as THREE from 'three';
import { audio } from '../audio';
import type { AdaptiveScoreState, AmbienceProfile } from '../audio/types';
import { getEngine } from '../core/engine';
import { damp, smoothstep } from '../core/math';
import { save } from '../core/save';
import { heightAt, LEAP, MOTHER_TREE } from '../world/layout';
import type { World } from '../world/types';
import type { House } from '../minigames/types';
import type { Phase } from './protocol';
import { SightMap, liftAt, pickAzimuth, fallenTargets, type SightTarget } from './hostCamera';

export interface LanternInfo {
  id: string;
  name: string;
  house: House;
  online: boolean;
  champion: boolean;
  tungsten: number;
  leap: 'ok' | 'fail' | null;
}

interface Lantern extends LanternInfo {
  slot: number;
  base: THREE.Vector3;
  pos: THREE.Vector3;
  flash: number;
  flashColor: THREE.Color;
  spawn: number;
  bob: number;
  fly: number; // 0..1 leap flight progress
  flyFrom: THREE.Vector3 | null;
  label: HTMLElement | null;
}

interface Shot {
  r: number;
  h: number;
  ty: number;
  fov: number;
  speed: number;
  dur: number;
  /** metres the camera may crane up at an azimuth to see past the forest (beyond that the azimuth is skipped) */
  lift: number;
  /** heights on the Mother Tree's axis that must be in clear view */
  aim: number[];
  /** azimuth (radians, 0 = east/canyon) the shot prefers to sit around */
  prefer?: { az: number; spread: number };
}
const FALL_SIDE_AZ = Math.atan2(MOTHER_TREE.fallDir.x, -MOTHER_TREE.fallDir.z);
const SHOTS: Record<string, Shot> = {
  wide: { r: 112, h: 34, ty: 56, fov: 50, speed: 0.045, dur: 16, lift: 40, aim: [22, 56, 112] },
  low: { r: 44, h: 7, ty: 64, fov: 64, speed: 0.06, dur: 12, lift: 4, aim: [30, 64] },
  crown: { r: 104, h: 142, ty: 92, fov: 52, speed: 0.05, dur: 13, lift: 30, aim: [92, 140] },
  platform: { r: 36, h: 42, ty: 36, fov: 56, speed: -0.07, dur: 12, lift: 8, aim: [36] },
  vista: { r: 185, h: 62, ty: 50, fov: 40, speed: 0.03, dur: 15, lift: 60, aim: [20, 50, 115], prefer: { az: 0, spread: 0.9 } },
  lobby: { r: 150, h: 38, ty: 66, fov: 44, speed: 0.018, dur: 999, lift: 50, aim: [16, 66, 128], prefer: { az: 0.35, spread: 0.7 } },
  night: { r: 96, h: 16, ty: 74, fov: 52, speed: 0.02, dur: 999, lift: 34, aim: [40, 74] },
  crack: { r: 27, h: 8, ty: 11, fov: 44, speed: 0.018, dur: 7, lift: 3, aim: [11] },
  end: { r: 150, h: 46, ty: 48, fov: 44, speed: 0.02, dur: 999, lift: 40, aim: [20, 48, 112] },
  ruin: { r: 130, h: 40, ty: 12, fov: 46, speed: 0.012, dur: 999, lift: 60, aim: [], prefer: { az: FALL_SIDE_AZ, spread: 1.3 } },
};
const DAY_CYCLE = ['wide', 'low', 'platform', 'crown', 'vista'];

const HOUSE_COL: Record<House, THREE.Color> = {
  violet: new THREE.Color(0xb79cff),
  red: new THREE.Color(0xff8a6b),
  blue: new THREE.Color(0x6fb6ff),
};
const SILVER = new THREE.Color(0xd8f6ff);
const AMBER = new THREE.Color(0xffd38a);
const MAX_LANTERNS = 64;
const MP_CAM_DEBUG = /[?&]mpdebug\b/.test(location.search);

const vert = /* glsl */ `
attribute vec3 color;
attribute float size;
attribute float glow;
varying vec3 vColor;
varying float vGlow;
void main() {
  vColor = color;
  vGlow = glow;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * (900.0 / max(1.0, -mv.z));
  gl_Position = projectionMatrix * mv;
}`;
const frag = /* glsl */ `
varying vec3 vColor;
varying float vGlow;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float core = smoothstep(0.32, 0.0, r);
  float halo = pow(1.0 - r, 2.2) * 0.55;
  float a = (core + halo) * vGlow;
  gl_FragColor = vec4(vColor * (core * 2.2 + halo) * vGlow, a);
}`;

export class HostVisuals {
  private engine = getEngine();
  private off: (() => void) | null = null;
  private lanterns = new Map<string, Lantern>();
  private points: THREE.Points;
  private geo: THREE.BufferGeometry;
  private labels: HTMLElement;
  private showNames = false;
  // integrity / mood
  private shownInteg = 100;
  private targetInteg = 100;
  private woven = false;
  private unsealed = false;
  private phase: Phase = 'lobby';
  private lastScore = '';
  private ambience: AmbienceProfile | '' = '';
  // camera
  private az = Math.random() * Math.PI * 2;
  private cam = { r: 140, h: 30, ty: 62, fov: 46, speed: 0.025 };
  private shotName = 'lobby';
  private shotT = 0;
  private cycleIdx = 0;
  private override: { name: string; until: number } | null = null;
  private sight: SightMap | null = null;
  private plans = new Map<string, { plan: Float32Array; limit: number }>();
  private dir = 1;
  private vel = 0;
  private lift = 0;
  private safeLift = 0;
  private collapsePos: THREE.Vector3 | null = null;
  private aimV = new THREE.Vector3();
  private collapsing = false;
  private collapsed = false;
  private fallMat = new THREE.Matrix4();
  private tmpM = new THREE.Matrix4();
  private tmpV = new THREE.Vector3();
  private look = new THREE.Vector3(0, 60, 0);
  private time = 0;

  constructor(private world: World, private opts: { compact?: boolean; labelsRoot?: HTMLElement } = {}) {
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_LANTERNS * 3), 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_LANTERNS * 3), 3));
    this.geo.setAttribute('size', new THREE.BufferAttribute(new Float32Array(MAX_LANTERNS), 1));
    this.geo.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(MAX_LANTERNS), 1));
    this.geo.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.labels = document.createElement('div');
    this.labels.className = 'mp-lantern-labels';
  }

  start() {
    const w = this.world;
    this.engine.setView(w.scene, w.camera);
    this.engine.renderingEnabled = true;
    w.scene.add(this.points);
    (this.opts.labelsRoot ?? document.body).appendChild(this.labels);
    w.motherTree.reset();
    w.setAmbientVillagers(true);
    try {
      this.sight = new SightMap(w);
    } catch (e) {
      console.warn('[grove] sight map unavailable', e);
    }
    w.setDust(0);
    w.setCanyonStars(0);
    this.applyTree(1);
    this.setPhase('lobby', 0, true);
    // run before the world update (priority 50) so the world's camera shake is applied on top of our framing
    this.off = this.engine.onUpdate((dt) => this.update(dt), 40);
  }

  dispose() {
    this.off?.();
    this.off = null;
    this.world.scene.remove(this.points);
    this.geo.dispose();
    (this.points.material as THREE.Material).dispose();
    this.labels.remove();
    const w = this.world;
    w.motherTree.reset();
    w.setCorruption(0);
    w.motherTree.setVeins(0);
    w.motherTree.setDamage(0);
    w.motherTree.setLeaves(1);
    w.setDust(0);
    w.setCanyonStars(0);
    w.setMossGlow(1);
    w.camera.fov = 55;
    w.camera.updateProjectionMatrix();
    this.engine.post.setSilver(0);
    this.engine.post.setGrade('day');
    this.engine.post.setFade(0);
    audio.setScore(null, 2);
  }

  // ------------------------------------------------------------------------------------------------ inputs
  setIntegrity(v: number) {
    this.targetInteg = Math.max(0, Math.min(100, v));
  }
  setFlags(f: { woven: boolean; unsealed: boolean }) {
    if (f.woven && !this.woven) this.world.motherTree.shudder(0.7);
    this.woven = f.woven;
    this.unsealed = f.unsealed;
  }
  setShowNames(on: boolean) {
    this.showNames = on;
    this.labels.classList.toggle('on', on);
  }

  setPhase(phase: Phase, day: number, instant = false) {
    const prev = this.phase;
    this.phase = phase;
    const w = this.world;
    const post = this.engine.post;
    if (phase === 'lobby' || phase === 'intro') {
      w.setTimeOfDay(6.55, 0);
      post.setGrade('dawn');
      this.cutTo('lobby');
    } else if (phase === 'day') {
      if (!instant && prev !== 'lobby' && prev !== 'intro') {
        // night → morning: a short dip to black hides the sun jumping round the sky
        post.fadeTo(1, 0x000000, 5);
        setTimeout(() => {
          w.setTimeOfDay(7, 0);
          w.setTimeOfDay(17.6, this.dayLenS);
          this.cutTo(DAY_CYCLE[this.cycleIdx], true);
          post.fadeTo(0, 0x000000, 2);
        }, 420);
      } else {
        w.setTimeOfDay(7, instant ? 0 : 2.5);
        setTimeout(() => w.setTimeOfDay(17.6, this.dayLenS), instant ? 0 : 2600);
      }
      post.setGrade('day');
      this.cycleIdx = day % DAY_CYCLE.length;
      this.cutTo(DAY_CYCLE[this.cycleIdx]);
    } else if (phase === 'council') {
      w.setTimeOfDay(19.3, 4);
      post.setGrade('dusk');
      this.cutTo('night');
    } else if (phase === 'night') {
      w.setTimeOfDay(21.8, 3);
      post.setGrade('night');
      this.cutTo('night');
    } else if (phase === 'ended') {
      if (!this.collapsed) {
        w.setTimeOfDay(6.9, 4);
        post.setGrade('dawn');
        this.cutTo('end');
      } else {
        w.setTimeOfDay(20.5, 3);
        post.setGrade('ruin');
        w.setCanyonStars(1);
        this.cutTo('ruin');
      }
    }
    this.refreshAudio(true);
  }
  /** seconds of a day phase (for the time-lapse); set by the screen from the rules timing */
  dayLenS = 40;

  setPlayers(list: LanternInfo[]) {
    const seen = new Set<string>();
    for (const p of list) {
      seen.add(p.id);
      let l = this.lanterns.get(p.id);
      if (!l) {
        const slot = this.nextSlot();
        const base = this.slotPos(slot, p.id);
        l = {
          ...p,
          slot,
          base,
          pos: base.clone(),
          flash: 1,
          flashColor: AMBER.clone(),
          spawn: 0,
          bob: Math.random() * 10,
          fly: 0,
          flyFrom: null,
          label: null,
        };
        const lab = document.createElement('div');
        lab.className = `mp-lantern-label h-${p.house}`;
        lab.textContent = p.name;
        this.labels.appendChild(lab);
        l.label = lab;
        this.lanterns.set(p.id, l);
      } else {
        if (p.leap && !l.leap) {
          if (p.leap === 'ok') {
            l.flyFrom = l.pos.clone();
            l.fly = 0.0001;
          }
        }
        Object.assign(l, p);
        if (l.label && l.label.textContent !== p.name) l.label.textContent = p.name;
      }
    }
    for (const [id, l] of this.lanterns) {
      if (!seen.has(id)) {
        l.label?.remove();
        this.lanterns.delete(id);
      }
    }
  }

  pulse(id: string, kind: 'infuse' | 'smuggle' | 'join') {
    const l = this.lanterns.get(id);
    if (!l) return;
    l.flash = 1;
    l.flashColor.copy(kind === 'join' ? AMBER : kind === 'smuggle' ? new THREE.Color(0xff6b6b) : SILVER);
    if (kind !== 'join') {
      this.world.burst?.('silver', l.pos.clone(), 14, 0xd8f6ff);
      this.world.motherTree.shudder(0.12);
    }
  }

  /** dramatic dolly-in on the cracks when integrity crosses a threshold */
  closeUp(level: number) {
    if (this.collapsing || this.phase !== 'day') return;
    this.override = { name: 'crack', until: this.time + (this.opts.compact ? 5 : 7) };
    this.world.motherTree.shudder(level <= 25 ? 1 : 0.6);
    this.world.shake(level <= 25 ? 0.5 : 0.25, 1.2);
    audio.sfx(level <= 25 ? 'crack_big' : 'tree_groan', { volume: 0.9 });
    if (level <= 50) audio.sfx('creak', { volume: 0.7, delay: 0.6 });
  }

  /** the fall. Resolves when the dust settles. */
  async collapse() {
    if (this.collapsing || this.collapsed) return;
    this.collapsing = true;
    const w = this.world;
    const post = this.engine.post;
    this.override = null;
    w.setTimeOfDay(19.6, 2);
    post.setGrade('dusk');
    audio.setScore({ mood: 'collapse', intensity: 1, corruption: 1 }, 1.5);
    audio.sfx('tree_groan', { volume: 1 });
    audio.sfx('rumble', { volume: 1, delay: 0.4 });
    w.motherTree.shudder(1);
    w.shake(0.35, 2.2);
    const reduce = save.settings.reduceMotion;
    await new Promise((r) => setTimeout(r, 1600));
    await w.motherTree.playCollapse({
      duration: 8,
      onSplit: () => {
        audio.sfx('crack_big', { volume: 1 });
        audio.sfx('crowd_gasp', { volume: 0.8, delay: 0.3 });
        w.shake(reduce ? 0.3 : 1.1, 1.6);
        post.flash(0xe6f2ff, reduce ? 0.2 : 0.6);
      },
      onTip: () => {
        audio.sfx('debris', { volume: 0.8 });
        audio.sfx('whoosh', { volume: 0.8, delay: 1.2 });
      },
      onImpact: () => {
        audio.sfx('tree_fall_impact', { volume: 1 });
        audio.sfx('debris', { volume: 1, delay: 0.25 });
        w.shake(reduce ? 0.5 : 2.6, 2.4);
        post.flash(0xffe2c0, reduce ? 0.2 : 0.8);
        const at = MOTHER_TREE.fallDir.clone().multiplyScalar(70);
        at.y = heightAt(at.x, at.z) + 4;
        w.burst?.('dust', at, 220, 0xcab79a);
        w.burst?.('leaves', at.clone().setY(at.y + 10), 160);
        w.setDust(1);
      },
    });
    this.collapsed = true;
    this.collapsing = false;
    audio.setScore({ mood: 'grief', intensity: 0.35, corruption: 0.8 }, 4);
    audio.setAmbience('ruin', 4);
  }

  get isCollapsed() {
    return this.collapsed || this.collapsing;
  }

  // ------------------------------------------------------------------------------------------------ internals
  private nextSlot() {
    const used = new Set([...this.lanterns.values()].map((l) => l.slot));
    let s = 0;
    while (used.has(s)) s++;
    return s;
  }

  /** platforms first (8 per ring), then the crown — golden-angle spread so neighbours never clump */
  private slotPos(slot: number, id: string) {
    let hash = 0;
    for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
    const jitter = ((hash >>> 8) % 1000) / 1000;
    const golden = 2.39996;
    const rings = MOTHER_TREE.platforms;
    if (slot < rings.length * 8) {
      const ring = rings[slot % rings.length];
      const k = Math.floor(slot / rings.length);
      const ang = k * (Math.PI / 4) + (slot % rings.length) * 0.7 + jitter * 0.3;
      const r = MOTHER_TREE.radiusAt(ring.y) + ring.outer * 0.72;
      return new THREE.Vector3(Math.cos(ang) * r, ring.y + 2.6 + jitter * 1.2, Math.sin(ang) * r);
    }
    const k = slot - rings.length * 8;
    const y = 66 + ((k * 7.3) % 60) + jitter * 6;
    const ang = k * golden + jitter;
    const r = MOTHER_TREE.radiusAt(y) + 5 + ((k * 3.7) % 12);
    return new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r);
  }

  /** clear-view plan for a shot (cached); null when the sight map is unavailable */
  private planFor(name: string) {
    if (!this.sight) return null;
    let p = this.plans.get(name);
    if (!p) {
      const s = SHOTS[name];
      const ruin = name === 'ruin';
      const targets: SightTarget[] = ruin ? fallenTargets() : s.aim.map((y) => ({ x: 0, y, z: 0 }));
      const plan = this.sight.plan({ r: s.r, h: s.h, maxLift: s.lift, targets, ignoreR: ruin ? 0 : 19 });
      let limit = s.lift;
      let best = Infinity;
      for (const v of plan) best = Math.min(best, v);
      if (best > limit) limit = isFinite(best) ? best + 8 : Infinity;
      p = { plan, limit };
      this.plans.set(name, p);
      if (MP_CAM_DEBUG) {
        const ok = Array.from(plan).filter((v) => v <= limit).length;
        console.info(`[grove cam] ${name}: ${ok}/${plan.length} clear azimuths (limit ${limit.toFixed(0)} m, map ${this.sight.source})`);
      }
    }
    return p;
  }

  /** where a shot looks */
  private aimFor(name: string, out: THREE.Vector3) {
    if (this.collapsed || name === 'ruin') {
      out.copy(MOTHER_TREE.fallDir).multiplyScalar(55);
      out.y = heightAt(out.x, out.z) + 12;
    } else out.set(0, this.cam.ty, 0);
    return out;
  }

  /**
   * Switch shot. Glides when the new framing is visible from where the camera already is;
   * otherwise (or when forced) it is a hard cut to the nearest clear azimuth.
   */
  private cutTo(name: string, hard = false) {
    this.shotName = name;
    this.shotT = 0;
    const s = SHOTS[name];
    this.dir = Math.sign(s.speed) || 1;
    const P = this.planFor(name);
    if (!P) return;
    const here = liftAt(P.plan, this.az);
    const preferOk = !s.prefer || Math.abs(Math.atan2(Math.sin(this.az - s.prefer.az), Math.cos(this.az - s.prefer.az))) < s.prefer.spread;
    if (!hard && here <= P.limit && preferOk) return;
    const az = pickAzimuth(P.plan, P.limit, this.az, s.prefer);
    if (az === null) return;
    this.az = az;
    this.vel = 0;
    Object.assign(this.cam, { r: s.r, h: s.h, ty: s.ty, fov: s.fov, speed: s.speed });
    const l = liftAt(P.plan, az);
    this.lift = isFinite(l) ? l : 0;
    this.safeLift = 0;
    this.aimFor(name, this.look);
  }

  /** a vantage point beside the fall line with a clear view of the trunk and where it will land */
  private pickCollapseVantage(): THREE.Vector3 {
    const f = MOTHER_TREE.fallDir;
    const side = new THREE.Vector3(-f.z, 0, f.x);
    const impact = f.clone().multiplyScalar(70);
    impact.y = heightAt(impact.x, impact.z) + 6;
    const targets = [{ x: 0, y: 45, z: 0 }, { x: 0, y: 110, z: 0 }, impact];
    // prefer the side the camera is already on
    const cur = this.world.camera.position;
    const signs = cur.x * side.x + cur.z * side.z >= 0 ? [1, -1] : [-1, 1];
    for (let h = 34; h <= 120; h += 8)
      for (const d of [150, 135, 170, 120, 190])
        for (const sg of signs) {
          const p = side.clone().multiplyScalar(sg * d).addScaledVector(f, 25);
          p.y = Math.max(h, heightAt(p.x, p.z) + 8);
          if (!this.sight || targets.every((t) => this.sight!.clear(p, t, 1.5, t === impact ? 0 : 19))) return p;
        }
    const p = side.multiplyScalar(signs[0] * 150).addScaledVector(f, 25);
    p.y = 90;
    return p;
  }

  private applyTree(integ01: number) {
    const w = this.world;
    const c = 1 - integ01;
    w.setCorruption(Math.min(1, c * 0.95 + (this.woven ? 0.08 : 0)));
    w.motherTree.setVeins(Math.min(1, c * 1.25 + (this.woven ? 0.35 : this.unsealed ? 0.08 : 0)));
    w.motherTree.setLeaves(1 - 0.78 * smoothstep(0.3, 1, c));
    w.motherTree.setDamage(smoothstep(0.3, 1, c));
    w.setMossGlow(1 - 0.6 * c);
    if (!this.collapsed && this.phase !== 'ended') w.setCanyonStars(this.woven ? 0.45 + 0.4 * c : 0);
    this.engine.post.setSilver(Math.min(0.9, c * 0.85 + (this.woven ? 0.08 : 0)));
  }

  private refreshAudio(force = false) {
    const c = 1 - this.shownInteg / 100;
    let mood: AdaptiveScoreState['mood'] = 'peaceful';
    let intensity = 0.3;
    let amb: AmbienceProfile = 'forest_day';
    switch (this.phase) {
      case 'lobby':
      case 'intro':
        mood = 'peaceful';
        intensity = 0.18;
        amb = 'forest_dawn';
        break;
      case 'day':
        mood = c < 0.15 ? 'wonder' : c < 0.5 ? 'tense' : 'eerie';
        intensity = 0.35 + c * 0.5;
        amb = c > 0.6 ? 'corrupted' : 'forest_day';
        break;
      case 'council':
        mood = c > 0.5 ? 'eerie' : 'tense';
        intensity = 0.25;
        amb = 'forest_dusk';
        break;
      case 'night':
        mood = c > 0.5 ? 'eerie' : 'wonder';
        intensity = 0.2;
        amb = 'forest_night';
        break;
      case 'collapse':
        return;
      case 'ended':
        mood = this.collapsed ? 'grief' : 'hope';
        intensity = 0.3;
        amb = this.collapsed ? 'ruin' : 'forest_dawn';
        break;
    }
    const key = `${mood}|${intensity.toFixed(1)}|${c.toFixed(1)}`;
    if (force || key !== this.lastScore) {
      this.lastScore = key;
      audio.setScore({ mood, intensity, corruption: c }, 3);
    }
    if (amb !== this.ambience) {
      this.ambience = amb;
      audio.setAmbience(amb, 3);
    }
  }

  private update(dt: number) {
    this.time += dt;
    const w = this.world;
    // integrity drifts visibly rather than jumping
    this.shownInteg = damp(this.shownInteg, this.targetInteg, 2.2, dt);
    if (!this.collapsing) this.applyTree(this.shownInteg / 100);
    if (Math.floor(this.time) !== Math.floor(this.time - dt)) this.refreshAudio();

    // ---- camera
    const camObj = w.camera;
    if (this.collapsing || (this.collapsed && this.phase === 'collapse')) {
      this.collapseCamera(dt);
    } else {
      let name = this.shotName;
      if (this.override && this.time < this.override.until) name = this.override.name;
      else this.override = null;
      if (this.phase === 'day' && !this.override) {
        this.shotT += dt;
        if (this.shotT > SHOTS[this.shotName].dur) {
          this.cycleIdx = (this.cycleIdx + 1) % DAY_CYCLE.length;
          this.cutTo(DAY_CYCLE[this.cycleIdx]);
        }
      }
      const s = SHOTS[name];
      const k = name === 'crack' ? 0.9 : 0.45;
      this.cam.r = damp(this.cam.r, s.r, k, dt);
      this.cam.h = damp(this.cam.h, s.h, k, dt);
      this.cam.ty = damp(this.cam.ty, s.ty, k, dt);
      this.cam.fov = damp(this.cam.fov, s.fov, k, dt);
      // drift around the tree inside the clear arc, easing round at its edges
      const P = this.planFor(name);
      if (P && !(liftAt(P.plan, this.az + this.dir * 0.13) <= P.limit)) {
        const back = liftAt(P.plan, this.az - this.dir * 0.13) <= P.limit;
        if (back) this.dir = -this.dir;
      }
      this.vel = damp(this.vel, this.dir * Math.abs(s.speed), 0.7, dt);
      this.az += this.vel * dt;
      if (P) {
        const lt = liftAt(P.plan, this.az);
        if (isFinite(lt)) this.lift = damp(this.lift, lt, 0.9, dt);
      } else this.lift = damp(this.lift, 0, 0.9, dt);
      const x = Math.cos(this.az) * this.cam.r;
      const z = Math.sin(this.az) * this.cam.r;
      const y0 = Math.max(this.cam.h + this.lift, heightAt(x, z) + 2.5);
      // last resort: crane up while anything stands between the lens and the subject
      const aim = this.aimFor(name, this.aimV);
      if (this.sight) {
        const ign = this.collapsed ? 0 : 19;
        if (!this.sight.clear({ x, y: y0 + this.safeLift, z }, aim, 0.5, ign)) this.safeLift = Math.min(140, this.safeLift + 30 * dt);
        else if (this.safeLift > 0 && this.sight.clear({ x, y: y0 + this.safeLift - 4, z }, aim, 1.5, ign))
          this.safeLift = Math.max(0, this.safeLift - 6 * dt);
      }
      camObj.position.set(x, y0 + this.safeLift, z);
      this.look.lerp(aim, 1 - Math.exp(-(this.collapsed ? 1 : 2) * dt));
      camObj.lookAt(this.look);
      if (Math.abs(camObj.fov - this.cam.fov) > 0.01) {
        camObj.fov = this.cam.fov;
        camObj.updateProjectionMatrix();
      }
    }

    // ---- lanterns
    this.updateLanterns(dt);
  }

  private collapseCamera(dt: number) {
    const cam = this.world.camera;
    const f = MOTHER_TREE.fallDir;
    const side = this.tmpV.set(-f.z, 0, f.x);
    void side;
    if (!this.collapsePos) this.collapsePos = this.pickCollapseVantage();
    cam.position.lerp(this.collapsePos, 1 - Math.exp(-1.5 * dt));
    this.world.motherTree.getTopPlatformMatrix(this.tmpM);
    const top = new THREE.Vector3().setFromMatrixPosition(this.tmpM);
    const target = new THREE.Vector3(0, 45, 0).lerp(top, 0.45);
    this.look.lerp(target, 1 - Math.exp(-3 * dt));
    cam.lookAt(this.look);
    if (Math.abs(cam.fov - 48) > 0.01) {
      cam.fov = damp(cam.fov, 48, 2, dt);
      cam.updateProjectionMatrix();
    }
  }

  private updateLanterns(dt: number) {
    const posA = this.geo.getAttribute('position') as THREE.BufferAttribute;
    const colA = this.geo.getAttribute('color') as THREE.BufferAttribute;
    const sizeA = this.geo.getAttribute('size') as THREE.BufferAttribute;
    const glowA = this.geo.getAttribute('glow') as THREE.BufferAttribute;
    const cp = this.world.motherTree.collapseProgress;
    if (cp > 0) {
      // follow the falling trunk: transform of the top platform relative to its standing pose
      this.world.motherTree.getTopPlatformMatrix(this.fallMat);
      this.fallMat.multiply(this.tmpM.makeTranslation(0, -MOTHER_TREE.platforms[2].y, 0));
    }
    const cam = this.world.camera;
    const w = window.innerWidth,
      hh = window.innerHeight;
    const landing = LEAP.landing.clone().add(new THREE.Vector3(0, 3, 0));
    let i = 0;
    const col = new THREE.Color();
    for (const l of this.lanterns.values()) {
      if (i >= MAX_LANTERNS) break;
      l.spawn = Math.min(1, l.spawn + dt * 0.8);
      l.flash = Math.max(0, l.flash - dt * 0.9);
      l.bob += dt;
      const target = this.tmpV.copy(l.base);
      target.y += Math.sin(l.bob * 1.3) * 0.35;
      if (cp > 0 && l.fly === 0) target.applyMatrix4(this.fallMat);
      if (l.fly > 0 && l.flyFrom) {
        l.fly = Math.min(1, l.fly + dt * 0.55);
        const t = l.fly;
        const dest = landing.clone().add(new THREE.Vector3(Math.sin(l.slot) * 5, (l.slot % 5) * 0.8, Math.cos(l.slot) * 5));
        target.lerpVectors(l.flyFrom, dest, t);
        target.y += Math.sin(t * Math.PI) * 14;
      }
      l.pos.copy(target);
      // colour: house, warmed by tungsten use (silver), flashes on events
      col.copy(HOUSE_COL[l.house]);
      if (l.tungsten > 0) col.lerp(SILVER, Math.min(0.6, l.tungsten * 0.08));
      col.lerp(l.flashColor, l.flash * 0.8);
      let glow = (l.online ? 1 : 0.28) * (0.2 + 0.8 * l.spawn);
      if (l.leap === 'fail' && cp >= 1) glow *= 0.25;
      if (l.champion) glow *= 1.35;
      const size = (this.opts.compact ? 2.4 : 2.0) * (1 + l.flash * 1.4 + (l.champion ? 0.5 : 0)) * (0.92 + 0.08 * Math.sin(l.bob * 2.1));
      posA.setXYZ(i, l.pos.x, l.pos.y, l.pos.z);
      colA.setXYZ(i, col.r, col.g, col.b);
      sizeA.setX(i, size);
      glowA.setX(i, glow);
      // name labels
      if (this.showNames && l.label) {
        const v = this.tmpV.copy(l.pos).project(cam);
        const visible = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
        if (visible) {
          l.label.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * hh - 18}px) translate(-50%, -100%)`;
          l.label.style.opacity = String(l.online ? 0.95 : 0.4);
        } else l.label.style.opacity = '0';
      }
      i++;
    }
    this.geo.setDrawRange(0, i);
    posA.needsUpdate = colA.needsUpdate = sizeA.needsUpdate = glowA.needsUpdate = true;
  }
}
