// Director: owns the camera during cutscenes and dialogue. Camera moves (cuts, eased moves, curve paths,
// orbits), narration, fades, letterbox, and hold-to-skip. All waits/tweens go through the story runtime so they
// respect pause, slow-motion and cancellation; when skipped, everything completes instantly in order.
import * as THREE from 'three';
import { getEngine } from '../core/engine';
import { input } from '../core/input';
import { clamp } from '../core/math';
import { save } from '../core/save';
import { letterbox, subtitles } from '../ui/overlay';
import { curve, easeFn, type EaseLike, type Shot } from './cutscene';
import type { Story } from './runtime';

export interface CutsceneOpts {
  skippable?: boolean;
  letterbox?: boolean;
  hideHud?: boolean;
  /** seconds to blend back to the follow camera at the end (0 = cut) */
  blendBack?: number;
  /** keep the camera owned after the cutscene (caller releases) */
  keepCamera?: boolean;
}

export class Director {
  active = false;
  inCutscene = false;
  skippable = false;
  skipping = false;
  readonly pos = new THREE.Vector3();
  readonly look = new THREE.Vector3();
  fov = 50;
  roll = 0;
  /** optional per-frame override of pos/look (e.g. tracking a moving character) */
  track: ((pos: THREE.Vector3, look: THREE.Vector3) => void) | null = null;
  private skipHold = 0;
  private touchHold = false;
  private shakeAmt = 0;

  constructor(private s: Story) {
    const el = s.hud.skipElement;
    el.addEventListener('pointerdown', () => (this.touchHold = true));
    el.addEventListener('pointerup', () => (this.touchHold = false));
    el.addEventListener('pointerleave', () => (this.touchHold = false));
  }

  private get cam() {
    return this.s.space.camera;
  }

  /** take control of the camera, starting from its current pose */
  take() {
    if (this.active) return;
    const c = this.cam;
    this.pos.copy(c.position);
    this.look.copy(c.position).add(c.getWorldDirection(new THREE.Vector3()).multiplyScalar(10));
    this.fov = c.fov;
    this.roll = 0;
    this.active = true;
    this.track = null;
    this.s.player.cameraActive = false;
  }

  /** hand the camera back to the player follow camera */
  release(blend = 1.0) {
    if (!this.active) return;
    this.active = false;
    this.track = null;
    this.roll = 0;
    this.s.player.cameraActive = true;
    if (blend > 0) this.s.player.blendFromCurrent(blend);
  }

  cut(shot: Shot) {
    // a hard cut inside a cutscene: tell post to drop temporal history (no TAA/motion smear across the cut)
    if (this.inCutscene && this.active) getEngine().post.snap();
    this.take();
    this.pos.copy(this.s.clearShot(shot.pos, shot.look));
    this.look.copy(shot.look);
    if (shot.fov) this.fov = shot.fov;
    this.roll = shot.roll ?? 0;
  }

  /** is the camera path through these points (a polyline sampling a curve) free of solid geometry? */
  private polyClear(pts: THREE.Vector3[]) {
    for (let i = 1; i < pts.length; i++) if (!this.s.camPathClear(pts[i - 1], pts[i])) return false;
    return true;
  }

  /** eased move to a shot. The lens never passes through solid geometry: a blocked straight move is lifted into an
   *  arc over the obstacle, and if no arc is clear it becomes a hard cut (timing kept). */
  move(shot: Shot, seconds: number, ease: EaseLike = 'power2.inOut') {
    this.take();
    shot = { ...shot, pos: this.s.clearShot(shot.pos, shot.look) };
    const p0 = this.pos.clone(),
      l0 = this.look.clone(),
      f0 = this.fov,
      r0 = this.roll;
    const f1 = shot.fov ?? f0,
      r1 = shot.roll ?? 0;
    let ctrl: THREE.Vector3 | null = null;
    if (!this.skipping && p0.distanceTo(shot.pos) > 0.3 && !this.s.camPathClear(p0, shot.pos)) {
      const span = p0.distanceTo(shot.pos);
      for (const lift of [0.25, 0.5, 0.9]) {
        const c = p0.clone().lerp(shot.pos, 0.5).add(new THREE.Vector3(0, Math.max(1.2, span * lift) * 2, 0));
        const pts = Array.from({ length: 9 }, (_, i) => bezier(p0, c, shot.pos, i / 8));
        if (this.polyClear(pts)) {
          ctrl = c;
          break;
        }
      }
      if (!ctrl) {
        console.debug('[story] camera move blocked: cut');
        this.cut(shot);
        return this.tween(seconds, () => {}, ease);
      }
    }
    const c = ctrl;
    return this.tween(seconds, (k) => {
      if (c) bezier(p0, c, shot.pos, k, this.pos);
      else this.pos.lerpVectors(p0, shot.pos, k);
      this.look.lerpVectors(l0, shot.look, k);
      this.fov = f0 + (f1 - f0) * k;
      this.roll = r0 + (r1 - r0) * k;
    }, ease);
  }

  /** move along a smooth curve through points; look is fixed, a curve, or a function of k */
  path(points: THREE.Vector3[], look: THREE.Vector3 | THREE.Vector3[] | ((k: number) => THREE.Vector3), seconds: number, ease: EaseLike = 'sine.inOut', fov?: number) {
    const wasActive = this.active;
    this.take();
    // a path that starts where the last cut put the lens (clearShot may have pulled that in) starts from the lens
    if (wasActive && points.length > 1 && this.pos.distanceTo(points[0]) < 3) points = [this.pos.clone(), ...points.slice(1)];
    let c = curve(points);
    // validate the curve; if it cuts through something, lift its inner points (cranes over the obstacle), else cut
    // straight to the end of it
    const sample = (cv: ReturnType<typeof curve>) => Array.from({ length: 17 }, (_, i) => cv.getPoint(i / 16, new THREE.Vector3()));
    if (!this.skipping && !this.polyClear(sample(c))) {
      let ok = false;
      const along = points[points.length - 1].clone().sub(points[0]).setY(0);
      const lat = along.lengthSq() > 0.01 ? new THREE.Vector3(-along.z, 0, along.x).normalize() : new THREE.Vector3(1, 0, 0);
      // lift the inner points, then swing them to either side
      search: for (const swing of [0, 5, -5, 11, -11])
        for (const lift of [3, 6, 10]) {
          const off = lat.clone().multiplyScalar(swing).setY(lift);
          const bent = points.map((p, i) => (i === 0 || i === points.length - 1 ? p.clone() : p.clone().add(off)));
          const bc = curve(bent);
          if (this.polyClear(sample(bc))) {
            c = bc;
            ok = true;
            break search;
          }
        }
      if (!ok) {
        console.debug('[story] camera path blocked: cut');
        const endLook = Array.isArray(look) ? look[look.length - 1] : typeof look === 'function' ? look(1) : look;
        this.cut({ pos: points[points.length - 1], look: endLook, fov });
        return this.tween(seconds, () => {}, ease);
      }
    }
    const lc = Array.isArray(look) ? curve(look) : null;
    const f0 = this.fov,
      f1 = fov ?? f0;
    return this.tween(seconds, (k) => {
      c.getPoint(k, this.pos);
      if (lc) lc.getPoint(k, this.look);
      else if (typeof look === 'function') this.look.copy(look(k));
      else if (look instanceof THREE.Vector3) this.look.copy(look);
      this.fov = f0 + (f1 - f0) * k;
    }, ease);
  }

  /** orbit around a centre */
  orbit(center: THREE.Vector3, radius: number, height: number, a0: number, a1: number, seconds: number, ease: EaseLike = 'sine.inOut', lookOffset = new THREE.Vector3()) {
    this.take();
    return this.tween(seconds, (k) => {
      const a = a0 + (a1 - a0) * k;
      this.pos.set(center.x + Math.sin(a) * radius, center.y + height, center.z + Math.cos(a) * radius);
      this.look.copy(center).add(lookOffset);
    }, ease);
  }

  /** gentle drift (handheld feel) for static shots */
  shake(amount: number) {
    this.shakeAmt = amount;
  }

  tween(seconds: number, fn: (k: number) => void, ease: EaseLike = 'power2.inOut') {
    const dur = this.skipping ? 0 : seconds;
    return this.s.tweens.to(dur, fn, { ease: easeFn(ease), tag: this.inCutscene ? 'cutscene' : undefined });
  }

  /** wait inside a cutscene (instant when skipping) */
  wait(seconds: number) {
    if (this.skipping) return Promise.resolve();
    return this.s.wait(seconds);
  }

  /** story narration line (italic subtitle) and wait for it */
  async narrate(text: string, seconds?: number) {
    const dur = seconds ?? Math.max(2.8, text.length * 0.068);
    if (this.skipping) return;
    subtitles.show(text, { style: 'story', duration: dur + 0.4 });
    await this.wait(dur);
  }

  /** spoken subtitle (speaker name) without blocking the dialogue box */
  async line(speaker: string, text: string, seconds?: number) {
    const dur = seconds ?? Math.max(2.4, text.length * 0.065);
    if (this.skipping) return;
    subtitles.show(text, { speaker, style: 'dialogue', duration: dur + 0.3 });
    await this.wait(dur);
  }

  /**
   * Run a cutscene. Hold SPACE/Enter (or the on-screen ring) to skip: every move/wait inside completes
   * instantly so the end state is identical.
   */
  async cutscene(fn: () => Promise<void>, opts: CutsceneOpts = {}) {
    const { skippable = true, letterbox: lb = true, hideHud = true, blendBack = 1.2, keepCamera = false } = opts;
    const prevControl = this.s.player.control;
    this.s.player.control = false;
    this.inCutscene = true;
    this.skippable = skippable;
    this.skipping = false;
    this.skipHold = 0;
    if (lb) letterbox.show(true);
    if (hideHud) this.s.hud.setVisible(false);
    this.s.hud.showSkip(skippable);
    this.take();
    try {
      await fn();
    } finally {
      this.inCutscene = false;
      this.s.hud.showSkip(false);
      if (this.skipping) subtitles.clear();
      this.skipping = false;
      this.s.tweens.complete('cutscene');
      if (lb) letterbox.show(false);
      if (hideHud) this.s.hud.setVisible(true);
    }
    if (!keepCamera) this.release(blendBack);
    this.s.player.control = prevControl;
  }

  /** per frame (real dt) — skip handling + write the camera */
  update(realDt: number) {
    if (this.inCutscene && this.skippable && !this.skipping) {
      const holding = input.held('jump') || input.held('confirm') || this.touchHold || this.s.debugSkipping;
      this.skipHold = holding ? this.skipHold + realDt : Math.max(0, this.skipHold - realDt * 2);
      this.s.hud.setSkip(this.skipHold / 0.9);
      if (this.skipHold >= 0.9 || this.s.debugSkipping) {
        this.skipping = true;
        this.s.hud.showSkip(false);
        this.s.tweens.complete('cutscene');
        this.s.resolveWaits();
        subtitles.clear();
      }
    }
    if (!this.active) return;
    if (this.track) this.track(this.pos, this.look);
    const c = this.cam;
    c.position.copy(this.pos);
    if (this.shakeAmt > 0 && !save.settings.reduceMotion) {
      const t = performance.now() / 1000;
      c.position.x += Math.sin(t * 1.3) * this.shakeAmt * 0.05;
      c.position.y += Math.sin(t * 1.7 + 1) * this.shakeAmt * 0.04;
    }
    c.up.set(0, 1, 0);
    c.lookAt(this.look);
    if (this.roll) c.rotateZ(this.roll);
    const f = clamp(this.fov, 10, 100);
    if (Math.abs(c.fov - f) > 0.01) {
      c.fov = f;
      c.updateProjectionMatrix();
    }
  }
}

/** point on the quadratic Bezier a→c→b at k */
function bezier(a: THREE.Vector3, c: THREE.Vector3, b: THREE.Vector3, k: number, out = new THREE.Vector3()) {
  const u = 1 - k;
  return out.set(u * u * a.x + 2 * u * k * c.x + k * k * b.x, u * u * a.y + 2 * u * k * c.y + k * k * b.y, u * u * a.z + 2 * u * k * c.z + k * k * b.z);
}
