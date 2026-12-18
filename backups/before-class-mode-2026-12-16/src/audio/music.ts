// Recorded music tracks (licensed Badlands clips). Buffer playback with a sample-accurate, latency-compensated,
// drift-free track clock: currentTime = startOffset + (heardContextTime - scheduledStart).
import type { MusicHandle } from './types';

export interface MusicHost {
  readonly ac: AudioContext | null;
  /** audio-clock time currently reaching the listener's ears (smoothed, latency compensated) */
  heardTime(): number;
  musicOut(): AudioNode | null;
}

type Timer = { t: number; fn: () => void; done: boolean };

function safe(fn: () => void) {
  try {
    fn();
  } catch (e) {
    console.error('[audio] music callback threw', e);
  }
}

export class Track implements MusicHandle {
  private src: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;
  private buffer: AudioBuffer | null = null;
  private t0 = 0; // context time at which offset plays
  private stopAt = Infinity; // context time the track is stopped at
  private timers: Timer[] = [];
  private endFns: (() => void)[] = [];
  private last = 0;
  private wall0 = 0; // fallback wall clock start (ms)
  state: 'pending' | 'playing' | 'stopped' | 'ended' | 'clock' = 'pending';
  volume: number;

  constructor(
    private host: MusicHost,
    readonly url: string,
    private offset: number,
    private loop: boolean,
    volume: number,
    private fadeIn: number,
  ) {
    this.volume = volume;
    this.last = offset;
  }

  get duration() {
    return this.buffer?.duration ?? 0;
  }
  get playing() {
    return this.state === 'playing' || this.state === 'clock';
  }

  get currentTime(): number {
    if (this.state === 'pending') return this.offset;
    if (this.state === 'ended') return this.duration;
    if (this.state === 'clock') return this.offset + (performance.now() - this.wall0) / 1000;
    const heard = Math.min(this.host.heardTime(), this.stopAt);
    let t = this.offset + Math.max(0, heard - this.t0);
    const d = this.duration;
    if (d > 0) {
      if (this.loop) t %= d;
      else t = Math.min(t, d);
    }
    // never step backwards by tiny jitter (loop wrap is a big jump and is allowed)
    if (t < this.last && this.last - t < 0.12) t = this.last;
    this.last = t;
    return t;
  }

  /** begin playback of a decoded buffer */
  start(buffer: AudioBuffer) {
    const ac = this.host.ac;
    const out = this.host.musicOut();
    if (!ac || !out || this.state === 'stopped') return;
    this.buffer = buffer;
    const when = ac.currentTime + 0.06;
    const src = ac.createBufferSource();
    src.buffer = buffer;
    src.loop = this.loop;
    const g = ac.createGain();
    g.gain.setValueAtTime(this.fadeIn > 0 ? 0 : this.volume, when);
    if (this.fadeIn > 0) g.gain.linearRampToValueAtTime(this.volume, when + this.fadeIn);
    src.connect(g);
    g.connect(out);
    const off = Math.max(0, Math.min(this.offset, buffer.duration - 0.001));
    this.offset = off;
    src.start(when, off);
    src.onended = () => {
      if (this.state !== 'playing') return;
      this.state = 'ended';
      this.cleanup();
      this.update();
      for (const fn of this.endFns.splice(0)) safe(fn);
    };
    this.src = src;
    this.gain = g;
    this.t0 = when;
    this.last = off;
    this.state = 'playing';
  }

  /** fallback: no audio available — advance on the wall clock so visuals synced to us still progress */
  startClock() {
    if (this.state === 'stopped') return;
    this.wall0 = performance.now();
    this.state = 'clock';
  }

  fadeTo(volume: number, seconds: number) {
    try {
      this.volume = volume;
      const ac = this.host.ac;
      if (!ac || !this.gain) return;
      const p = this.gain.gain;
      const now = ac.currentTime;
      p.cancelScheduledValues(now);
      p.setValueAtTime(p.value, now);
      p.linearRampToValueAtTime(Math.max(0, volume), now + Math.max(0.01, seconds));
    } catch {
      /* never throw */
    }
  }

  stop(fadeSeconds = 0) {
    try {
      if (this.state === 'stopped' || this.state === 'ended') return;
      const wasClock = this.state === 'clock';
      const pendingBefore = this.state === 'pending';
      this.state = 'stopped';
      this.timers = [];
      const ac = this.host.ac;
      if (wasClock || pendingBefore || !ac || !this.src || !this.gain) return;
      const now = ac.currentTime;
      const f = Math.max(0.02, fadeSeconds);
      const p = this.gain.gain;
      p.cancelScheduledValues(now);
      p.setValueAtTime(p.value, now);
      p.linearRampToValueAtTime(0, now + f);
      this.stopAt = now + f;
      const src = this.src;
      src.stop(now + f + 0.02);
      setTimeout(() => this.cleanup(), (f + 0.3) * 1000);
    } catch {
      /* never throw */
    }
  }

  private cleanup() {
    try {
      this.src?.disconnect();
      this.gain?.disconnect();
    } catch {
      /* ignore */
    }
  }

  at(time: number, fn: () => void) {
    if (this.state === 'stopped') return;
    const tm: Timer = { t: time, fn, done: false };
    if (this.state !== 'pending' && this.currentTime >= time) {
      tm.done = true;
      safe(fn);
      return;
    }
    this.timers.push(tm);
  }

  onEnded(fn: () => void) {
    if (this.state === 'ended') safe(fn);
    else this.endFns.push(fn);
  }

  /** called every frame by the engine */
  update() {
    if (!this.timers.length || this.state === 'pending' || this.state === 'stopped') return;
    const now = this.currentTime;
    let fired = false;
    for (const tm of this.timers) {
      if (!tm.done && now >= tm.t) {
        tm.done = true;
        fired = true;
        safe(tm.fn);
      }
    }
    if (fired) this.timers = this.timers.filter((x) => !x.done);
  }

  get alive() {
    return this.state === 'pending' || this.state === 'playing' || this.state === 'clock';
  }
}

export class MusicPlayer {
  private bytes = new Map<string, Promise<ArrayBuffer>>();
  private decoded = new Map<string, Promise<AudioBuffer>>();
  current: Track | null = null;
  private tracks = new Set<Track>();

  constructor(private host: MusicHost) {}

  private fetchBytes(url: string): Promise<ArrayBuffer> {
    let p = this.bytes.get(url);
    if (!p) {
      p = fetch(url).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
        return r.arrayBuffer();
      });
      p.catch(() => this.bytes.delete(url));
      this.bytes.set(url, p);
    }
    return p;
  }

  /** fetch now; decode as soon as an AudioContext exists */
  preload(url: string): Promise<void> {
    if (this.host.ac) return this.load(url).then(() => undefined, () => undefined);
    return this.fetchBytes(url).then(() => undefined, () => undefined);
  }

  load(url: string): Promise<AudioBuffer> {
    const ac = this.host.ac;
    if (!ac) return Promise.reject(new Error('no audio context'));
    let p = this.decoded.get(url);
    if (!p) {
      p = this.fetchBytes(url).then((buf) => ac.decodeAudioData(buf.slice(0)));
      p.catch(() => this.decoded.delete(url));
      this.decoded.set(url, p);
    }
    return p;
  }

  /** create + (when possible) start a track. Resolves once playback is scheduled (or queued before unlock). */
  async play(url: string, opts: { volume?: number; fadeIn?: number; loop?: boolean; startAt?: number }, unlocked: boolean): Promise<Track> {
    const prev = this.current;
    const tr = new Track(this.host, url, Math.max(0, opts.startAt ?? 0), !!opts.loop, opts.volume ?? 1, Math.max(0, opts.fadeIn ?? 0));
    this.current = tr;
    this.tracks.add(tr);
    if (prev && prev.alive) prev.stop(Math.max(0.25, Math.min(1.5, opts.fadeIn ?? 0.25)));
    if (!unlocked || !this.host.ac) {
      this.fetchBytes(url).catch(() => undefined);
      return tr; // started by flushPending() after unlock
    }
    await this.begin(tr);
    return tr;
  }

  private async begin(tr: Track) {
    try {
      const buf = await this.load(tr.url);
      tr.start(buf);
    } catch (e) {
      console.warn('[audio] music failed to load, using silent clock', tr.url, e);
      tr.startClock();
    }
  }

  /** after unlock: start tracks requested earlier */
  flushPending() {
    for (const tr of this.tracks) if (tr.state === 'pending') void this.begin(tr);
  }

  stop(fade = 0) {
    this.current?.stop(fade);
  }

  update() {
    for (const tr of this.tracks) {
      tr.update();
      if (!tr.alive && tr !== this.current) this.tracks.delete(tr);
    }
  }
}
