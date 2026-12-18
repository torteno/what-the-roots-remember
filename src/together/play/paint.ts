// Painted backdrops and small sounds for the games a class can play anywhere. Everything is drawn once into an
// off-screen canvas per size, so a frame only copies layers (these also run on phones, in the lobby, without the world).
import { audio } from '../../audio';
import { save } from '../../core/save';
import { makeCanvas, seeded, TAU } from '../../minigames/shared/util';

export type Ctx = CanvasRenderingContext2D;
export type RGB = [number, number, number];
export const rgb = (c: RGB, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
export const mix = (a: RGB, b: RGB, k: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * k)) as RGB;

/** a layer drawn once (and again whenever the size changes) */
export class Layer {
  private c: HTMLCanvasElement | null = null;
  private key = '';
  constructor(private paint: (g: Ctx, w: number, h: number) => void) {}
  get(w: number, h: number, dpr = 1) {
    const key = `${w}x${h}x${dpr}`;
    if (this.c && key === this.key) return this.c;
    this.key = key;
    this.c = makeCanvas(w * dpr, h * dpr);
    const g = this.c.getContext('2d')!;
    g.scale(dpr, dpr);
    this.paint(g, w, h);
    return this.c;
  }
}

export function sky(g: Ctx, w: number, h: number, stops: [number, string][]) {
  const gr = g.createLinearGradient(0, 0, 0, h);
  for (const [k, c] of stops) gr.addColorStop(k, c);
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}

export function stars(g: Ctx, w: number, h: number, n: number, seed: number, color = '225,238,255') {
  const r = seeded(seed);
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = Math.pow(r(), 1.4) * h, s = 0.4 + r() * r() * 1.5;
    g.fillStyle = `rgba(${color},${0.25 + r() * 0.65})`;
    g.beginPath();
    g.arc(x, y, s, 0, TAU);
    g.fill();
  }
}

/** a row of redwoods in silhouette, standing on y = base */
export function redwoods(g: Ctx, w: number, base: number, o: { seed: number; color: string; size: number; gap: number; trunk?: string }) {
  const r = seeded(o.seed);
  for (let x = -o.gap * r(); x < w + o.gap; x += o.gap * (0.6 + r() * 0.9)) {
    const ht = o.size * (0.72 + r() * 0.6), tw = ht * (0.032 + r() * 0.016);
    g.fillStyle = o.trunk ?? o.color;
    g.beginPath();
    g.moveTo(x - tw * 1.8, base);
    g.quadraticCurveTo(x - tw * 0.8, base - ht * 0.12, x - tw * 0.6, base - ht * 0.92);
    g.lineTo(x + tw * 0.6, base - ht * 0.92);
    g.quadraticCurveTo(x + tw * 0.8, base - ht * 0.12, x + tw * 1.8, base);
    g.fill();
    g.fillStyle = o.color;
    // ragged tiers of foliage, narrow at the crown
    const tiers = 7 + Math.floor(r() * 4);
    for (let i = 0; i < tiers; i++) {
      const k = i / (tiers - 1), y = base - ht * (0.34 + 0.7 * k), half = ht * (0.17 - 0.135 * k) * (0.8 + r() * 0.5), th = ht * 0.1;
      g.beginPath();
      g.moveTo(x - half, y + th * (0.35 + r() * 0.3));
      g.quadraticCurveTo(x - half * 0.5, y - th * 0.3, x, y - th);
      g.quadraticCurveTo(x + half * 0.5, y - th * 0.3, x + half, y + th * (0.35 + r() * 0.3));
      g.quadraticCurveTo(x, y + th * 0.1, x - half, y + th * 0.5);
      g.fill();
    }
  }
}

/** a soft dark hill line */
export function ridge(g: Ctx, w: number, h: number, base: number, amp: number, seed: number, color: string) {
  const r = seeded(seed);
  const p = [r() * 9, r() * 9, r() * 9];
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, h);
  for (let x = 0; x <= w + 12; x += 12) {
    const k = x / w;
    g.lineTo(x, base - amp * (0.5 * Math.sin(k * 5.1 + p[0]) + 0.3 * Math.sin(k * 11.7 + p[1]) + 0.2 * Math.sin(k * 23 + p[2])));
  }
  g.lineTo(w + 12, h);
  g.fill();
}

export function grass(g: Ctx, w: number, base: number, o: { seed: number; n: number; size: number; color: string; lean?: number }) {
  const r = seeded(o.seed);
  g.strokeStyle = o.color;
  g.lineCap = 'round';
  for (let i = 0; i < o.n; i++) {
    const x = r() * w, ht = o.size * (0.4 + r() * 0.8), l = (r() - 0.5) * ht * 0.7 + (o.lean ?? 0) * ht;
    g.lineWidth = 1 + r() * 1.8;
    g.beginPath();
    g.moveTo(x, base + 4);
    g.quadraticCurveTo(x + l * 0.2, base - ht * 0.6, x + l, base - ht);
    g.stroke();
  }
}

export function vignette(g: Ctx, w: number, h: number, a = 0.6) {
  const gr = g.createRadialGradient(w / 2, h * 0.52, Math.min(w, h) * 0.35, w / 2, h * 0.52, Math.hypot(w, h) * 0.58);
  gr.addColorStop(0, 'rgba(2,4,5,0)');
  gr.addColorStop(1, `rgba(2,4,5,${a})`);
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}

/** one struck stone / bell: a short clear note with a soft octave over it */
export function note(freq: number, o: { v?: number; len?: number; pan?: number; type?: OscillatorType; delay?: number } = {}) {
  try {
    const ctx = audio.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const vol = (save.settings.masterVolume ?? 1) * (save.settings.sfxVolume ?? 1) * 0.16 * (o.v ?? 1);
    if (vol <= 0.0005) return;
    const t = ctx.currentTime + (o.delay ?? 0), len = o.len ?? 1.5;
    const out = ctx.createGain();
    let last: AudioNode = out;
    if (ctx.createStereoPanner && o.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, o.pan));
      last = out.connect(p);
    }
    last.connect(ctx.destination);
    for (const [mul, g, l] of [[1, 1, len], [2.004, 0.34, len * 0.62], [3.01, 0.12, len * 0.3]] as const) {
      const osc = ctx.createOscillator(), a = ctx.createGain();
      osc.type = mul === 1 ? (o.type ?? 'sine') : 'sine';
      osc.frequency.value = freq * mul;
      a.gain.setValueAtTime(0, t);
      a.gain.linearRampToValueAtTime(vol * g, t + 0.008);
      a.gain.exponentialRampToValueAtTime(0.0001, t + l);
      osc.connect(a).connect(out);
      osc.start(t);
      osc.stop(t + l + 0.05);
    }
    setTimeout(() => out.disconnect(), ((o.delay ?? 0) + len + 0.4) * 1000);
  } catch {
    /* sound is optional */
  }
}
/** A minor pentatonic from A3: nothing here can clash */
export const PENTA = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33];
