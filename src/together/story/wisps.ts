// Kindred lanterns: classmates in the same part of the story float through your village as small glowing lights
// in their bloom colour, with their name when you're near. Positions arrive every few seconds, so each light drifts
// toward its target like something carried on the air, which hides the network's pace. Cheap: a handful of
// additive sprites per light, no lights or shadows, nearest 14 only.
import * as THREE from 'three';
import { h } from '../../ui/dom';
import { BLOOM_INFO, type Bloom } from '../blooms';

export interface WispTarget {
  id: string;
  name: string;
  bloom: Bloom;
  /** feet position in the current space */
  pos: THREE.Vector3;
  /** keep visible even while the story owns the camera (your gathering's members) */
  forced?: boolean;
}

let glowTex: THREE.Texture | null = null;
/** a soft round light (shared by everything that glows in the class layer) */
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

function sprite(color: THREE.Color, intensity: number, opacity: number) {
  const m = new THREE.SpriteMaterial({ map: glowTexture(), color: color.clone().multiplyScalar(intensity), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: true });
  const s = new THREE.Sprite(m);
  s.renderOrder = 5;
  return s;
}

class Wisp {
  readonly group = new THREE.Group();
  readonly feet = new THREE.Vector3();
  readonly target = new THREE.Vector3();
  vis = 0;
  want = 0;
  forced = false;
  pulse = 0;
  name = '';
  readonly label: HTMLElement;
  private core: THREE.Sprite;
  private halo: THREE.Sprite;
  private motes: THREE.Sprite[] = [];
  private seed = Math.random() * 100;
  private placed = false;
  /** size multiplier (the projector shows lights from far above) */
  scale = 1;

  constructor(
    readonly id: string,
    public bloom: Bloom,
    labelLayer: HTMLElement,
  ) {
    const col = new THREE.Color(BLOOM_INFO[bloom].hex);
    this.core = sprite(new THREE.Color(1, 1, 1).lerp(col, 0.35), 2.4, 1);
    this.core.scale.setScalar(0.34);
    this.halo = sprite(col, 1.2, 0.5);
    this.halo.scale.setScalar(1.9);
    this.group.add(this.halo, this.core);
    for (let i = 0; i < 3; i++) {
      const m = sprite(col, 2, 0.9);
      m.scale.setScalar(0.08);
      this.motes.push(m);
      this.group.add(m);
    }
    this.label = h('div.tg-wlabel', { style: `--bc:${BLOOM_INFO[bloom].css}` }, h('i'), h('span'));
    labelLayer.appendChild(this.label);
  }

  setName(n: string) {
    if (n === this.name) return;
    this.name = n;
    this.label.querySelector('span')!.textContent = n;
  }

  setTarget(p: THREE.Vector3) {
    this.target.copy(p);
    // first sighting, or a jump across the map (a cutscene teleport): appear there instead of flying over
    if (!this.placed || this.feet.distanceToSquared(p) > 35 * 35) {
      this.feet.copy(p);
      if (this.placed) this.vis = 0;
      this.placed = true;
    }
  }

  update(dt: number, t: number, alpha: number, from?: THREE.Vector3) {
    // drift toward the reported position: quick enough to keep up with a walk, soft enough to look carried
    const k = 1 - Math.exp(-dt * 1.4);
    this.feet.lerp(this.target, k);
    this.vis += (this.want - this.vis) * (1 - Math.exp(-dt * 3));
    this.pulse = Math.max(0, this.pulse - dt * 0.9);
    const s = this.seed;
    const bob = Math.sin(t * 1.6 + s) * 0.13 + Math.sin(t * 0.7 + s * 2) * 0.06;
    const sc = this.scale;
    this.group.scale.setScalar(sc);
    this.group.position.set(this.feet.x + Math.sin(t * 0.5 + s) * 0.22 * sc, this.feet.y + (1.55 + bob) * sc, this.feet.z + Math.cos(t * 0.43 + s) * 0.22 * sc);
    // a classmate standing exactly where you are keeps a step away, and a light that close doesn't wash out the view
    let near = 1;
    if (from) {
      const dx = this.group.position.x - from.x, dz = this.group.position.z - from.z, d = Math.hypot(dx, dz), gap = 1.5 + (s % 1) * 0.9;
      if (d < gap && Math.abs(this.feet.y - from.y) < 4) {
        const ang = d > 0.45 ? Math.atan2(dz, dx) : s * 2.4;
        this.group.position.x = from.x + Math.cos(ang) * gap;
        this.group.position.z = from.z + Math.sin(ang) * gap;
      }
      const k1 = Math.min(1, Math.max(0, (d - 1) / 3.5));
      near = 0.3 + 0.7 * k1 * k1 * (3 - 2 * k1);
    }
    const a = this.vis * alpha;
    const flick = 0.9 + Math.sin(t * 7.3 + s) * 0.05 + Math.sin(t * 13.1 + s) * 0.04;
    (this.core.material as THREE.SpriteMaterial).opacity = a * flick;
    (this.halo.material as THREE.SpriteMaterial).opacity = a * (0.42 * near + this.pulse * 0.5);
    this.halo.scale.setScalar(1.9 + this.pulse * 2.2);
    this.core.scale.setScalar(0.34 + this.pulse * 0.18);
    this.motes.forEach((m, i) => {
      const ang = t * (0.9 + i * 0.35) + i * 2.1 + s;
      const r = 0.38 + Math.sin(t * 0.8 + i) * 0.08;
      m.position.set(Math.cos(ang) * r, Math.sin(t * 1.3 + i * 1.7) * 0.22 - 0.1, Math.sin(ang) * r);
      (m.material as THREE.SpriteMaterial).opacity = a * (0.55 + Math.sin(t * 3 + i) * 0.3);
    });
    this.group.visible = a > 0.01;
  }

  dispose() {
    this.group.removeFromParent();
    for (const o of [this.core, this.halo, ...this.motes]) (o.material as THREE.Material).dispose();
    this.label.remove();
  }
}

export interface WispsOptions {
  /** size multiplier for every light (1 = person-sized; the projector uses more) */
  scale?: number;
  /** name tags fade out beyond this distance from `from` (m) */
  labelRange?: number;
  /** at most this many name tags at once (nearest first) */
  maxLabels?: number;
  /** draw through scenery (the projector's overview) */
  xray?: boolean;
}

export class Wisps {
  readonly group = new THREE.Group();
  private map = new Map<string, Wisp>();
  private layer: HTMLElement;
  private t = 0;
  private readonly v = new THREE.Vector3();
  private readonly o: Required<WispsOptions>;

  constructor(parent: HTMLElement, opts: WispsOptions = {}) {
    this.o = { scale: 1, labelRange: 26, maxLabels: 10, xray: false, ...opts };
    this.group.name = 'kindred-lanterns';
    this.layer = h('div.tg-wlabels');
    parent.appendChild(this.layer);
  }

  attach(scene: THREE.Scene) {
    if (this.group.parent !== scene) scene.add(this.group);
  }

  /** the classmates that should be shown now (everyone else fades out) */
  set(targets: WispTarget[]) {
    const seen = new Set<string>();
    for (const tg of targets) {
      let w = this.map.get(tg.id);
      if (!w || w.bloom !== tg.bloom) {
        w?.dispose();
        w = new Wisp(tg.id, tg.bloom, this.layer);
        w.scale = this.o.scale;
        if (this.o.xray)
          w.group.traverse((o) => {
            if (!(o instanceof THREE.Sprite)) return;
            o.material.depthTest = false;
            o.renderOrder = 20;
          });
        this.map.set(tg.id, w);
        this.group.add(w.group);
      }
      w.setName(tg.name);
      w.setTarget(tg.pos);
      w.want = 1;
      w.forced = !!tg.forced;
      seen.add(tg.id);
    }
    for (const w of this.map.values()) if (!seen.has(w.id)) w.want = 0;
  }

  /** drop everyone at once (space change) */
  clear() {
    for (const w of this.map.values()) w.dispose();
    this.map.clear();
  }

  pulse(id: string) {
    const w = this.map.get(id);
    if (w) w.pulse = 1;
  }

  /** current smoothed feet position of a classmate's light (null if not shown) */
  feetOf(id: string): THREE.Vector3 | null {
    const w = this.map.get(id);
    return w && w.vis > 0.3 ? w.feet : null;
  }
  /** the glowing core's world position */
  lightOf(id: string): THREE.Vector3 | null {
    const w = this.map.get(id);
    return w && w.vis > 0.05 ? w.group.position : null;
  }

  /**
   * @param alpha  0..1 for everyone (0 while the story owns the camera)
   * @param names  show name tags near the player
   */
  update(dt: number, camera: THREE.Camera, alpha: number, names: boolean, from: THREE.Vector3) {
    this.t += dt;
    const W = window.innerWidth,
      H = window.innerHeight;
    // nearest few get name tags
    const ranked = [...this.map.values()].filter((w) => w.vis > 0.05).sort((a, b) => a.feet.distanceToSquared(from) - b.feet.distanceToSquared(from));
    const tagged = new Set(names ? ranked.slice(0, this.o.maxLabels).map((w) => w.id) : []);
    const range = this.o.labelRange;
    const placed: { x: number; y: number; w: number }[] = [];
    for (const w of [...this.map.values()]) {
      const a = w.forced ? Math.max(alpha, 1) : alpha;
      w.update(dt, this.t, a, w.scale > 1.5 ? undefined : from);
      if (w.want === 0 && w.vis < 0.02) {
        w.dispose();
        this.map.delete(w.id);
        continue;
      }
      // name tag
      const d = w.feet.distanceTo(from);
      let op = 0;
      if (tagged.has(w.id) && a > 0.05) {
        this.v.copy(w.group.position);
        this.v.y += 0.55 * w.scale;
        this.v.project(camera);
        if (this.v.z < 1 && Math.abs(this.v.x) < 1.1 && Math.abs(this.v.y) < 1.1) {
          op = Math.min(1, Math.max(0, (range - d) / (range * 0.38))) * w.vis * a;
          // nudge a tag up past any tag already placed on top of it (close classmates)
          const x = ((this.v.x + 1) / 2) * W;
          let y = ((1 - this.v.y) / 2) * H;
          const lw = w.name.length * 7.5 + 34;
          for (let pass = 0; pass < 6; pass++) {
            const hit = placed.find((p) => Math.abs(p.x - x) < (p.w + lw) / 2 && Math.abs(p.y - y) < 23);
            if (!hit) break;
            y = hit.y - 24;
          }
          placed.push({ x, y, w: lw });
          w.label.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
        }
      }
      w.label.style.opacity = op.toFixed(3);
    }
  }

  dispose() {
    this.clear();
    this.group.removeFromParent();
    this.layer.remove();
  }
}
