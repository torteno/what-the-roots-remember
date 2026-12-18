// Story-time tweens + camera path helpers used by the Director.
// Tweens are driven by the story tick (engine dt, so they respect pause and slow-motion) and can be
// completed instantly when a cutscene is skipped. Easing curves come from gsap.
import * as THREE from 'three';
import gsap from 'gsap';

export type EaseLike = string | ((t: number) => number);

const easeCache = new Map<string, (t: number) => number>();
export function easeFn(e: EaseLike = 'power2.inOut'): (t: number) => number {
  if (typeof e === 'function') return e;
  let f = easeCache.get(e);
  if (!f) {
    f = (gsap.parseEase(e) as ((t: number) => number) | undefined) ?? ((t: number) => t);
    easeCache.set(e, f);
  }
  return f;
}

export interface TweenOpts {
  ease?: EaseLike;
  /** use real (unscaled) time instead of story time */
  realtime?: boolean;
  /** tag so a group of tweens can be completed/killed together (e.g. 'cutscene') */
  tag?: string;
}

interface Tween {
  dur: number;
  t: number;
  fn: (k: number) => void;
  ease: (t: number) => number;
  realtime: boolean;
  tag?: string;
  resolve: () => void;
  done: boolean;
}

export class Tweens {
  private list: Tween[] = [];

  /** Run fn(k) for k = 0..1 over `seconds`. Resolves when finished (or completed early). */
  to(seconds: number, fn: (k: number) => void, opts: TweenOpts = {}): Promise<void> {
    return new Promise<void>((resolve) => {
      const tw: Tween = { dur: Math.max(0, seconds), t: 0, fn, ease: easeFn(opts.ease), realtime: !!opts.realtime, tag: opts.tag, resolve, done: false };
      if (tw.dur <= 0) {
        fn(1);
        resolve();
        return;
      }
      fn(0);
      this.list.push(tw);
    });
  }

  /** Tween a numeric getter/setter pair from its current value to `target`. */
  num(get: () => number, set: (v: number) => void, target: number, seconds: number, opts: TweenOpts = {}) {
    const from = get();
    return this.to(seconds, (k) => set(from + (target - from) * k), opts);
  }

  update(dt: number, realDt: number) {
    if (!this.list.length) return;
    for (const tw of [...this.list]) {
      if (tw.done) continue;
      tw.t += tw.realtime ? realDt : dt;
      const k = Math.min(1, tw.t / tw.dur);
      tw.fn(tw.ease(k));
      if (k >= 1) this.finish(tw);
    }
    this.list = this.list.filter((t) => !t.done);
  }

  /** Jump tweens (optionally only those with a tag) to their end state. */
  complete(tag?: string) {
    for (const tw of [...this.list]) {
      if (tag && tw.tag !== tag) continue;
      tw.fn(1);
      this.finish(tw);
    }
    this.list = this.list.filter((t) => !t.done);
  }

  /** Drop tweens without applying their end state (chapter cancelled). */
  kill(tag?: string) {
    for (const tw of this.list) if (!tag || tw.tag === tag) (tw.done = true), tw.resolve();
    this.list = this.list.filter((t) => !t.done);
  }

  private finish(tw: Tween) {
    if (tw.done) return;
    tw.done = true;
    tw.resolve();
  }

  get count() {
    return this.list.length;
  }
}

/** A camera shot: position + look target (+ optional fov / roll). */
export interface Shot {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fov?: number;
  roll?: number;
}

/** Smooth curve through points (centripetal Catmull-Rom). */
export function curve(points: THREE.Vector3[], closed = false) {
  return new THREE.CatmullRomCurve3(points.map((p) => p.clone()), closed, 'centripetal', 0.5);
}

/** Orbit position around a centre at radius/height, angle in radians (0 = +Z). */
export function orbitPoint(center: THREE.Vector3, radius: number, height: number, angle: number) {
  return new THREE.Vector3(center.x + Math.sin(angle) * radius, center.y + height, center.z + Math.cos(angle) * radius);
}

/**
 * Over-the-shoulder framing: camera behind `listener`'s shoulder looking at `speaker`.
 * side = +1 right shoulder, -1 left shoulder.
 */
export function overShoulder(listenerHead: THREE.Vector3, speakerHead: THREE.Vector3, side = 1, back = 1.5, lift = 0.28, out = 0.62): Shot {
  const dir = speakerHead.clone().sub(listenerHead);
  dir.y = 0;
  if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
  dir.normalize();
  const right = new THREE.Vector3(-dir.z, 0, dir.x); // dir × up
  const pos = listenerHead.clone().addScaledVector(dir, -back).addScaledVector(right, side * out);
  pos.y += lift;
  const look = speakerHead.clone().addScaledVector(right, -side * 0.15);
  look.y -= 0.05;
  return { pos, look, fov: 42 };
}

/** Two-shot from the side of a conversation, framing both heads. */
export function twoShot(a: THREE.Vector3, b: THREE.Vector3, side = 1, dist = 3.4, lift = 0.35): Shot {
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const ab = b.clone().sub(a);
  ab.y = 0;
  if (ab.lengthSq() < 1e-6) ab.set(1, 0, 0);
  ab.normalize();
  const perp = new THREE.Vector3(-ab.z, 0, ab.x).multiplyScalar(side);
  const span = a.distanceTo(b);
  const pos = mid.clone().addScaledVector(perp, dist + span * 0.55);
  pos.y += lift;
  return { pos, look: mid.clone().add(new THREE.Vector3(0, -0.1, 0)), fov: 40 };
}
