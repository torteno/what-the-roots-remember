// SHADOWS: one directional shadow map fitted around the camera's focus and snapped to texels
// so it doesn't shimmer as the camera moves. Shadow-proxy geometry (low-poly trees with dappled
// crowns) lives on layer 1, which only the shadow camera sees.
import * as THREE from 'three';
import type { QualitySettings } from '../../core/quality';

export const SHADOW_LAYER = 1;

export class ShadowRig {
  radius = 70;
  private basis = new THREE.Matrix4();
  private inv = new THREE.Matrix4();
  private focus = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private tmp = new THREE.Vector3();

  constructor(private light: THREE.DirectionalLight, q: QualitySettings) {
    light.shadow.camera.layers.enable(SHADOW_LAYER);
    light.shadow.camera.near = 1;
    light.shadow.camera.far = 900;
    light.shadow.bias = -0.0004;
    light.shadow.normalBias = 0.05;
    this.setQuality(q);
  }

  setQuality(q: QualitySettings) {
    this.light.castShadow = q.shadows;
    this.radius = q.level === 'ultra' ? 120 : q.level === 'high' ? 95 : 72;
    const size = q.shadowMapSize;
    if (this.light.shadow.mapSize.x !== size) {
      this.light.shadow.mapSize.set(size, size);
      this.light.shadow.map?.dispose();
      (this.light.shadow as any).map = null;
    }
    const c = this.light.shadow.camera;
    c.left = -this.radius;
    c.right = this.radius;
    c.top = this.radius;
    c.bottom = -this.radius;
    c.updateProjectionMatrix();
  }

  /** current shadow focus point (trees use it to pick shadow proxies) */
  get center() {
    return this.focus;
  }

  update(cam: THREE.Camera, lightDir: THREE.Vector3) {
    cam.getWorldDirection(this.fwd);
    this.fwd.y = 0;
    if (this.fwd.lengthSq() < 1e-4) this.fwd.set(0, 0, -1);
    this.fwd.normalize();
    cam.getWorldPosition(this.focus);
    this.focus.addScaledVector(this.fwd, this.radius * 0.55);
    // texel snap in light space
    this.basis.lookAt(this.tmp.set(0, 0, 0), lightDir, Math.abs(lightDir.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0));
    this.inv.copy(this.basis).invert();
    const texel = (this.radius * 2) / this.light.shadow.mapSize.x;
    this.tmp.copy(this.focus).applyMatrix4(this.inv);
    this.tmp.x = Math.round(this.tmp.x / texel) * texel;
    this.tmp.y = Math.round(this.tmp.y / texel) * texel;
    this.tmp.applyMatrix4(this.basis);
    this.focus.copy(this.tmp);
    this.light.target.position.copy(this.focus);
    this.light.position.copy(this.focus).addScaledVector(lightDir, 420);
    this.light.target.updateMatrixWorld();
    this.light.updateMatrixWorld();
  }
}
