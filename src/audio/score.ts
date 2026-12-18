// Generative adaptive score. A look-ahead step sequencer (16th-note grid on the audio clock) arranges warm folk
// instruments — Karplus-Strong harp, kalimba tines, soft pads, low string drones, a whistle lead playing the
// game's leitmotif, frame drums / taiko — per mood. Corruption detunes, flattens major colour toward minor,
// warps the whole score with tape wow, and adds FM bells + ring-mod shimmer. Mood changes land on bar lines.
import type { AdaptiveScoreState } from './types';
import { burst, chime, click, thud } from './atoms';
import { type Bank, clamp, mtof, perc, Rng, smooth01 } from './dsp';
import { type Dest, Patch, type Reaper } from './patch';

type MoodName = AdaptiveScoreState['mood'];
type Kit = 'none' | 'soft' | 'folk' | 'drive' | 'taiko';
interface Mood {
  bpm: number;
  meter: 3 | 4;
  scale: number[];
  prog: number[][];
  bpc: number; // bars per chord
  pad: number;
  bright: number;
  harp: number[]; // ladder indices per grid unit (-1 rest)
  res: 1 | 2; // 16th-steps per harp grid unit (2 = 8th notes, 1 = 16ths)
  harpKind: 'harp' | 'muted';
  harpOct: number;
  harpLvl: number;
  bass: 'drone' | 'pulse' | 'ostinato';
  perc: Kit;
  lead: number; // min intensity for lead melody (>1 = never)
  bells: number;
  kal: number;
  urgent?: boolean;
}

const ION = [0, 2, 4, 5, 7, 9, 11];
const LYD = [0, 2, 4, 6, 7, 9, 11];
const AEO = [0, 2, 3, 5, 7, 8, 10];
const PHR = [0, 1, 3, 5, 7, 8, 10];
const PHD = [0, 1, 4, 5, 7, 8, 10];
const I = [0, 4, 7], IV = [5, 9, 12], vi = [9, 12, 16], V = [7, 11, 14], bVII = [10, 14, 17];
const i_ = [0, 3, 7], bVI = [8, 12, 15], iv = [5, 8, 12], bIII = [3, 7, 10], bII = [1, 5, 8];

const MOODS: Record<MoodName, Mood> = {
  peaceful: { bpm: 68, meter: 3, scale: ION, prog: [I, IV, vi, V, I, bVII, IV, I], bpc: 1, pad: 0.2, bright: 0.3, harp: [0, 2, 4, 5, 4, 2], res: 2, harpKind: 'harp', harpOct: 0, harpLvl: 0.3, bass: 'drone', perc: 'soft', lead: 0.55, bells: 0, kal: 0.12 },
  wonder: { bpm: 76, meter: 4, scale: LYD, prog: [[0, 4, 7, 11], [2, 6, 9, 12], [9, 12, 16, 19], [7, 11, 14, 18], [0, 4, 7, 11], [2, 6, 9, 12], [4, 7, 11, 14], [9, 13, 16]], bpc: 1, pad: 0.2, bright: 0.5, harp: [0, 2, 4, 6, 5, 4, 2, 1, 0, 2, 4, 6, 7, 6, 4, 2], res: 1, harpKind: 'harp', harpOct: 1, harpLvl: 0.2, bass: 'drone', perc: 'none', lead: 0.45, bells: 0.05, kal: 0.25 },
  tense: { bpm: 92, meter: 4, scale: AEO, prog: [i_, i_, bVI, bVII, i_, i_, iv, V], bpc: 1, pad: 0.15, bright: 0.2, harp: [0, 0, 3, 0, 0, 0, 4, 0, 0, 0, 3, 0, 0, 5, 4, 3], res: 1, harpKind: 'muted', harpOct: 0, harpLvl: 0.32, bass: 'ostinato', perc: 'drive', lead: 9, bells: 0.08, kal: 0 },
  eerie: { bpm: 54, meter: 4, scale: PHR, prog: [[0, 1, 7, 15], bII, i_, [10, 13, 16]], bpc: 2, pad: 0.2, bright: 0.05, harp: [0, -1, -1, -1, -1, -1, 4, -1], res: 2, harpKind: 'harp', harpOct: 1, harpLvl: 0.16, bass: 'drone', perc: 'none', lead: 9, bells: 0.3, kal: 0 },
  triumph: { bpm: 104, meter: 4, scale: ION, prog: [I, V, vi, IV, I, V, IV, V], bpc: 1, pad: 0.22, bright: 0.65, harp: [0, 2, 4, 5, 6, 5, 4, 2], res: 2, harpKind: 'harp', harpOct: 1, harpLvl: 0.28, bass: 'pulse', perc: 'taiko', lead: 0.3, bells: 0, kal: 0.1 },
  collapse: { bpm: 126, meter: 4, scale: PHD, prog: [i_, bII, i_, bII, bVI, V, i_, V], bpc: 1, pad: 0.2, bright: 0.5, harp: [0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 4, 3, 2, 1], res: 1, harpKind: 'muted', harpOct: 0, harpLvl: 0.3, bass: 'ostinato', perc: 'taiko', lead: 9, bells: 0.22, kal: 0, urgent: true },
  grief: { bpm: 56, meter: 4, scale: AEO, prog: [i_, bVI, bIII, bVII, iv, i_, bVI, V], bpc: 1, pad: 0.22, bright: 0.15, harp: [0, -1, 2, -1, 4, -1, 2, -1], res: 2, harpKind: 'harp', harpOct: 0, harpLvl: 0.24, bass: 'drone', perc: 'none', lead: 0.25, bells: 0, kal: 0.05 },
  hope: { bpm: 72, meter: 4, scale: ION, prog: [vi, IV, I, V, vi, IV, I, [7, 12, 14]], bpc: 1, pad: 0.21, bright: 0.4, harp: [0, 2, 4, 6, 5, 4, 2, 1], res: 2, harpKind: 'harp', harpOct: 0, harpLvl: 0.28, bass: 'drone', perc: 'soft', lead: 0.35, bells: 0, kal: 0.18 },
};

// Leitmotif ("the roots remember"): scale degrees + rhythm in 8th notes for 4/4 and 3/4.
const THEME_A = [0, 1, 4, 3, 2, 1, 0, -2, 0, 1, 1];
const THEME_B = [4, 3, 4, 5, 4, 2, 1, 2, 1, -1, 0];
const RHY4 = [2, 2, 4, 2, 2, 2, 2, 2, 2, 4, 8];
const RHY3 = [2, 2, 2, 2, 1, 1, 2, 2, 2, 2, 6];

type LayerName = 'pad' | 'harp' | 'kal' | 'lead' | 'bass' | 'perc' | 'bell' | 'ring';
const TONIC = 50; // D3

interface PadVoice {
  env: GainNode;
  srcs: OscillatorNode[];
  nodes: AudioNode[];
}

export class Score {
  state: AdaptiveScoreState = { intensity: 0.3, corruption: 0, mood: 'peaceful' };
  running = false;
  private mood: MoodName = 'peaceful';
  private pending: MoodName | null = null;
  private stopAt = Infinity;
  private out: GainNode;
  private layers: Record<LayerName, GainNode>;
  private ringOsc: OscillatorNode;
  private wowDepth: GainNode;
  private flutDepth: GainNode;
  private rng = new Rng();
  private nextStep = 0;
  private step = 0;
  private bar = 0;
  private phrase = 0;
  private chordIdx = -1;
  private chord: number[] = [0, 4, 7];
  private flat = false;
  private pad: PadVoice | null = null;
  private drone: PadVoice | null = null;
  private melody = new Map<number, { midi: number; steps: number; lead: boolean }>(); // key = global step index
  private gstep = 0;
  private xfade = 3;

  constructor(private ac: BaseAudioContext, private bank: Bank, private dest: Dest, private reaper: Reaper | null) {
    const g = (v = 0) => {
      const n = ac.createGain();
      n.gain.value = v;
      return n;
    };
    this.out = g(0);
    // tape wow / flutter for corruption
    const wow = ac.createDelay(0.1);
    wow.delayTime.value = 0.015;
    const lfo = ac.createOscillator();
    lfo.frequency.value = 0.33;
    this.wowDepth = g(0);
    lfo.connect(this.wowDepth);
    this.wowDepth.connect(wow.delayTime);
    const fl = ac.createOscillator();
    fl.frequency.value = 6.3;
    this.flutDepth = g(0);
    fl.connect(this.flutDepth);
    this.flutDepth.connect(wow.delayTime);
    lfo.start();
    fl.start();
    this.out.connect(wow);
    wow.connect(dest.dry);
    if (dest.hall) {
      const h = g(0.55);
      wow.connect(h);
      h.connect(dest.hall);
    }
    this.layers = { pad: g(), harp: g(), kal: g(), lead: g(), bass: g(), perc: g(), bell: g(), ring: g() };
    for (const k of Object.keys(this.layers) as LayerName[]) this.layers[k].connect(this.out);
    // ring-mod shimmer fed from the pad layer
    const ring = g(0);
    this.ringOsc = ac.createOscillator();
    this.ringOsc.frequency.value = 520;
    this.ringOsc.connect(ring.gain);
    this.ringOsc.start();
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 700;
    this.layers.pad.connect(ring);
    ring.connect(hp);
    hp.connect(this.layers.ring);
  }

  get info() {
    const m = MOODS[this.mood];
    return { ...this.state, running: this.running, mood: this.mood, pending: this.pending, bar: this.bar, chord: this.chordIdx, flat: this.flat, bpm: m.bpm };
  }

  set(s: Partial<AdaptiveScoreState> | null, xfade = 3) {
    const now = this.ac.currentTime;
    this.xfade = Math.max(0.1, xfade);
    if (s === null) {
      if (!this.running) return;
      this.stopAt = now + this.xfade;
      this.ramp(this.out.gain, 0, this.xfade / 3);
      return;
    }
    const next: AdaptiveScoreState = { ...this.state };
    if (typeof s.intensity === 'number' && isFinite(s.intensity)) next.intensity = clamp(s.intensity, 0, 1);
    if (typeof s.corruption === 'number' && isFinite(s.corruption)) next.corruption = clamp(s.corruption, 0, 1);
    if (s.mood && MOODS[s.mood]) next.mood = s.mood;
    this.state = next;
    if (!this.running) {
      this.running = true;
      this.mood = next.mood;
      this.pending = null;
      this.nextStep = now + 0.1;
      this.step = 0;
      this.bar = 0;
      this.phrase = 0;
      this.chordIdx = -1;
      this.melody.clear();
      this.out.gain.cancelScheduledValues(now);
      this.out.gain.setValueAtTime(0, now);
    } else if (next.mood !== this.mood) this.pending = next.mood;
    else this.pending = null;
    this.stopAt = Infinity;
    this.ramp(this.out.gain, 1, this.xfade / 3);
    this.applyLevels(this.xfade / 3);
  }

  private ramp(p: AudioParam, v: number, tc: number) {
    const now = this.ac.currentTime;
    p.cancelScheduledValues(now);
    p.setValueAtTime(p.value, now);
    p.setTargetAtTime(v, now, Math.max(0.03, tc));
  }

  private applyLevels(tc: number) {
    const m = MOODS[this.pending ?? this.mood];
    const i = this.state.intensity;
    const c = this.state.corruption;
    const L = this.layers;
    this.ramp(L.pad.gain, m.pad * (0.75 + 0.35 * i), tc);
    this.ramp(L.harp.gain, m.harpLvl * (0.55 + 0.6 * i) * (1 - c * 0.25), tc);
    this.ramp(L.kal.gain, 0.3 * (1 - c * 0.5), tc);
    this.ramp(L.lead.gain, i >= m.lead ? 0.22 * (1 - c * 0.4) : 0, tc);
    this.ramp(L.bass.gain, 0.32 * (0.35 + 0.65 * smooth01((i - 0.15) / 0.4)), tc);
    this.ramp(L.perc.gain, m.perc === 'none' ? 0 : 0.5 * smooth01((i - 0.35) / 0.35), tc);
    this.ramp(L.bell.gain, 0.22, tc);
    this.ramp(L.ring.gain, c * c * 0.5, tc);
    this.ramp(this.wowDepth.gain, c * 0.0032, tc);
    this.ramp(this.flutDepth.gain, Math.max(0, c - 0.5) * 0.0006, tc);
  }

  // ------------------------------------------------------------------ scheduler
  update(now: number, horizon: number) {
    if (!this.running) return;
    if (now > this.stopAt) {
      this.running = false;
      this.releasePad('pad', now, 0.3);
      this.releasePad('drone', now, 0.3);
      return;
    }
    if (this.nextStep < now - 0.25) this.nextStep = now + 0.05; // resync after stall
    let guard = 0;
    while (this.nextStep < now + horizon && guard++ < 64) {
      const m = MOODS[this.mood];
      const stepDur = 60 / m.bpm / 4;
      try {
        this.doStep(this.nextStep, m, stepDur);
      } catch (e) {
        console.warn('[audio] score step failed', e);
      }
      this.nextStep += stepDur;
      this.gstep++;
      this.step++;
      if (this.step >= MOODS[this.mood].meter * 4) {
        this.step = 0;
        this.bar++;
      }
    }
  }

  private patch(t: number, layer: LayerName) {
    return new Patch(this.ac, this.bank, this.rng, t, { dry: this.layers[layer] });
  }
  private cents() {
    return (this.rng.next() * 2 - 1) * this.state.corruption * 32;
  }
  private fl(semi: number) {
    if (!this.flat) return semi;
    const pc = ((semi % 12) + 12) % 12;
    return pc === 4 || pc === 9 || pc === 11 ? semi - 1 : semi;
  }

  private doStep(t: number, m0: Mood, stepDur: number): void {
    // ---- bar start: mood switch / chord change / phrase plan
    if (this.step === 0) {
      if (this.pending && (this.bar % 2 === 0 || MOODS[this.pending].urgent || this.bar % 4 === 3)) {
        this.mood = this.pending;
        this.pending = null;
        this.bar = 0;
        this.chordIdx = -1;
        this.melody.clear();
        this.applyLevels(0.6);
        return this.doStep(t, MOODS[this.mood], 60 / MOODS[this.mood].bpm / 4);
      }
      const m = m0;
      if (this.bar % m.bpc === 0) this.nextChord(t, m, stepDur);
      if (this.bar % 4 === 0) this.planPhrase(m);
    }
    const m = m0;
    const i = this.state.intensity;
    const c = this.state.corruption;
    const s = this.step;
    const beat = s % 4 === 0;
    const down = s === 0;

    // ---- harp / ostinato
    const unit = m.res === 2 ? 2 : 1;
    if (s % unit === 0) {
      const idx = m.harp[(s / unit) % m.harp.length];
      if (idx >= 0 && (down || this.rng.chance(0.3 + 0.75 * i))) {
        const ladder = this.ladder(TONIC + m.harpOct * 12);
        const midi = ladder[Math.min(idx, ladder.length - 1)];
        const P = this.patch(t + this.rng.range(0, 0.006), 'harp');
        const vel = (down ? 1 : beat ? 0.8 : 0.62) * this.rng.range(0.85, 1);
        const kind = c > 0.55 && this.rng.chance((c - 0.55) * 0.8) ? 'metal' : m.harpKind;
        const dur = m.harpKind === 'muted' ? stepDur * 2.5 : undefined;
        P.out(chime(P, P.t, kind, midi + (kind === 'metal' ? 24 : 0), vel * (kind === 'metal' ? 0.18 : 0.5), dur, this.cents()));
        if (c > 0.7 && this.rng.chance((c - 0.7) * 1.2)) {
          for (let k = 1; k <= 2; k++) P.out(chime(P, P.t + k * stepDur * 0.5, m.harpKind, midi, vel * 0.3 / k, stepDur, this.cents()));
        }
        P.finish(this.reaper);
      }
    }

    // ---- melody (lead whistle or kalimba fragment)
    const note = this.melody.get(this.gstep);
    if (note) {
      if (note.lead && i >= m.lead) this.lead(t, this.fl(note.midi - TONIC) + TONIC, note.steps * stepDur);
      else if (this.rng.chance(0.55)) {
        const P = this.patch(t, 'kal');
        P.out(chime(P, t, 'tine', this.fl(note.midi - TONIC) + TONIC + 12, 0.35 * this.rng.range(0.8, 1), undefined, this.cents()));
        P.finish(this.reaper);
      }
    }

    // ---- kalimba sparkles
    if (m.kal > 0 && beat && !note && this.rng.chance(m.kal * (0.5 + i))) {
      const P = this.patch(t, 'kal');
      const pcs = this.chord.map((x) => x % 12);
      const midi = TONIC + 24 + this.rng.pick(pcs) + (this.rng.chance(0.3) ? 12 : 0);
      P.out(chime(P, t, 'tine', midi, 0.25 * this.rng.range(0.6, 1), undefined, this.cents()));
      P.finish(this.reaper);
    }

    // ---- bells (eerie / corruption)
    if (beat && this.rng.chance((m.bells + c * 0.3) * (0.5 + 0.5 * i))) {
      const P = this.patch(t, 'bell');
      const midi = TONIC + 24 + this.rng.pick(this.chord) + (c > 0.5 && this.rng.chance(0.4) ? 1 : 0);
      P.out(chime(P, t, c > 0.4 ? 'glass' : 'bell', midi, 0.3 * this.rng.range(0.5, 1), undefined, this.cents() * 1.5));
      P.finish(this.reaper);
    }

    // ---- bass
    const root = this.chord[0] % 12;
    const bassMidi = TONIC - 12 + root + (root > 7 ? -12 : 0);
    if (m.bass === 'pulse' && beat) {
      const P = this.patch(t, 'bass');
      P.out(chime(P, t, 'muted', bassMidi + 12, down ? 0.7 : 0.5, stepDur * 3, this.cents()));
      P.out(thud(P, t, mtof(bassMidi), mtof(bassMidi) * 0.98, stepDur * 3, down ? 0.35 : 0.25));
      P.finish(this.reaper);
    } else if (m.bass === 'ostinato' && s % 2 === 0) {
      const pat = [0, 0, 7, 0, 0, 0, 5, 7];
      const semi = pat[(s / 2) % pat.length];
      const P = this.patch(t, 'bass');
      const f = mtof(bassMidi + (semi === 7 ? this.fl(this.chord[2] - this.chord[0]) : semi === 5 ? 12 : 0));
      const o1 = P.osc('sawtooth', f, t, t + stepDur * 2 + 0.1, this.cents());
      const o2 = P.osc('sawtooth', f * 1.003, t, t + stepDur * 2 + 0.1);
      const lp = P.bq('lowpass', 500 + 500 * i, 1.2);
      const g = P.g(0);
      perc(g.gain, t, (s % 4 === 0 ? 0.32 : 0.22) * this.rng.range(0.9, 1), 0.006, stepDur * 1.8);
      o1.connect(lp);
      o2.connect(lp);
      P.c(lp, g);
      P.out(g);
      P.finish(this.reaper);
    }

    // ---- percussion
    this.percStep(t, m, s, i, stepDur);
  }

  private ladder(base: number) {
    const out: number[] = [];
    const pcs = [...new Set(this.chord.map((x) => ((this.fl(x) % 12) + 12) % 12))].sort((a, b) => a - b);
    for (let o = 0; o < 3; o++) for (const pc of pcs) {
      const m = base + pc + 12 * o;
      if (m >= base && m <= base + 26) out.push(m);
    }
    return out.sort((a, b) => a - b);
  }

  private nextChord(t: number, m: Mood, stepDur: number) {
    this.chordIdx = (this.chordIdx + 1) % m.prog.length;
    const c = this.state.corruption;
    const major = m.scale[2] === 4;
    this.flat = major && this.rng.chance(clamp((c - 0.3) / 0.45, 0, 1));
    this.chord = m.prog[this.chordIdx];
    const barDur = stepDur * 4 * m.meter;
    const len = barDur * m.bpc;
    // pad voicing (G3..B4) + optional colour tone
    const voiced = this.chord.map((x) => {
      let mm = 48 + (((this.fl(x) % 12) + 12) % 12);
      while (mm < 55) mm += 12;
      return mm;
    });
    if (m.bright > 0.35) voiced.push(TONIC + 24 + ((this.fl(this.chord[0]) + 2) % 12));
    this.releasePad('pad', t, 1.6);
    this.pad = this.padVoice(t, voiced, len, m, 'pad');
    const root = this.chord[0] % 12;
    const bm = TONIC - 12 + root + (root > 7 ? -12 : 0);
    if (m.bass === 'drone' || this.chordIdx % 2 === 0 || m.bpc > 1) {
      this.releasePad('drone', t, 2);
      this.drone = this.padVoice(t, m.bass === 'drone' ? [bm, bm + 7] : [bm], len * (m.bass === 'drone' ? 1 : 2), m, 'bass');
    }
    this.ringOsc.frequency.setValueAtTime(mtof(TONIC + 24 + root) * 1.414, t);
  }

  private padVoice(t: number, midis: number[], len: number, m: Mood, layer: 'pad' | 'bass'): PadVoice {
    const ac = this.ac;
    const nodes: AudioNode[] = [];
    const srcs: OscillatorNode[] = [];
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    const i = this.state.intensity;
    const cutoff = layer === 'bass' ? 260 + 200 * i : 500 + m.bright * 1800 + i * 900;
    lp.frequency.setValueAtTime(cutoff * 0.6, t);
    lp.frequency.linearRampToValueAtTime(cutoff, t + Math.min(2, len * 0.5));
    lp.Q.value = 0.7;
    const env = ac.createGain();
    env.gain.setValueAtTime(0, t);
    const atk = layer === 'bass' ? 1.2 : Math.min(1.8, len * 0.4);
    env.gain.linearRampToValueAtTime(layer === 'bass' ? 0.5 : 0.32, t + atk);
    nodes.push(lp, env);
    for (const mm of midis) {
      const f = mtof(mm);
      const types: OscillatorType[] = layer === 'bass' ? ['sawtooth', 'sawtooth'] : ['sawtooth', 'triangle', 'sawtooth'];
      types.forEach((ty, k) => {
        const o = ac.createOscillator();
        o.type = ty;
        o.frequency.value = f;
        o.detune.value = (k - 1) * 7 + this.cents();
        const g = ac.createGain();
        g.gain.value = (ty === 'triangle' ? 0.6 : 0.25) / midis.length;
        o.connect(g);
        g.connect(lp);
        o.start(t);
        o.stop(t + 120);
        srcs.push(o);
        nodes.push(o, g);
      });
    }
    lp.connect(env);
    env.connect(this.layers[layer]);
    return { env, srcs, nodes };
  }

  private releasePad(which: 'pad' | 'drone', t: number, r: number) {
    const v = which === 'pad' ? this.pad : this.drone;
    if (!v) return;
    const p = v.env.gain;
    p.cancelScheduledValues(t);
    p.setTargetAtTime(0, t, r / 4);
    for (const s of v.srcs) {
      try {
        s.stop(t + r + 0.2);
      } catch {
        /* ignore */
      }
    }
    if (this.reaper) this.reaper.add(v.nodes, t + r + 0.5);
    if (which === 'pad') this.pad = null;
    else this.drone = null;
  }

  private planPhrase(m: Mood) {
    this.phrase++;
    const slot = this.phrase % 4;
    if (slot === 0) return; // breathing room
    const pitches = slot === 2 ? THEME_B : THEME_A;
    const rhy = m.meter === 3 ? RHY3 : RHY4;
    let st = this.gstep;
    const useLead = this.state.intensity >= m.lead;
    pitches.forEach((deg, k) => {
      const oct = Math.floor(deg / 7);
      const idx = ((deg % 7) + 7) % 7;
      const midi = TONIC + 12 + oct * 12 + m.scale[idx];
      const steps = rhy[k] * 2;
      // fragment only when not leading: first 4 notes
      if (useLead || k < 4) this.melody.set(st, { midi, steps, lead: useLead });
      st += steps;
    });
  }

  private lead(t: number, midi: number, dur: number) {
    const P = this.patch(t, 'lead');
    const f = mtof(midi);
    const d = Math.max(0.15, dur * 0.95);
    const o = P.osc('sine', f, t, t + d + 0.2, this.cents());
    const o2 = P.osc('triangle', f, t, t + d + 0.2, this.cents() + 4);
    const vib = P.osc('sine', 5.2, t, t + d + 0.2);
    const vg = P.g(0);
    vg.gain.setValueAtTime(0, t);
    vg.gain.linearRampToValueAtTime(14, t + Math.min(0.6, d));
    P.c(vib, vg);
    vg.connect(o.detune);
    vg.connect(o2.detune);
    const g = P.g(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.05);
    g.gain.setValueAtTime(0.42, t + Math.max(0.06, d - 0.1));
    g.gain.linearRampToValueAtTime(0, t + d + 0.12);
    const g2 = P.g(0.3);
    o.connect(g);
    o2.connect(g2);
    g2.connect(g);
    const br = burst(P, t, { color: 'white', type: 'bandpass', f: f * 2, Q: 3, a: 0.04, d: Math.min(0.4, d), lvl: 0.12 });
    br.connect(g);
    P.out(g);
    P.finish(this.reaper);
  }

  private percStep(t: number, m: Mood, s: number, i: number, stepDur: number) {
    if (m.perc === 'none') return;
    const barSteps = m.meter * 4;
    const P = this.patch(t + this.rng.range(0, 0.004), 'perc');
    let used = false;
    const frame = (lvl: number) => {
      P.out(thud(P, P.t, 105, 62, 0.28, lvl));
      P.out(burst(P, P.t, { color: 'pink', type: 'bandpass', f: 240, Q: 1.2, a: 0.002, d: 0.14, lvl: lvl * 0.5 }));
      used = true;
    };
    const shaker = (lvl: number) => {
      P.out(burst(P, P.t, { color: 'white', type: 'bandpass', f: 7000, Q: 1, a: 0.012, d: 0.05, lvl }));
      used = true;
    };
    const taiko = (lvl: number) => {
      P.out(thud(P, P.t, 80, 42, 0.6, lvl));
      P.out(burst(P, P.t, { color: 'brown', type: 'lowpass', f: 300, a: 0.002, d: 0.45, lvl: lvl * 0.8 }));
      P.out(click(P, P.t, 1800, lvl * 0.2, 0.01));
      used = true;
    };
    switch (m.perc) {
      case 'soft':
        if (s === 0) frame(0.5);
        if (i > 0.6 && s % 4 === 2) shaker(0.1);
        break;
      case 'folk':
        if (s === 0 || (m.meter === 4 && s === 8)) frame(0.55);
        if (s % 4 === 2) shaker(0.12);
        break;
      case 'drive':
        if (s === 0 || s === 8) frame(0.55);
        if (s % 2 === 0 && s !== 0 && s !== 8) {
          P.out(thud(P, P.t, 70, 55, 0.12, 0.25));
          used = true;
        }
        if (i > 0.5) {
          P.out(click(P, P.t, 6000, s % 4 === 0 ? 0.14 : 0.07, 0.012, 'highpass'));
          used = true;
        }
        break;
      case 'taiko':
        if (s === 0 || s === 8) taiko(0.75);
        else if (s === 6 || (i > 0.7 && s === 14)) taiko(0.5);
        if (i > 0.75 && this.bar % 2 === 1 && s >= barSteps - 4) frame(0.3 + (s - barSteps + 4) * 0.08);
        if (s % 2 === 0) shaker(0.08 + 0.06 * i);
        break;
    }
    if (used) P.finish(this.reaper);
  }
}
