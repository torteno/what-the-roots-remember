// CONTROLLER VIBRATION. The story is about a failing heart, so the main thing you feel is the heart:
// every beat the player hears is also a beat in their hands, and it goes quiet when the heart does.
// Ground tremors, hard landings and the tree's fall are felt too. Settings → Controls → Vibration.
//
// Sources, all read from outside:
//  - heartbeat: the audio layer schedules each beat slightly ahead and calls onBeat(time, volume).
//    Wrapping that callback keeps the vibration on the same clock as the sound.
//  - tremors: world.shake(intensity, seconds)
//  - impacts: audio.sfx(name) for the few sounds in FEEL below
// Only plays while a controller is the thing being used (html.wtr-pad, see gamepadNav.ts).
import type * as THREE from 'three';
import { app } from '../app';
import { audio } from '../audio';
import type { SfxName, SfxOptions } from '../audio/types';
import { bus } from '../core/events';
import { listPads } from './padPlay';
import { prefs, type Rumble } from './prefs';

const SCALE: Record<Rumble, number> = { off: 0, low: 0.5, full: 1 };

interface Pulse {
  t0: number;
  t1: number;
  /** low-frequency (strong) and high-frequency (weak) motor, 0..1 */
  strong: number;
  weak: number;
  fade: boolean;
}

/** sound → [strong, weak, milliseconds, fades out] */
const FEEL: Partial<Record<SfxName, [number, number, number, boolean?]>> = {
  land: [0.12, 0.22, 60],
  land_hard: [0.7, 0.5, 180, true],
  grab: [0.55, 0.6, 140, true],
  crack_big: [0.85, 0.75, 420, true],
  tree_fall_impact: [1, 1, 1600, true],
  tree_groan: [0.4, 0.12, 1000, true],
  rumble: [0.6, 0.25, 1100, true],
  door_stone: [0.45, 0.25, 800, true],
  debris: [0.35, 0.3, 260, true],
  bloom_burst: [0.4, 0.6, 450, true],
  tungsten_chip: [0.15, 0.5, 55],
  tungsten_infuse: [0.2, 0.6, 420, true],
  root_connect: [0.12, 0.4, 70],
  root_spark: [0, 0.5, 50],
  puzzle_complete: [0.3, 0.5, 260, true],
  harvest_perfect: [0.2, 0.5, 120, true],
  glitch: [0, 0.4, 80],
};

let pulses: Pulse[] = [];
let timer: number | undefined;
let sentStrong = 0;
let sentWeak = 0;
let sentUntil = 0;

function active() {
  return prefs.rumble !== 'off' && !document.hidden && document.documentElement.classList.contains('wtr-pad');
}

function actuators(): any[] {
  return listPads().map((p) => (p as any).vibrationActuator).filter((a) => typeof a?.playEffect === 'function');
}

export function rumbleSupported() {
  return actuators().length > 0;
}

function send(strong: number, weak: number, ms: number) {
  for (const a of actuators()) {
    try {
      void Promise.resolve(a.playEffect('dual-rumble', { startDelay: 0, duration: ms, strongMagnitude: strong, weakMagnitude: weak })).catch(() => undefined);
    } catch {
      /* this pad can't */
    }
  }
}

/** A new effect replaces the one that is playing, so overlapping pulses are mixed here first. */
function pump() {
  clearTimeout(timer);
  const t = performance.now();
  pulses = pulses.filter((p) => p.t1 > t + 4);
  let strong = 0;
  let weak = 0;
  let next = Infinity;
  for (const p of pulses) {
    if (p.t0 > t + 4) {
      next = Math.min(next, p.t0);
      continue;
    }
    const k = p.fade ? Math.pow((p.t1 - t) / (p.t1 - p.t0), 1.4) : 1;
    strong = Math.max(strong, p.strong * k);
    weak = Math.max(weak, p.weak * k);
    next = Math.min(next, p.fade ? Math.min(p.t1, t + 60) : p.t1);
  }
  const k = SCALE[prefs.rumble];
  strong = Math.min(1, strong * k);
  weak = Math.min(1, weak * k);
  const changed = Math.abs(strong - sentStrong) > 0.04 || Math.abs(weak - sentWeak) > 0.04;
  if (strong + weak > 0.02) {
    if (changed || t > sentUntil - 30) {
      const ms = Math.round(Math.max(40, Math.min(next - t + 25, 250)));
      send(strong, weak, ms);
      sentUntil = t + ms;
      sentStrong = strong;
      sentWeak = weak;
    }
  } else if (sentStrong + sentWeak > 0) {
    if (t < sentUntil - 5) stopMotors();
    sentStrong = sentWeak = 0;
  }
  if (next < Infinity) timer = window.setTimeout(pump, Math.max(8, next - t));
}

function stopMotors() {
  for (const a of actuators()) void Promise.resolve(a.reset?.()).catch(() => undefined);
}

export function clearRumble() {
  clearTimeout(timer);
  pulses = [];
  if (sentStrong + sentWeak > 0) stopMotors();
  sentStrong = sentWeak = sentUntil = 0;
}

export function feel(strong: number, weak: number, ms: number, o: { fade?: boolean; delay?: number; force?: boolean } = {}) {
  if (!active() && !(o.force && prefs.rumble !== 'off')) return;
  const t0 = performance.now() + Math.max(0, o.delay ?? 0);
  pulses.push({ t0, t1: t0 + ms, strong, weak, fade: !!o.fade });
  pump();
}

/** One lub-dub. vol is the heartbeat's loudness, 0..1. */
export function beat(bpm: number, vol: number, delay = 0, force = false) {
  if (vol < 0.04) return;
  const a = 0.14 + 0.62 * vol; // motors don't turn at all below roughly 0.1
  const gap = 1000 * Math.min(0.34, Math.max(0.17, 0.34 - (bpm - 60) * 0.0013)); // as in audio/atoms.ts
  feel(a, a * 0.35, 85, { delay, force });
  feel(a * 0.6, a * 0.2, 60, { delay: delay + gap, force });
}

// ----------------------------------------------------------------------------------- sources

/** Returns true once the audio system exists and its heartbeat has been hooked. */
function hookHeart() {
  const a = audio as any;
  const layer = a.heart;
  if (!layer || typeof layer.onBeat !== 'function') return false;
  if (layer.__wpBeat) return true;
  const orig = layer.onBeat;
  layer.onBeat = (t: number, vol: number) => {
    orig(t, vol);
    const ctx: AudioContext | null = a.ctx ?? null;
    if (ctx && ctx.state === 'running') beat(layer.state?.bpm ?? 72, vol, Math.max(0, (t - ctx.currentTime) * 1000 - 15));
  };
  layer.__wpBeat = true;
  return true;
}

function hookSfx() {
  const orig = audio.sfx;
  audio.sfx = function (name: SfxName, opts?: SfxOptions) {
    orig.call(audio, name, opts);
    const f = FEEL[name];
    if (!f || !active()) return;
    let k = Math.min(1, opts?.volume ?? 1);
    const cam = (window as any).__world?.camera as THREE.Camera | undefined;
    if (opts?.position && cam) k *= Math.max(0, 1 - cam.position.distanceTo(opts.position) / 35);
    if (k > 0.08) feel(f[0] * k, f[1] * k, f[2], { fade: f[3], delay: (opts?.delay ?? 0) * 1000 });
  };
}

function hookShake() {
  const w = (window as any).__world;
  if (!w || typeof w.shake !== 'function' || w.__wpShake) return;
  const orig = w.shake;
  w.shake = function (intensity: number, duration = 0.6) {
    orig.call(w, intensity, duration);
    const s = Math.min(1, 0.15 + intensity * 0.85);
    if (intensity > 0.05) feel(s, s * 0.5, duration * 1000, { fade: true });
  };
  w.__wpShake = true;
}

export function installRumble() {
  hookSfx();
  const t = window.setInterval(() => {
    hookShake();
    if (hookHeart() && (window as any).__world?.__wpShake) clearInterval(t);
  }, 1000);
  bus.on('screen:changed', () => {
    clearRumble();
    hookShake();
  });
  bus.on('pause:toggle', ({ paused }) => {
    if (paused && app.current === 'story') clearRumble();
  });
  document.addEventListener('visibilitychange', () => document.hidden && clearRumble());
}
