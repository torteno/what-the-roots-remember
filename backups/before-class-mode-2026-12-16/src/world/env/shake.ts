// CAMERA SHAKE shared by everyone (world.shake). Trauma-style: intensity decays over `duration`,
// smooth noise (not white jitter) for translation + a little roll/pitch.
// apply() runs AFTER gameplay positioned the camera this frame (World update, priority 50);
// restore() runs at the very start of the next frame (priority -1000) and removes last frame's
// offset, so cameras that aren't re-set every frame never accumulate drift.
import * as THREE from 'three';
import { noise2 } from '../../core/math';

export class CameraShake {
  private trauma = 0;
  private decay = 1;
  private t = 0;
  private applied: THREE.Camera | null = null;
  private offPos = new THREE.Vector3();
  private offRot = new THREE.Quaternion();
  private inv = new THREE.Quaternion();
  private e = new THREE.Euler();

  shake(intensity: number, duration = 0.6) {
    this.trauma = Math.min(1.5, Math.max(this.trauma, intensity));
    this.decay = this.trauma / Math.max(0.05, duration);
  }

  get active() {
    return this.trauma > 0.001;
  }

  restore() {
    const c = this.applied;
    if (!c) return;
    c.position.sub(this.offPos);
    this.inv.copy(this.offRot).invert();
    c.quaternion.multiply(this.inv);
    this.applied = null;
  }

  apply(cam: THREE.Camera, dt: number, reduceMotion = false) {
    if (this.trauma <= 0.001) return;
    this.t += dt;
    this.trauma = Math.max(0, this.trauma - this.decay * dt);
    const k = this.trauma * this.trauma * (reduceMotion ? 0.35 : 1);
    const f = 14;
    const n = (o: number) => noise2(this.t * f, o);
    this.offPos.set(n(1.3) * 0.32 * k, n(7.1) * 0.26 * k, n(13.7) * 0.32 * k);
    this.e.set(n(21.1) * 0.022 * k, n(31.7) * 0.018 * k, n(41.3) * 0.03 * k);
    this.offRot.setFromEuler(this.e);
    cam.position.add(this.offPos);
    cam.quaternion.multiply(this.offRot);
    this.applied = cam;
  }
}
