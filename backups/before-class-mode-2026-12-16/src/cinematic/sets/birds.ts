// A small flock of birds (instanced, wing-flap in the vertex shader) circling the Mother Tree's crown.
// Positions are a pure function of song time, so seeking / freezing is exact.
import * as THREE from 'three';

export class Birds {
  readonly mesh: THREE.InstancedMesh;
  private uTime = { value: 0 };
  private seeds: number[] = [];
  center = new THREE.Vector3(0, 125, 0);
  radius = 85;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private p2 = new THREE.Vector3();
  private s = new THREE.Vector3();
  private look = new THREE.Matrix4();

  constructor(scene: THREE.Scene, count = 26) {
    // body + two wings; aWing = 0 at the body, ±1 at the tips
    const pos = [
      // body (thin diamond along +z)
      0, 0, 0.55, 0.06, 0, 0, 0, 0.04, -0.45,
      0, 0, 0.55, 0, 0.04, -0.45, -0.06, 0, 0,
      // left wing
      0.05, 0, 0.18, 0.05, 0, -0.18, 0.85, 0.0, -0.05,
      // right wing
      -0.05, 0, 0.18, -0.85, 0.0, -0.05, -0.05, 0, -0.18,
      // tail
      0, 0.02, -0.4, 0.14, 0, -0.62, -0.14, 0, -0.62,
    ];
    const wing = [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
    g.computeVertexNormals();
    const phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const s = (Math.sin(i * 91.7 + 3.1) * 43758.5453) % 1;
      this.seeds.push(Math.abs(s));
      phase[i] = Math.abs(s) * 6.283;
    }
    g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    const mat = new THREE.MeshLambertMaterial({ color: 0x1b1d21, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aWing; attribute float aPhase; uniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float flap = sin(uTime * (7.5 + fract(aPhase) * 3.0) + aPhase) * (0.55 + 0.45 * smoothstep(-0.2, 0.6, sin(uTime * 0.35 + aPhase * 3.0)));
           transformed.y += aWing * flap * 0.55;
           transformed.x *= 1.0 - aWing * abs(flap) * 0.18;`,
        );
    };
    this.mesh = new THREE.InstancedMesh(g, mat, count);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.name = 'cine-birds';
    scene.add(this.mesh);
  }

  setVisible(v: boolean) {
    this.mesh.visible = v;
  }

  private at(i: number, t: number, out: THREE.Vector3) {
    const s = this.seeds[i];
    const r = this.radius * (0.7 + s * 0.6);
    const w = (0.1 + s * 0.05) * (i % 5 === 0 ? -1 : 1);
    const a = s * 40 + t * w;
    const y = this.center.y + (s - 0.5) * 34 + Math.sin(t * 0.3 + s * 20) * 6;
    return out.set(this.center.x + Math.cos(a) * r, y, this.center.z + Math.sin(a) * r);
  }

  update(t: number) {
    if (!this.mesh.visible) return;
    this.uTime.value = t;
    for (let i = 0; i < this.seeds.length; i++) {
      this.at(i, t, this.p);
      this.at(i, t + 0.1, this.p2);
      this.look.lookAt(this.p2, this.p, THREE.Object3D.DEFAULT_UP);
      this.q.setFromRotationMatrix(this.look);
      const sc = 1.3 + this.seeds[i] * 0.6;
      this.m4.compose(this.p, this.q, this.s.set(sc, sc, sc));
      this.mesh.setMatrixAt(i, this.m4);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
