// LightPool: a fixed number of PointLights (by quality) re-assigned every frame to the light sources
// nearest the camera. The light count never changes (no shader recompiles); unused lights get intensity 0.
import * as THREE from 'three';
import { U } from '../../uniforms';

export interface LightSource {
  pos: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  distance: number;
  /** flicker amount 0..1 (fire) */
  flicker?: number;
  /** extra multiplier read every frame (e.g. hidden after collapse) */
  enabled?: () => boolean;
  /** brighter at night (default true) */
  night?: boolean;
}

export class LightPool {
  readonly lights: THREE.PointLight[] = [];
  readonly sources: LightSource[] = [];
  constructor(scene: THREE.Scene, count: number) {
    for (let i = 0; i < count; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 10, 2);
      l.castShadow = false;
      scene.add(l);
      this.lights.push(l);
    }
  }
  add(s: LightSource) {
    this.sources.push(s);
    return s;
  }
  update(t: number, camera: THREE.Camera | null) {
    if (!this.lights.length) return;
    const cp = camera ? camera.position : new THREE.Vector3();
    const ranked = this.sources
      .filter((s) => !s.enabled || s.enabled())
      .map((s) => ({ s, d: s.pos.distanceToSquared(cp) / (s.distance * s.distance) }))
      .sort((a, b) => a.d - b.d);
    const night = 1.6 - 1.1 * U.uDaylight.value;
    this.lights.forEach((l, i) => {
      const r = ranked[i];
      if (!r || r.d > 40) {
        l.intensity = 0;
        return;
      }
      const s = r.s;
      l.position.copy(s.pos);
      l.color.copy(s.color);
      l.distance = s.distance;
      const fl = s.flicker ? 1 - s.flicker * (0.25 * Math.sin(t * 17 + i) * Math.sin(t * 7.3 + i * 2) + 0.12 * Math.sin(t * 31)) : 1;
      // fade with distance so swaps are invisible
      const fade = THREE.MathUtils.clamp(1.6 - r.d / 25, 0, 1);
      l.intensity = s.intensity * fl * fade * (s.night === false ? 1 : night);
    });
  }
}
