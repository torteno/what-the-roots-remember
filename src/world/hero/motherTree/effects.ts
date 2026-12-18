// Small CPU particle pools owned by the hero layer: falling leaf sprays, wooden debris (planks, bark
// chunks) and billowing dust puffs. Instanced, fixed-size pools → constant draw calls (3).
import * as THREE from 'three';
import { foliageTexture, softDotTexture } from '../common/textures';
import { patchMaterial } from '../common/materials';

interface P {
  p: THREE.Vector3;
  v: THREE.Vector3;
  ax: THREE.Vector3;
  ang: number;
  spin: number;
  life: number;
  max: number;
  s: THREE.Vector3;
  rest?: boolean;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

const _zero = new THREE.Vector3();

export class HeroParticles {
  readonly group = new THREE.Group();
  private leaves: THREE.InstancedMesh;
  private debris: THREE.InstancedMesh;
  private dust: THREE.InstancedMesh;
  private dustAlpha: THREE.InstancedBufferAttribute;
  private L: P[] = [];
  private D: P[] = [];
  private U: P[] = [];
  private nL: number;
  private nD: number;
  private nU: number;

  constructor(private heightAt: (x: number, z: number) => number, woodMat: THREE.Material, scale = 1) {
    this.nL = Math.round(420 * scale);
    this.nD = Math.round(180 * scale);
    this.nU = Math.round(220 * scale);
    const lm = new THREE.MeshStandardMaterial({ map: foliageTexture(), alphaTest: 0.4, side: THREE.DoubleSide, color: 0x9aa070, roughness: 0.9 });
    this.leaves = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.9, 0.9), lm, this.nL);
    this.debris = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), woodMat, this.nD);
    this.debris.castShadow = true;
    const dm = new THREE.MeshBasicMaterial({ map: softDotTexture(), transparent: true, depthWrite: false, color: 0x8d7d69, fog: true });
    const dg = new THREE.PlaneGeometry(1, 1);
    this.dustAlpha = new THREE.InstancedBufferAttribute(new Float32Array(this.nU), 1);
    dg.setAttribute('aAlpha', this.dustAlpha);
    patchMaterial(dm, 'heroDust', {
      vertexHead: 'attribute float aAlpha; varying float vAlpha;',
      vertex: [['begin_vertex', 'vAlpha = aAlpha;']],
      fragmentHead: 'varying float vAlpha;',
      fragment: [['color_fragment', 'diffuseColor.a *= vAlpha;']],
    });
    this.dust = new THREE.InstancedMesh(dg, dm, this.nU);
    this.dust.renderOrder = 5;
    for (const im of [this.leaves, this.debris, this.dust]) {
      im.count = 0;
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(im);
    }
    // debris colours vary (bark-dark to fresh pale wood)
    const c = new THREE.Color();
    for (let i = 0; i < this.nD; i++) this.debris.setColorAt(i, c.setHSL(0.06, 0.4, 0.15 + Math.random() * 0.25));
  }

  get active() {
    return this.L.length + this.D.length + this.U.length > 0;
  }

  /** leaf sprays drifting down from world points */
  spawnLeaves(points: THREE.Vector3[], n: number, spread = 3) {
    for (let i = 0; i < n && points.length; i++) {
      if (this.L.length >= this.nL) this.L.shift();
      const o = points[Math.floor(Math.random() * points.length)];
      this.L.push({
        p: o.clone().add(new THREE.Vector3((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread)),
        v: new THREE.Vector3((Math.random() - 0.5) * 1.5, -0.5 - Math.random(), (Math.random() - 0.5) * 1.5),
        ax: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        ang: Math.random() * 6,
        spin: (Math.random() - 0.5) * 4,
        life: 0,
        max: 14 + Math.random() * 10,
        s: new THREE.Vector3(1, 1, 1).multiplyScalar(0.6 + Math.random() * 0.8),
      });
    }
  }

  /** planks / bark chunks thrown from a point */
  spawnDebris(at: THREE.Vector3, n: number, speed = 6, size = 1, spread = 2) {
    for (let i = 0; i < n; i++) {
      if (this.D.length >= this.nD) this.D.shift();
      const plank = Math.random() < 0.55;
      this.D.push({
        p: at.clone().add(new THREE.Vector3((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread)),
        v: new THREE.Vector3((Math.random() - 0.5) * speed, Math.random() * speed * 0.8, (Math.random() - 0.5) * speed),
        ax: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        ang: Math.random() * 6,
        spin: (Math.random() - 0.5) * 8,
        life: 0,
        max: 9 + Math.random() * 6,
        s: plank ? new THREE.Vector3(0.36, 0.1, 1.4 + Math.random() * 1.2).multiplyScalar(size) : new THREE.Vector3(0.5 + Math.random() * 0.8, 0.3 + Math.random() * 0.5, 0.6 + Math.random()).multiplyScalar(size),
      });
    }
  }

  /** billowing dust puffs */
  spawnDust(at: THREE.Vector3, n: number, size = 8, spread = 6, push?: THREE.Vector3) {
    for (let i = 0; i < n; i++) {
      if (this.U.length >= this.nU) this.U.shift();
      this.U.push({
        p: at.clone().add(new THREE.Vector3((Math.random() - 0.5) * spread, Math.random() * 2, (Math.random() - 0.5) * spread)),
        v: new THREE.Vector3((Math.random() - 0.5) * 3, 0.6 + Math.random() * 1.2, (Math.random() - 0.5) * 3).addScaledVector(push ?? _zero, 0.6 + Math.random() * 0.8),
        ax: new THREE.Vector3(),
        ang: Math.random() * 6,
        spin: (Math.random() - 0.5) * 0.3,
        life: 0,
        max: 8 + Math.random() * 7,
        s: new THREE.Vector3(size, size, size).multiplyScalar(0.6 + Math.random() * 0.8),
      });
    }
  }

  clear() {
    this.L.length = this.D.length = this.U.length = 0;
    this.leaves.count = this.debris.count = this.dust.count = 0;
  }

  update(dt: number, t: number, camera: THREE.Camera | null) {
    if (!this.active) return;
    // leaves
    let i = 0;
    this.L = this.L.filter((p) => (p.life += dt) < p.max);
    for (const p of this.L) {
      p.v.y += (-1.1 - p.v.y) * Math.min(1, dt * 1.5);
      p.v.x += Math.sin(t * 2 + p.ang) * dt * 1.2;
      p.v.z += Math.cos(t * 1.7 + p.ang) * dt * 1.2;
      p.p.addScaledVector(p.v, dt);
      const g = this.heightAt(p.p.x, p.p.z);
      if (p.p.y < g + 0.05) {
        p.p.y = g + 0.05;
        p.v.set(0, 0, 0);
        p.spin = 0;
      }
      p.ang += p.spin * dt;
      _q.setFromAxisAngle(p.ax, p.ang);
      const fade = Math.min(1, (p.max - p.life) / 2);
      _m.compose(p.p, _q, _s.copy(p.s).multiplyScalar(fade));
      this.leaves.setMatrixAt(i++, _m);
    }
    this.leaves.count = i;
    this.leaves.instanceMatrix.needsUpdate = true;
    // debris
    i = 0;
    this.D = this.D.filter((p) => (p.life += dt) < p.max);
    for (const p of this.D) {
      if (!p.rest) {
        p.v.y -= 9.8 * dt;
        p.p.addScaledVector(p.v, dt);
        p.ang += p.spin * dt;
        const g = this.heightAt(p.p.x, p.p.z);
        if (p.p.y < g + p.s.y * 0.5) {
          p.p.y = g + p.s.y * 0.5;
          if (Math.abs(p.v.y) > 2.5) {
            p.v.y *= -0.3;
            p.v.x *= 0.5;
            p.v.z *= 0.5;
            p.spin *= 0.5;
          } else p.rest = true;
        }
      }
      _q.setFromAxisAngle(p.ax, p.ang);
      const fade = Math.min(1, (p.max - p.life) / 1.5);
      _m.compose(p.p, _q, _s.copy(p.s).multiplyScalar(fade));
      this.debris.setMatrixAt(i++, _m);
    }
    this.debris.count = i;
    this.debris.instanceMatrix.needsUpdate = true;
    // dust (camera-facing)
    i = 0;
    this.U = this.U.filter((p) => (p.life += dt) < p.max);
    const cq = camera ? camera.quaternion : new THREE.Quaternion();
    for (const p of this.U) {
      p.v.multiplyScalar(1 - dt * 0.6);
      p.p.addScaledVector(p.v, dt);
      const k = p.life / p.max;
      _s.copy(p.s).multiplyScalar(0.6 + k * 1.6);
      _q.copy(cq).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), p.ang + p.life * p.spin));
      _m.compose(p.p, _q, _s);
      this.dust.setMatrixAt(i, _m);
      this.dustAlpha.setX(i, Math.min(1, p.life * 1.5) * Math.pow(1 - k, 1.3) * 0.88);
      i++;
    }
    this.dust.count = i;
    this.dust.instanceMatrix.needsUpdate = true;
    this.dustAlpha.needsUpdate = true;
  }
}
