// Procedural bloom sprites (violet / red / blue, natural or silver-infused), cached per size.
import { makeCanvas, TAU } from './util';

export type Kind = 'violet' | 'red' | 'blue';
export type BloomVariant = 'bloom' | 'bud' | 'wilt';

export const KIND_RGB: Record<Kind, string> = { violet: '183,156,255', red: '255,122,107', blue: '111,182,255' };
export const KIND_HEX: Record<Kind, string> = { violet: '#b79cff', red: '#ff7a6b', blue: '#6fb6ff' };

interface Pal { deep: string; mid: string; tip: string; core: string; petals: number; shape: 'round' | 'point' | 'fringe' }
const PAL: Record<Kind, Pal> = {
  violet: { deep: '#3d2490', mid: '#8a6cf0', tip: '#e6dbff', core: '#ffe9a8', petals: 6, shape: 'round' },
  red: { deep: '#7d1424', mid: '#e8454a', tip: '#ffc2b0', core: '#ffd27a', petals: 5, shape: 'point' },
  blue: { deep: '#123a8c', mid: '#3f86e6', tip: '#cfe8ff', core: '#f2fbff', petals: 8, shape: 'fringe' },
};
// silver-infused blooms keep their hue (pastel, pearly) with cold cyan veins: beautiful, but subtly wrong
const SILVER: Record<Kind, Pal> = {
  violet: { deep: '#4b3f96', mid: '#b9adf6', tip: '#f6f4ff', core: '#ffffff', petals: 6, shape: 'round' },
  red: { deep: '#83364a', mid: '#f2aeb0', tip: '#fff5f3', core: '#ffffff', petals: 5, shape: 'point' },
  blue: { deep: '#2c5a8e', mid: '#a6d3f6', tip: '#f3fbff', core: '#ffffff', petals: 8, shape: 'fringe' },
};

function petalPath(c: CanvasRenderingContext2D, L: number, W: number, shape: Pal['shape']) {
  c.beginPath();
  c.moveTo(0, 0);
  if (shape === 'round') {
    c.bezierCurveTo(W * 1.0, -L * 0.2, W * 1.05, -L * 0.95, 0, -L);
    c.bezierCurveTo(-W * 1.05, -L * 0.95, -W * 1.0, -L * 0.2, 0, 0);
  } else if (shape === 'point') {
    c.bezierCurveTo(W * 1.1, -L * 0.3, W * 0.5, -L * 0.8, 0, -L);
    c.bezierCurveTo(-W * 0.5, -L * 0.8, -W * 1.1, -L * 0.3, 0, 0);
  } else {
    c.bezierCurveTo(W * 0.8, -L * 0.3, W * 0.9, -L * 0.85, W * 0.45, -L);
    c.lineTo(W * 0.15, -L * 0.9);
    c.lineTo(0, -L * 1.02);
    c.lineTo(-W * 0.15, -L * 0.9);
    c.lineTo(-W * 0.45, -L);
    c.bezierCurveTo(-W * 0.9, -L * 0.85, -W * 0.8, -L * 0.3, 0, 0);
  }
  c.closePath();
}

const cache = new Map<string, HTMLCanvasElement>();

/** sprite is px×px, flower centred; petal radius ≈ 0.42·px */
export function bloomSprite(kind: Kind, variant: BloomVariant, silver: boolean, px: number): HTMLCanvasElement {
  px = Math.max(16, Math.round(px / 8) * 8);
  const key = `${kind}|${variant}|${silver}|${px}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const cv = makeCanvas(px, px);
  const c = cv.getContext('2d')!;
  const base = PAL[kind];
  const p: Pal = silver ? SILVER[kind] : base;
  const R = px * 0.42;
  c.translate(px / 2, px / 2);

  if (variant === 'bud') {
    // closed teardrop bud with sepals
    const L = R * 0.95, W = R * 0.42;
    c.save();
    c.translate(0, R * 0.45);
    for (const s of [-1, 1]) {
      c.save();
      c.rotate(s * 0.55);
      c.fillStyle = silver ? '#5f8f6e' : '#3f7a3a';
      petalPath(c, L * 0.55, W * 0.45, 'point');
      c.fill();
      c.restore();
    }
    const g = c.createLinearGradient(0, 0, 0, -L);
    g.addColorStop(0, p.deep);
    g.addColorStop(0.6, p.mid);
    g.addColorStop(1, p.tip);
    c.fillStyle = g;
    petalPath(c, L, W, 'round');
    c.fill();
    c.globalAlpha = 0.5;
    c.strokeStyle = p.tip;
    c.lineWidth = Math.max(1, px * 0.012);
    c.beginPath();
    c.moveTo(0, -L * 0.1);
    c.quadraticCurveTo(W * 0.3, -L * 0.6, 0, -L * 0.95);
    c.stroke();
    c.restore();
    cache.set(key, cv);
    return cv;
  }

  const wilt = variant === 'wilt';
  const n = p.petals;
  // soft aura
  if (!wilt) {
    const rgb = silver ? '190,236,255' : KIND_RGB[kind];
    const ag = c.createRadialGradient(0, 0, R * 0.2, 0, 0, R * 1.18);
    ag.addColorStop(0, `rgba(${rgb},0.35)`);
    ag.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = ag;
    c.beginPath();
    c.arc(0, 0, R * 1.18, 0, TAU);
    c.fill();
  }
  const layers = wilt ? [{ s: 0.85, rot: 0, dark: 0.2 }] : [{ s: 1, rot: Math.PI / n, dark: 0.35 }, { s: 0.86, rot: 0, dark: 0 }];
  for (const ly of layers) {
    for (let i = 0; i < n; i++) {
      c.save();
      const a = (i / n) * TAU + ly.rot + (wilt ? Math.sin(i * 3.7) * 0.25 : 0);
      c.rotate(a);
      const L = R * ly.s * (wilt ? 0.8 + 0.15 * Math.sin(i * 2.1) : 1);
      const W = R * (p.shape === 'fringe' ? 0.26 : p.shape === 'point' ? 0.36 : 0.44) * ly.s;
      if (wilt) c.scale(1, 0.75);
      const g = c.createLinearGradient(0, 0, 0, -L);
      if (wilt) {
        g.addColorStop(0, '#3a2a22');
        g.addColorStop(0.6, silver ? '#6d7a7e' : '#6b4b3e');
        g.addColorStop(1, silver ? '#8e9a9c' : '#8a6a52');
      } else {
        g.addColorStop(0, p.deep);
        g.addColorStop(0.55, p.mid);
        g.addColorStop(1, p.tip);
      }
      c.fillStyle = g;
      petalPath(c, L, W, p.shape);
      c.fill();
      if (ly.dark > 0) {
        c.fillStyle = `rgba(0,0,0,${ly.dark})`;
        c.fill();
      }
      // vein
      c.strokeStyle = silver ? 'rgba(165,243,252,0.9)' : 'rgba(255,255,255,0.28)';
      c.lineWidth = Math.max(0.8, px * (silver ? 0.012 : 0.008));
      c.beginPath();
      c.moveTo(0, -L * 0.12);
      c.lineTo(0, -L * 0.86);
      c.stroke();
      if (silver && !wilt) {
        c.lineWidth = Math.max(0.6, px * 0.006);
        c.beginPath();
        c.moveTo(0, -L * 0.35);
        c.lineTo(W * 0.35, -L * 0.7);
        c.moveTo(0, -L * 0.45);
        c.lineTo(-W * 0.35, -L * 0.78);
        c.stroke();
      }
      c.restore();
    }
  }
  // core
  const cr = R * (wilt ? 0.2 : 0.24);
  const cg = c.createRadialGradient(0, 0, 0, 0, 0, cr);
  cg.addColorStop(0, wilt ? '#7a5a3a' : '#ffffff');
  cg.addColorStop(0.45, wilt ? '#5a4030' : p.core);
  cg.addColorStop(1, wilt ? '#2a1c14' : silver ? '#7fb7c4' : '#b8742a');
  c.fillStyle = cg;
  c.beginPath();
  c.arc(0, 0, cr, 0, TAU);
  c.fill();
  if (!wilt) {
    c.fillStyle = silver ? '#e8fdff' : '#fff2c4';
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU;
      c.beginPath();
      c.arc(Math.cos(a) * cr * 0.62, Math.sin(a) * cr * 0.62, Math.max(0.8, px * 0.011), 0, TAU);
      c.fill();
    }
  }
  cache.set(key, cv);
  return cv;
}

/** small icon (for DOM chips): draws a bloom into a given canvas element */
export function paintBloomIcon(canvas: HTMLCanvasElement, kind: Kind, silver = false) {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const s = Math.round((canvas.clientWidth || 24) * dpr);
  canvas.width = s;
  canvas.height = s;
  const c = canvas.getContext('2d')!;
  c.drawImage(bloomSprite(kind, 'bloom', silver, s * 1.15), -s * 0.075, -s * 0.075, s * 1.15, s * 1.15);
}
