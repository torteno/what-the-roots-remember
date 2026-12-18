// RINGS screen: a cross-section of a sequoia, drawn procedurally. Every ring is one achievement,
// from the heartwood (the story) out to the bark (what you did with the class). Earned rings are
// honey-coloured and glow; the rest are pale. If you saw the Mother Tree fall, the wood is cracked.
import { audio } from '../../audio';
import { h } from '../../ui/dom';
import { openLayer } from '../ui/layer';
import { isRealHover, markKeyNav } from '../ui/pointer';
import { RINGS, TONE_COLORS, type RingDef, type RingGroup } from './data';
import { rings } from './rings';
import { ringIcon } from './toast';

const GROUP_BLURB: Record<RingGroup, string> = {
  Story: 'The heartwood: the story itself',
  Choices: 'The choices you made',
  Discovery: 'What you noticed',
  Together: 'The bark: what you did with everyone else',
};

let open = false;
let revealHidden = false;

export async function openRings() {
  if (open) return;
  open = true;
  try {
    await run();
  } finally {
    open = false;
  }
}

async function run() {
  audio.sfx('page_turn', { volume: 0.55 });
  let art: TrunkArt | null = null;
  let listSel = -1;
  const layer = openLayer({
    className: 'wp-rings',
    z: 89, // above the pause menu's Settings overlay (85), which can open it
    onKey: (e) => {
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') return focusItem(listSel + 1), true;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') return focusItem(listSel - 1), true;
      return false;
    },
    onClose: () => art?.dispose(),
  });

  const canvas = h('canvas.wp-rings-canvas') as HTMLCanvasElement;
  const capT = h('div.wp-rc-t');
  const capD = h('div.wp-rc-d');
  const caption = h('div.wp-rings-caption', capT, capD);
  const list = h('div.wp-rings-list');
  const count = rings.count();
  const total = rings.total();
  const bar = h('div.wp-rings-bar', h('i', { style: `width:${(count / total) * 100}%` }));
  const revealBtn = h('button.btn.ghost.wp-mini', { type: 'button', onclick: () => {
    revealHidden = !revealHidden;
    revealBtn.textContent = revealHidden ? 'Hide secret rings' : 'Reveal secret rings';
    audio.sfx('page_turn', { volume: 0.4 });
    renderList();
    setCaption(listSel);
  } }, revealHidden ? 'Hide secret rings' : 'Reveal secret rings');

  const items: HTMLElement[] = [];
  function labelFor(r: RingDef) {
    const got = rings.has(r.id);
    const hidden = r.secret && !got && !revealHidden;
    return { got, title: hidden ? 'A hidden ring' : r.title, desc: hidden ? 'Keep playing to discover it.' : r.desc };
  }
  function renderList() {
    items.length = 0;
    const groups: RingGroup[] = ['Story', 'Choices', 'Discovery', 'Together'];
    const out: HTMLElement[] = [];
    for (const g of groups) {
      const defs = RINGS.filter((r) => r.group === g);
      const got = defs.filter((r) => rings.has(r.id)).length;
      out.push(h('div.wp-rings-group', h('span', g), h('small', `${GROUP_BLURB[g]} · ${got}/${defs.length}`)));
      for (const r of defs) {
        const idx = RINGS.indexOf(r);
        const L = labelFor(r);
        const when = rings.when(r.id);
        const el = h(`div.wp-rings-item${L.got ? '.got' : ''}${r.secret && !L.got && !revealHidden ? '.secret' : ''}`, { 'data-i': idx },
          ringIcon(L.got ? TONE_COLORS[r.tone] : '#5b544b', L.got, 30),
          h('div.wp-ri-txt', h('b', L.title), h('span', L.desc)),
          h('div.wp-ri-when', L.got && when ? new Date(when).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''),
        );
        el.addEventListener('mouseenter', (e) => {
          if (!isRealHover(e)) return;
          listSel = items.indexOf(el);
          highlight(idx, false);
        });
        el.addEventListener('mouseleave', (e) => isRealHover(e) && highlight(-1, false));
        items.push(el);
        out.push(el);
      }
    }
    list.replaceChildren(...out);
  }
  function setCaption(i: number) {
    if (i < 0) {
      capT.textContent = `${count} of ${total} rings`;
      capD.textContent = 'Hover over a ring to see what it remembers.';
      return;
    }
    const L = labelFor(RINGS[i]);
    capT.textContent = L.title;
    capD.textContent = L.got ? L.desc : `Not yet: ${L.desc.charAt(0).toLowerCase()}${L.desc.slice(1)}`;
  }
  function highlight(ringIdx: number, fromArt: boolean) {
    if (art) art.hover = ringIdx;
    items.forEach((el) => el.classList.toggle('hl', Number(el.dataset.i) === ringIdx));
    if (fromArt && ringIdx >= 0) items.find((el) => Number(el.dataset.i) === ringIdx)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    setCaption(ringIdx);
  }
  function focusItem(i: number) {
    if (!items.length) return;
    markKeyNav();
    listSel = Math.max(0, Math.min(items.length - 1, i));
    const idx = Number(items[listSel].dataset.i);
    highlight(idx, true);
    audio.sfx('ui_hover', { volume: 0.3 });
  }

  layer.el.append(
    h('div.wp-rings-wrap',
      h('div.wp-rings-art', canvas, caption),
      h('div.wp-rings-side.panel',
        h('div.wp-rings-head',
          h('div', h('div.wp-kicker', 'Rings'), h('div.wp-title', 'What the Roots Remember')),
          h('button.btn.ghost', { type: 'button', onclick: () => layer.close() }, '← Back'),
        ),
        h('p.wp-rings-blurb', 'A tree keeps a ring for every year it lives. These keep what you did, from the heartwood of the story out to the bark.'),
        h('div.wp-rings-prog', h('span', `${count} / ${total}`), bar),
        list,
        h('div.wp-rings-foot', revealBtn, h('span.wp-k-txt', h('span.key', '↑'), h('span.key', '↓'), ' browse  ·  ', h('span.key', 'Esc'), ' back')),
      ),
    ),
  );
  renderList();
  setCaption(-1);
  requestAnimationFrame(() => {
    art = new TrunkArt(canvas, (i) => highlight(i, true));
  });
  await layer.closed;
}

// ===================================================================================== the art

function rand(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

class TrunkArt {
  hover = -1;
  private ctx: CanvasRenderingContext2D;
  private dpr = Math.min(2, window.devicePixelRatio || 1);
  private size = 0;
  private cx = 0;
  private cy = 0;
  private R = 0;
  private Rw = 0;
  private radii: number[] = [];
  private paths: Path2D[] = [];
  private wood: HTMLCanvasElement | null = null;
  private raf = 0;
  private t0 = performance.now();
  private harm: { k: number; a: number; p: number }[] = [];
  private jitter: { a: number; p: number }[] = [];
  private ecc = { x: 0, y: 0 };
  private lastHover = -2;

  constructor(
    private canvas: HTMLCanvasElement,
    private onHover: (i: number) => void,
  ) {
    this.ctx = canvas.getContext('2d')!;
    const rnd = rand(1857);
    this.harm = [2, 3, 5, 7].map((k, i) => ({ k, a: [0.024, 0.014, 0.008, 0.004][i], p: rnd() * Math.PI * 2 }));
    this.jitter = RINGS.map(() => ({ a: 0.002 + rnd() * 0.004, p: rnd() * Math.PI * 2 }));
    this.ecc = { x: (rnd() - 0.5) * 0.08, y: (rnd() - 0.5) * 0.06 };
    this.layout();
    window.addEventListener('resize', this.onResize);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerleave', this.onLeave);
    this.raf = requestAnimationFrame(this.frame);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
  }

  private onResize = () => this.layout();

  private layout() {
    const host = this.canvas.parentElement!;
    const avail = Math.min(host.clientWidth, window.innerHeight * 0.74, 760);
    this.size = Math.max(260, Math.floor(avail));
    this.canvas.style.width = `${this.size}px`;
    this.canvas.style.height = `${this.size}px`;
    this.canvas.width = Math.round(this.size * this.dpr);
    this.canvas.height = Math.round(this.size * this.dpr);
    const S = this.size * this.dpr;
    this.cx = S / 2;
    this.cy = S / 2;
    this.R = S * 0.45;
    this.Rw = this.R * 0.915;
    const pith = this.Rw * 0.075;
    const N = RINGS.length;
    this.radii = RINGS.map((_, i) => pith + (this.Rw - pith) * Math.pow((i + 1) / N, 0.9));
    this.paths = this.radii.map((r, i) => this.ringPath(r, i));
    this.wood = this.renderWood();
  }

  /** radius of ring i at angle a (shared wobble so the rings nest like real growth) */
  private rAt(r: number, i: number, a: number) {
    let m = 1;
    const grow = r / this.Rw;
    for (const hm of this.harm) m += hm.a * grow * Math.sin(hm.k * a + hm.p);
    const j = this.jitter[Math.max(0, i)] ?? { a: 0, p: 0 };
    m += j.a * Math.sin(9 * a + j.p);
    return r * m;
  }

  private center(r: number) {
    const g = 1 - r / this.Rw;
    return { x: this.cx + this.ecc.x * this.R * g, y: this.cy + this.ecc.y * this.R * g };
  }

  private ringPath(r: number, i: number) {
    const p = new Path2D();
    const c = this.center(r);
    const steps = 180;
    for (let s = 0; s <= steps; s++) {
      const a = (s / steps) * Math.PI * 2;
      const rr = this.rAt(r, i, a);
      const x = c.x + Math.cos(a) * rr;
      const y = c.y + Math.sin(a) * rr;
      if (s === 0) p.moveTo(x, y);
      else p.lineTo(x, y);
    }
    p.closePath();
    return p;
  }

  private renderWood() {
    const S = this.canvas.width;
    const cv = document.createElement('canvas');
    cv.width = S;
    cv.height = S;
    const g = cv.getContext('2d')!;
    const rnd = rand(77);
    const { cx, cy, R } = this;

    // ground shadow
    g.save();
    g.translate(cx, cy + R * 0.06);
    g.scale(1, 0.98);
    const sh = g.createRadialGradient(0, 0, R * 0.8, 0, 0, R * 1.12);
    sh.addColorStop(0, 'rgba(0,0,0,0.55)');
    sh.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sh;
    g.beginPath();
    g.arc(0, 0, R * 1.12, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // bark: fibrous cinnamon-red sequoia bark
    const bark = new Path2D();
    for (let s = 0; s <= 360; s++) {
      const a = (s / 360) * Math.PI * 2;
      const n = 1 + 0.018 * Math.sin(13 * a + 1.3) + 0.012 * Math.sin(29 * a) + 0.008 * Math.sin(47 * a + 2.1) + 0.02 * Math.sin(3 * a + 0.4);
      const x = cx + Math.cos(a) * R * n;
      const y = cy + Math.sin(a) * R * n;
      if (s === 0) bark.moveTo(x, y);
      else bark.lineTo(x, y);
    }
    bark.closePath();
    const bg = g.createRadialGradient(cx, cy, this.Rw * 0.95, cx, cy, R * 1.03);
    bg.addColorStop(0, '#3a1d12');
    bg.addColorStop(0.45, '#6b3a26');
    bg.addColorStop(1, '#2a1610');
    g.fillStyle = bg;
    g.fill(bark);
    g.save();
    g.clip(bark);
    for (let i = 0; i < 900; i++) {
      const a = rnd() * Math.PI * 2;
      const r0 = this.Rw * (0.97 + rnd() * 0.05);
      const len = R * (0.03 + rnd() * 0.07);
      g.strokeStyle = rnd() < 0.5 ? `rgba(140,70,40,${0.25 + rnd() * 0.3})` : `rgba(20,8,4,${0.25 + rnd() * 0.35})`;
      g.lineWidth = (0.6 + rnd() * 1.6) * this.dpr;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      const a2 = a + (rnd() - 0.5) * 0.02;
      g.lineTo(cx + Math.cos(a2) * (r0 + len), cy + Math.sin(a2) * (r0 + len));
      g.stroke();
    }
    g.restore();

    // wood bands, outer to inner (painter's order)
    const N = RINGS.length;
    for (let i = N - 1; i >= 0; i--) {
      const r = this.radii[i];
      const rIn = i > 0 ? this.radii[i - 1] : 0;
      const got = rings.has(RINGS[i].id);
      const c = this.center(r);
      const grad = g.createRadialGradient(c.x, c.y, Math.max(0, rIn), c.x, c.y, r);
      if (got) {
        grad.addColorStop(0, '#e2bd86');
        grad.addColorStop(0.62, '#cf9e64');
        grad.addColorStop(0.9, '#9a643a');
        grad.addColorStop(1, '#6e3f22');
      } else {
        grad.addColorStop(0, '#857a6c');
        grad.addColorStop(0.62, '#756a5d');
        grad.addColorStop(0.9, '#5a5046');
        grad.addColorStop(1, '#463d35');
      }
      g.fillStyle = grad;
      g.fill(this.paths[i]);
    }
    // cambium edge between the outermost ring and the bark
    g.strokeStyle = 'rgba(30,14,8,0.85)';
    g.lineWidth = 2.2 * this.dpr;
    g.stroke(this.ringPath(this.Rw * 1.004, N - 1));

    // pith
    const pc = this.center(0);
    const pg = g.createRadialGradient(pc.x, pc.y, 0, pc.x, pc.y, this.radii[0] * 0.55);
    pg.addColorStop(0, '#3b2214');
    pg.addColorStop(1, 'rgba(59,34,20,0)');
    g.fillStyle = pg;
    g.beginPath();
    g.arc(pc.x, pc.y, this.radii[0] * 0.55, 0, Math.PI * 2);
    g.fill();

    // latewood lines
    for (let i = 0; i < N; i++) {
      g.strokeStyle = rings.has(RINGS[i].id) ? 'rgba(70,34,14,0.75)' : 'rgba(40,34,30,0.6)';
      g.lineWidth = 1.1 * this.dpr;
      g.stroke(this.paths[i]);
    }

    g.save();
    g.clip(this.ringPath(this.Rw, N - 1));
    // medullary rays
    for (let i = 0; i < 140; i++) {
      const a = rnd() * Math.PI * 2;
      const r0 = this.Rw * rnd() * 0.6;
      const r1 = r0 + this.Rw * (0.1 + rnd() * 0.5);
      g.strokeStyle = `rgba(255,236,200,${0.03 + rnd() * 0.05})`;
      g.lineWidth = (0.5 + rnd()) * this.dpr;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      g.stroke();
    }
    // fine grain speckle
    for (let i = 0; i < 2600; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * this.Rw;
      g.fillStyle = rnd() < 0.5 ? `rgba(60,30,12,${0.05 + rnd() * 0.08})` : `rgba(255,240,210,${0.03 + rnd() * 0.05})`;
      g.fillRect(cx + Math.cos(a) * r, cy + Math.sin(a) * r, this.dpr * (0.6 + rnd()), this.dpr * (0.6 + rnd()));
    }
    // drying checks from the bark inward; the deepest one only after the Mother Tree has fallen
    const cracks: [number, number][] = [[0.5, 0.22], [2.4, 0.16], [4.3, 0.12]];
    if (rings.has('remember')) cracks.push([5.55, 0.86]);
    for (const [a, depth] of cracks) {
      const r1 = this.Rw * 1.01;
      const r0 = this.Rw * (1 - depth);
      const w = (depth > 0.5 ? 0.026 : 0.014);
      g.fillStyle = 'rgba(16,8,4,0.9)';
      g.beginPath();
      g.moveTo(cx + Math.cos(a - w) * r1, cy + Math.sin(a - w) * r1);
      const segs = 14;
      for (let s = 1; s <= segs; s++) {
        const k = s / segs;
        const rr = r1 + (r0 - r1) * k;
        const wob = Math.sin(k * 9 + a * 3) * 0.012 * (1 - k);
        g.lineTo(cx + Math.cos(a + wob - w * (1 - k)) * rr, cy + Math.sin(a + wob - w * (1 - k)) * rr);
      }
      for (let s = segs; s >= 0; s--) {
        const k = s / segs;
        const rr = r1 + (r0 - r1) * k;
        const wob = Math.sin(k * 9 + a * 3) * 0.012 * (1 - k);
        g.lineTo(cx + Math.cos(a + wob + w * (1 - k)) * rr, cy + Math.sin(a + wob + w * (1 - k)) * rr);
      }
      g.closePath();
      g.fill();
    }
    g.restore();

    // light from the upper left, shade to the lower right
    const lg = g.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    lg.addColorStop(0, 'rgba(255,240,210,0.14)');
    lg.addColorStop(0.5, 'rgba(255,240,210,0)');
    lg.addColorStop(1, 'rgba(0,0,0,0.28)');
    g.fillStyle = lg;
    g.fill(bark);
    return cv;
  }

  private ringAt(mx: number, my: number): number {
    const dx = mx - this.cx;
    const dy = my - this.cy;
    const d = Math.hypot(dx, dy);
    if (d > this.Rw * 1.02) return -1;
    const a = Math.atan2(dy, dx);
    const ang = a < 0 ? a + Math.PI * 2 : a;
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < this.radii.length; i++) {
      const c = this.center(this.radii[i]);
      const rr = this.rAt(this.radii[i], i, ang);
      const dd = Math.abs(Math.hypot(mx - c.x, my - c.y) - rr);
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    }
    const spacing = (this.Rw / this.radii.length) * 0.7;
    return bd < spacing ? best : -1;
  }

  private onMove = (e: PointerEvent) => {
    const rect = this.canvas.getBoundingClientRect();
    const i = this.ringAt((e.clientX - rect.left) * this.dpr, (e.clientY - rect.top) * this.dpr);
    if (i !== this.lastHover) {
      this.lastHover = i;
      this.onHover(i);
      if (i >= 0) audio.sfx('ui_hover', { volume: 0.15, pitch: 0.8 + (i / RINGS.length) * 0.8 });
    }
  };
  private onLeave = () => {
    this.lastHover = -2;
    this.onHover(-1);
  };

  private frame = () => {
    this.raf = requestAnimationFrame(this.frame);
    const g = this.ctx;
    const S = this.canvas.width;
    const t = (performance.now() - this.t0) / 1000;
    const reveal = 1 - Math.pow(1 - Math.min(1, t / 1.6), 3);
    g.clearRect(0, 0, S, S);
    if (!this.wood) return;
    g.save();
    g.beginPath();
    g.arc(this.cx, this.cy, this.R * 1.2 * reveal + 1, 0, Math.PI * 2);
    g.clip();
    g.drawImage(this.wood, 0, 0);
    g.restore();

    // glowing earned rings (appear as the reveal passes them)
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < RINGS.length; i++) {
      const def = RINGS[i];
      const got = rings.has(def.id);
      const isHover = i === this.hover;
      if (!got && !isHover) continue;
      const appear = Math.min(1, Math.max(0, (reveal * this.R * 1.2 - this.radii[i]) / (this.R * 0.15)));
      if (appear <= 0) continue;
      const col = TONE_COLORS[def.tone];
      const breathe = 0.55 + 0.25 * Math.sin(t * 1.3 + i * 0.7);
      g.strokeStyle = got ? col : 'rgba(239,232,219,0.9)';
      g.shadowColor = got ? col : 'rgba(255,255,255,0.6)';
      g.shadowBlur = (isHover ? 18 : 9) * this.dpr;
      g.lineWidth = (isHover ? 3.2 : 1.5) * this.dpr;
      g.globalAlpha = appear * (isHover ? 1 : breathe);
      g.stroke(this.paths[i]);
    }
    g.restore();
  };
}
