// What the festival sends up into the dark: spore fireworks (rising comets that open into slow silver blooms) and
// the Lantern Release (hundreds of paper lanterns lifting off the plaza and drifting over the forest).
import * as THREE from 'three';
import { getEngine } from '../../core/engine';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ======================================================================================= fireworks
const N = 5200;
const PALETTE = { silver: [0xdff4ff, 0x9fe8ff], violet: [0xb79cff, 0xe3d2ff], amber: [0xffc877, 0xffe9bd], moss: [0x7ff0dc, 0xc8fff2], red: [0xff8a72, 0xffd0b8] } as const;
export type Hue = keyof typeof PALETTE;

export class Fireworks {
  readonly pts: THREE.Points;
  private geo = new THREE.BufferGeometry();
  private o = new THREE.BufferAttribute(new Float32Array(N * 3), 3);
  private v = new THREE.BufferAttribute(new Float32Array(N * 3), 3);
  private c = new THREE.BufferAttribute(new Float32Array(N * 3), 3);
  private t = new THREE.BufferAttribute(new Float32Array(N * 4).fill(-100), 4); // start, life, size, kind
  private i = 0;
  private time = { value: 0 };
  private off: () => void;
  private queue: { at: number; fn: () => void }[] = [];
  onPop: (at: THREE.Vector3, big: number) => void = () => {};
  onLaunch: (at: THREE.Vector3) => void = () => {};

  constructor(scene: THREE.Scene) {
    for (const [n, a] of [['position', this.o], ['aVel', this.v], ['aCol', this.c], ['aTime', this.t]] as const) {
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(n, a);
    }
    this.geo.boundingSphere = new THREE.Sphere(V3(), 1e5);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.time, uPixel: { value: innerHeight } },
      vertexShader: /* glsl */ `
        attribute vec3 aVel, aCol; attribute vec4 aTime; uniform float uTime, uPixel; varying vec4 vC;
        void main(){
          float t = uTime - aTime.x, k = clamp(t / aTime.y, 0.0, 1.0);
          float alive = step(0.0, t) * step(t, aTime.y);
          vec3 p = position;
          float drag = aTime.w > 0.5 ? 1.9 : 0.35;                 // petals hang; comets climb
          p += aVel * (1.0 - exp(-drag * t)) / drag;
          p.y -= (aTime.w > 0.5 ? 0.85 : 2.2) * t * t * (aTime.w > 0.5 ? (1.0 - 0.35 * k) : 1.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float tw = 0.72 + 0.28 * sin(uTime * 23.0 + aTime.x * 91.0 + position.x * 7.0);
          float fade = aTime.w > 0.5 ? pow(1.0 - k, 1.35) * smoothstep(0.0, 0.03, k) : (1.0 - k * k);
          vC = vec4(aCol * (aTime.w > 0.5 ? mix(2.6, 0.8, k) : 1.6), alive * fade * mix(1.0, tw, step(0.4, k)));
          gl_PointSize = alive * clamp(aTime.z * uPixel / max(-mv.z, 0.1), 1.5, 60.0);
        }`,
      fragmentShader: /* glsl */ `varying vec4 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, d); a = a * a * 0.6 + smoothstep(0.4, 0.0, d) * 0.7; if (vC.a * a < 0.004) discard; gl_FragColor = vec4(vC.rgb, vC.a * a); }`,
    });
    this.pts = new THREE.Points(this.geo, mat);
    this.pts.frustumCulled = false;
    this.pts.name = 'festival-fireworks';
    this.pts.userData.noCameraClip = true;
    scene.add(this.pts);
    this.off = getEngine().onUpdate((dt) => {
      this.time.value += dt;
      (mat.uniforms.uPixel as { value: number }).value = innerHeight * 0.9;
      for (const q of [...this.queue])
        if (q.at <= this.time.value) {
          this.queue.splice(this.queue.indexOf(q), 1);
          q.fn();
        }
    }, 9);
  }

  private put(p: THREE.Vector3, v: THREE.Vector3, col: THREE.Color, life: number, size: number, kind: number) {
    const i = this.i++ % N;
    this.o.setXYZ(i, p.x, p.y, p.z);
    this.v.setXYZ(i, v.x, v.y, v.z);
    this.c.setXYZ(i, col.r, col.g, col.b);
    this.t.setXYZW(i, this.time.value + Math.random() * 0.02, life, size, kind);
  }
  private flush() {
    for (const a of [this.o, this.v, this.c, this.t]) a.needsUpdate = true;
  }

  /** run something on the fireworks' own clock (so it pauses with the game) */
  after(seconds: number, fn: () => void) {
    this.queue.push({ at: this.time.value + seconds, fn });
  }

  /** one shell: up from `from`, opening at `to` */
  launch(from: THREE.Vector3, to: THREE.Vector3, hue: Hue, size = 1, shape: 'bloom' | 'ring' | 'willow' = 'bloom') {
    const T = 1.25 + Math.random() * 0.25;
    const d = 0.35;
    const v = to.clone().sub(from);
    v.y += 2.2 * T * T;
    v.multiplyScalar(d / (1 - Math.exp(-d * T)));
    const [a, b] = PALETTE[hue].map((h) => new THREE.Color(h));
    for (let k = 0; k < 16; k++) {
      const q = from.clone().addScaledVector(v, -k * 0.0035);
      this.put(q, v.clone().multiplyScalar(1 - k * 0.012), b.clone().multiplyScalar(0.8), T * 1.02, 0.3 - k * 0.013, 0);
    }
    this.flush();
    this.onLaunch(from);
    this.queue.push({
      at: this.time.value + T,
      fn: () => {
        const n = Math.round((shape === 'ring' ? 90 : 190) * Math.min(1.5, size));
        const up = V3(Math.random() - 0.5, 1.6, Math.random() - 0.5).normalize();
        const s1 = V3(1, 0, 0).cross(up).normalize(), s2 = up.clone().cross(s1);
        for (let k = 0; k < n; k++) {
          const dir = V3();
          if (shape === 'ring') {
            const th = (k / n) * Math.PI * 2;
            dir.addScaledVector(s1, Math.cos(th)).addScaledVector(s2, Math.sin(th));
          } else {
            // five-petalled shells: radius modulated around the stem
            const y = 1 - (2 * (k + 0.5)) / n, th = k * 2.39996;
            const r = Math.sqrt(1 - y * y);
            dir.set(Math.cos(th) * r, y, Math.sin(th) * r);
            dir.multiplyScalar(0.72 + 0.4 * Math.abs(Math.cos(th * 2.5)) * r);
          }
          const sp = (shape === 'willow' ? 13 : 19) * size * (0.94 + Math.random() * 0.12);
          this.put(to, dir.multiplyScalar(sp), k % 4 ? a : b, (shape === 'willow' ? 4.6 : 3.1) * (0.8 + Math.random() * 0.4), 0.42 * size, 1);
        }
        // the heart of the bloom
        for (let k = 0; k < 26; k++) this.put(to, V3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(9 * size), b, 1.3, 0.7 * size, 1);
        this.flush();
        this.onPop(to, size);
      },
    });
  }

  dispose() {
    this.off();
    this.pts.removeFromParent();
    this.geo.dispose();
    (this.pts.material as THREE.Material).dispose();
  }
}

// ======================================================================================= lanterns
export class LanternFlight {
  readonly mesh: THREE.InstancedMesh;
  private t = 0;
  private off: () => void;
  private items: { o: THREE.Vector3; delay: number; v: number; sw: number; ph: number; k: number; scale: number }[] = [];
  private wind: THREE.Vector3;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private sc = V3();
  speed = 1;
  /** indices that stay put until released by hand */
  held = new Set<number>();
  private glowMat: THREE.MeshBasicMaterial;

  constructor(
    private scene: THREE.Scene,
    starts: THREE.Vector3[],
    wind: THREE.Vector3,
    /** lanterns below this keep rising; they thin out and shrink into stars above it */
    private ceiling = 120,
  ) {
    this.wind = wind.clone();
    // a paper lantern: tapered six-sided body, brighter at the base where the flame sits
    const g = new THREE.CylinderGeometry(0.19, 0.13, 0.42, 6, 4, false);
    const pos = g.getAttribute('position');
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const y = (pos.getY(i) + 0.21) / 0.42;
      const f = 1.55 - 1.15 * y + (Math.abs(pos.getY(i)) > 0.2 && Math.hypot(pos.getX(i), pos.getZ(i)) < 0.02 ? 0.5 : 0);
      col.set([f, f * 0.94, f * 0.86], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: true });
    this.mesh = new THREE.InstancedMesh(g, this.glowMat, starts.length);
    this.mesh.name = 'festival-lanterns';
    this.mesh.frustumCulled = false;
    this.mesh.userData.noCameraClip = true;
    const c = new THREE.Color();
    starts.forEach((o, i) => {
      const r = (k: number) => ((Math.sin(i * 127.1 + k * 311.7) * 43758.5453) % 1 + 1) % 1;
      this.items.push({ o: o.clone(), delay: r(1) * 5.5, v: 1.15 + r(2) * 0.9, sw: 0.5 + r(3) * 1.4, ph: r(4) * 6.28, k: 0.7 + r(5) * 0.6, scale: 0.85 + r(6) * 0.5 });
      const h = r(7);
      c.set(h < 0.5 ? 0xffb45e : h < 0.78 ? 0xd9f1ff : h < 0.92 ? 0xb79cff : 0x7ff0dc).multiplyScalar(1.7);
      this.mesh.setColorAt(i, c);
    });
    scene.add(this.mesh);
    this.off = getEngine().onUpdate((dt) => this.update(dt), 9);
    this.update(0);
  }
  count() {
    return this.items.length;
  }
  at(i: number, out = V3()) {
    const l = this.items[i];
    const t = Math.max(0, this.t - l.delay);
    const rise = l.v * (t - (1 - Math.exp(-t * 0.8)) / 0.8);
    const y = this.ceiling * (1 - Math.exp(-rise / this.ceiling));
    const w = Math.min(1, rise / 14);
    return out.set(
      l.o.x + this.wind.x * rise * w * l.k + Math.sin(t * 0.35 + l.ph) * l.sw * w,
      l.o.y + y + (t <= 0 ? Math.sin(this.t * 1.6 + l.ph) * 0.02 : 0),
      l.o.z + this.wind.z * rise * w * l.k + Math.cos(t * 0.31 + l.ph * 1.7) * l.sw * w,
    );
  }
  resize(i: number, scale: number) {
    this.items[i].scale = scale;
  }
  release(i: number, after = 0) {
    this.held.delete(i);
    this.items[i].delay = this.t + after;
  }
  private p = V3();
  private update(dt: number) {
    this.t += dt * this.speed;
    for (let i = 0; i < this.items.length; i++) {
      const l = this.items[i];
      if (this.held.has(i)) l.delay = this.t;
      this.at(i, this.p);
      const t = Math.max(0, this.t - l.delay);
      this.e.set(Math.sin(t * 0.9 + l.ph) * 0.09, l.ph + t * 0.12, Math.cos(t * 0.8 + l.ph) * 0.09);
      this.sc.setScalar(l.scale * this.size);
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q.setFromEuler(this.e), this.sc));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  /** jump ahead (a cut to later in the flight), then fly faster and burn bigger, for a wide shot */
  ahead(seconds: number, speed = 1, size = 1) {
    this.held.clear();
    this.t += seconds;
    this.speed = speed;
    this.size = size;
  }
  private size = 1;
  setVisible(v: boolean) {
    this.mesh.visible = v;
  }
  dispose() {
    this.off();
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.glowMat.dispose();
    this.mesh.dispose();
  }
}
