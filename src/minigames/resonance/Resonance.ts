// CHAPTER II — RESONANCE. A glowing tungsten vein in the sealed caves. The vein hums; a ring swells and
// shrinks with the hum. Strike while the ring fills the halo to chip; mistimed strikes crack the seam;
// three cracks shatter it and you must move to another seam. Two resonant strikes free one fragment.
import type { ResonanceResult } from '../types';
import { fbm2 } from '../../core/math';
import { glow, Particles, Shake } from '../shared/fx';
import { Shell } from '../shared/Shell';
import { clamp, isCoarse, lerp, makeCanvas, noise1, seeded, sfx, TAU, vibrate, Hum, damp, debugHook } from '../shared/util';

interface Pt { x: number; y: number }
interface Seam {
  t: number; // param along vein
  x: number; y: number; ang: number;
  progress: number; // resonant strikes so far (0..2)
  cracks: number;
  crackLines: Pt[][]; // seam-local, unit = R0
  state: 'live' | 'done' | 'shattered';
  flash: number;
  hurt: number;
  shards: { a: number; len: number; w: number; off: number; side: number }[];
  sprite?: HTMLCanvasElement;
  spriteDone?: HTMLCanvasElement;
}
interface Flyer { x0: number; y0: number; x1: number; y1: number; t: number; idx: number }
interface Drip { x: number; y: number; vy: number; ty: number }

const STRIKES_PER_FRAGMENT = 2;
const MAX_CRACKS = 3;
const FREQ = [0.5, 0.62, 0.74];
const TOL = [0.075, 0.06, 0.05];

export function runResonance(opts: { fragmentsNeeded?: number } = {}): Promise<ResonanceResult> {
  const needed = Math.max(1, Math.min(6, opts.fragmentsNeeded ?? 3));
  const touch = isCoarse();
  const shell = new Shell({
    chapter: 'Chapter II · The Sealed Caves',
    title: 'The Singing Vein',
    instruction: touch
      ? 'The vein hums. <b>Tap</b> when the ring swells into the halo to chip it free.'
      : 'The vein hums. Strike with <span class="key">Space</span> or click when the ring swells into the halo.',
    tone: 'silver',
  });
  const { ctx } = shell;
  const parts = new Particles();
  const shake = new Shake();
  shake.enabled = !shell.reduced;
  const hum = new Hum();
  const rng = seeded(7);

  // ---------------- state ----------------
  const seamTs = [0.13, 0.28, 0.43, 0.58, 0.73, 0.87];
  const seams: Seam[] = seamTs.map((t, i) => {
    const r = seeded(100 + i);
    const shards: Seam['shards'] = [];
    const n = 5 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) {
      const side = k % 2 ? 1 : -1;
      shards.push({ a: side * (0.55 + r() * 1.3) + (r() - 0.5) * 0.4, len: 0.42 + r() * 0.5, w: 0.1 + r() * 0.09, off: (r() - 0.5) * 0.5, side });
    }
    shards.push({ a: -0.05, len: 0.75, w: 0.2, off: 0, side: 0 }); // the main crystal (the fragment)
    return { t, x: 0, y: 0, ang: 0, progress: 0, cracks: 0, crackLines: [], state: 'live', flash: 0, hurt: 0, shards };
  });
  let active = 1;
  let fragments = 0, shattered = 0, resonant = 0, totalCracks = 0;
  let phi = -Math.PI / 2;
  let cooldown = 1.0; // intro grace
  let finished = false;
  let surge = 0;
  let ringSlide = 1; // 0..1 when ring moves between seams
  let ringFrom: Pt = { x: 0, y: 0 };
  let firstHint = true;
  let darkness = 0; // the cave grows darker with each fragment
  const flyers: Flyer[] = [];
  const drips: Drip[] = [];
  let dripTimer = 1.5;
  const lantern = { x: 0, y: 0, tx: 0, ty: 0, init: false };
  const motes = Array.from({ length: 34 }, () => ({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random() * 1.6, p: Math.random() * TAU }));

  // goal pill
  shell.goal.innerHTML = `<span class="lbl">Fragments</span> ${Array.from({ length: needed }, () => '<i class="mg-shard"></i>').join('')} <b class="cnt">0 / ${needed}</b>`;
  const shardIcons = Array.from(shell.goal.querySelectorAll('.mg-shard'));
  const cntEl = shell.goal.querySelector('.cnt') as HTMLElement;

  // ---------------- layout + bake ----------------
  let W = 0, H = 0, R0 = 50;
  let vein: Pt[] = [];
  let branches: Pt[][] = [];
  let bg: HTMLCanvasElement | null = null;
  let veinLayer: HTMLCanvasElement | null = null;

  function layout() {
    W = shell.w;
    H = shell.h;
    const portrait = H > W * 1.1;
    const m = Math.min(W, H);
    R0 = clamp(m * 0.072, 34, 66);
    const A = portrait ? { x: 0.36 * W, y: 0.99 * H } : { x: 0.0 * W, y: 0.8 * H };
    const B = portrait ? { x: 0.64 * W, y: 0.26 * H } : { x: 1.0 * W, y: 0.36 * H };
    const dx = B.x - A.x, dy = B.y - A.y;
    const len = Math.hypot(dx, dy);
    const nx = -dy / len, ny = dx / len;
    const r = seeded(42);
    vein = [];
    const N = 90;
    for (let i = 0; i <= N; i++) {
      const s = i / N;
      const wob = Math.sin(s * 6.1 + 0.7) * 0.06 + Math.sin(s * 15.3 + 2) * 0.018 + (r() - 0.5) * 0.008;
      vein.push({ x: A.x + dx * s + nx * wob * m, y: A.y + dy * s + ny * wob * m });
    }
    branches = [];
    for (let b = 0; b < 9; b++) {
      const s0 = 0.06 + r() * 0.9;
      const p0 = veinAt(s0);
      const side = r() < 0.5 ? -1 : 1;
      let a = Math.atan2(dy, dx) + side * (0.6 + r() * 0.9);
      const pts: Pt[] = [{ ...p0 }];
      const L = m * (0.05 + r() * 0.13);
      const segs = 7;
      let x = p0.x, y = p0.y;
      for (let k = 0; k < segs; k++) {
        a += (r() - 0.5) * 0.9;
        x += Math.cos(a) * (L / segs);
        y += Math.sin(a) * (L / segs);
        pts.push({ x, y });
      }
      branches.push(pts);
    }
    for (const s of seams) {
      const p = veinAt(s.t);
      const p2 = veinAt(s.t + 0.01);
      s.x = p.x;
      s.y = p.y;
      s.ang = Math.atan2(p2.y - p.y, p2.x - p.x);
      s.sprite = bakeSeam(s, false);
      s.spriteDone = bakeSeam(s, true);
    }
    bakeBg(portrait);
    bakeVein();
    if (!lantern.init) {
      lantern.x = lantern.tx = seams[active].x;
      lantern.y = lantern.ty = seams[active].y;
      lantern.init = true;
    }
    ringFrom = { x: seams[active].x, y: seams[active].y };
  }

  function veinAt(s: number): Pt {
    s = clamp(s);
    const f = s * (vein.length - 1);
    const i = Math.min(vein.length - 2, Math.floor(f));
    const k = f - i;
    return { x: lerp(vein[i].x, vein[i + 1].x, k), y: lerp(vein[i].y, vein[i + 1].y, k) };
  }

  function bakeBg(portrait: boolean) {
    const dpr = shell.dpr;
    const c = bg && bg.width === Math.round(W * dpr) && bg.height === Math.round(H * dpr) ? bg : makeCanvas(W * dpr, H * dpr);
    const g = c.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    // low-res lit rock
    const s = 0.3;
    const bw = Math.ceil(W * s), bh = Math.ceil(H * s);
    const lo = makeCanvas(bw, bh);
    const lg = lo.getContext('2d')!;
    const img = lg.createImageData(bw, bh);
    const hgt = new Float32Array((bw + 2) * (bh + 2));
    const sc = 1 / (s * 210);
    for (let y = 0; y < bh + 2; y++)
      for (let x = 0; x < bw + 2; x++) {
        const u = x * sc, v = y * sc;
        const n = fbm2(u, v, 5);
        const rid = 1 - Math.abs(fbm2(u * 2.3 + 11, v * 2.3 - 4, 3));
        hgt[y * (bw + 2) + x] = n * 0.65 + rid * rid * 0.5;
      }
    const L = [-0.45, -0.62, 0.64];
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++) {
        const i = (y + 1) * (bw + 2) + (x + 1);
        const hx = hgt[i + 1] - hgt[i - 1];
        const hy = hgt[i + bw + 2] - hgt[i - bw - 2];
        let nx = -hx * 3.2, ny = -hy * 3.2, nz = 1;
        const nl = Math.hypot(nx, ny, nz);
        nx /= nl; ny /= nl; nz /= nl;
        const lam = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
        const wy = y / s;
        const strata = Math.sin((wy + hgt[i] * 90) / 17) * 0.5 + 0.5;
        const hv = hgt[i];
        const shade = 0.32 + lam * 0.85 + hv * 0.25;
        let r = 30 + strata * 14, gg = 30 + strata * 9, b = 36 + strata * 4;
        r *= shade; gg *= shade; b *= shade;
        // cold mineral sheen
        const sheen = Math.pow(Math.max(0, lam - 0.7), 3) * 140;
        r += sheen * 0.6; gg += sheen * 0.8; b += sheen;
        const o = (y * bw + x) * 4;
        img.data[o] = r;
        img.data[o + 1] = gg;
        img.data[o + 2] = b;
        img.data[o + 3] = 255;
      }
    lg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(lo, 0, 0, c.width, c.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // fine grain + mineral specks
    const r = seeded(9);
    for (let i = 0; i < (W * H) / 900; i++) {
      const x = r() * W, y = r() * H;
      const v = r();
      g.fillStyle = v > 0.985 ? 'rgba(200,235,255,0.55)' : v > 0.6 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.18)';
      g.fillRect(x, y, v > 0.985 ? 1.4 : 1, v > 0.985 ? 1.4 : 1);
    }
    // vein groove (the rock is split where the metal runs)
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const [wd, a] of [[22, 0.25], [12, 0.4], [6, 0.55]] as const) {
      g.strokeStyle = `rgba(0,0,0,${a})`;
      g.lineWidth = wd;
      strokePath(g, vein);
    }
    // sulphur pool glow
    const sx = portrait ? W * 0.1 : W * 0.12, sy = H * 0.98;
    const sg = g.createRadialGradient(sx, sy, 0, sx, sy, Math.min(W, H) * 0.45);
    sg.addColorStop(0, 'rgba(214,190,60,0.32)');
    sg.addColorStop(0.4, 'rgba(160,140,30,0.12)');
    sg.addColorStop(1, 'rgba(120,100,20,0)');
    g.fillStyle = sg;
    g.fillRect(0, 0, W, H);
    // warning carvings (ancestors): a falling tree with silver veins + three lines
    const cx = portrait ? W * 0.24 : W * 0.8, cy = portrait ? H * 0.52 : H * 0.7;
    const cs = Math.min(W, H) * 0.075;
    carve(g, cx, cy, cs);
    bg = c;
  }

  function carve(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
    const draw = (ox: number, oy: number, col: string) => {
      g.save();
      g.translate(x + ox, y + oy);
      g.strokeStyle = col;
      g.lineWidth = 1.6;
      g.lineCap = 'round';
      // ground line
      g.beginPath();
      g.moveTo(-s * 1.6, s);
      g.lineTo(s * 1.6, s);
      g.stroke();
      // falling tree (tilted)
      g.rotate(0.5);
      g.beginPath();
      g.moveTo(0, s);
      g.lineTo(0, -s * 0.6);
      g.stroke();
      g.beginPath();
      g.arc(0, -s * 0.95, s * 0.45, 0, TAU);
      g.stroke();
      // roots
      g.beginPath();
      g.moveTo(0, s);
      g.lineTo(-s * 0.4, s * 1.3);
      g.moveTo(0, s);
      g.lineTo(s * 0.4, s * 1.3);
      g.stroke();
      g.restore();
      // veins (jagged lines climbing from the ground)
      g.save();
      g.translate(x + ox, y + oy);
      g.strokeStyle = col;
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(-s * 1.2, s);
      g.lineTo(-s * 1.0, s * 0.5);
      g.lineTo(-s * 1.15, s * 0.1);
      g.lineTo(-s * 0.9, -s * 0.3);
      g.moveTo(s * 1.25, s);
      g.lineTo(s * 1.05, s * 0.55);
      g.lineTo(s * 1.2, s * 0.15);
      g.stroke();
      g.restore();
    };
    g.save();
    g.globalAlpha = 0.55;
    draw(1, 1, 'rgba(255,255,255,0.045)');
    draw(0, 0, 'rgba(0,0,0,0.38)');
    g.restore();
  }

  function bakeVein() {
    const dpr = shell.dpr;
    const c = veinLayer && veinLayer.width === Math.round(W * dpr) && veinLayer.height === Math.round(H * dpr) ? veinLayer : makeCanvas(W * dpr, H * dpr);
    const g = c.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.globalCompositeOperation = 'lighter';
    const passes: [number, string][] = [[46, 'rgba(120,220,240,0.035)'], [28, 'rgba(140,230,250,0.06)'], [16, 'rgba(165,243,252,0.11)'], [8, 'rgba(190,248,255,0.22)'], [3.5, 'rgba(225,250,255,0.6)'], [1.4, 'rgba(255,255,255,0.95)']];
    for (const [wd, col] of passes) {
      g.strokeStyle = col;
      g.lineWidth = wd;
      strokePath(g, vein);
      g.lineWidth = wd * 0.4;
      for (const b of branches) strokePath(g, b);
    }
    veinLayer = c;
  }

  function strokePath(g: CanvasRenderingContext2D, pts: Pt[]) {
    g.beginPath();
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.stroke();
  }

  function bakeSeam(s: Seam, done: boolean): HTMLCanvasElement {
    const dpr = shell.dpr;
    const S = R0 * 2.6;
    const c = makeCanvas(S * dpr, S * dpr);
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    g.translate(S / 2, S / 2);
    g.rotate(s.ang - Math.PI / 2);
    for (const sh of s.shards) {
      if (done && sh.side === 0) continue;
      g.save();
      g.translate(0, sh.off * R0);
      g.rotate(sh.a + Math.PI);
      const L = sh.len * R0, w = sh.w * R0;
      const grad = g.createLinearGradient(0, 0, 0, -L);
      if (done) {
        grad.addColorStop(0, '#1d2226');
        grad.addColorStop(1, '#59636a');
      } else {
        grad.addColorStop(0, '#2a3a42');
        grad.addColorStop(0.5, '#9fc4d0');
        grad.addColorStop(1, '#f2fdff');
      }
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(-w, 0);
      g.lineTo(-w * 0.9, -L * 0.78);
      g.lineTo(0, -L);
      g.lineTo(w * 0.9, -L * 0.78);
      g.lineTo(w, 0);
      g.closePath();
      g.fill();
      // facet highlight
      g.fillStyle = done ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.35)';
      g.beginPath();
      g.moveTo(0, -L);
      g.lineTo(w * 0.9, -L * 0.78);
      g.lineTo(w * 0.25, -L * 0.1);
      g.lineTo(0, -L * 0.2);
      g.closePath();
      g.fill();
      g.strokeStyle = done ? 'rgba(0,0,0,0.5)' : 'rgba(20,40,50,0.7)';
      g.lineWidth = 1;
      g.stroke();
      g.restore();
    }
    if (done) {
      // hollow where the fragment was
      g.fillStyle = 'rgba(0,0,0,0.75)';
      g.beginPath();
      g.ellipse(0, 0, R0 * 0.16, R0 * 0.42, 0, 0, TAU);
      g.fill();
    }
    return c;
  }

  shell.onResize(layout);
  layout();

  // ---------------- input ----------------
  const pointerPos = (e: PointerEvent): Pt => {
    const r = shell.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  shell.canvas.addEventListener('pointermove', (e) => {
    const p = pointerPos(e);
    lantern.tx = p.x;
    lantern.ty = p.y;
  }, { signal: shell.ac.signal });
  shell.canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const p = pointerPos(e);
    if (e.pointerType === 'mouse') {
      lantern.tx = p.x;
      lantern.ty = p.y;
    }
    // tapping another live seam selects it
    for (let i = 0; i < seams.length; i++) {
      const s = seams[i];
      if (i !== active && s.state === 'live' && Math.hypot(p.x - s.x, p.y - s.y) < R0 * 0.95) {
        select(i);
        return;
      }
    }
    strike();
  }, { signal: shell.ac.signal });
  shell.onKey((e) => {
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE' || e.code === 'KeyF') {
      e.preventDefault();
      if (!e.repeat) strike();
    } else if (['ArrowRight', 'ArrowUp', 'KeyD', 'KeyW', 'Tab'].includes(e.code)) {
      e.preventDefault();
      cycle(e.shiftKey && e.code === 'Tab' ? -1 : 1);
    } else if (['ArrowLeft', 'ArrowDown', 'KeyA', 'KeyS'].includes(e.code)) {
      e.preventDefault();
      cycle(-1);
    }
  });

  function cycle(d: number) {
    for (let k = 1; k <= seams.length; k++) {
      const i = (active + d * k + seams.length * 4) % seams.length;
      if (seams[i].state === 'live') {
        select(i);
        return;
      }
    }
  }
  function select(i: number) {
    if (i === active || finished) return;
    ringFrom = ringPos();
    ringSlide = 0;
    active = i;
    phi = -Math.PI / 2;
    cooldown = Math.max(cooldown, 0.35);
    sfx('ui_hover', { volume: 0.5 });
  }
  function ringPos(): Pt {
    const s = seams[active];
    const k = 1 - Math.pow(1 - clamp(ringSlide), 3);
    return { x: lerp(ringFrom.x, s.x, k), y: lerp(ringFrom.y, s.y, k) };
  }
  function nextLive(from: number): number {
    let best = -1, bd = 1e9;
    for (let i = 0; i < seams.length; i++) {
      if (seams[i].state !== 'live') continue;
      const d = Math.abs(i - from);
      if (d < bd) (bd = d), (best = i);
    }
    return best;
  }
  function ensureSeams() {
    const live = seams.filter((s) => s.state === 'live').length;
    if (live < needed - fragments) {
      for (const s of seams)
        if (s.state === 'shattered') {
          s.state = 'live';
          s.cracks = 0;
          s.progress = 0;
          s.crackLines = [];
          s.flash = 1;
        }
      shell.message('The vein runs deeper', 'info', 'Fresh seams glimmer in the rock.');
    }
  }

  const ringR = () => R0 * (0.7 + 0.34 * Math.sin(phi));
  const diff = () => Math.min(2, fragments);
  const isSweet = () => ringR() >= R0 * (1 - TOL[diff()]);

  function strike() {
    if (finished || cooldown > 0 || ringSlide < 1) return;
    const s = seams[active];
    if (s.state !== 'live') return;
    const sweet = isSweet();
    if (sweet) {
      resonant++;
      s.progress++;
      s.flash = 1;
      firstHint = false;
      cooldown = 0.3;
      sfx('metal_ring', { volume: 0.9, pitch: 1 + s.progress * 0.08 });
      vibrate(18);
      parts.burst(s.x, s.y, 26, { kind: 'spark', color: '220,250,255', speed: [180, 560], size: 9, drag: 3.5, g: 380, maxLife: [0.35, 0.9] });
      parts.burst(s.x, s.y, 10, { kind: 'glow', color: '165,243,252', speed: [30, 140], size: 16, size1: 2, drag: 2, maxLife: [0.5, 1] });
      parts.add({ kind: 'ring', x: s.x, y: s.y, size: R0 * 0.6, size1: R0 * 2.4, color: '200,245,255', max: 0.55 });
      shake.add(5);
      if (s.progress >= STRIKES_PER_FRAGMENT) {
        // fragment released
        s.state = 'done';
        fragments++;
        sfx('tungsten_chip', { volume: 1 });
        parts.burst(s.x, s.y, 16, { kind: 'shard', color: 'rgba(225,245,255,0.95)', speed: [120, 380], size: 6, g: 600, drag: 1.2, maxLife: [0.6, 1.1] });
        flyers.push({ x0: s.x, y0: s.y, x1: 0, y1: 0, t: 0, idx: fragments - 1 });
        darkness = Math.min(0.5, darkness + 0.12);
        shake.add(7);
        if (fragments >= needed) {
          finish();
          return;
        }
        shell.message(`Fragment ${fragments} of ${needed}`, 'good', 'Another seam glows further along the vein.');
        setTimeout(() => sfx('rumble', { volume: 0.35 }), 600);
        const n = nextLive(active);
        setTimeout(() => !finished && n >= 0 && select(n), 750);
        cooldown = 0.8;
      } else {
        shell.message('Resonant', 'good', 'The fragment loosens. Once more.');
      }
    } else {
      // mistimed: crack
      const psi = ((phi % TAU) + TAU) % TAU;
      const early = psi < Math.PI / 2 || psi > (3 * Math.PI) / 2;
      s.cracks++;
      totalCracks++;
      s.hurt = 1;
      s.crackLines.push(makeCrack(rng));
      cooldown = 0.5;
      phi = -Math.PI / 2; // the vein recoils
      sfx('debris', { volume: 0.7 });
      sfx('crack_big', { volume: 0.35, pitch: 1.6 });
      vibrate([30, 20, 30]);
      parts.burst(s.x, s.y, 18, { kind: 'chunk', color: 'rgba(70,66,70,1)', speed: [80, 300], size: 4, g: 900, drag: 0.8, maxLife: [0.5, 1], add: false });
      parts.burst(s.x, s.y, 10, { kind: 'dust', color: '120,110,100', speed: [20, 90], size: 18, size1: 30, drag: 2, maxLife: [0.7, 1.3], alpha: 0.35, add: false });
      shake.add(10);
      if (s.cracks >= MAX_CRACKS) {
        s.state = 'shattered';
        shattered++;
        sfx('crack_big', { volume: 0.9 });
        sfx('rumble', { volume: 0.5 });
        parts.burst(s.x, s.y, 34, { kind: 'shard', color: 'rgba(170,200,210,0.9)', speed: [200, 620], size: 7, g: 900, drag: 0.8, maxLife: [0.6, 1.2] });
        parts.burst(s.x, s.y, 26, { kind: 'chunk', color: 'rgba(55,52,56,1)', speed: [100, 420], size: 6, g: 1000, drag: 0.6, maxLife: [0.6, 1.2], add: false });
        shake.add(18);
        ensureSeams();
        shell.message('The seam shattered', 'bad', 'Find another seam along the vein.');
        const n = nextLive(active);
        setTimeout(() => !finished && n >= 0 && select(n), 900);
        cooldown = 1;
      } else {
        shell.message(early ? 'Too soon' : 'Too late', 'warn', `The rock cracks — ${MAX_CRACKS - s.cracks} more and the seam shatters.`);
      }
    }
  }

  function makeCrack(r: () => number): Pt[] {
    const a = r() * TAU;
    const pts: Pt[] = [{ x: Math.cos(a) * 0.15, y: Math.sin(a) * 0.15 }];
    let x = pts[0].x, y = pts[0].y, ang = a;
    const n = 5 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      ang += (r() - 0.5) * 1.1;
      const st = 0.14 + r() * 0.12;
      x += Math.cos(ang) * st;
      y += Math.sin(ang) * st;
      pts.push({ x, y });
    }
    return pts;
  }

  // ---------------- result ----------------
  let resolveFn!: (r: ResonanceResult) => void;
  const promise = new Promise<ResonanceResult>((r) => (resolveFn = r));
  const score = () => Math.max(0, fragments * 100 + resonant * 20 - shattered * 40 - totalCracks * 5);

  function finish() {
    finished = true;
    surge = 0.001;
    sfx('shimmer', { volume: 0.9 });
    setTimeout(() => sfx('rumble', { volume: 0.5 }), 900);
    hum.stop();
    setTimeout(async () => {
      const result: ResonanceResult = { success: true, score: score(), seconds: Math.round(shell.seconds), fragments, shattered };
      await shell.finish({
        title: `${fragments} fragments of tungsten`,
        story: 'The vein’s song fades behind you. In the dark, something settles — as if the rock were listening.',
        stats: [['resonant strikes', String(resonant)], ['seams shattered', String(shattered)], ['seconds', String(result.seconds)]],
        tone: 'silver',
      });
      resolveFn(result);
    }, 1500);
  }
  shell.onSkip(() => {
    if (finished) return;
    finished = true;
    hum.stop();
    const seconds = Math.round(shell.seconds);
    shell.finish(null).then(() => resolveFn({ success: true, score: 0, seconds, skipped: true, fragments: needed, shattered: 0 }));
  });

  debugHook('__mgdbg', { ready: () => !finished && cooldown <= 0 && ringSlide >= 1 && isSweet(), state: () => ({ fragments, shattered, active }) });
  // ---------------- frame ----------------
  shell.run((dt, t) => {
    if (cooldown > 0) cooldown -= dt;
    if (ringSlide < 1) ringSlide = Math.min(1, ringSlide + dt * 3.2);
    const k = diff();
    if (!finished) phi += TAU * FREQ[k] * (1 + 0.32 * noise1(t * 0.35, 3)) * dt;
    const sweet = !finished && isSweet() && ringSlide >= 1;
    const humLv = (Math.sin(phi) + 1) / 2;
    hum.set(humLv, sweet);
    shake.update(dt);
    parts.update(dt);
    if (surge > 0) surge += dt;
    for (const s of seams) {
      s.flash = Math.max(0, s.flash - dt * 2.2);
      s.hurt = Math.max(0, s.hurt - dt * 2.5);
    }
    // lantern follows pointer, else active seam
    if (!touch) {
      lantern.x = damp(lantern.x, lantern.tx, 6, dt);
      lantern.y = damp(lantern.y, lantern.ty, 6, dt);
    } else {
      const rp = ringPos();
      lantern.x = damp(lantern.x, rp.x, 4, dt);
      lantern.y = damp(lantern.y, rp.y, 4, dt);
    }

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(shake.x, shake.y);
    if (bg) ctx.drawImage(bg, 0, 0, W, H);

    // vein glow pulses with the hum
    const surgeK = surge > 0 ? Math.max(0, 1.6 - surge * 0.8) : 0;
    let vg = 0.28 + humLv * humLv * 0.55 + (sweet ? 0.25 : 0) + surgeK;
    vg *= 1 - darkness * 0.6;
    vg += (shell.reduced ? 0 : Math.sin(t * 23) * 0.02 * (Math.sin(t * 1.7) > 0.8 ? 1 : 0)); // subtle wrong flicker
    if (veinLayer) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp(vg, 0, 1);
      ctx.drawImage(veinLayer, 0, 0, W, H);
      if (vg > 1) {
        ctx.globalAlpha = clamp(vg - 1, 0, 1);
        ctx.drawImage(veinLayer, 0, 0, W, H);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // drips
    dripTimer -= dt;
    if (dripTimer < 0) {
      dripTimer = 1.2 + Math.random() * 2.4;
      drips.push({ x: Math.random() * W, y: -10, vy: 0, ty: H * (0.35 + Math.random() * 0.6) });
    }
    for (let i = drips.length - 1; i >= 0; i--) {
      const d = drips[i];
      d.vy += 900 * dt;
      d.y += d.vy * dt;
      ctx.strokeStyle = 'rgba(190,240,255,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x, d.y - Math.min(14, d.vy * 0.02));
      ctx.stroke();
      if (d.y >= d.ty) {
        drips.splice(i, 1);
        parts.burst(d.x, d.y, 5, { kind: 'glow', color: '170,230,255', speed: [20, 70], dir: -Math.PI / 2, spread: 2.2, g: 300, size: 3, maxLife: [0.25, 0.5], alpha: 0.6 });
        sfx('water_drip', { volume: 0.18, pan: (d.x / W) * 2 - 1 });
      }
    }

    // seams
    for (let i = 0; i < seams.length; i++) {
      const s = seams[i];
      const S = R0 * 2.6;
      const isAct = i === active && !finished;
      if (s.state === 'shattered') {
        const sg = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, R0 * 0.9);
        sg.addColorStop(0, 'rgba(0,0,0,0.85)');
        sg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(s.x, s.y, R0 * 0.9, 0, TAU);
        ctx.fill();
      } else {
        const lit = s.state === 'live';
        if (lit) {
          ctx.globalCompositeOperation = 'lighter';
          const ga = (0.18 + humLv * 0.35 + s.flash * 0.8 + (isAct ? 0.15 : 0)) * (1 - darkness * 0.5);
          ctx.globalAlpha = clamp(ga);
          const gs = R0 * (2.6 + s.flash * 1.5);
          ctx.drawImage(glow('165,243,252', 128), s.x - gs, s.y - gs, gs * 2, gs * 2);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
        const sp = lit ? s.sprite : s.spriteDone;
        if (sp) {
          const jig = s.hurt > 0 && !shell.reduced ? (Math.random() - 0.5) * 4 * s.hurt : 0;
          ctx.drawImage(sp, s.x - S / 2 + jig, s.y - S / 2, S, S);
        }
        if (lit && s.progress > 0) {
          // loosened fragment glows from within
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.5 + 0.3 * Math.sin(t * 9);
          const gs = R0 * 0.9;
          ctx.drawImage(glow('230,250,255', 64), s.x - gs, s.y - gs, gs * 2, gs * 2);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
      }
      // cracks
      if (s.crackLines.length) {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.scale(R0, R0);
        ctx.lineJoin = 'round';
        for (const cl of s.crackLines) {
          ctx.strokeStyle = 'rgba(0,0,0,0.85)';
          ctx.lineWidth = 3 / R0;
          ctx.beginPath();
          cl.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.stroke();
          ctx.strokeStyle = s.hurt > 0 ? `rgba(255,150,120,${s.hurt})` : 'rgba(255,255,255,0.12)';
          ctx.lineWidth = 1 / R0;
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // lantern darkness
    const lr = Math.max(W, H) * (0.62 - darkness * 0.2);
    const dg = ctx.createRadialGradient(lantern.x, lantern.y, lr * 0.08, lantern.x, lantern.y, lr);
    dg.addColorStop(0, 'rgba(0,0,0,0)');
    dg.addColorStop(0.55, `rgba(1,3,4,${0.35 + darkness * 0.3})`);
    dg.addColorStop(1, `rgba(0,1,2,${0.82 + darkness * 0.15})`);
    ctx.fillStyle = dg;
    ctx.fillRect(-30, -30, W + 60, H + 60);
    // motes in the lantern light
    ctx.globalCompositeOperation = 'lighter';
    for (const m of motes) {
      const mx = ((m.x * W + Math.sin(t * 0.3 + m.p) * 30 + t * 6 * m.s) % W + W) % W;
      const my = ((m.y * H + Math.cos(t * 0.23 + m.p) * 24 - t * 3) % H + H) % H;
      const d = Math.hypot(mx - lantern.x, my - lantern.y) / lr;
      const a = clamp(1 - d * 1.6) * 0.5;
      if (a <= 0.01) continue;
      ctx.globalAlpha = a;
      const z = 2 + m.s * 1.5;
      ctx.drawImage(glow('200,235,240', 32), mx - z, my - z, z * 2, z * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // the resonance ring
    if (!finished) {
      const s = seams[active];
      const rp = ringPos();
      if (s.state === 'live') {
        const rr = ringR();
        const tol = TOL[k];
        // halo band (sweet zone)
        ctx.lineWidth = R0 * tol * 2 + 2;
        ctx.strokeStyle = sweet ? 'rgba(230,250,255,0.42)' : 'rgba(165,243,252,0.12)';
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, R0 * (1 - tol / 2), 0, TAU);
        ctx.stroke();
        ctx.setLineDash(sweet ? [] : [5, 7]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = sweet ? 'rgba(255,255,255,0.95)' : 'rgba(200,245,255,0.55)';
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, R0, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        // the hum ring
        ctx.lineWidth = sweet ? 4.5 : 3;
        ctx.strokeStyle = sweet ? 'rgba(255,255,255,1)' : `rgba(165,243,252,${0.45 + humLv * 0.5})`;
        if (!shell.reduced) {
          ctx.shadowColor = 'rgba(165,243,252,0.9)';
          ctx.shadowBlur = sweet ? 22 : 8;
        }
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rr, 0, TAU);
        ctx.stroke();
        ctx.shadowBlur = 0;
        if (sweet) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.35;
          const gs = R0 * 1.6;
          ctx.drawImage(glow('210,248,255', 128), rp.x - gs, rp.y - gs, gs * 2, gs * 2);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
        // progress pips (top) and crack pips (bottom)
        for (let j = 0; j < STRIKES_PER_FRAGMENT; j++) {
          const a0 = -Math.PI / 2 - 0.42 + j * 0.46;
          ctx.lineWidth = 4;
          ctx.lineCap = 'round';
          ctx.strokeStyle = j < s.progress ? 'rgba(240,252,255,1)' : 'rgba(255,255,255,0.18)';
          ctx.beginPath();
          ctx.arc(rp.x, rp.y, R0 + 12, a0, a0 + 0.36);
          ctx.stroke();
        }
        for (let j = 0; j < MAX_CRACKS; j++) {
          const a = Math.PI / 2 + (j - 1) * 0.3;
          const px = rp.x + Math.cos(a) * (R0 + 13), py = rp.y + Math.sin(a) * (R0 + 13);
          ctx.fillStyle = j < s.cracks ? 'rgba(255,110,90,0.95)' : 'rgba(255,255,255,0.16)';
          ctx.beginPath();
          ctx.arc(px, py, 3.2, 0, TAU);
          ctx.fill();
        }
        if (firstHint) {
          ctx.font = 'italic 15px Lora, Georgia, serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(235,250,255,0.85)';
          ctx.shadowColor = '#000';
          ctx.shadowBlur = 6;
          const label = sweet ? (touch ? 'Now — tap!' : 'Now — strike!') : 'wait for the ring to fill the halo…';
          ctx.fillText(label, rp.x, rp.y + R0 + 40);
          ctx.shadowBlur = 0;
        }
      }
      // other live seams: faint selectable markers
      for (let i = 0; i < seams.length; i++) {
        if (i === active || seams[i].state !== 'live') continue;
        ctx.strokeStyle = `rgba(165,243,252,${0.16 + 0.08 * Math.sin(t * 2 + i)})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 6]);
        ctx.beginPath();
        ctx.arc(seams[i].x, seams[i].y, R0 * 0.8, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    parts.draw(ctx);

    // fragments flying to the HUD
    const gr = shell.goal.getBoundingClientRect();
    const rr = shell.root.getBoundingClientRect();
    for (let i = flyers.length - 1; i >= 0; i--) {
      const f = flyers[i];
      f.t += dt / 0.85;
      const ic = shardIcons[f.idx]?.getBoundingClientRect();
      f.x1 = ic ? ic.left + ic.width / 2 - rr.left : gr.left - rr.left + gr.width / 2;
      f.y1 = ic ? ic.top + ic.height / 2 - rr.top : gr.top - rr.top;
      const e = 1 - Math.pow(1 - clamp(f.t), 3);
      const x = lerp(f.x0, f.x1, e);
      const y = lerp(f.y0, f.y1, e) - Math.sin(e * Math.PI) * 80;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(glow('210,248,255', 64), x - 22, y - 22, 44, 44);
      ctx.globalCompositeOperation = 'source-over';
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(f.t * 8);
      ctx.fillStyle = '#eefcff';
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.lineTo(5, 0);
      ctx.lineTo(0, 7);
      ctx.lineTo(-4, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      if (f.t >= 1) {
        flyers.splice(i, 1);
        shardIcons[f.idx]?.classList.add('on');
        cntEl.textContent = `${Math.min(fragments, needed)} / ${needed}`;
        sfx('sparkle', { volume: 0.6 });
      }
    }
    ctx.restore();
  });

  return promise;
}
