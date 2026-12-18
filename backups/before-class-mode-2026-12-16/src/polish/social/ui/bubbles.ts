// Speech bubbles and emote badges that hang above a classmate's lantern (or your own head), projected from the 3D
// scene every frame, plus the rising "reactions" used where there are no lanterns to hang them on (the class lobby,
// the waiting room, the reveal).
import * as THREE from 'three';
import { h } from '../../../ui/dom';
import { BLOOM_INFO, type Bloom } from '../../../together/blooms';
import { icon } from '../icons';
import { emoteLabel, type EmoteId } from '../protocol';

interface Anchor {
  el: HTMLElement;
  say: HTMLElement | null;
  emo: HTMLElement | null;
  sayUntil: number;
  emoUntil: number;
}

export interface BubbleOpts {
  /** metres above the anchor point */
  lift: number;
  /** then this many pixels further up the screen (per key: lanterns have a name tag to clear, your own head doesn't) */
  liftPx: number | ((key: string) => number);
  /** distance (m) at which bubbles are full size; further away they shrink */
  near: number;
  minScale: number;
  maxScale: number;
  /** emote and line lifetimes (ms) */
  emoteMs?: number;
  /** emotes from within this many metres that are off screen (or behind you) stick to the screen's edge, pointing */
  edge?: number;
}

const fadeOut = (el: HTMLElement) => {
  el.classList.remove('in');
  el.classList.add('out');
  setTimeout(() => el.remove(), 420);
};

export class Bubbles {
  readonly root: HTMLElement;
  private map = new Map<string, Anchor>();
  private readonly v = new THREE.Vector3();
  private readonly camPos = new THREE.Vector3();
  private readonly cv = new THREE.Vector3();

  constructor(
    parent: HTMLElement,
    private o: BubbleOpts,
    cls = '',
  ) {
    this.root = h(`div.ws-bubbles${cls}`);
    parent.appendChild(this.root);
  }

  private anchor(key: string): Anchor {
    let a = this.map.get(key);
    if (!a) {
      a = { el: h('div.ws-anchor'), say: null, emo: null, sayUntil: 0, emoUntil: 0 };
      a.el.style.opacity = '0';
      this.root.appendChild(a.el);
      this.map.set(key, a);
    }
    return a;
  }

  /** @param name  shown only while the emote is pinned to the screen's edge (their lantern's name tag is out of view) */
  emote(key: string, e: EmoteId, bloom: Bloom, name = '') {
    const a = this.anchor(key);
    if (a.emo) fadeOut(a.emo);
    const el = h('div.ws-emo', { style: `--bc:${BLOOM_INFO[bloom].css}`, html: `<i>${icon(e)}</i><b></b><span>${emoteLabel(e)}</span>` });
    el.querySelector('b')!.textContent = name;
    a.emo = el;
    a.el.appendChild(el);
    a.emoUntil = performance.now() + (this.o.emoteMs ?? 3400);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  }

  say(key: string, text: string, bloom: Bloom, name?: string) {
    const a = this.anchor(key);
    if (a.say) fadeOut(a.say);
    const el = h('div.ws-say', { style: `--bc:${BLOOM_INFO[bloom].css}` }, name ? h('b', name) : null, h('span', text));
    a.say = el;
    a.el.prepend(el);
    a.sayUntil = performance.now() + Math.min(8000, Math.max(4200, 2600 + text.length * 70));
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  }

  /** drop a line's bubble (the teacher hid it) */
  unsay(key: string, text: string) {
    const a = this.map.get(key);
    if (a?.say && a.say.textContent?.endsWith(text)) {
      fadeOut(a.say);
      a.say = null;
    }
  }

  /** is something showing for this key? */
  has(key: string) {
    const a = this.map.get(key);
    return !!a && (!!a.say || !!a.emo);
  }

  /**
   * @param where  world position to hang a key's bubbles from (null: not on screen now)
   * @param show   false while the story owns the screen (bubbles fade but keep their timers)
   */
  update(camera: THREE.Camera, where: (key: string) => THREE.Vector3 | null, show: boolean) {
    const now = performance.now();
    const W = window.innerWidth,
      H = window.innerHeight;
    camera.getWorldPosition(this.camPos);
    for (const [key, a] of this.map) {
      if (a.emo && now > a.emoUntil) {
        fadeOut(a.emo);
        a.emo = null;
      }
      if (a.say && now > a.sayUntil) {
        fadeOut(a.say);
        a.say = null;
      }
      if (!a.emo && !a.say) {
        if (now > Math.max(a.emoUntil, a.sayUntil) + 600) {
          a.el.remove();
          this.map.delete(key);
        }
        continue;
      }
      const p = show ? where(key) : null;
      if (!p) {
        a.el.style.opacity = '0';
        continue;
      }
      this.v.copy(p);
      this.v.y += this.o.lift;
      const d = this.camPos.distanceTo(this.v);
      this.cv.copy(this.v).applyMatrix4(camera.matrixWorldInverse); // camera space: -z is ahead
      this.v.project(camera);
      const onScreen = this.cv.z < 0 && Math.abs(this.v.x) <= 1.08 && Math.abs(this.v.y) <= 1.1;
      if (!onScreen) {
        if (!this.o.edge || !a.emo || d > this.o.edge) {
          a.el.style.opacity = '0';
          continue;
        }
        this.toEdge(a, W, H);
        continue;
      }
      a.el.classList.remove('edge');
      const x = ((this.v.x + 1) / 2) * W;
      const lift = typeof this.o.liftPx === 'number' ? this.o.liftPx : this.o.liftPx(key);
      const y = ((1 - this.v.y) / 2) * H - lift;
      const s = Math.min(this.o.maxScale, Math.max(this.o.minScale, this.o.near / Math.max(0.1, d)));
      a.el.style.opacity = '1';
      a.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${s.toFixed(3)})`;
    }
  }

  /** pin an off-screen emote to the edge of the screen, its arrow pointing the way to turn */
  private toEdge(a: Anchor, W: number, H: number) {
    // direction across the screen: straight from camera space, so "behind you on the left" points left
    let dx = this.cv.x,
      dy = this.cv.y;
    if (this.cv.z > 0) dy = Math.min(dy, 0) * 0.3; // behind: favour the sides, never the sky
    if (Math.hypot(dx, dy) < 1e-3) dx = 1;
    const ex = W / 2 - Math.min(110, W * 0.12),
      ey = H / 2 - Math.min(150, H * 0.24); // clear of the HUD's corners
    const k = Math.max(Math.abs(dx) / ex, Math.abs(dy) / ey);
    const x = W / 2 + dx / k,
      y = H / 2 - dy / k;
    const ang = Math.atan2(-dy, dx);
    a.el.classList.add('edge');
    a.el.style.setProperty('--ang', `${ang.toFixed(3)}rad`);
    a.el.style.opacity = '1';
    a.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(0.86)`;
  }

  clear() {
    for (const a of this.map.values()) a.el.remove();
    this.map.clear();
  }

  dispose() {
    this.clear();
    this.root.remove();
  }
}

/** emotes that float up from the bottom of a screen, with the sender's name */
export class Stream {
  readonly root: HTMLElement;
  constructor(parent: HTMLElement, cls = '') {
    this.root = h(`div.ws-stream${cls}`);
    parent.appendChild(this.root);
  }

  emote(e: EmoteId, bloom: Bloom, name: string, mine = false) {
    const x = 8 + Math.random() * 84;
    const el = h(
      `div.ws-rise${mine ? '.mine' : ''}`,
      { style: `--bc:${BLOOM_INFO[bloom].css};left:${x.toFixed(1)}%;--sway:${(Math.random() * 2 - 1).toFixed(2)};--dur:${(4.6 + Math.random() * 1.2).toFixed(2)}s` },
      h('div.ws-rise-in', { html: `<i>${icon(e)}</i><b></b>` }),
    );
    el.querySelector('b')!.textContent = mine ? 'You' : name;
    this.root.appendChild(el);
    while (this.root.children.length > 18) this.root.firstElementChild?.remove();
    setTimeout(() => el.remove(), 6400);
  }

  dispose() {
    this.root.remove();
  }
}
