// Mixer graph:
//   groups (music, score, amb, sfx, heart) → [dry → (worldLP for score/amb) → master] + [hall send] + [env send]
//   master → highpass → glue compressor → limiter → analyser → destination
// Each group's dry/send gains are driven by ONE control signal (ConstantSource → vol → duck → pump) so volume,
// ducking and heartbeat "pumping" apply identically to the dry signal and its reverb sends.
import { type Bank } from './dsp';

export type GroupName = 'music' | 'score' | 'amb' | 'sfx' | 'heart';
export type EnvName = 'forest' | 'cave' | 'canyon';

const BASE: Record<GroupName, number> = { music: 1, score: 0.85, amb: 0.9, sfx: 1, heart: 1 };

export class Group {
  readonly dry: GainNode;
  readonly hall: GainNode;
  readonly env: GainNode;
  readonly vol: GainNode;
  readonly duck: GainNode;
  readonly pump: GainNode;
  constructor(ac: BaseAudioContext, ctl: AudioNode, dryDest: AudioNode, hallDest: AudioNode, envDest: AudioNode) {
    this.vol = ac.createGain();
    this.duck = ac.createGain();
    this.pump = ac.createGain();
    ctl.connect(this.vol);
    this.vol.connect(this.duck);
    this.duck.connect(this.pump);
    this.dry = ac.createGain();
    this.hall = ac.createGain();
    this.env = ac.createGain();
    for (const g of [this.dry, this.hall, this.env]) {
      g.gain.value = 0;
      this.pump.connect(g.gain);
    }
    this.dry.connect(dryDest);
    this.hall.connect(hallDest);
    this.env.connect(envDest);
  }
  /** destination object for Patches */
  get dest() {
    return { dry: this.dry, hall: this.hall, env: this.env };
  }
}

export class Mixer {
  readonly master: GainNode;
  readonly analyser: AnalyserNode;
  readonly groups: Record<GroupName, Group>;
  readonly worldLP: BiquadFilterNode;
  private hallConv: ConvolverNode;
  private envConv: Record<EnvName, ConvolverNode>;
  private envGain: Record<EnvName, GainNode>;
  private ctl: ConstantSourceNode;
  env: EnvName = 'forest';
  private user = { master: 0.9, music: 0.8, sfx: 0.9 };

  constructor(readonly ac: BaseAudioContext, readonly bank: Bank, dest: AudioNode = ac.destination) {
    const g = (v = 1) => {
      const n = ac.createGain();
      n.gain.value = v;
      return n;
    };
    this.master = g(0.9);
    const trim = g(0.85);
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 22;
    hp.Q.value = 0.6;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 2.2;
    comp.attack.value = 0.008;
    comp.release.value = 0.25;
    const lim = ac.createDynamicsCompressor();
    lim.threshold.value = -2;
    lim.knee.value = 0;
    lim.ratio.value = 20;
    lim.attack.value = 0.001;
    lim.release.value = 0.09;
    this.analyser = ac.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.75;
    this.master.connect(trim);
    trim.connect(hp);
    hp.connect(comp);
    comp.connect(lim);
    lim.connect(dest);
    lim.connect(this.analyser);

    // reverbs
    this.hallConv = ac.createConvolver();
    const hallRet = g(0.8);
    this.hallConv.connect(hallRet);
    hallRet.connect(this.master);
    const envIn = g(1);
    const envRet = g(0.85);
    envRet.connect(this.master);
    this.envConv = { forest: ac.createConvolver(), cave: ac.createConvolver(), canyon: ac.createConvolver() };
    this.envGain = { forest: g(1), cave: g(0), canyon: g(0) };
    for (const k of ['forest', 'cave', 'canyon'] as EnvName[]) {
      envIn.connect(this.envGain[k]);
      this.envGain[k].connect(this.envConv[k]);
      this.envConv[k].connect(envRet);
    }

    this.worldLP = ac.createBiquadFilter();
    this.worldLP.type = 'lowpass';
    this.worldLP.frequency.value = 20000;
    this.worldLP.Q.value = 0.5;
    this.worldLP.connect(this.master);

    this.ctl = ac.createConstantSource();
    this.ctl.offset.value = 1;
    this.ctl.start();
    const mk = (dry: AudioNode) => new Group(ac, this.ctl, dry, this.hallConv, envIn);
    this.groups = {
      music: mk(this.master),
      score: mk(this.worldLP),
      amb: mk(this.worldLP),
      sfx: mk(this.master),
      heart: mk(this.master),
    };
    this.applyVolumes(0);
  }

  /** generate impulse responses without blocking (one per macrotask) */
  async loadIRs(sync = false) {
    const step = () => (sync ? Promise.resolve() : new Promise<void>((r) => setTimeout(r, 0)));
    this.hallConv.buffer = this.bank.ir('hall');
    await step();
    this.envConv.forest.buffer = this.bank.ir('forest');
    await step();
    this.envConv.canyon.buffer = this.bank.ir('canyon');
    await step();
    this.envConv.cave.buffer = this.bank.ir('cave');
  }

  setEnv(name: EnvName, xfade = 2) {
    if (name === this.env) return;
    this.env = name;
    const now = this.ac.currentTime;
    for (const k of ['forest', 'cave', 'canyon'] as EnvName[]) {
      const p = this.envGain[k].gain;
      p.cancelScheduledValues(now);
      p.setTargetAtTime(k === name ? 1 : 0, now, Math.max(0.05, xfade / 3));
    }
  }

  setUser(v: { master?: number; music?: number; sfx?: number }, ramp = 0.15) {
    for (const k of ['master', 'music', 'sfx'] as const) {
      const x = v[k];
      if (typeof x === 'number' && isFinite(x)) this.user[k] = Math.max(0, Math.min(1, x));
    }
    this.applyVolumes(ramp);
  }
  getUser() {
    return { ...this.user };
  }

  private applyVolumes(ramp: number) {
    const now = this.ac.currentTime;
    const curve = (x: number) => x * x;
    const set = (p: AudioParam, v: number) => {
      p.cancelScheduledValues(now);
      if (ramp <= 0) p.setValueAtTime(v, now);
      else p.setTargetAtTime(v, now, ramp / 3);
    };
    set(this.master.gain, curve(this.user.master) * 1.1);
    const mus = curve(this.user.music);
    const sfx = curve(this.user.sfx);
    set(this.groups.music.vol.gain, BASE.music * mus);
    set(this.groups.score.vol.gain, BASE.score * mus);
    set(this.groups.amb.vol.gain, BASE.amb * sfx);
    set(this.groups.sfx.vol.gain, BASE.sfx * sfx);
    set(this.groups.heart.vol.gain, BASE.heart * sfx);
  }

  /** set duck gain on the given groups (1 = no duck) */
  duckTo(target: number, tc: number, groups: GroupName[]) {
    const now = this.ac.currentTime;
    for (const k of groups) {
      const p = this.groups[k].duck.gain;
      p.cancelScheduledValues(now);
      p.setValueAtTime(p.value, now);
      p.setTargetAtTime(target, now, tc);
    }
  }

  /** heartbeat sidechain pump at audio time t */
  pumpAt(t: number, depth: number) {
    if (depth <= 0.005) return;
    for (const k of ['music', 'score', 'amb'] as GroupName[]) {
      const p = this.groups[k].pump.gain;
      p.cancelScheduledValues(t);
      p.setValueAtTime(1, t);
      p.linearRampToValueAtTime(1 - depth, t + 0.035);
      p.setTargetAtTime(1, t + 0.09, 0.13);
    }
  }

  /** claustrophobic low-pass on score + ambience (0 = open, 1 = heavily muffled) */
  setMuffle(amount: number) {
    const a = Math.max(0, Math.min(1, amount));
    const f = 20000 * Math.pow(1 - a * 0.9, 2.6);
    const now = this.ac.currentTime;
    this.worldLP.frequency.cancelScheduledValues(now);
    this.worldLP.frequency.setTargetAtTime(Math.max(600, f), now, 0.4);
  }
}
