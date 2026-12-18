// THE CLASS SKY — everybody's constellation, hung in the real night sky of everybody's story (Chapter III's evening, the
// climb in Chapter V, the epilogue). Two draw calls however many there are; a name appears when you look at one.
import * as THREE from 'three';
import { h } from '../../ui/dom';
import { createSkyState, evaluateSky } from '../../world/env/timeOfDay';
import { BLOOM_INFO } from '../blooms';
import { SKY_NAMES, unpackSky, type SkyRow } from '../commons';
import type { TogetherClient } from '../TogetherClient';
import { glowTexture } from './wisps';

const R = 900;
/** rings of places in the sky: [height in degrees, how many fit]. The two that are easiest to see fill first. */
const RINGS: [number, number][] = [[21, 14], [33, 13], [45, 11], [57, 8]];
const FIRST = RINGS[0][1] + RINGS[1][1];
const SLOTS = RINGS.reduce((a, r) => a + r[1], 0);
const SIZE = 0.24; // how much sky one takes (tangent of its angle)

function slotDir(i: number) {
  let k = i % SLOTS, ring = 0;
  while (k >= RINGS[ring][1]) k -= RINGS[ring++][1];
  const el = (RINGS[ring][0] * Math.PI) / 180, az = ((k + (ring % 2) * 0.5) / RINGS[ring][1]) * Math.PI * 2 + 0.4;
  return new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
}
const hash = (s: string) => {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
  return x >>> 0;
};

export class ClassStars {
  private group = new THREE.Group();
  private pts: THREE.Points | null = null;
  private halo: THREE.Points | null = null;
  private lines: THREE.LineSegments | null = null;
  private mats: (THREE.PointsMaterial | THREE.LineBasicMaterial)[];
  private where: { dir: THREE.Vector3; row: SkyRow; label: string }[] = [];
  private sig = '';
  private k = 0;
  private want = 0;
  private slow = 0;
  private readonly sky = createSkyState();
  private readonly v = new THREE.Vector3();
  private readonly f = new THREE.Vector3();
  private label: HTMLElement;
  private shown: string | null = null;

  constructor(
    private scene: THREE.Scene,
    hudRoot: HTMLElement,
    private c: TogetherClient,
  ) {
    this.group.name = 'tg-stars';
    this.group.visible = false;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const mk = (size: number) => new THREE.PointsMaterial({ map: glowTexture(), size: size * dpr, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.mats = [mk(9), mk(30), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })];
    this.label = h('div.tg-starname');
    hudRoot.append(this.label);
    scene.add(this.group);
  }

  private build() {
    const rows = [...this.c.sky.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const sig = rows.map((r) => r[0] + r[3]).join('|');
    if (sig === this.sig) return;
    this.sig = sig;
    this.clear();
    const used = new Set<number>(), P: number[] = [], C: number[] = [], H: number[] = [], L: number[] = [], LC: number[] = [];
    const up = new THREE.Vector3(0, 1, 0), col = new THREE.Color(), white = new THREE.Color(1, 1, 1);
    for (const row of rows) {
      const d = unpackSky(row[3]);
      if (!d || used.size >= SLOTS) continue;
      const room = rows.length <= 18 ? FIRST : SLOTS;
      let slot = hash(row[0]) % room;
      while (used.has(slot)) slot = (slot + 1) % room;
      used.add(slot);
      const dir = slotDir(slot), right = new THREE.Vector3().crossVectors(dir, up).normalize(), top = new THREE.Vector3().crossVectors(right, dir).normalize();
      const at = d.pts.map(([x, y]) => dir.clone().addScaledVector(right, (x - 0.5) * SIZE).addScaledVector(top, (0.5 - y) * SIZE).normalize().multiplyScalar(R));
      col.set(BLOOM_INFO[row[2]]?.hex ?? 0xd8f6ff);
      const core = white.clone().lerp(col, 0.25).multiplyScalar(2.2), soft = col.clone().multiplyScalar(0.9), line = col.clone().multiplyScalar(0.55);
      at.forEach((p, i) => {
        P.push(p.x, p.y, p.z);
        C.push(core.r, core.g, core.b);
        H.push(soft.r, soft.g, soft.b);
        if (i) {
          const q = at[i - 1];
          L.push(q.x, q.y, q.z, p.x, p.y, p.z);
          LC.push(line.r, line.g, line.b, line.r, line.g, line.b);
        }
      });
      this.where.push({ dir, row, label: `“${SKY_NAMES[d.name]}”` });
    }
    if (!P.length) return;
    const geo = (p: number[], c: number[]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      return g;
    };
    this.halo = new THREE.Points(geo(P, H), this.mats[1]);
    this.pts = new THREE.Points(geo(P, C), this.mats[0]);
    this.lines = new THREE.LineSegments(geo(L, LC), this.mats[2]);
    for (const o of [this.halo, this.lines, this.pts]) {
      o.frustumCulled = false;
      o.renderOrder = 2;
      this.group.add(o);
    }
  }
  private clear() {
    for (const o of [this.pts, this.halo, this.lines]) {
      o?.geometry.dispose();
      o?.removeFromParent();
    }
    this.pts = this.halo = this.lines = null;
    this.where = [];
  }

  /** how many can be seen up there right now */
  get count() {
    return this.k > 0.5 ? this.where.length : 0;
  }

  update(dt: number, t: number, camera: THREE.Camera, hour: number, outside: boolean, free: boolean) {
    if ((this.slow -= dt) <= 0) {
      this.slow = 0.5;
      this.want = outside ? Math.min(1, evaluateSky(hour, this.sky).stars * 1.3) : 0;
      if (this.want > 0.02 || this.k > 0.02) this.build();
    }
    this.k += (this.want - this.k) * (1 - Math.exp(-dt * 0.8));
    const on = this.k > 0.02 && this.where.length > 0;
    this.group.visible = on;
    let name: string | null = null;
    if (on) {
      camera.getWorldPosition(this.v);
      this.group.position.copy(this.v);
      const tw = 0.9 + 0.1 * Math.sin(t * 1.7);
      this.mats[0].opacity = this.k * tw;
      this.mats[1].opacity = this.k * 0.4 * (1.8 - tw * 0.8);
      this.mats[2].opacity = this.k * 0.5;
      camera.getWorldDirection(this.f);
      if (free && this.k > 0.4 && this.f.y > 0.1) {
        // looking up: whose stars are those? (the ones nearest the middle of the view)
        let best = 0.34, w: (typeof this.where)[number] | null = null, wx = 0, wy = 0;
        for (const x of this.where) {
          if (x.dir.dot(this.f) < 0.5) continue;
          this.v.copy(x.dir).multiplyScalar(R).add(this.group.position);
          this.v.y -= SIZE * R * 0.6;
          this.v.project(camera);
          if (this.v.z > 1 || this.v.y > 0.92 || this.v.y < -0.1) continue;
          const d = Math.abs(this.v.x) + Math.abs(this.v.y - 0.35) * 0.3;
          if (d < best) {
            best = d;
            w = x;
            wx = this.v.x;
            wy = this.v.y;
          }
        }
        if (w) {
          name = w.row[0];
          if (name !== this.shown) this.label.replaceChildren(h('b', w.label), h('span', w.row[0] === this.c.id ? 'drawn by you' : `drawn by ${w.row[1]}`));
          this.label.style.transform = `translate(${((wx + 1) / 2) * window.innerWidth}px, ${((1 - wy) / 2) * window.innerHeight}px) translate(-50%, 0)`;
        }
      }
    }
    if (name !== this.shown) {
      this.shown = name;
      this.label.classList.toggle('in', !!name);
    }
  }

  dispose() {
    this.clear();
    for (const m of this.mats) m.dispose();
    this.group.removeFromParent();
    this.label.remove();
  }
}
