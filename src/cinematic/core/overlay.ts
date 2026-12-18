// DOM layer for cinematics: song-time-driven text cards, the title card and the hold-to-skip control.
// Everything is evaluated from song time every frame, so seeking / freezing shows the exact state.
import { input } from '../../core/input';
import { h } from '../../ui/dom';
import '../cinematic.css';

export type CardPos = 'center' | 'lower' | 'lowerLeft' | 'upper';

export interface CardLine {
  at: number;
  until: number;
  /** trusted, static markup authored in this module (never user input) */
  html: string;
  cls?: string;
  fadeIn?: number;
  fadeOut?: number;
  /** blur-in amount in px (default 10) */
  blur?: number;
  /** extra letter-spacing (em) that settles as the line appears (kickers) */
  track?: number;
}

export interface CardGroup {
  pos: CardPos;
  lines: CardLine[];
  cls?: string;
}

export interface TitleDef {
  at: number;
  until: number;
  text: string;
  byHtml: string;
  byAt: number;
}

const sm = (e0: number, e1: number, x: number) => {
  if (e1 <= e0) return x >= e1 ? 1 : 0;
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

interface LineEl {
  def: CardLine;
  el: HTMLElement;
  last: string;
}

export class CineOverlay {
  readonly root: HTMLElement;
  private lines: { group: HTMLElement; items: LineEl[]; lastVis: string }[] = [];
  private title: { def: TitleDef; el: HTMLElement; letters: HTMLElement[]; rule: HTMLElement; by: HTMLElement; tt: HTMLElement; glow: HTMLElement; last: string } | null = null;
  private veil: HTMLElement;
  private veilLast = '';

  constructor(groups: CardGroup[], title: TitleDef | null) {
    this.veil = h('div.cine-veil');
    this.root = h('div.cine-layer', this.veil);
    for (const g of groups) {
      const items: LineEl[] = g.lines.map((def) => {
        const el = h(`div.cine-line${def.cls ? '.' + def.cls.split(' ').join('.') : ''}`, { html: def.html });
        return { def, el, last: '' };
      });
      const group = h(`div.cine-group.${g.pos}${g.cls ? '.' + g.cls : ''}`, ...items.map((i) => i.el));
      this.root.appendChild(group);
      this.lines.push({ group, items, lastVis: '' });
    }
    if (title) {
      const letters = [...title.text].map((ch) => h('span', ch === ' ' ? ' ' : ch));
      const tt = h('div.tt', ...letters);
      const glow = h('div.glow');
      const rule = h('div.rule');
      const by = h('div.by', { html: title.byHtml });
      const el = h('div.cine-title', glow, tt, rule, by);
      this.root.appendChild(el);
      this.title = { def: title, el, letters, rule, by, tt, glow, last: '' };
    }
    document.body.appendChild(this.root);
  }

  /** Full-frame colour veil above the 3D (for DOM-level whites / blacks that also cover the letterbox). */
  setVeil(opacity: number, color = '#fff') {
    const s = `${opacity.toFixed(3)}|${color}`;
    if (s === this.veilLast) return;
    this.veilLast = s;
    this.veil.style.opacity = opacity.toFixed(3);
    this.veil.style.background = color;
  }

  render(t: number, reduceMotion: boolean) {
    for (const g of this.lines) {
      let vis = 0;
      for (const it of g.items) {
        const d = it.def;
        const fi = d.fadeIn ?? 0.9;
        const fo = d.fadeOut ?? 0.7;
        const a = sm(d.at, d.at + fi, t);
        const b = 1 - sm(d.until - fo, d.until, t);
        const o = Math.min(a, b);
        vis = Math.max(vis, o);
        let s: string;
        if (o <= 0.001) s = 'hidden';
        else {
          // opacity + transform only: these stay on the compositor. (Animated filter: blur() and letter-spacing
          // re-rasterised the text every frame and stalled the GPU process 60–240 ms on each card's first frame.)
          const ty = reduceMotion ? 0 : (1 - a) * 10 - (1 - b) * 4;
          // translate only: a changing scale re-rasterises text-shadow blur at a new sigma (a fresh GPU shader)
          s = `${o.toFixed(3)}|${ty.toFixed(1)}`;
        }
        if (s !== it.last) {
          it.last = s;
          const st = it.el.style;
          if (s === 'hidden') {
            st.opacity = '0';
          } else {
            const [o2, ty] = s.split('|');
            st.opacity = o2;
            st.transform = +ty !== 0 ? `translateY(${ty}px)` : '';
          }
        }
      }
      const vs = vis.toFixed(2);
      if (vs !== g.lastVis) {
        g.lastVis = vs;
        g.group.style.setProperty('--vis', vs);
        g.group.style.visibility = vis > 0 ? 'visible' : 'hidden';
      }
    }
    this.renderTitle(t, reduceMotion);
  }

  private renderTitle(t: number, reduceMotion: boolean) {
    const T = this.title;
    if (!T) return;
    const d = T.def;
    const on = t >= d.at && t < d.until;
    const key = on ? (t - d.at).toFixed(3) : 'off';
    if (key === T.last) return;
    T.last = key;
    if (!on) {
      T.el.style.opacity = '0';
      return;
    }
    const k = t - d.at; // seconds since the hit
    const out = 1 - sm(d.until - 1.1, d.until, t);
    T.el.style.opacity = out.toFixed(3);
    // letters land on the hit with a tiny centre-out stagger; tracking slowly tightens through the hold
    // (trailer style) and widens as it leaves — all as per-letter transforms, so nothing is re-rasterised
    const settle = reduceMotion ? 1 : 1 - Math.exp(-k / 2.6);
    const extra = 0.08 * (1 - settle) + (1 - out) * 0.06; // em, on top of the CSS letter-spacing
    const n = T.letters.length;
    const mid = (n - 1) / 2;
    for (let i = 0; i < n; i++) {
      const c = Math.abs(i - mid) / mid; // 0 centre → 1 edges
      const li = sm(c * 0.22, c * 0.22 + 0.35, k);
      const st = T.letters[i].style;
      st.opacity = (0.15 + 0.85 * li).toFixed(3);
      const rise = reduceMotion ? 0 : (1 - E3(li)) * 0.22;
      st.transform = `translate(${((i - mid) * extra).toFixed(4)}em, ${rise.toFixed(4)}em)`;
    }
    T.glow.style.opacity = (reduceMotion ? 0.25 : 0.2 + 0.8 * Math.exp(-k / 0.9)).toFixed(3);
    const r = sm(d.byAt - 0.4, d.byAt + 1.6, t);
    T.rule.style.transform = `scaleX(${r.toFixed(4)})`;
    const by = sm(d.byAt, d.byAt + 1.1, t);
    T.by.style.opacity = by.toFixed(3);
    T.by.style.transform = by < 0.999 && !reduceMotion ? `translateY(${((1 - by) * 6).toFixed(1)}px)` : '';
  }

  private cover: HTMLElement | null = null;

  /**
   * Rasterise every card once at full opacity under a 99 % black cover (before the film), so the first
   * appearance of a line / the title doesn't stall on text + shadow raster. A very low opacity on the root is
   * skipped by the compositor, and a fully opaque cover would cull the layers — 0.99 does neither.
   */
  warm(on: boolean) {
    if (on && !this.cover) {
      this.cover = h('div', { style: 'position:fixed;inset:0;background:#000;opacity:0.99;z-index:2147483000;pointer-events:none' });
      document.body.appendChild(this.cover);
    } else if (!on) {
      this.cover?.remove();
      this.cover = null;
    }
    for (const g of this.lines) {
      g.group.style.visibility = on ? 'visible' : 'hidden';
      g.group.style.setProperty('--vis', on ? '1' : '0'); // the scrim behind each card too
      g.lastVis = '';
      for (const it of g.items) {
        it.el.style.opacity = on ? '1' : '0';
        it.el.style.transform = '';
        it.last = '';
      }
    }
    const T = this.title;
    if (T) {
      T.el.style.opacity = on ? '1' : '0';
      for (const l of T.letters) l.style.opacity = '1';
      T.glow.style.opacity = '1';
      T.rule.style.transform = '';
      T.by.style.opacity = '1';
      T.last = '';
    }
  }

  dispose() {
    this.cover?.remove();
    this.root.remove();
  }
}

const E3 = (x: number) => 1 - (1 - x) ** 3;

/**
 * Hold-to-skip (Space / Enter / Esc / click-and-hold anywhere) with a filling ring, plus a subtle
 * "Skip ›" button that skips immediately.
 */
export class SkipControl {
  readonly el: HTMLElement;
  private fg: SVGCircleElement;
  private held = new Set<string>();
  private progress = 0;
  private activeT = 0;
  private done = false;
  private readonly C = 2 * Math.PI * 12;
  private onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape' || e.code === 'NumpadEnter') {
      e.preventDefault();
      this.held.add(e.code);
    }
    this.poke();
  };
  private onKeyUp = (e: KeyboardEvent) => this.held.delete(e.code);
  private onDown = (e: Event) => {
    if ((e.target as HTMLElement)?.closest?.('.cine-skip button, .cine-sandbox')) return;
    this.held.add('pointer');
    this.poke();
  };
  private onUp = () => this.held.delete('pointer');
  private onMove = () => this.poke();

  constructor(private holdSeconds: number, private onSkip: () => void) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 30 30');
    const bg = document.createElementNS(ns, 'circle');
    const fg = document.createElementNS(ns, 'circle');
    for (const c of [bg, fg]) {
      c.setAttribute('cx', '15');
      c.setAttribute('cy', '15');
      c.setAttribute('r', '12');
    }
    bg.setAttribute('class', 'bg');
    fg.setAttribute('class', 'fg');
    fg.style.strokeDasharray = `${this.C}`;
    fg.style.strokeDashoffset = `${this.C}`;
    svg.append(bg, fg);
    this.fg = fg;
    const hold = h('div.hold', svg, h('span', 'Hold'), input.isTouch ? null : h('span.k', 'Space'), h('span', 'to skip'));
    const btn = h('button', { type: 'button', 'aria-label': 'Skip the opening', onclick: () => this.fire() }, 'Skip', h('span', '›'));
    this.el = h('div.cine-skip', hold, btn);
    document.body.appendChild(this.el);
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    window.addEventListener('pointerdown', this.onDown, true);
    window.addEventListener('pointerup', this.onUp, true);
    window.addEventListener('pointercancel', this.onUp, true);
    window.addEventListener('pointermove', this.onMove, { passive: true });
    window.addEventListener('blur', this.onUp);
  }

  private poke() {
    this.activeT = 2.6;
  }

  private fire() {
    if (this.done) return;
    this.done = true;
    this.el.classList.add('gone');
    this.onSkip();
  }

  update(dt: number) {
    if (this.done) return;
    const holding = this.held.size > 0;
    if (holding) this.progress = Math.min(1, this.progress + dt / this.holdSeconds);
    else this.progress = Math.max(0, this.progress - dt * 2.5);
    if (holding) this.activeT = 2.6;
    else this.activeT -= dt;
    this.el.classList.toggle('active', this.activeT > 0 || this.progress > 0);
    this.fg.style.strokeDashoffset = `${(this.C * (1 - this.progress)).toFixed(2)}`;
    if (this.progress >= 1) this.fire();
  }

  hide() {
    this.done = true;
    this.el.classList.add('gone');
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    window.removeEventListener('pointerdown', this.onDown, true);
    window.removeEventListener('pointerup', this.onUp, true);
    window.removeEventListener('pointercancel', this.onUp, true);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('blur', this.onUp);
    this.el.remove();
  }
}
