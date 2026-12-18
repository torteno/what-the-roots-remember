// The class's constellations, drawn flat: the panel in the story, the drawing screen, the waiting room, the projector.
// (In the world they hang in the real night sky: story/stars.ts.)
import { BLOOM_INFO } from './blooms';
import { SKY_NAMES, unpackSky, type Drawing, type SkyRow } from './commons';

type G = CanvasRenderingContext2D;

const noise = (i: number, k: number) => {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** size a canvas to its box on the page (call before drawing) */
export function fitCanvas(cv: HTMLCanvasElement): { g: G; w: number; h: number } | null {
  const w = cv.clientWidth, h = cv.clientHeight;
  if (w < 4 || h < 4) return null;
  const d = Math.min(2, window.devicePixelRatio || 1), W = Math.round(w * d), H = Math.round(h * d);
  if (cv.width !== W || cv.height !== H) {
    cv.width = W;
    cv.height = H;
  }
  const g = cv.getContext('2d')!;
  g.setTransform(d, 0, 0, d, 0, 0);
  return { g, w, h };
}

export function nightSky(g: G, w: number, h: number, t: number, stars = 90) {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#070c1c');
  gr.addColorStop(0.7, '#12203a');
  gr.addColorStop(1, '#1c2f42');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < stars; i++) {
    const tw = 0.6 + 0.4 * Math.sin(t * (0.6 + noise(i, 3)) + i);
    g.fillStyle = `rgba(214,230,255,${(0.12 + noise(i, 4) * 0.35) * tw})`;
    g.beginPath();
    g.arc(noise(i, 1) * w, noise(i, 2) * h, 0.5 + noise(i, 5) * 0.8, 0, Math.PI * 2);
    g.fill();
  }
}

/** one drawing inside the box x, y, w, h */
export function drawConstellation(g: G, d: Pick<Drawing, 'pts'>, x: number, y: number, w: number, h: number, o: { color: string; t: number; alpha?: number; size?: number; seed?: number }) {
  const a = o.alpha ?? 1, size = o.size ?? 1, seed = o.seed ?? 0;
  const p = d.pts.map(([u, v]) => [x + u * w, y + v * h] as const);
  g.save();
  g.lineCap = 'round';
  g.strokeStyle = o.color;
  g.globalAlpha = 0.38 * a;
  g.lineWidth = 1.2 * size;
  g.beginPath();
  p.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
  g.stroke();
  p.forEach(([px, py], i) => {
    const r = (i === 0 ? 2.9 : 2.1) * size, tw = 0.78 + 0.22 * Math.sin(o.t * 1.6 + i * 2.1 + seed);
    const gl = g.createRadialGradient(px, py, 0, px, py, r * 4.6);
    gl.addColorStop(0, o.color);
    gl.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = 0.5 * a * tw;
    g.fillStyle = gl;
    g.beginPath();
    g.arc(px, py, r * 4.6, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = a * tw;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(px, py, r * 0.8, 0, Math.PI * 2);
    g.fill();
  });
  g.restore();
}

/** everybody's drawings side by side on one sky */
export function drawClassSky(cv: HTMLCanvasElement, rows: Iterable<SkyRow>, t: number, o: { me?: string; names?: boolean } = {}) {
  const f = fitCanvas(cv);
  if (!f) return;
  const { g, w, h } = f;
  nightSky(g, w, h, t);
  const list = [...rows].map((r) => ({ r, d: unpackSky(r[3]) })).filter((x): x is { r: SkyRow; d: Drawing } => !!x.d).sort((a, b) => (a.r[0] < b.r[0] ? -1 : 1));
  if (!list.length) return;
  let cols = 1;
  while (cols * Math.max(1, Math.round((cols * h) / w / 1.15)) < list.length) cols++;
  const n = Math.ceil(list.length / cols), cw = w / cols, ch = h / n, s = Math.min(cw, ch);
  const names = o.names !== false && s > 74;
  list.forEach(({ r, d }, i) => {
    const row = Math.floor(i / cols), inRow = row === n - 1 ? list.length - row * cols : cols;
    const box = s * 0.62, cx = (w - inRow * cw) / 2 + ((i % cols) + 0.5) * cw + (noise(i, 8) - 0.5) * (cw - s) * 0.5, cy = (row + 0.5) * ch + (noise(i, 9) - 0.5) * ch * 0.08;
    const color = BLOOM_INFO[r[2]]?.css ?? '#d8f6ff', size = Math.max(0.6, Math.min(1.5, s / 130));
    drawConstellation(g, d, cx - box / 2, cy - box / 2 - (names ? 7 : 0), box, box, { color, t, size, seed: i * 3 });
    if (names) {
      g.textAlign = 'center';
      g.font = `600 ${Math.max(10, Math.min(13, s * 0.09))}px Inter, system-ui, sans-serif`;
      g.fillStyle = r[0] === o.me ? '#ffe3ae' : 'rgba(228,236,246,0.82)';
      g.fillText(r[0] === o.me ? `${r[1]} (you)` : r[1], cx, cy + box / 2 + 8);
      if (s > 130) {
        g.font = `italic ${Math.max(10, Math.min(12, s * 0.08))}px Lora, Georgia, serif`;
        g.fillStyle = 'rgba(190,206,224,0.7)';
        g.fillText(SKY_NAMES[d.name], cx, cy + box / 2 + 22);
      }
    }
  });
}
