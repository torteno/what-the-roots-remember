// The emote wheel: eight petals around a flower heart, in the player's lantern colour. Hold B (or D-pad up), point
// with the mouse or right stick and let go; or tap B to keep it open and click, press 1–8, or tap a petal.
// The wheel only draws and picks: StoryView decides when it opens and what a pick sends.
import { audio } from '../../../audio';
import { h } from '../../../ui/dom';
import { BLOOM_INFO, type Bloom } from '../../../together/blooms';
import { iconPaths } from '../icons';
import { EMOTES, type EmoteId } from '../protocol';

const N = EMOTES.length;
const STEP = (Math.PI * 2) / N;
/** a petal pointing straight up, in wheel units (the wheel is 360 across) */
const PETAL = 'M0,-50 C 36,-62 44,-118 0,-152 C -44,-118 -36,-62 0,-50 Z';
const ICON_R = 104;
const DEAD = 26;
const REACH = 132;

export type WheelSource = 'key' | 'pad' | 'touch' | 'mouse';

export class EmoteWheel {
  readonly el: HTMLElement;
  isOpen = false;
  /** 'hold': let go to send · 'sticky': stays open until a pick or a close */
  mode: 'hold' | 'sticky' = 'hold';
  source: WheelSource = 'key';
  sel = -1;
  private petals: SVGGElement[] = [];
  private label: HTMLElement;
  private sub: HTMLElement;
  private needle: SVGCircleElement;
  private vx = 0;
  private vy = 0;
  onPick: ((e: EmoteId) => void) | null = null;
  onClose: (() => void) | null = null;

  constructor(parent: HTMLElement, bloom: Bloom) {
    const col = BLOOM_INFO[bloom].css;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '-180 -180 360 360');
    svg.setAttribute('class', 'ws-wheel-svg');
    svg.innerHTML =
      `<defs><radialGradient id="wsPetalHot" cx="0" cy="-100" r="80" gradientUnits="userSpaceOnUse">` +
      `<stop offset="0" stop-color="${col}" stop-opacity=".55"/><stop offset="1" stop-color="${col}" stop-opacity=".12"/></radialGradient>` +
      `<radialGradient id="wsHeart" cx="0" cy="0" r="48" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${col}" stop-opacity=".28"/>` +
      `<stop offset=".7" stop-color="#0c110f" stop-opacity=".9"/><stop offset="1" stop-color="#0c110f" stop-opacity=".94"/></radialGradient></defs>` +
      `<circle class="ws-wheel-ring" r="166"/>`;
    EMOTES.forEach((em, i) => {
      const a = i * STEP;
      const deg = (a * 180) / Math.PI;
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', 'ws-petal');
      g.dataset.i = String(i);
      const ix = Math.sin(a) * ICON_R,
        iy = -Math.cos(a) * ICON_R;
      const nx = Math.sin(a) * 166,
        ny = -Math.cos(a) * 166;
      g.innerHTML =
        `<path class="ws-petal-shape" d="${PETAL}" transform="rotate(${deg.toFixed(2)})"/>` +
        `<g class="ws-petal-ico" transform="translate(${(ix - 15).toFixed(1)} ${(iy - 15).toFixed(1)}) scale(1.25)" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${iconPaths(em.id)}</g>` +
        `<text class="ws-petal-num" x="${nx.toFixed(1)}" y="${(ny + 4).toFixed(1)}">${i + 1}</text>` +
        // touch and controller have no number keys: each petal is named instead
        `<text class="ws-petal-name" x="${(Math.sin(a) * 158).toFixed(1)}" y="${(-Math.cos(a) * 164 + 4).toFixed(1)}" ` +
        `text-anchor="${Math.sin(a) > 0.1 ? 'start' : Math.sin(a) < -0.1 ? 'end' : 'middle'}">${em.label}</text>`;
      g.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.select(i);
        this.commit();
      });
      g.addEventListener('pointerenter', (e) => {
        if ((e as PointerEvent).pointerType === 'mouse' && this.source !== 'pad') this.select(i);
      });
      this.petals.push(g);
      svg.appendChild(g);
    });
    const heart = document.createElementNS(NS, 'circle');
    heart.setAttribute('class', 'ws-heart');
    heart.setAttribute('r', '44');
    svg.appendChild(heart);
    this.needle = document.createElementNS(NS, 'circle');
    this.needle.setAttribute('class', 'ws-needle');
    this.needle.setAttribute('r', '4');
    svg.appendChild(this.needle);

    this.label = h('b');
    this.sub = h('span');
    this.el = h(
      'div.ws-wheel.ui-interactive',
      { style: `--bc:${col}`, role: 'dialog', 'aria-label': 'Emotes' },
      h('div.ws-wheel-disc', svg, h('div.ws-wheel-label', this.label, this.sub)),
    );
    // a click or tap outside the petals closes a wheel that stays open
    this.el.addEventListener('pointerdown', (e) => {
      if (e.target === this.el) this.close();
    });
    parent.appendChild(this.el);
  }

  show(mode: 'hold' | 'sticky', source: WheelSource) {
    this.mode = mode;
    this.source = source;
    this.isOpen = true;
    this.vx = this.vy = 0;
    this.select(-1, true);
    this.el.dataset.src = source;
    this.el.classList.add('open');
    audio.sfx('ui_hover', { volume: 0.35 });
  }

  /** close without sending */
  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.remove('open');
    this.onClose?.();
  }

  /** send the selected petal (if any) and close */
  commit() {
    const i = this.sel;
    this.close();
    if (i >= 0) this.onPick?.(EMOTES[i].id);
  }

  /** relative pointer movement (mouse in pointer lock) */
  feed(dx: number, dy: number) {
    this.vx += dx;
    this.vy += dy;
    const l = Math.hypot(this.vx, this.vy);
    if (l > REACH) {
      this.vx *= REACH / l;
      this.vy *= REACH / l;
    }
    this.aim(this.vx, this.vy);
  }

  /** a direction from the centre in screen pixels (y down); short = no pick */
  aim(x: number, y: number) {
    const l = Math.hypot(x, y);
    const k = Math.min(1, 40 / Math.max(l, 1));
    this.needle.setAttribute('cx', (x * k).toFixed(1));
    this.needle.setAttribute('cy', (y * k).toFixed(1));
    this.needle.classList.toggle('on', l > DEAD);
    if (l < DEAD) return this.select(-1);
    let a = Math.atan2(x, -y);
    if (a < 0) a += Math.PI * 2;
    this.select(Math.round(a / STEP) % N);
  }

  /** an absolute pointer position (touch, or a mouse that isn't captured) */
  aimAt(clientX: number, clientY: number) {
    const r = this.el.querySelector('.ws-wheel-disc')!.getBoundingClientRect();
    const scale = 360 / r.width;
    this.aim((clientX - (r.left + r.width / 2)) * scale, (clientY - (r.top + r.height / 2)) * scale);
  }

  select(i: number, quiet = false) {
    if (i === this.sel && !quiet) return;
    this.sel = i;
    this.petals.forEach((p, k) => p.classList.toggle('sel', k === i));
    if (i < 0) {
      this.label.textContent = 'Emotes';
      this.sub.textContent =
        this.source === 'touch' ? 'Tap one to send' : this.source === 'pad' ? 'Point with the right stick' : this.mode === 'sticky' ? 'Click one, or press 1–8' : 'Point, then let go';
    } else {
      this.label.textContent = EMOTES[i].label;
      this.sub.textContent = this.mode === 'hold' ? 'Let go to send' : this.source === 'touch' ? 'Tap to send' : 'Click to send';
      if (!quiet) audio.sfx('ui_hover', { volume: 0.14 });
    }
  }

  dispose() {
    this.isOpen = false;
    this.el.remove();
  }
}
