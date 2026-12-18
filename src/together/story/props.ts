// Small things the class layer stands in the world: the class cairn, posts for a wind-bell or a jar of fireflies, flat
// stones by the river, five singing stones, a ring of light at the roots, and ribbons for the Mother Tree's rails.
// Cheap on purpose: shared materials, instances where there are many, no lights and no shadows of their own.
import * as THREE from 'three';
import { glowTexture } from './wisps';

const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

let mats: { wood: THREE.MeshStandardMaterial; stone: THREE.MeshStandardMaterial; metal: THREE.MeshStandardMaterial; cord: THREE.MeshStandardMaterial; cloth: THREE.MeshStandardMaterial } | null = null;
function M() {
  return (mats ??= {
    wood: new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 0.92 }),
    stone: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }),
    metal: new THREE.MeshStandardMaterial({ color: 0xb98a4e, roughness: 0.38, metalness: 0.85 }),
    cord: new THREE.MeshStandardMaterial({ color: 0xc9b48a, roughness: 1 }),
    cloth: dyed(),
  });
}
/** ribbon cloth: keeps a little of its own colour after dark, so the rails can be read at night */
function dyed() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide, emissive: 0xffffff, emissiveIntensity: 0.34 });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )\n  totalEmissiveRadiance *= vColor.rgb;\n#endif');
  };
  return m;
}
export const sprite = (color: number, k: number, size: number, opacity = 1) => {
  const m = new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(color).multiplyScalar(k), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(size);
  s.renderOrder = 5;
  return s;
};
const rng = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

let pebble: THREE.BufferGeometry | null = null;
/** a river stone: a ball pushed about a little, flattened by whoever places it */
function pebbleGeo() {
  if (pebble) return pebble;
  const g = new THREE.IcosahedronGeometry(0.5, 2), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const v = V3(p.getX(i), p.getY(i), p.getZ(i));
    const k = 1 + 0.09 * Math.sin(v.x * 7.1 + 1) * Math.cos(v.z * 6.3) + 0.05 * Math.sin(v.y * 11);
    p.setXYZ(i, v.x * k, v.y * k, v.z * k);
  }
  g.computeVertexNormals();
  return (pebble = g);
}

export interface Prop {
  root: THREE.Group;
  update(t: number, dt: number): void;
  dispose(): void;
}
const drop = (root: THREE.Object3D) => {
  root.removeFromParent();
  root.traverse((o) => {
    if (o instanceof THREE.Sprite) o.material.dispose();
    if (o instanceof THREE.InstancedMesh) o.dispose();
  });
};

// ------------------------------------------------------------------------------------------------ the class cairn
const RINGS = [8, 7, 6, 5, 5, 4, 3, 3, 2, 1, 1, 1];
export const CAIRN_MAX = RINGS.reduce((a, b) => a + b, 0);
/** how many stones are drawn for a class total (it fills quickly at first, and never quite finishes) */
export const cairnShown = (stones: number) => (stones <= 0 ? 0 : Math.max(1, Math.min(CAIRN_MAX, stones <= 10 ? stones : Math.round(10 + (CAIRN_MAX - 10) * (1 - Math.exp(-(stones - 10) / 90))))));

export class CairnProp implements Prop {
  readonly root = new THREE.Group();
  private stones: THREE.InstancedMesh;
  private at: { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }[] = [];
  private shown = 0;
  private fall: number[] = [];
  private candles: THREE.Sprite[] = [];
  private readonly m = new THREE.Matrix4();

  constructor(start: number) {
    const r = rng(77);
    // a ring of low stones first, then smaller and smaller ones, each course resting on the last
    let y = 0;
    RINGS.forEach((n, i) => {
      const w = 0.6 - i * 0.03, hh = 0.27 - i * 0.009, rad = n === 1 ? 0 : 0.7 * Math.pow(1 - i / RINGS.length, 0.9);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + i * 0.7 + (r() - 0.5) * 0.25, rr = rad * (k % 4 === 3 && n > 4 ? 0.45 : 1);
        this.at.push({
          p: V3(Math.cos(a) * rr, y + hh * 0.42 + (r() - 0.5) * 0.03, Math.sin(a) * rr),
          q: new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.22, r() * 6.28, (r() - 0.5) * 0.22)),
          s: V3(w * (0.86 + r() * 0.34), hh * (0.9 + r() * 0.24), w * (0.8 + r() * 0.3)),
        });
      }
      y += hh * 0.8;
    });
    this.stones = new THREE.InstancedMesh(pebbleGeo(), M().stone, CAIRN_MAX);
    this.stones.castShadow = this.stones.receiveShadow = true;
    this.stones.frustumCulled = false;
    const c = new THREE.Color();
    for (let i = 0; i < CAIRN_MAX; i++) {
      const warm = r(), l = 0.13 + r() * 0.13;
      this.stones.setColorAt(i, c.setRGB(l * (1 + warm * 0.14), l * (1 + warm * 0.03), l * (1.06 - warm * 0.16)));
      this.fall.push(0);
    }
    this.root.add(this.stones);
    // three stubs of candle among the lowest stones, so the spot can be found at dusk
    for (const a of [0.5, 2.5, 4.4]) {
      const x = Math.cos(a) * 1.28, z = Math.sin(a) * 1.28;
      const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.14, 7), M().cord);
      wax.position.set(x, 0.07, z);
      const f = sprite(0xffb35c, 1.6, 0.5, 0.8), k = sprite(0xffe3a8, 2.6, 0.11, 1);
      f.position.set(x, 0.2, z);
      k.position.set(x, 0.19, z);
      this.candles.push(f, k);
      this.root.add(wax, f, k);
    }
    this.set(start, true);
  }

  /** world position of the top, for the burst when it grows */
  top() {
    const i = Math.max(0, this.shown - 1);
    return this.root.localToWorld(this.at[i].p.clone().add(V3(0, 0.2, 0)));
  }
  set(stones: number, now = false): boolean {
    const n = cairnShown(stones);
    if (n === this.shown && !now) return false;
    for (let i = this.shown; i < n; i++) this.fall[i] = now ? 0 : 1 + (i - this.shown) * 0.16;
    const grew = n > this.shown;
    this.shown = n;
    this.stones.count = n;
    this.place(true);
    return grew;
  }
  private place(all = false) {
    const p = V3(0, 0, 0);
    for (let i = 0; i < this.shown; i++) {
      if (!all && this.fall[i] <= 0) continue;
      const a = this.at[i], f = Math.min(1, Math.max(0, this.fall[i]));
      p.copy(a.p);
      p.y += f * f * 1.6;
      this.stones.setMatrixAt(i, this.m.compose(p, a.q, f >= 1 ? V3(0, 0, 0) : a.s));
    }
    this.stones.instanceMatrix.needsUpdate = true;
  }
  update(t: number, dt: number) {
    let moving = false;
    for (let i = 0; i < this.shown; i++)
      if (this.fall[i] > 0) {
        this.fall[i] = Math.max(0, this.fall[i] - dt * 2.1);
        moving = true;
      }
    if (moving) this.place(true);
    this.candles.forEach((s, i) => (s.material.opacity = (i % 2 ? 0.9 : 0.6) * (0.86 + 0.14 * Math.sin(t * 9 + i * 4))));
  }
  dispose() {
    drop(this.root);
  }
}

// ------------------------------------------------------------------------------------------------ posts: a bell, or a jar
function crook(h: number) {
  const pts = [V3(0, -0.2, 0), V3(0.02, h * 0.5, 0.015), V3(-0.01, h * 0.86, 0), V3(0.07, h, 0), V3(0.24, h + 0.03, 0), V3(0.34, h - 0.06, 0)];
  const g = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.026, 5), M().wood);
  g.castShadow = true;
  return g;
}

let bellGeo: THREE.BufferGeometry | null = null;
export class BellProp implements Prop {
  readonly root = new THREE.Group();
  private swing = new THREE.Group();
  private glow: THREE.Sprite;
  private push = 0;
  private rung: boolean;
  constructor(found: boolean) {
    this.rung = found;
    bellGeo ??= new THREE.LatheGeometry([[0.012, 0.15], [0.045, 0.145], [0.062, 0.1], [0.07, 0.05], [0.098, 0], [0.088, 0.004], [0.06, 0.05]].map(([x, y]) => new THREE.Vector2(x, y)), 14);
    const bell = new THREE.Mesh(bellGeo, M().metal);
    bell.position.y = -0.3;
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.16, 4), M().cord);
    cord.position.y = -0.08;
    const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.2), M().cloth);
    tail.position.y = -0.44;
    tail.name = 'tail';
    this.swing.add(bell, cord, tail);
    this.swing.position.set(0.34, 1.12, 0);
    this.glow = sprite(0xffd9a0, 0.9, 0.7, 0);
    this.glow.position.set(0.34, 0.86, 0);
    this.root.add(crook(1.2), this.swing, this.glow);
  }
  /** where the sound comes from */
  at() {
    return this.root.localToWorld(V3(0.34, 0.85, 0));
  }
  ring(hard = 1) {
    this.push = Math.max(this.push, hard);
    this.rung ||= hard >= 1;
  }
  update(t: number, dt: number) {
    this.push = Math.max(0, this.push - dt * 0.45);
    const k = 0.07 + this.push * 0.42;
    this.swing.rotation.set(Math.sin(t * 4.6) * k, 0, Math.sin(t * 3.7 + 1) * k);
    this.glow.material.opacity = this.rung ? 0.12 + this.push * 0.6 : 0.2 + 0.16 * Math.sin(t * 1.7) + this.push * 0.5;
  }
  dispose() {
    drop(this.root);
  }
}

export class JarProp implements Prop {
  readonly root = new THREE.Group();
  private bugs: { s: THREE.Sprite; a: number }[] = [];
  private glow: THREE.Sprite;
  constructor() {
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.26, 12), new THREE.MeshStandardMaterial({ color: 0xdfeee0, roughness: 0.15, transparent: true, opacity: 0.22, depthWrite: false }));
    glass.position.set(0.34, 0.92, 0);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.04, 12), M().metal);
    lid.position.set(0.34, 1.07, 0);
    this.glow = sprite(0xd6ff78, 1, 1.3, 0.4);
    this.glow.position.set(0.34, 0.93, 0);
    this.root.add(crook(1.22), glass, lid, this.glow);
    for (let i = 0; i < 9; i++) {
      const s = sprite(0xe4ff96, 2.4, 0.07);
      this.bugs.push({ s, a: i * 1.31 });
      this.root.add(s);
    }
  }
  update(t: number) {
    this.bugs.forEach(({ s, a }, i) => {
      // some have got out, and have not gone far
      const out = i > 4, r = out ? 0.5 + 0.35 * Math.sin(t * 0.3 + a) : 0.05;
      s.position.set(0.34 + Math.cos(t * (0.4 + i * 0.07) + a) * r, 0.93 + Math.sin(t * 0.7 + a * 2) * (out ? 0.4 : 0.07), Math.sin(t * (0.5 + i * 0.05) + a) * r);
      s.material.opacity = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.5 + a * 3), 2);
    });
    this.glow.material.opacity = 0.3 + 0.08 * Math.sin(t * 1.3);
  }
  dispose() {
    drop(this.root);
  }
}

// ------------------------------------------------------------------------------------------------ flat stones by the river
export class SkipStonesProp implements Prop {
  readonly root = new THREE.Group();
  constructor() {
    const m = new THREE.InstancedMesh(pebbleGeo(), M().stone, 12), r = rng(31), c = new THREE.Color(), x = new THREE.Matrix4();
    // one broad rock, and a handful of skimmers somebody has sorted onto it
    const set = (i: number, p: THREE.Vector3, s: THREE.Vector3, l: number) => {
      m.setMatrixAt(i, x.compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.12, r() * 6, (r() - 0.5) * 0.12)), s));
      m.setColorAt(i, c.setRGB(l, l * 1.02, l * 1.1));
    };
    set(0, V3(0, 0.14, 0), V3(1.25, 0.5, 0.95), 0.26);
    for (let i = 1; i < 6; i++) set(i, V3(-0.16, 0.36 + (i - 1) * 0.05, 0.02), V3(0.26 - i * 0.015, 0.06, 0.23 - i * 0.012), 0.34 + r() * 0.2);
    for (let i = 6; i < 12; i++) set(i, V3(0.12 + r() * 0.3, 0.37, (r() - 0.5) * 0.5), V3(0.16 + r() * 0.08, 0.045, 0.15), 0.32 + r() * 0.24);
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    this.root.add(m);
  }
  update() {
    /* stones */
  }
  dispose() {
    drop(this.root);
  }
}

// ------------------------------------------------------------------------------------------------ five singing stones
const SING = [0xb79cff, 0x6fb6ff, 0x7ff0dc, 0xf3c477, 0xff8a7a];
export class EchoProp implements Prop {
  readonly root = new THREE.Group();
  private lit: { m: THREE.MeshStandardMaterial; g: THREE.Sprite; k: number }[] = [];
  private next = 2;
  constructor() {
    const r = rng(53);
    SING.forEach((color, i) => {
      const a = -0.95 + i * 0.475, hh = 0.72 - Math.abs(i - 2) * 0.09;
      const g = new THREE.CylinderGeometry(0.05, 0.17, hh, 5, 1), m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.35), emissive: color, emissiveIntensity: 0.18, roughness: 0.35, flatShading: true });
      const o = new THREE.Mesh(g, m);
      o.position.set(Math.sin(a) * 1.25, hh * 0.46, -Math.cos(a) * 1.25 + 0.6);
      o.rotation.set((r() - 0.5) * 0.2, r() * 6, (r() - 0.5) * 0.24);
      const s = sprite(color, 1, 1.15, 0.1);
      s.position.copy(o.position).add(V3(0, hh * 0.2, 0));
      this.lit.push({ m, g: s, k: 0 });
      this.root.add(o, s);
    });
  }
  update(_t: number, dt: number) {
    // every few seconds one of them answers the dark
    if ((this.next -= dt) <= 0) {
      this.next = 1.4 + Math.random() * 2.6;
      this.lit[Math.floor(Math.random() * 5)].k = 1;
    }
    for (const l of this.lit) {
      l.k = Math.max(0, l.k - dt * 0.9);
      l.m.emissiveIntensity = 0.18 + l.k * 1.1;
      l.g.material.opacity = 0.12 + l.k * 0.55;
    }
  }
  dispose() {
    for (const l of this.lit) l.m.dispose();
    drop(this.root);
  }
}

// ------------------------------------------------------------------------------------------------ a breathing ring of light
export class BreathProp implements Prop {
  readonly root = new THREE.Group();
  private motes: THREE.Sprite[] = [];
  private mid: THREE.Sprite;
  constructor() {
    for (let i = 0; i < 18; i++) {
      const s = sprite(0xa5f3fc, 1.7, 0.1, 0.7);
      this.motes.push(s);
      this.root.add(s);
    }
    this.mid = sprite(0xa5f3fc, 0.5, 1.6, 0.25);
    this.mid.position.y = 0.2;
    this.root.add(this.mid);
  }
  update(t: number) {
    const b = 0.5 - 0.5 * Math.cos((t / 7) * Math.PI * 2), r = 0.75 + b * 0.35;
    this.motes.forEach((s, i) => {
      const a = (i / this.motes.length) * Math.PI * 2 + t * 0.06;
      s.position.set(Math.cos(a) * r, 0.12 + b * 0.16 + Math.sin(t + i * 1.9) * 0.03, Math.sin(a) * r);
      s.material.opacity = 0.35 + b * 0.55;
    });
    this.mid.material.opacity = 0.12 + b * 0.2;
    this.mid.scale.setScalar(1.5 + b * 0.9);
  }
  dispose() {
    drop(this.root);
  }
}

// ------------------------------------------------------------------------------------------------ ribbons on a rail
export interface RibbonSpot {
  /** where the knot sits, and which way is out from the tree */
  p: THREE.Vector3;
  out: THREE.Vector3;
}
export class RibbonsProp implements Prop {
  readonly root = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private at: (RibbonSpot & { len: number; ph: number })[] = [];
  private readonly d = new THREE.Object3D();
  /** tied just now (seconds ago), for the flutter */
  private fresh = 9;
  constructor(max: number) {
    const g = new THREE.PlaneGeometry(0.075, 1, 1, 6);
    g.translate(0, -0.5, 0);
    // a twist and a curl down its length
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const y = -p.getY(i), x = p.getX(i), a = y * 1.5;
      p.setXYZ(i, x * Math.cos(a) * (1 - y * 0.25), -y, x * Math.sin(a) + Math.sin(y * 5) * 0.035 * y);
    }
    g.computeVertexNormals();
    this.mesh = new THREE.InstancedMesh(g, M().cloth, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh);
  }
  get count() {
    return this.mesh.count;
  }
  add(s: RibbonSpot, color: number, now = false) {
    const i = this.mesh.count;
    if (i >= this.mesh.instanceMatrix.count) return;
    this.at.push({ ...s, len: 0.46 + ((i * 37) % 10) * 0.022, ph: i * 1.7 });
    this.mesh.setColorAt(i, new THREE.Color(color));
    this.mesh.count = i + 1;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    if (!now) this.fresh = 0;
    this.update(0, 0);
  }
  update(t: number, dt: number) {
    this.fresh += dt;
    this.at.forEach((r, i) => {
      const k = i === this.at.length - 1 && this.fresh < 2.5 ? 1 - this.fresh / 2.5 : 0;
      this.d.position.copy(r.p);
      this.d.rotation.set(0, Math.atan2(r.out.x, r.out.z), 0);
      this.d.rotateX(-0.1 - 0.12 * Math.sin(t * 1.1 + r.ph) - k * 0.9 * Math.sin(t * 8));
      this.d.rotateZ(0.1 * Math.sin(t * 1.5 + r.ph * 2));
      this.d.scale.set(1 + k * 0.4, r.len, 1);
      this.d.updateMatrix();
      this.mesh.setMatrixAt(i, this.d.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose() {
    this.mesh.geometry.dispose();
    drop(this.root);
  }
}
