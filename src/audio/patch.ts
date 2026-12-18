// Patch: a tiny sound-building context. Every procedural sound (SFX voice, ambience event, score note) is built
// inside a Patch, which owns its terminal outputs (dry / env-reverb send / hall-reverb send), tracks when its
// last source stops and hands its terminals to the Reaper for disconnection afterwards.
import { type Bank, type NoiseColor, type NoteKind, Rng } from './dsp';

export interface Dest {
  dry: AudioNode;
  env?: AudioNode;
  hall?: AudioNode;
}

/** Disconnects finished nodes on the audio clock (driven by the engine's scheduler tick). */
export class Reaper {
  private q: { at: number; nodes: AudioNode[] }[] = [];
  add(nodes: AudioNode[], at: number) {
    this.q.push({ at, nodes });
  }
  run(now: number) {
    if (!this.q.length) return;
    const keep: typeof this.q = [];
    for (const item of this.q) {
      if (item.at > now) keep.push(item);
      else
        for (const n of item.nodes) {
          try {
            n.disconnect();
          } catch {
            /* already gone */
          }
        }
    }
    this.q = keep;
  }
  get size() {
    return this.q.length;
  }
}

export interface Mix {
  d?: number; // dry
  e?: number; // environment reverb send
  h?: number; // hall reverb send
}

export class Patch {
  end: number;
  private dryT?: GainNode;
  private envT?: GainNode;
  private hallT?: GainNode;

  constructor(
    readonly ac: BaseAudioContext,
    readonly bank: Bank,
    readonly rng: Rng,
    readonly t: number,
    readonly dest: Dest,
    /** pitch multiplier for this voice */
    readonly p = 1,
  ) {
    this.end = t;
  }

  // ---- randomness
  r(a: number, b: number) {
    return this.rng.range(a, b);
  }
  ch(p: number) {
    return this.rng.chance(p);
  }
  pick<T>(a: readonly T[]): T {
    return this.rng.pick(a);
  }
  /** frequency scaled by the voice pitch */
  f(hz: number) {
    return hz * this.p;
  }
  track(t: number) {
    if (t > this.end) this.end = t;
  }

  // ---- nodes
  osc(type: OscillatorType, f: number, t0: number, t1: number, detune = 0): OscillatorNode {
    const o = this.ac.createOscillator();
    o.type = type;
    o.frequency.value = f;
    if (detune) o.detune.value = detune;
    o.start(t0);
    o.stop(t1);
    this.track(t1);
    return o;
  }
  noise(color: NoiseColor, t0: number, t1: number, rate = 1, stereo = false): AudioBufferSourceNode {
    const b = this.bank.noise(color, stereo);
    const s = this.ac.createBufferSource();
    s.buffer = b;
    s.loop = true;
    s.playbackRate.value = rate;
    s.start(t0, this.rng.range(0, b.duration * 0.95));
    s.stop(t1);
    this.track(t1);
    return s;
  }
  /** play a pre-rendered instrument note; returns the source (detune param available) */
  note(kind: NoteKind, midi: number, t0: number, dur?: number, cents = 0): AudioBufferSourceNode {
    const nb = this.bank.note(kind, midi);
    const s = this.ac.createBufferSource();
    s.buffer = nb.buf;
    s.playbackRate.value = nb.rate * Math.pow(2, (midi - Math.round(midi)) / 12);
    if (cents) s.detune.value = cents;
    const len = nb.buf.duration / s.playbackRate.value;
    const d = dur === undefined ? len : Math.min(dur, len);
    s.start(t0);
    s.stop(t0 + d + 0.01);
    this.track(t0 + d + 0.01);
    return s;
  }
  g(v = 0): GainNode {
    const g = this.ac.createGain();
    g.gain.value = v;
    return g;
  }
  bq(type: BiquadFilterType, f: number, Q = 0.707, gain = 0): BiquadFilterNode {
    const b = this.ac.createBiquadFilter();
    b.type = type;
    b.frequency.value = Math.min(f, this.ac.sampleRate * 0.45);
    b.Q.value = Q;
    if (gain) b.gain.value = gain;
    return b;
  }
  ws(c: Float32Array): WaveShaperNode {
    const w = this.ac.createWaveShaper();
    w.curve = c as Float32Array<ArrayBuffer>;
    w.oversample = '2x';
    return w;
  }
  pan(x: number): StereoPannerNode {
    const p = this.ac.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, x));
    return p;
  }
  /** connect a → b → c …; returns the last node */
  c(...nodes: AudioNode[]): AudioNode {
    for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
    return nodes[nodes.length - 1];
  }

  // ---- routing
  private term(kind: 'dry' | 'env' | 'hall'): GainNode | null {
    if (kind === 'dry') {
      if (!this.dryT) {
        this.dryT = this.g(1);
        this.dryT.connect(this.dest.dry);
      }
      return this.dryT;
    }
    const target = kind === 'env' ? this.dest.env : this.dest.hall;
    if (!target) return null;
    if (kind === 'env') {
      if (!this.envT) {
        this.envT = this.g(1);
        this.envT.connect(target);
      }
      return this.envT;
    }
    if (!this.hallT) {
      this.hallT = this.g(1);
      this.hallT.connect(target);
    }
    return this.hallT;
  }
  private send(node: AudioNode, kind: 'dry' | 'env' | 'hall', amt: number) {
    if (amt <= 0) return;
    const t = this.term(kind);
    if (!t) return;
    if (amt === 1) node.connect(t);
    else {
      const g = this.g(amt);
      node.connect(g);
      g.connect(t);
    }
  }
  out(node: AudioNode, amt = 1) {
    this.send(node, 'dry', amt);
  }
  env(node: AudioNode, amt: number) {
    this.send(node, 'env', amt);
  }
  hall(node: AudioNode, amt: number) {
    this.send(node, 'hall', amt);
  }
  mix(node: AudioNode, m: Mix = { d: 1 }) {
    this.send(node, 'dry', m.d ?? 1);
    if (m.e) this.send(node, 'env', m.e);
    if (m.h) this.send(node, 'hall', m.h);
  }
  /** place a sound in the distance: lowpass + pan + more reverb. dist 0 (close) .. 1 (far) */
  place(node: AudioNode, dist: number, pan = 0, wet = 1) {
    const lp = this.bq('lowpass', 16000 * Math.pow(1 - dist, 2.2) + 1200, 0.5);
    const pn = this.pan(pan);
    node.connect(lp);
    lp.connect(pn);
    this.send(pn, 'dry', 1 - dist * 0.8);
    this.send(pn, 'env', (0.2 + dist * 0.7) * wet);
  }

  /** hand the terminals to the reaper once everything has stopped */
  finish(reaper: Reaper | null, tail = 0.15) {
    const nodes = [this.dryT, this.envT, this.hallT].filter(Boolean) as AudioNode[];
    if (reaper && nodes.length) reaper.add(nodes, this.end + tail);
    return this.end;
  }
}

export { Rng };
