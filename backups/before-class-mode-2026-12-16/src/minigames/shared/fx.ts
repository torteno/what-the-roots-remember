// Canvas-2D juice: cached glow sprites, a particle system, screen shake, floating text.
import { clamp, makeCanvas, rand, TAU } from './util';

const glowCache = new Map<string, HTMLCanvasElement>();
/** soft radial glow sprite; rgb as "r,g,b". Draw with 'lighter' for light. */
export function glow(rgb: string, size = 64, core = 0.0): HTMLCanvasElement {
  const key = `${rgb}|${size}|${core}`;
  let c = glowCache.get(key);
  if (c) return c;
  c = makeCanvas(size, size);
  const g = c.getContext('2d')!;
  const r = size / 2;
  const gr = g.createRadialGradient(r, r, 0, r, r, r);
  gr.addColorStop(0, `rgba(${rgb},1)`);
  if (core > 0) gr.addColorStop(core, `rgba(${rgb},0.8)`);
  gr.addColorStop(Math.max(core + 0.05, 0.25), `rgba(${rgb},0.38)`);
  gr.addColorStop(0.6, `rgba(${rgb},0.09)`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  glowCache.set(key, c);
  return c;
}

export type PKind = 'glow' | 'spark' | 'shard' | 'chunk' | 'petal' | 'dust' | 'ring';
export interface Particle {
  kind: PKind;
  x: number; y: number; vx: number; vy: number;
  g: number; drag: number;
  life: number; max: number;
  size: number; size1: number;
  rot: number; vr: number;
  color: string; // css color or rgb triple for glow kinds
  alpha: number;
  add: boolean;
}

export class Particles {
  list: Particle[] = [];
  cap = 500;
  scale = 1; // global size multiplier
  add(p: Partial<Particle> & { x: number; y: number }) {
    if (this.list.length >= this.cap) this.list.shift();
    const q: Particle = {
      kind: 'glow', vx: 0, vy: 0, g: 0, drag: 0, life: 0, max: 1, size: 8, size1: -1, rot: rand(0, TAU), vr: 0,
      color: '255,255,255', alpha: 1, add: true, ...p,
    };
    if (q.size1 < 0) q.size1 = q.size;
    this.list.push(q);
    return q;
  }
  /** radial burst helper */
  burst(x: number, y: number, n: number, o: Partial<Particle> & { speed?: [number, number]; spread?: number; dir?: number; maxLife?: [number, number] }) {
    const [s0, s1] = o.speed ?? [60, 220];
    const [l0, l1] = o.maxLife ?? [0.4, 0.9];
    const spread = o.spread ?? TAU;
    const dir = o.dir ?? 0;
    for (let i = 0; i < n; i++) {
      const a = dir + (Math.random() - 0.5) * spread;
      const s = rand(s0, s1);
      const { speed: _s, spread: _sp, dir: _d, maxLife: _m, ...rest } = o;
      this.add({ ...rest, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, max: rand(l0, l1), vr: rand(-8, 8) });
    }
  }
  update(dt: number) {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i];
      p.life += dt;
      if (p.life >= p.max) {
        L.splice(i, 1);
        continue;
      }
      const d = Math.exp(-p.drag * dt);
      p.vx *= d;
      p.vy = p.vy * d + p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
  }
  draw(ctx: CanvasRenderingContext2D) {
    if (!this.list.length) return;
    ctx.save();
    for (const pass of [false, true]) {
      ctx.globalCompositeOperation = pass ? 'lighter' : 'source-over';
      for (const p of this.list) {
        if (p.add !== pass) continue;
        const t = p.life / p.max;
        const a = p.alpha * (t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.9);
        if (a <= 0.01) continue;
        const s = (p.size + (p.size1 - p.size) * t) * this.scale;
        ctx.globalAlpha = clamp(a);
        switch (p.kind) {
          case 'glow':
          case 'dust': {
            const sp = glow(p.color, 64);
            ctx.drawImage(sp, p.x - s, p.y - s, s * 2, s * 2);
            break;
          }
          case 'spark': {
            const k = 0.045;
            ctx.strokeStyle = `rgba(${p.color},1)`;
            ctx.lineWidth = Math.max(1, s * 0.25);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x - p.vx * k, p.y - p.vy * k);
            ctx.stroke();
            break;
          }
          case 'ring': {
            ctx.strokeStyle = `rgba(${p.color},1)`;
            ctx.lineWidth = Math.max(1, (1 - t) * 4 * this.scale);
            ctx.beginPath();
            ctx.arc(p.x, p.y, s, 0, TAU);
            ctx.stroke();
            break;
          }
          case 'shard':
          case 'chunk':
          case 'petal': {
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.fillStyle = p.color;
            ctx.beginPath();
            if (p.kind === 'shard') {
              ctx.moveTo(0, -s);
              ctx.lineTo(s * 0.35, 0);
              ctx.lineTo(0, s * 0.7);
              ctx.lineTo(-s * 0.3, 0);
            } else if (p.kind === 'chunk') {
              ctx.moveTo(-s * 0.6, -s * 0.4);
              ctx.lineTo(s * 0.3, -s * 0.6);
              ctx.lineTo(s * 0.6, s * 0.2);
              ctx.lineTo(-s * 0.1, s * 0.6);
              ctx.lineTo(-s * 0.7, s * 0.2);
            } else {
              ctx.ellipse(0, 0, s, s * 0.45 * (0.6 + 0.4 * Math.abs(Math.sin(p.rot * 2))), 0, 0, TAU);
            }
            ctx.closePath();
            ctx.fill();
            ctx.restore();
            break;
          }
        }
      }
    }
    ctx.restore();
  }
  clear() {
    this.list.length = 0;
  }
}

export class Shake {
  amp = 0;
  x = 0;
  y = 0;
  enabled = true;
  private t = 0;
  add(a: number) {
    if (!this.enabled) return;
    this.amp = Math.min(28, this.amp + a);
  }
  update(dt: number) {
    this.t += dt;
    this.amp *= Math.exp(-dt * 9);
    if (this.amp < 0.05) this.amp = 0;
    this.x = Math.sin(this.t * 71.3) * Math.cos(this.t * 13.1) * this.amp;
    this.y = Math.cos(this.t * 63.7) * Math.sin(this.t * 17.9) * this.amp;
  }
}

interface FText { text: string; x: number; y: number; life: number; max: number; color: string; size: number; vy: number }
export class FloatTexts {
  list: FText[] = [];
  add(text: string, x: number, y: number, color = '#ffdf9e', size = 18, max = 1.1) {
    this.list.push({ text, x, y, life: 0, max, color, size, vy: -46 });
  }
  update(dt: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const f = this.list[i];
      f.life += dt;
      f.y += f.vy * dt;
      f.vy *= Math.exp(-dt * 2.5);
      if (f.life > f.max) this.list.splice(i, 1);
    }
  }
  draw(ctx: CanvasRenderingContext2D) {
    if (!this.list.length) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of this.list) {
      const t = f.life / f.max;
      const pop = t < 0.15 ? 0.7 + (t / 0.15) * 0.45 : t < 0.25 ? 1.15 - ((t - 0.15) / 0.1) * 0.15 : 1;
      ctx.globalAlpha = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
      ctx.font = `700 ${Math.round(f.size * pop)}px Cinzel, Georgia, serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();
  }
}
