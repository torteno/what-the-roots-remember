// A bridge attached to the Mother Tree: when the tree falls it snaps at the Mother-Tree end and swings
// down, dangling from its other anchor. Collision is tagged 'motherTree' so it disappears with the tree.
import * as THREE from 'three';
import type { CollisionWorld } from '../../collision';
import { Buckets } from '../common/buckets';
import type { HeroMaterials } from '../common/materials';
import { buildBridge, type BridgeSpec } from './bridge';

export class BreakableBridge {
  readonly pivot = new THREE.Group();
  private broken = 0;
  private target = 0;
  private vel = 0;
  private axis: THREE.Vector3;

  /** spec.points[0] must be the Mother-Tree end. */
  constructor(parent: THREE.Object3D, mats: HeroMaterials, spec: BridgeSpec, col: CollisionWorld) {
    const far = spec.points[spec.points.length - 1];
    const bk = new Buckets();
    buildBridge(bk.sink, { ...spec, tag: 'motherTree' }, col);
    const inner = new THREE.Group();
    inner.position.copy(far).negate();
    bk.flush(inner, mats, { name: 'bridge' });
    this.pivot.position.copy(far);
    this.pivot.add(inner);
    parent.add(this.pivot);
    const d = new THREE.Vector3().subVectors(spec.points[0], far).setY(0).normalize();
    this.axis = new THREE.Vector3(d.z, 0, -d.x); // rotating +angle swings the MT end downward
  }

  snap(instant: boolean) {
    this.target = 1;
    if (instant) {
      this.broken = 1;
      this.vel = 0;
      this.apply();
    }
  }

  reset() {
    this.target = this.broken = this.vel = 0;
    this.apply();
  }

  private apply() {
    this.pivot.quaternion.setFromAxisAngle(this.axis, this.broken * 1.3);
  }

  update(dt: number) {
    if (this.target === 0 && this.broken === 0) return;
    // under-damped swing toward hanging
    const k = 18, c = 2.2;
    this.vel += ((this.target - this.broken) * k - this.vel * c) * dt;
    this.broken += this.vel * dt;
    this.apply();
  }
}
