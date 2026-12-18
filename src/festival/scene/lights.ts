// Borrow the hero LightPool's idle PointLights for festival light sources. The pool re-assigns its lights to
// the nearest village sources every frame (engine priority 50) and zeroes the rest; out at the grove nearly all
// of them are idle. We run after it (priority 60) and give idle ones to the nearest festival sources. The scene's
// light count never changes, so nothing recompiles.
import * as THREE from 'three';
import { getEngine } from '../../core/engine';
import type { LightSource } from '../../world/hero/common/lights';

/** `must`: lit even when the village is using every light (a face in a close-up) */
export type FestLight = LightSource & { must?: boolean };

export class LightBorrow {
  private pool: THREE.PointLight[] = [];
  private off: (() => void) | null = null;
  private mine = new Set<THREE.PointLight>();
  readonly sources: FestLight[] = [];
  constructor(private scene: THREE.Scene) {}

  /**
   * Find the pool's lights: mark every candidate with a sentinel, let one world update pass, and keep the ones
   * the pool rewrote. Lights that belong to something else get their value back.
   */
  async detect(nextFrame: () => Promise<void>) {
    const cands: { l: THREE.PointLight; i: number }[] = [];
    this.scene.children.forEach((o) => {
      const l = o as THREE.PointLight;
      if (l.isPointLight && !l.castShadow) cands.push({ l, i: l.intensity });
    });
    const MARK = 1.2345e-7;
    for (const c of cands) c.l.intensity = MARK;
    await nextFrame();
    await nextFrame();
    this.pool = [];
    for (const c of cands) {
      if (c.l.intensity !== MARK) this.pool.push(c.l);
      else c.l.intensity = c.i;
    }
    return this.pool.length;
  }

  start() {
    if (this.off) return;
    const eng = getEngine();
    this.off = eng.onUpdate(() => this.update(), 60);
  }

  private update() {
    if (!this.pool.length || !this.sources.length) return;
    const cam = getEngine().camera;
    const cp = cam.position;
    const t = performance.now() / 1000;
    let free = this.pool.filter((l) => l.intensity < 0.05);
    const must = this.sources.filter((s) => s.must && s.intensity > 0.01);
    if (must.length) {
      // the farthest village lights give way
      const taken = this.pool.filter((l) => !free.includes(l)).sort((a, b) => b.position.distanceToSquared(cp) - a.position.distanceToSquared(cp));
      free = [...free, ...taken.slice(0, Math.max(0, must.length - free.length))];
    }
    if (!free.length) return;
    const ranked = this.sources
      .filter((s) => (!s.enabled || s.enabled()) && s.intensity > 0.01)
      .map((s) => ({ s, d: s.must ? 0 : s.pos.distanceToSquared(cp) / (s.distance * s.distance) }))
      .sort((a, b) => a.d - b.d);
    free.forEach((l, i) => {
      const r = ranked[i];
      if (!r || r.d > 40) {
        l.intensity = 0;
        return;
      }
      const s = r.s;
      l.position.copy(s.pos);
      l.color.copy(s.color);
      l.distance = s.distance;
      l.decay = 2;
      const fl = s.flicker ? 1 - s.flicker * (0.25 * Math.sin(t * 17 + i) * Math.sin(t * 7.3 + i * 2) + 0.12 * Math.sin(t * 31)) : 1;
      const fade = THREE.MathUtils.clamp(1.6 - r.d / 25, 0, 1);
      l.intensity = s.intensity * fl * fade;
    });
  }

  stop() {
    this.off?.();
    this.off = null;
    for (const l of this.pool) l.intensity = 0;
  }
}
