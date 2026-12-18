// AUDIO SYSTEM — WebAudio engine implementing the AudioSystem contract (src/audio/types.ts).
// Mixer + reverbs, recorded music with a sample-accurate clock, procedural SFX / ambience / adaptive score /
// heartbeat. Requests made before unlock() are queued (state) or dropped (one-shot SFX). Never throws.
import type { AdaptiveScoreState, AmbienceProfile, AudioSystem, MusicHandle, SfxName, SfxOptions } from './types';
import type * as THREE from 'three';
import { Ambience, ENV_OF } from './ambience';
import { Bank, clamp, Rng } from './dsp';
import { HeartbeatLayer } from './heartbeat';
import { Mixer } from './mixer';
import { MusicPlayer } from './music';
import { Patch, Reaper } from './patch';
import { Score } from './score';
import { RECIPES } from './sfx';
import { bus } from '../core/events';
import { save } from '../core/save';
export type * from './types';

const LOOKAHEAD = 0.25; // seconds scheduled ahead by score / ambience / heartbeat
const MAX_VOICES = 48;

interface ActiveVoice {
  name: SfxName;
  end: number;
  out: GainNode;
  nodes: AudioNode[];
}

function tryRun<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch (e) {
    console.warn('[audio]', e);
    return fallback;
  }
}

class AudioEngine implements AudioSystem {
  ctx: AudioContext | null = null;
  private _unlocked = false;
  bank: Bank | null = null;
  mixer: Mixer | null = null;
  private music: MusicPlayer;
  private amb: Ambience | null = null;
  score: Score | null = null;
  heart: HeartbeatLayer | null = null;
  private reaper = new Reaper();
  private voices: ActiveVoice[] = [];
  private lastPlay = new Map<SfxName, number>();
  private rng = new Rng();
  private camera: THREE.Camera | null = null;
  private listenerPos = { x: 0, y: 0, z: 0 };
  private ducks: { amount: number; until: number }[] = [];
  private duckLevel = 1;
  private autoDucks: { amount: number; until: number }[] = [];
  private autoDuckLevel = 1;
  private raf = 0;
  private interval = 0;
  private hbVol = 0;
  // queued state (applied at unlock)
  private q: {
    ambience?: [AmbienceProfile, number];
    score?: [Partial<AdaptiveScoreState> | null, number];
    heart?: [number, number];
    volumes?: { master?: number; music?: number; sfx?: number };
  } = {};
  // clock smoothing for music sync
  private clkOffset = NaN;

  constructor() {
    const self = this;
    this.music = new MusicPlayer({
      get ac() {
        return self.ctx;
      },
      heardTime: () => this.heardTime(),
      musicOut: () => this.mixer?.groups.music.dry ?? null,
    });
    try {
      bus.on('settings:changed', ({ key }) => {
        if (key === 'masterVolume' || key === 'musicVolume' || key === 'sfxVolume') this.applySavedVolumes();
      });
    } catch {
      /* ignore */
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => this.onVisibility());
      const resume = () => {
        if (this.ctx && this.ctx.state === 'suspended' && document.visibilityState === 'visible') void this.unlock();
      };
      for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(ev, resume, { capture: true, passive: true });
    }
  }

  get unlocked() {
    return this._unlocked;
  }

  // ------------------------------------------------------------------ lifecycle
  private init(): boolean {
    if (this.ctx) return true;
    try {
      const AC: typeof AudioContext | undefined = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AC) return false;
      const ctx = new AC({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.bank = new Bank(ctx.sampleRate);
      this.mixer = new Mixer(ctx, this.bank);
      void this.mixer.loadIRs();
      this.amb = new Ambience(ctx, this.bank, { dry: this.mixer.groups.amb.dry, env: this.mixer.groups.amb.env }, this.reaper);
      this.score = new Score(ctx, this.bank, { dry: this.mixer.groups.score.dry, hall: this.mixer.groups.score.hall }, this.reaper);
      this.heart = new HeartbeatLayer(ctx, this.bank, { dry: this.mixer.groups.heart.dry }, this.reaper, (t, v) => this.onHeartBeat(t, v));
      ctx.onstatechange = () => {
        if (ctx.state === 'running' && !this._unlocked) this.onUnlocked();
      };
      this.applySavedVolumes();
      return true;
    } catch (e) {
      console.warn('[audio] init failed', e);
      return false;
    }
  }

  async unlock(): Promise<void> {
    try {
      if (!this.init() || !this.ctx) return;
      const ctx = this.ctx;
      if (ctx.state !== 'running') {
        await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 1200))]);
      }
      // iOS: kick the output with a silent buffer from inside the gesture
      try {
        const b = ctx.createBuffer(1, 1, ctx.sampleRate);
        const s = ctx.createBufferSource();
        s.buffer = b;
        s.connect(ctx.destination);
        s.start();
      } catch {
        /* ignore */
      }
      if ((ctx.state as string) === 'running' && !this._unlocked) this.onUnlocked();
    } catch (e) {
      console.warn('[audio] unlock failed', e);
    }
  }

  private onUnlocked() {
    if (this._unlocked || !this.ctx) return;
    this._unlocked = true;
    const q = this.q;
    this.q = {};
    if (q.volumes) this.mixer?.setUser(q.volumes, 0);
    if (q.ambience) this.setAmbience(...q.ambience);
    if (q.score) this.setScore(...q.score);
    if (q.heart) this.setHeartbeat(...q.heart);
    this.music.flushPending();
    this.startLoops();
    // warm the instrument cache in idle time
    const warm = [50, 55, 57, 59, 62, 64, 66, 69, 71, 74, 76, 78, 81, 86];
    let k = 0;
    const idle = (cb: () => void) => ((window as any).requestIdleCallback ? (window as any).requestIdleCallback(cb) : setTimeout(cb, 30));
    const step = () => {
      if (!this.bank || k >= warm.length) return;
      this.bank.note('harp', warm[k]);
      this.bank.note('tine', warm[k] + 12);
      k++;
      idle(step);
    };
    idle(step);
  }

  private startLoops() {
    if (this.interval) return;
    this.interval = window.setInterval(() => this.schedule(), 25);
    const frame = () => {
      this.raf = requestAnimationFrame(frame);
      this.frame();
    };
    this.raf = requestAnimationFrame(frame);
  }

  private onVisibility() {
    const ctx = this.ctx;
    if (!ctx || !this._unlocked) return;
    if (document.visibilityState === 'hidden') void ctx.suspend().catch(() => undefined);
    else void ctx.resume().catch(() => undefined);
  }

  private applySavedVolumes() {
    try {
      const s = save.settings;
      this.setVolumes({ master: s.masterVolume, music: s.musicVolume, sfx: s.sfxVolume });
    } catch {
      /* ignore */
    }
  }

  // ------------------------------------------------------------------ clocks
  /** audio-clock time currently being heard (smoothed, output-latency compensated) */
  heardTime(): number {
    const ctx = this.ctx;
    if (!ctx) return 0;
    const now = ctx.currentTime;
    const perfNow = performance.now() / 1000;
    let raw = now - ((ctx as any).outputLatency || ctx.baseLatency || 0);
    if (ctx.state === 'running' && typeof ctx.getOutputTimestamp === 'function') {
      const ts = ctx.getOutputTimestamp();
      if (ts.contextTime && ts.performanceTime) raw = ts.contextTime + (performance.now() - ts.performanceTime) / 1000;
    } else {
      this.clkOffset = NaN;
      return Math.max(0, raw);
    }
    const off = raw - perfNow;
    if (!isFinite(this.clkOffset) || Math.abs(off - this.clkOffset) > 0.05) this.clkOffset = off;
    else this.clkOffset += (off - this.clkOffset) * 0.05;
    let t = perfNow + this.clkOffset;
    if (t > now + 0.02) t = now;
    return Math.max(0, t);
  }

  /** scheduler tick: score / ambience / heartbeat look-ahead + node reaping + duck release */
  private schedule() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    tryRun(() => {
      this.score?.update(now, LOOKAHEAD);
      this.amb?.update(now, LOOKAHEAD);
      this.heart?.update(now, LOOKAHEAD);
      this.reaper.run(now);
      if (this.voices.length) {
        const keep: ActiveVoice[] = [];
        for (const v of this.voices) {
          if (v.end + 0.25 < now) for (const n of v.nodes) tryRun(() => n.disconnect(), undefined);
          else keep.push(v);
        }
        this.voices = keep;
      }
      this.updateDucks(now);
    }, undefined);
  }

  private frame() {
    tryRun(() => {
      this.music.update();
      this.schedule();
      this.updateListener();
    }, undefined);
  }

  // ------------------------------------------------------------------ music
  async playMusic(url: string, opts: { volume?: number; fadeIn?: number; loop?: boolean; startAt?: number } = {}): Promise<MusicHandle> {
    try {
      if (this._unlocked) this.startLoops();
      return await this.music.play(url, opts, this._unlocked && !!this.ctx);
    } catch (e) {
      console.warn('[audio] playMusic failed', e);
      const dummy = await this.music.play(url, opts, false).catch(() => null);
      return dummy ?? (null as unknown as MusicHandle);
    }
  }
  preload(url: string): Promise<void> {
    return tryRun(() => this.music.preload(url), Promise.resolve());
  }
  stopMusic(fadeSeconds = 0) {
    tryRun(() => this.music.stop(fadeSeconds), undefined);
  }

  // ------------------------------------------------------------------ SFX
  sfx(name: SfxName, opts: SfxOptions = {}) {
    tryRun(() => this.playSfx(name, opts), undefined);
  }

  private playSfx(name: SfxName, opts: SfxOptions) {
    const ctx = this.ctx;
    const mx = this.mixer;
    const bank = this.bank;
    if (!ctx || !mx || !bank || !this._unlocked || ctx.state !== 'running') return;
    const rec = RECIPES[name];
    if (!rec) return;
    const now = ctx.currentTime;
    const t = now + 0.008 + Math.max(0, opts.delay ?? 0);
    // rate limiting / polyphony
    const gap = (rec.gap ?? 15) / 1000;
    const last = this.lastPlay.get(name);
    if (last !== undefined && Math.abs(t - last) < gap) return;
    this.lastPlay.set(name, t);
    const same = this.voices.filter((v) => v.name === name && v.end > now);
    if (same.length >= (rec.poly ?? 6)) this.kill(same[0], now);
    if (this.voices.length >= MAX_VOICES) this.kill(this.voices[0], now);

    const vol = clamp(opts.volume ?? 1, 0, 2) * (rec.lvl ?? 1);
    if (vol <= 0.0001) return;
    const exact = !!opts.exact;
    const rng = exact ? new Rng(name.length * 7919 + name.charCodeAt(0)) : this.rng;
    const vary = exact ? 0 : rec.vary ?? 0.5;
    const pitch = clamp(opts.pitch ?? 1, 0.25, 4) * Math.pow(2, (rng.range(-1, 1) * vary) / 12);

    const out = ctx.createGain();
    out.gain.value = vol;
    const nodes: AudioNode[] = [out];
    const envIn = ctx.createGain();
    const hallIn = ctx.createGain();
    nodes.push(envIn, hallIn);
    let wetScale = 1;
    if (opts.position && this.camera) {
      const p = ctx.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = rec.ref ?? 6;
      p.maxDistance = 1000;
      p.rolloffFactor = 1;
      const { x, y, z } = opts.position;
      if (p.positionX) {
        p.positionX.value = x;
        p.positionY.value = y;
        p.positionZ.value = z;
      } else (p as any).setPosition(x, y, z);
      const L = this.listenerPos;
      const d = Math.hypot(x - L.x, y - L.y, z - L.z);
      wetScale = clamp((rec.ref ?? 6) / Math.max(rec.ref ?? 6, d), 0.15, 1) ** 0.5;
      out.connect(p);
      p.connect(mx.groups.sfx.dry);
      nodes.push(p);
    } else if (opts.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(opts.pan, -1, 1);
      out.connect(p);
      p.connect(mx.groups.sfx.dry);
      nodes.push(p);
    } else out.connect(mx.groups.sfx.dry);
    envIn.gain.value = vol * wetScale;
    hallIn.gain.value = vol * wetScale;
    envIn.connect(mx.groups.sfx.env);
    hallIn.connect(mx.groups.sfx.hall);

    const P = new Patch(ctx, bank, rng, t, { dry: out, env: envIn, hall: hallIn }, pitch);
    rec.fn(P);
    const end = P.finish(this.reaper, 0.1);
    this.voices.push({ name, end, out, nodes });
    if (rec.duck) this.autoDuck(rec.duck[0] * Math.min(1, vol), rec.duck[1]);
  }

  private kill(v: ActiveVoice, now: number) {
    tryRun(() => {
      v.out.gain.cancelScheduledValues(now);
      v.out.gain.setValueAtTime(v.out.gain.value, now);
      v.out.gain.linearRampToValueAtTime(0, now + 0.04);
    }, undefined);
    v.end = Math.min(v.end, now + 0.05);
  }

  // ------------------------------------------------------------------ ambience / score / heartbeat
  setAmbience(profile: AmbienceProfile, crossfadeSeconds = 3) {
    tryRun(() => {
      if (!this._unlocked || !this.amb || !this.mixer) {
        this.q.ambience = [profile, crossfadeSeconds];
        return;
      }
      const env = ENV_OF[profile];
      if (env) this.mixer.setEnv(env, crossfadeSeconds);
      this.amb.set(profile, crossfadeSeconds);
    }, undefined);
  }

  setScore(state: Partial<AdaptiveScoreState> | null, crossfadeSeconds = 3) {
    tryRun(() => {
      if (!this._unlocked || !this.score) {
        if (state === null) this.q.score = [null, crossfadeSeconds];
        else {
          const prev = this.q.score?.[0];
          this.q.score = [{ ...(prev ?? {}), ...state }, crossfadeSeconds];
        }
        return;
      }
      this.score.set(state, crossfadeSeconds);
    }, undefined);
  }

  setHeartbeat(bpm: number, volume: number) {
    tryRun(() => {
      if (!this._unlocked || !this.heart || !this.mixer) {
        this.q.heart = [bpm, volume];
        return;
      }
      this.heart.set(bpm, volume);
      this.hbVol = clamp(volume, 0, 1);
      this.mixer.setMuffle(clamp((this.hbVol - 0.35) / 0.65, 0, 1) * 0.85);
    }, undefined);
  }

  private onHeartBeat(t: number, vol: number) {
    const depth = clamp((vol - 0.4) / 0.6, 0, 1) * 0.35;
    this.mixer?.pumpAt(t, depth);
  }

  // ------------------------------------------------------------------ ducking / volumes / listener
  duck(amount: number, seconds = 1.5) {
    tryRun(() => {
      const ctx = this.ctx;
      if (!ctx) return;
      const now = ctx.currentTime;
      if (!(amount > 0)) {
        this.ducks = [];
      } else this.ducks.push({ amount: clamp(amount, 0, 1), until: now + Math.max(0.05, seconds) });
      this.updateDucks(now, true);
    }, undefined);
  }

  private autoDuck(amount: number, seconds: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.autoDucks.push({ amount, until: ctx.currentTime + seconds });
    this.updateDucks(ctx.currentTime, true);
  }

  private updateDucks(now: number, force = false) {
    const mx = this.mixer;
    if (!mx) return;
    this.ducks = this.ducks.filter((d) => d.until > now);
    this.autoDucks = this.autoDucks.filter((d) => d.until > now);
    const a = this.ducks.reduce((m, d) => Math.max(m, d.amount), 0);
    const b = this.autoDucks.reduce((m, d) => Math.max(m, d.amount), 0);
    const target = 1 - a;
    const target2 = (1 - a) * (1 - b);
    if (force || Math.abs(target - this.duckLevel) > 1e-3) {
      mx.duckTo(target, target < this.duckLevel ? 0.05 : 0.3, ['music']);
      this.duckLevel = target;
    }
    if (force || Math.abs(target2 - this.autoDuckLevel) > 1e-3) {
      mx.duckTo(target2, target2 < this.autoDuckLevel ? 0.05 : 0.35, ['score', 'amb']);
      this.autoDuckLevel = target2;
    }
  }

  setVolumes(v: { master?: number; music?: number; sfx?: number }) {
    tryRun(() => {
      if (!this.mixer) {
        this.q.volumes = { ...(this.q.volumes ?? {}), ...v };
        return;
      }
      this.mixer.setUser(v);
    }, undefined);
  }

  setListener(camera: THREE.Camera | null) {
    this.camera = camera;
    if (!camera) tryRun(() => this.writeListener(0, 0, 0, 0, 0, -1, 0, 1, 0), undefined);
  }

  private updateListener() {
    const cam = this.camera;
    if (!cam || !this.ctx) return;
    const e = cam.matrixWorld.elements;
    let fx = -e[8], fy = -e[9], fz = -e[10];
    const fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl; fy /= fl; fz /= fl;
    let ux = e[4], uy = e[5], uz = e[6];
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    this.writeListener(e[12], e[13], e[14], fx, fy, fz, ux, uy, uz);
  }

  private writeListener(x: number, y: number, z: number, fx: number, fy: number, fz: number, ux: number, uy: number, uz: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.listenerPos = { x, y, z };
    const L = ctx.listener;
    if (L.positionX) {
      const t = ctx.currentTime;
      const s = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, 0.015);
      s(L.positionX, x); s(L.positionY, y); s(L.positionZ, z);
      s(L.forwardX, fx); s(L.forwardY, fy); s(L.forwardZ, fz);
      s(L.upX, ux); s(L.upY, uy); s(L.upZ, uz);
    } else {
      (L as any).setPosition(x, y, z);
      (L as any).setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }

  // ------------------------------------------------------------------ debug helpers (sandbox)
  get debug() {
    return {
      analyser: this.mixer?.analyser ?? null,
      voices: this.voices.length,
      reaper: this.reaper.size,
      score: this.score?.info ?? null,
      ambience: this.amb?.profile ?? 'silence',
      heart: this.heart?.state ?? null,
      heardTime: this.heardTime(),
      sfxNames: Object.keys(RECIPES) as SfxName[],
    };
  }

  /** Render one SFX offline and return level stats (for level balancing). */
  async analyzeSfx(name: SfxName, seconds = 6): Promise<{ name: SfxName; dur: number; peak: number; rms: number; clip: number }> {
    const sr = 48000;
    const oac = new OfflineAudioContext(2, Math.floor(sr * seconds), sr);
    const bank = this.bank && this.bank.sr === sr ? this.bank : (this._offBank ??= new Bank(sr));
    const sum = oac.createGain();
    sum.gain.value = RECIPES[name].lvl ?? 1;
    sum.connect(oac.destination);
    const sink = oac.createGain(); // reverb sends are not measured (diffuse, lower peak)
    const P = new Patch(oac, bank, new Rng(1), 0.01, { dry: sum, env: sink, hall: sink }, 1);
    RECIPES[name].fn(P);
    const buf = await oac.startRendering();
    let peak = 0, sq = 0, clip = 0, lastLoud = 0;
    const n = buf.length;
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < n; i++) {
        const a = Math.abs(d[i]);
        if (a > peak) peak = a;
        if (a > 1) clip++;
        if (a > 0.003 && i > lastLoud) lastLoud = i;
        sq += d[i] * d[i];
      }
    }
    const dur = lastLoud / sr;
    const rms = Math.sqrt(sq / (2 * Math.max(1, Math.floor(dur * sr))));
    return { name, dur: +dur.toFixed(2), peak: +peak.toFixed(3), rms: +rms.toFixed(4), clip };
  }
  private _offBank?: Bank;
}

const engine = new AudioEngine();
export const audio: AudioSystem = engine;
/** sandbox / debugging access to internals (not part of the contract) */
export const audioDebug = engine;
