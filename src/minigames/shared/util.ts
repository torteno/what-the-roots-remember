// Small shared helpers for all minigames (no three.js imports: the Grove runs on phones without the 3D world).
import { audio } from '../../audio';
import type { SfxName, SfxOptions } from '../../audio/types';
import { save } from '../../core/save';
import '../minigames.css';

export const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
export const damp = (a: number, b: number, k: number, dt: number) => lerp(a, b, 1 - Math.exp(-k * dt));
export const TAU = Math.PI * 2;
export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const pick = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];
export const easeOutBack = (t: number) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
export const easeInOut = (t: number) => -(Math.cos(Math.PI * t) - 1) / 2;

/** Seeded PRNG (mulberry32) */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** cheap smooth 1D value noise in [-1,1] */
export function noise1(x: number, seed = 0) {
  const i = Math.floor(x), f = x - i;
  const h = (n: number) => {
    const s = Math.sin((n + seed * 57.13) * 127.1) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
  };
  const u = f * f * (3 - 2 * f);
  return lerp(h(i), h(i + 1), u);
}

export function reducedMotion(): boolean {
  try {
    return !!save.settings.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
export const isCoarse = () => {
  try {
    return matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
};

export function sfx(name: SfxName, opts?: SfxOptions) {
  try {
    audio.sfx(name, opts);
  } catch {
    /* audio is optional */
  }
}

export function vibrate(ms: number | number[]) {
  try {
    if (!reducedMotion()) navigator.vibrate?.(ms);
  } catch {
    /* ignore */
  }
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

/** requestAnimationFrame loop with clamped dt (seconds). Pauses cleanly. */
export class Loop {
  private raf = 0;
  private last = 0;
  running = false;
  t = 0;
  constructor(private fn: (dt: number, t: number) => void) {}
  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      this.t += dt;
      try {
        this.fn(dt, this.t);
      } catch (e) {
        console.error('[minigames] frame error', e);
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
}

/** Ambient "hum" voice for resonance feedback. Uses the shared AudioContext if one is running; silent otherwise. */
export class Hum {
  private ctx: AudioContext | null = null;
  private g: GainNode | null = null;
  private o1: OscillatorNode | null = null;
  private o2: OscillatorNode | null = null;
  private g2: GainNode | null = null;
  constructor() {
    try {
      const ctx = audio.ctx;
      if (!ctx || ctx.state !== 'running') return;
      this.ctx = ctx;
      const vol = (save.settings.masterVolume ?? 1) * (save.settings.sfxVolume ?? 1);
      const g = ctx.createGain();
      g.gain.value = 0;
      g.gain.setTargetAtTime(0.05 * vol, ctx.currentTime, 0.6);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      this.o1 = ctx.createOscillator();
      this.o1.type = 'sine';
      this.o1.frequency.value = 110;
      this.o2 = ctx.createOscillator();
      this.o2.type = 'triangle';
      this.o2.frequency.value = 330;
      this.g2 = ctx.createGain();
      this.g2.gain.value = 0;
      this.o1.connect(g);
      this.o2.connect(this.g2).connect(g);
      g.connect(lp).connect(ctx.destination);
      this.o1.start();
      this.o2.start();
      this.g = g;
    } catch {
      this.ctx = null;
    }
  }
  /** level 0..1 (resonance), sweet = in the sweet spot */
  set(level: number, sweet: boolean) {
    if (!this.ctx || !this.o1 || !this.o2 || !this.g2) return;
    const t = this.ctx.currentTime;
    this.o1.frequency.setTargetAtTime(92 + level * 46, t, 0.03);
    this.o2.frequency.setTargetAtTime((92 + level * 46) * 3.01, t, 0.03);
    this.g2.gain.setTargetAtTime(sweet ? 0.55 : level * 0.12, t, 0.04);
  }
  stop() {
    if (!this.ctx || !this.g) return;
    const t = this.ctx.currentTime;
    this.g.gain.setTargetAtTime(0, t, 0.15);
    const o1 = this.o1, o2 = this.o2;
    setTimeout(() => {
      try {
        o1?.stop();
        o2?.stop();
        this.g?.disconnect();
      } catch {
        /* ignore */
      }
    }, 900);
    this.ctx = null;
  }
}

/** test hooks for headless end-to-end runs (only with ?mgdebug in the URL) */
export const DEBUG = typeof location !== 'undefined' && /[?&]mgdebug\b/.test(location.search);
export function debugHook(name: string, obj: unknown) {
  if (DEBUG) (window as unknown as Record<string, unknown>)[name] = obj;
}

export type PadBtn = 'a' | 'b' | 'x' | 'y' | 'up' | 'down' | 'left' | 'right' | 'start' | 'lb' | 'rb';
/** Minimal standard-mapping gamepad poller (no three.js). poll() once per frame → newly pressed buttons. */
export class Pad {
  held = new Set<PadBtn>();
  released: PadBtn[] = [];
  poll(): PadBtn[] {
    const now = new Set<PadBtn>();
    let pads: (Gamepad | null)[] = [];
    try {
      pads = navigator.getGamepads?.() ?? [];
    } catch {
      /* not allowed */
    }
    for (const p of pads) {
      if (!p) continue;
      const b = (i: number) => !!p.buttons[i]?.pressed;
      const ax = p.axes[0] ?? 0, ay = p.axes[1] ?? 0;
      if (b(0)) now.add('a');
      if (b(1)) now.add('b');
      if (b(2)) now.add('x');
      if (b(3)) now.add('y');
      if (b(4)) now.add('lb');
      if (b(5)) now.add('rb');
      if (b(9)) now.add('start');
      if (b(12) || ay < -0.6) now.add('up');
      if (b(13) || ay > 0.6) now.add('down');
      if (b(14) || ax < -0.6) now.add('left');
      if (b(15) || ax > 0.6) now.add('right');
    }
    const pressed = [...now].filter((k) => !this.held.has(k));
    this.released = [...this.held].filter((k) => !now.has(k));
    this.held = now;
    return pressed;
  }
}
