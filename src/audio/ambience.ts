// Procedural ambience beds: continuous layers (stereo filtered noise with random-walk modulation, drones,
// insect choruses) plus randomised one-shot events scheduled ahead on the audio clock. Beds crossfade.
import type { AmbienceProfile } from './types';
import { bird, type Bird, bubble, burst, chime, creak, drip, grains, knock, voice, woodpecker } from './atoms';
import { type Bank, mtof, type NoiseColor, pts, Rng, xpts } from './dsp';
import { type Dest, Patch, type Reaper } from './patch';
import { RECIPES } from './sfx';
import type { EnvName } from './mixer';

type Ev = { next: number; min: number; max: number; fn: (t: number) => void };

export class Bed {
  readonly fade: GainNode;
  readonly wetFade: GainNode;
  readonly rng = new Rng();
  private srcs: AudioScheduledSourceNode[] = [];
  private evs: Ev[] = [];
  private nodes: AudioNode[] = [];
  dead = false;
  private t0: number;

  constructor(readonly ac: BaseAudioContext, readonly bank: Bank, dest: Dest, readonly reaper: Reaper | null, readonly name: string) {
    this.fade = ac.createGain();
    this.wetFade = ac.createGain();
    this.fade.gain.value = 0;
    this.wetFade.gain.value = 0;
    this.fade.connect(dest.dry);
    if (dest.env) this.wetFade.connect(dest.env);
    this.t0 = ac.currentTime + 0.02;
  }

  // ---- continuous layer helpers
  keep<T extends AudioNode>(n: T): T {
    this.nodes.push(n);
    return n;
  }
  gain(v = 0) {
    const g = this.ac.createGain();
    g.gain.value = v;
    return this.keep(g);
  }
  bq(type: BiquadFilterType, f: number, Q = 0.707) {
    const b = this.ac.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = Q;
    return this.keep(b);
  }
  noise(color: NoiseColor, stereo = true, rate = 1) {
    const s = this.ac.createBufferSource();
    s.buffer = this.bank.noise(color, stereo);
    s.loop = true;
    s.playbackRate.value = rate;
    s.start(this.t0, this.rng.range(0, s.buffer.duration * 0.9));
    this.srcs.push(s);
    return this.keep(s);
  }
  osc(type: OscillatorType, f: number, detune = 0) {
    const o = this.ac.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    o.start(this.t0);
    this.srcs.push(o);
    return this.keep(o);
  }
  pan(x: number) {
    const p = this.ac.createStereoPanner();
    p.pan.value = x;
    return this.keep(p);
  }
  /** route a continuous layer node to the bed (dry + optional reverb) */
  route(n: AudioNode, wet = 0) {
    n.connect(this.fade);
    if (wet > 0) {
      const w = this.gain(wet);
      n.connect(w);
      w.connect(this.wetFade);
    }
  }
  /** register a random-interval event; first fire after `first` seconds (random if omitted) */
  every(min: number, max: number, fn: (t: number) => void, first?: number) {
    this.evs.push({ next: this.t0 + (first ?? this.rng.range(min * 0.2, max * 0.7)), min, max, fn });
  }
  /** random-walk an AudioParam between lo..hi with new targets every dtMin..dtMax seconds */
  walk(p: AudioParam, lo: number, hi: number, dtMin: number, dtMax: number, exp = false) {
    p.setValueAtTime(this.rng.range(lo, hi), this.t0);
    this.every(
      dtMin,
      dtMax,
      (t) => {
        const v = exp ? lo * Math.pow(hi / lo, this.rng.next()) : this.rng.range(lo, hi);
        p.setTargetAtTime(v, t, this.rng.range(dtMin, dtMax) * 0.35);
      },
      0,
    );
  }
  /** a Patch placed at distance (0 near .. 1 far) and pan, routed into this bed */
  at(t: number, dist: number, pan = 0, wet = 1): Patch {
    const lp = this.ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 16000 * Math.pow(1 - dist, 2.2) + 1100;
    lp.Q.value = 0.5;
    const pn = this.ac.createStereoPanner();
    pn.pan.value = Math.max(-1, Math.min(1, pan));
    const g = this.ac.createGain();
    g.gain.value = 1 - dist * 0.8;
    const w = this.ac.createGain();
    w.gain.value = (0.25 + dist * 0.75) * wet;
    lp.connect(pn);
    pn.connect(g);
    g.connect(this.fade);
    pn.connect(w);
    w.connect(this.wetFade);
    const P = new Patch(this.ac, this.bank, this.rng, t, { dry: lp, env: lp, hall: lp });
    (P as any)._extra = [lp, pn, g, w];
    return P;
  }
  done(P: Patch) {
    P.finish(this.reaper, 0.3);
    const extra = (P as any)._extra as AudioNode[] | undefined;
    if (extra && this.reaper) this.reaper.add(extra, P.end + 4);
  }

  // ---- lifecycle
  fadeTo(v: number, seconds: number) {
    const now = this.ac.currentTime;
    for (const p of [this.fade.gain, this.wetFade.gain]) {
      p.cancelScheduledValues(now);
      p.setValueAtTime(p.value, now);
      p.linearRampToValueAtTime(v, now + Math.max(0.05, seconds));
    }
  }
  update(now: number, horizon: number) {
    if (this.dead) return;
    for (const ev of this.evs) {
      if (ev.next < now - 1) ev.next = now + this.rng.range(0, ev.min);
      let guard = 0;
      while (ev.next < now + horizon && guard++ < 64) {
        try {
          ev.fn(ev.next);
        } catch (e) {
          console.warn('[audio] ambience event failed', e);
        }
        ev.next += this.rng.range(ev.min, ev.max);
      }
    }
  }
  dispose(at: number) {
    this.dead = true;
    for (const s of this.srcs) {
      try {
        s.stop(at);
      } catch {
        /* ignore */
      }
    }
    const nodes = [...this.nodes, this.fade, this.wetFade];
    if (this.reaper) this.reaper.add(nodes, at + 0.1);
  }
}

// ------------------------------------------------------------------ continuous layers
function wind(b: Bed, o: { color?: NoiseColor; type?: BiquadFilterType; fLo: number; fHi: number; Q?: number; lvl: number; gLo?: number; dt?: [number, number]; wet?: number }) {
  const n = b.noise(o.color ?? 'pink');
  const f = b.bq(o.type ?? 'bandpass', (o.fLo + o.fHi) / 2, o.Q ?? 0.8);
  const g = b.gain(o.lvl * 0.6);
  n.connect(f);
  f.connect(g);
  b.route(g, o.wet ?? 0);
  const [a, c] = o.dt ?? [1.5, 4.5];
  b.walk(f.frequency, o.fLo, o.fHi, a, c, true);
  b.walk(g.gain, o.lvl * (o.gLo ?? 0.35), o.lvl, a, c);
  return g;
}

function river(b: Bed, lvl: number) {
  const n = b.noise('pink');
  const lp = b.bq('lowpass', 650, 0.6);
  const g = b.gain(lvl);
  n.connect(lp);
  lp.connect(g);
  b.route(g, 0.4);
  const w = b.noise('white');
  const bp = b.bq('bandpass', 1700, 1.2);
  const g2 = b.gain(lvl * 0.35);
  const am = b.noise('white', false);
  const aml = b.bq('lowpass', 9, 0.7);
  const amg = b.gain(lvl * 1.2);
  am.connect(aml);
  aml.connect(amg);
  amg.connect(g2.gain);
  w.connect(bp);
  bp.connect(g2);
  b.route(g2, 0.4);
}

function crickets(b: Bed, n: number, lvl: number, fLo = 3900, fHi = 5200) {
  const lp = b.bq('lowpass', 7500, 0.5);
  b.route(lp, 0.35);
  for (let i = 0; i < n; i++) {
    const o = b.osc('sine', b.rng.range(fLo, fHi));
    const ga = b.gain(0.5);
    const pulse = b.osc('square', b.rng.range(24, 36));
    const pg = b.gain(0.5);
    pulse.connect(pg);
    pg.connect(ga.gain);
    const gb = b.gain(0.5);
    const gate = b.osc('square', b.rng.range(1.1, 2.8));
    const gg = b.gain(0.5);
    gate.connect(gg);
    gg.connect(gb.gain);
    const lv = b.gain(lvl * b.rng.range(0.3, 1));
    const p = b.pan(b.rng.range(-0.9, 0.9));
    o.connect(ga);
    ga.connect(gb);
    gb.connect(lv);
    lv.connect(p);
    p.connect(lp);
    b.walk(lv.gain, lvl * 0.15, lvl, 3, 9);
  }
}

function cicadas(b: Bed, lvl: number) {
  const n = b.noise('white');
  const bp = b.bq('bandpass', 4800, 5);
  const am = b.gain(0.5);
  const sq = b.osc('square', b.rng.range(70, 95));
  const sg = b.gain(0.5);
  sq.connect(sg);
  sg.connect(am.gain);
  const sw = b.gain(lvl);
  n.connect(bp);
  bp.connect(am);
  am.connect(sw);
  b.route(sw, 0.3);
  b.walk(sw.gain, lvl * 0.05, lvl, 4, 10);
  b.walk(bp.frequency, 4200, 5600, 5, 12);
}

function drone(b: Bed, freqs: number[], type: OscillatorType, lvl: number, lp = 300, wet = 0.4) {
  const f = b.bq('lowpass', lp, 0.8);
  const g = b.gain(lvl);
  for (const fr of freqs) {
    const o = b.osc(type, fr, b.rng.range(-6, 6));
    b.walk(o.detune, -14, 14, 4, 11);
    const og = b.gain(1 / freqs.length);
    o.connect(og);
    og.connect(f);
  }
  f.connect(g);
  b.route(g, wet);
  b.walk(g.gain, lvl * 0.4, lvl, 5, 12);
  return g;
}

function hiss(b: Bed, lvl: number) {
  const n = b.noise('white');
  const hp = b.bq('highpass', 3200, 0.7);
  const lp = b.bq('lowpass', 9000, 0.7);
  const g = b.gain(lvl);
  n.connect(hp);
  hp.connect(lp);
  lp.connect(g);
  b.route(g, 0.4);
  b.walk(g.gain, lvl * 0.3, lvl, 2, 6);
}

function fire(b: Bed, lvl: number) {
  const n = b.noise('brown');
  const lp = b.bq('lowpass', 420, 0.7);
  const g = b.gain(lvl);
  n.connect(lp);
  lp.connect(g);
  b.route(g, 0.15);
  b.walk(g.gain, lvl * 0.5, lvl, 0.08, 0.35);
  b.every(0.05, 0.4, (t) => {
    const P = b.at(t, 0.35, b.rng.range(-0.3, 0.3), 0.3);
    P.mix(grains(P, t, 0.05, b.rng.int(1, 3), { type: 'highpass', lo: 1500, hi: 6000, lvl: lvl * 4 * b.rng.range(0.3, 1), dmin: 0.002, dmax: 0.01 }));
    b.done(P);
  });
}

function shimmerTones(b: Bed, lvl: number) {
  const hp = b.bq('highpass', 2000, 0.7);
  b.route(hp, 0.6);
  for (let i = 0; i < 4; i++) {
    const f = b.rng.range(2800, 6400);
    for (const d of [0, b.rng.range(1.5, 4)]) {
      const o = b.osc('sine', f + d);
      const g = b.gain(0);
      b.walk(g.gain, 0, lvl, 2, 7);
      const p = b.pan(b.rng.range(-0.8, 0.8));
      o.connect(g);
      g.connect(p);
      p.connect(hp);
    }
  }
}

// ------------------------------------------------------------------ events
const BIRD_DIST: [number, number] = [0.35, 0.9];
function birds(b: Bed, kinds: Bird[], min: number, max: number, lvl: number, dist = BIRD_DIST) {
  b.every(min, max, (t) => {
    const P = b.at(t, b.rng.range(dist[0], dist[1]), b.rng.range(-0.9, 0.9));
    P.out(bird(P, t, b.rng.pick(kinds), lvl * b.rng.range(0.5, 1)));
    // sometimes answer from elsewhere
    b.done(P);
  });
}
function creaks(b: Bed, min: number, max: number, lvl: number, size: [number, number] = [2, 3.2]) {
  b.every(min, max, (t) => {
    const P = b.at(t, b.rng.range(0.4, 0.85), b.rng.range(-0.8, 0.8));
    P.out(creak(P, t, b.rng.range(0.9, 2.4), b.rng.range(size[0], size[1]), lvl));
    b.done(P);
  });
}
function woodpeckers(b: Bed, min: number, max: number, lvl: number) {
  b.every(min, max, (t) => {
    const P = b.at(t, b.rng.range(0.6, 0.9), b.rng.range(-0.9, 0.9));
    P.out(woodpecker(P, t, lvl));
    b.done(P);
  });
}
function recipeAt(b: Bed, name: keyof typeof RECIPES, min: number, max: number, dist: [number, number], lvl: number, first?: number) {
  b.every(
    min,
    max,
    (t) => {
      const P = b.at(t, b.rng.range(dist[0], dist[1]), b.rng.range(-0.9, 0.9));
      const g = P.ac.createGain();
      g.gain.value = lvl;
      // run the recipe into a level-trimmed sub-destination
      const Q = new Patch(P.ac, P.bank, P.rng, t, { dry: g, env: g, hall: g }, 1);
      g.connect(P.dest.dry);
      RECIPES[name].fn(Q);
      Q.finish(b.reaper, 0.3);
      P.track(Q.end);
      b.done(P);
      if (b.reaper) b.reaper.add([g], Q.end + 1);
    },
    first,
  );
}
function syllables(b: Bed, t: number, n: number, f: number, scale: number, lvl: number, voiced: number, breath: number) {
  const f0: [number, number][] = [[0, f]];
  const amp: [number, number][] = [[0, 0]];
  const vow: [number, string][] = [[0, 'h']];
  let tt = 0;
  for (let i = 0; i < n; i++) {
    const d = b.rng.range(0.1, 0.24);
    f0.push([tt + d * 0.5, f * b.rng.range(0.85, 1.25)]);
    amp.push([tt + d * 0.25, lvl * b.rng.range(0.5, 1)], [tt + d * 0.8, lvl * 0.25], [tt + d, lvl * 0.05]);
    vow.push([tt + d * 0.2, b.rng.pick(['a', 'e', 'i', 'o', 'u'])], [tt + d * 0.9, b.rng.pick(['h', 'm', 'e', 'a'])]);
    tt += d + (b.rng.chance(0.2) ? b.rng.range(0.08, 0.2) : 0.01);
  }
  amp.push([tt + 0.05, 0]);
  f0.push([tt + 0.05, f * 0.9]);
  return { f0, amp, vowels: vow, voiced, breath, scale, vib: 15 };
}
function murmurs(b: Bed, min: number, max: number, lvl: number) {
  b.every(min, max, (t) => {
    const P = b.at(t, b.rng.range(0.65, 0.92), b.rng.range(-0.9, 0.9));
    const type = b.rng.int(0, 1);
    const f = type ? b.rng.range(170, 240) : b.rng.range(95, 140);
    P.out(voice(P, t, syllables(b, t, b.rng.int(3, 9), f, type ? 1.1 : 0.95, lvl, 0.9, 0.2)));
    b.done(P);
  });
}
function whispers(b: Bed, min: number, max: number, lvl: number) {
  b.every(min, max, (t) => {
    const pan = b.rng.range(-1, 1);
    const P = b.at(t, b.rng.range(0.5, 0.8), pan, 1.4);
    P.out(voice(P, t, syllables(b, t, b.rng.int(3, 7), 200, 1.1, lvl, 0, 1)));
    // a second voice, a beat behind, on the other side
    if (b.rng.chance(0.5)) {
      const Q = b.at(t + 0.35, 0.75, -pan, 1.4);
      Q.out(voice(Q, t + 0.35, syllables(b, t, b.rng.int(2, 5), 200, 1.15, lvl * 0.6, 0, 1)));
      b.done(Q);
    }
    b.done(P);
  });
}
const THEME = [0, 2, 7, 5, 4, 2, 0, -3, 0, 2, 2];
function hums(b: Bed, min: number, max: number, lvl: number) {
  b.every(min, max, (t) => {
    const P = b.at(t, b.rng.range(0.55, 0.85), b.rng.range(-0.8, 0.8));
    const base = b.rng.chance(0.5) ? 50 : 62;
    const scale = [0, 2, 4, 5, 7, 9, 11];
    const f0: [number, number][] = [];
    const amp: [number, number][] = [[0, 0]];
    let tt = 0;
    const n = b.rng.int(4, THEME.length);
    for (let i = 0; i < n; i++) {
      const d = b.rng.pick([0.35, 0.35, 0.7]);
      const deg = THEME[i];
      const oct = Math.floor(deg / 7);
      const m = base + oct * 12 + scale[((deg % 7) + 7) % 7];
      f0.push([tt, mtof(m)], [tt + d - 0.06, mtof(m)]);
      amp.push([tt + 0.05, lvl], [tt + d - 0.03, lvl * 0.8]);
      tt += d;
    }
    amp.push([tt + 0.2, 0]);
    P.out(voice(P, t, { f0, vowels: [[0, 'm'], [tt, 'u']], amp, voiced: 1, breath: 0.05, vib: 18, scale: base > 55 ? 1.1 : 0.95 }));
    b.done(P);
  });
}
function hammering(b: Bed, min: number, max: number, lvl: number) {
  b.every(min, max, (t) => {
    const P = b.at(t, b.rng.range(0.55, 0.9), b.rng.range(-0.9, 0.9));
    const n = b.rng.int(2, 6);
    const gap = b.rng.range(0.35, 0.6);
    const f = b.rng.range(380, 700);
    for (let i = 0; i < n; i++) P.out(knock(P, t + i * gap * b.rng.range(0.95, 1.05), f * b.rng.range(0.97, 1.03), lvl * b.rng.range(0.7, 1), 0.06));
    b.done(P);
  });
}
function drips(b: Bed, min: number, max: number, lvl: number) {
  b.every(min, max, (t) => {
    const P = b.at(t, b.rng.range(0.2, 0.85), b.rng.range(-1, 1), 1.6);
    P.out(drip(P, t, b.rng.range(900, 2600), lvl * b.rng.range(0.4, 1)));
    b.done(P);
  });
}
function bubbling(b: Bed, min: number, max: number, lvl: number) {
  b.every(min, max, (t) => {
    const P = b.at(t, b.rng.range(0.4, 0.8), b.rng.range(-0.8, 0.8));
    const n = b.rng.int(3, 10);
    for (let i = 0; i < n; i++) P.out(bubble(P, t + i * b.rng.range(0.04, 0.14), b.rng.range(140, 480), lvl * b.rng.range(0.4, 1), b.rng.range(0.03, 0.07)));
    b.done(P);
  });
}
function dyingInsect(b: Bed, min: number, max: number, lvl: number) {
  b.every(min, max, (t) => {
    const P = b.at(t, b.rng.range(0.4, 0.8), b.rng.range(-0.9, 0.9));
    const f = b.rng.range(3600, 4800);
    const o = P.osc('sine', f, t, t + 1.4);
    xpts(o.frequency, t, [[0, f], [1.3, f * 0.82]]);
    const g = P.g(0);
    let tt = t;
    let gap = 0.03;
    for (let i = 0; i < 12; i++) {
      g.gain.setValueAtTime(0, tt);
      g.gain.linearRampToValueAtTime(lvl * (1 - i / 14), tt + 0.004);
      g.gain.linearRampToValueAtTime(0, tt + 0.018);
      tt += gap;
      gap *= 1.18;
      if (tt > t + 1.3) break;
    }
    P.c(o, g);
    P.out(g);
    b.done(P);
  });
}
function metalPings(b: Bed, min: number, max: number, lvl: number) {
  b.every(min, max, (t) => {
    const P = b.at(t, b.rng.range(0.4, 0.85), b.rng.range(-1, 1), 1.3);
    P.out(chime(P, t, b.rng.chance(0.5) ? 'glass' : 'metal', b.rng.pick([93, 94, 98, 99, 101, 104]), lvl * b.rng.range(0.4, 1)));
    b.done(P);
  });
}
function uneasy(b: Bed, min: number, max: number, lvl: number) {
  b.every(min, max, (t) => {
    const P = b.at(t, 0.3, b.rng.range(-0.5, 0.5), 1.3);
    const base = b.rng.pick([49, 52, 55, 58]);
    const d = b.rng.range(5, 9);
    for (const m of [base, base + 1, base + 6]) {
      const o = P.osc('triangle', mtof(m), t, t + d, b.rng.range(-12, 12));
      const g = P.g(0);
      pts(g.gain, t, [[0, 0], [d * 0.45, lvl / 3], [d, 0]]);
      P.c(o, g);
      P.out(g);
    }
    b.done(P);
  });
}
function dust(b: Bed, min: number, max: number, lvl: number) {
  b.every(min, max, (t) => {
    const P = b.at(t, b.rng.range(0.2, 0.7), b.rng.range(-1, 1));
    P.out(grains(P, t, b.rng.range(0.3, 1.2), b.rng.int(4, 14), { type: 'highpass', lo: 2500, hi: 8000, lvl, dmin: 0.002, dmax: 0.008, decay: true }));
    b.done(P);
  });
}
function rustles(b: Bed, min: number, max: number, lvl: number) {
  b.every(min, max, (t) => {
    const P = b.at(t, b.rng.range(0.3, 0.8), b.rng.range(-1, 1));
    P.out(grains(P, t, b.rng.range(0.5, 1.4), b.rng.int(15, 40), { type: 'bandpass', lo: 2500, hi: 7000, Q: 0.8, lvl, dmin: 0.005, dmax: 0.025, dist: (u) => 0.5 - 0.5 * Math.cos(u * Math.PI) }));
    b.done(P);
  });
}
function flyBy(b: Bed, min: number, max: number, lvl: number) {
  b.every(min, max, (t) => {
    const P = b.at(t, 0.15, 0, 0.3);
    const d = b.rng.range(1.2, 2.4);
    const o = P.osc('sawtooth', b.rng.range(170, 230), t, t + d);
    const m = P.osc('sine', b.rng.range(6, 11), t, t + d);
    const mg = P.g(25);
    P.c(m, mg);
    mg.connect(o.frequency);
    const lp = P.bq('lowpass', 1800, 1);
    const g = P.g(0);
    pts(g.gain, t, [[0, 0], [d * 0.5, lvl], [d, 0]]);
    const pn = P.pan(0);
    const dir = b.rng.sign();
    pn.pan.setValueAtTime(-dir, t);
    pn.pan.linearRampToValueAtTime(dir, t + d);
    P.c(o, lp, g, pn);
    P.out(pn);
    b.done(P);
  });
}

// ------------------------------------------------------------------ profiles
type Builder = (b: Bed) => void;
const PROFILES: Record<Exclude<AmbienceProfile, 'silence'>, Builder> = {
  forest_dawn: (b) => {
    wind(b, { type: 'bandpass', fLo: 2200, fHi: 5200, Q: 0.6, lvl: 0.05, wet: 0.2 }); // high canopy
    wind(b, { color: 'brown', type: 'lowpass', fLo: 180, fHi: 420, lvl: 0.06, dt: [3, 7] });
    birds(b, ['chip', 'whistle', 'thrush', 'chip', 'trill'], 2, 7, 0.22);
    woodpeckers(b, 14, 34, 0.12);
    creaks(b, 7, 18, 0.16);
    rustles(b, 9, 20, 0.05);
  },
  forest_day: (b) => {
    wind(b, { type: 'bandpass', fLo: 2500, fHi: 6000, Q: 0.6, lvl: 0.055, wet: 0.2 });
    wind(b, { color: 'brown', type: 'lowpass', fLo: 200, fHi: 450, lvl: 0.05, dt: [3, 7] });
    cicadas(b, 0.012);
    birds(b, ['chip', 'whistle', 'trill', 'warble', 'thrush', 'dove'], 0.8, 3.2, 0.22);
    woodpeckers(b, 12, 30, 0.12);
    creaks(b, 12, 26, 0.14);
    flyBy(b, 14, 30, 0.03);
    rustles(b, 6, 14, 0.05);
  },
  forest_dusk: (b) => {
    wind(b, { type: 'bandpass', fLo: 1600, fHi: 3800, Q: 0.6, lvl: 0.04, wet: 0.2 });
    wind(b, { color: 'brown', type: 'lowpass', fLo: 160, fHi: 380, lvl: 0.06, dt: [3, 8] });
    crickets(b, 2, 0.006);
    birds(b, ['thrush', 'thrush', 'whistle', 'dove'], 3.5, 9, 0.2, [0.5, 0.92]);
    creaks(b, 8, 20, 0.16);
    recipeAt(b, 'leaves_rustle', 10, 22, [0.4, 0.8], 0.25);
  },
  forest_night: (b) => {
    wind(b, { type: 'bandpass', fLo: 1200, fHi: 3000, Q: 0.6, lvl: 0.03, wet: 0.2, dt: [3, 8] });
    wind(b, { color: 'brown', type: 'lowpass', fLo: 140, fHi: 320, lvl: 0.05, dt: [4, 9] });
    crickets(b, 5, 0.008);
    birds(b, ['owl'], 11, 28, 0.3, [0.55, 0.9]);
    birds(b, ['chip', 'weak'], 18, 40, 0.12, [0.6, 0.9]);
    creaks(b, 10, 24, 0.14);
    rustles(b, 8, 18, 0.04);
  },
  village: (b) => {
    wind(b, { type: 'bandpass', fLo: 2000, fHi: 4800, Q: 0.6, lvl: 0.03, wet: 0.2 });
    wind(b, { color: 'brown', type: 'lowpass', fLo: 180, fHi: 400, lvl: 0.04 });
    fire(b, 0.035);
    murmurs(b, 0.9, 3.2, 0.12);
    hums(b, 16, 34, 0.08);
    hammering(b, 6, 15, 0.16);
    recipeAt(b, 'child_laugh', 9, 24, [0.6, 0.9], 0.35);
    birds(b, ['chip', 'whistle', 'thrush'], 3, 9, 0.16, [0.6, 0.92]);
    creaks(b, 14, 30, 0.12, [1.4, 2.4]);
  },
  canyon: (b) => {
    wind(b, { type: 'bandpass', fLo: 220, fHi: 800, Q: 0.7, lvl: 0.12, gLo: 0.15, dt: [2.5, 7], wet: 0.25 });
    wind(b, { color: 'white', type: 'bandpass', fLo: 700, fHi: 1300, Q: 9, lvl: 0.02, gLo: 0, dt: [2, 6], wet: 0.4 }); // whistle
    wind(b, { type: 'highpass', fLo: 2500, fHi: 4500, Q: 0.5, lvl: 0.025, dt: [2, 5] });
    river(b, 0.05);
    birds(b, ['hawk'], 12, 30, 0.22, [0.6, 0.9]);
    recipeAt(b, 'wind_gust', 7, 16, [0.2, 0.5], 0.4);
    dust(b, 10, 24, 0.06);
  },
  cave: (b) => {
    drone(b, [41.2, 41.8, 61.7], 'triangle', 0.06, 220, 0.6);
    wind(b, { color: 'brown', type: 'lowpass', fLo: 70, fHi: 140, lvl: 0.06, dt: [4, 10] });
    hiss(b, 0.01);
    drips(b, 0.5, 2.6, 0.3);
    bubbling(b, 3, 8, 0.16);
    whispers(b, 9, 22, 0.07);
    uneasy(b, 14, 28, 0.05);
    recipeAt(b, 'rumble', 22, 48, [0.6, 0.85], 0.35);
  },
  corrupted: (b) => {
    wind(b, { color: 'brown', type: 'lowpass', fLo: 150, fHi: 320, lvl: 0.05, dt: [4, 9] });
    wind(b, { type: 'bandpass', fLo: 1500, fHi: 3000, Q: 0.6, lvl: 0.015, dt: [4, 9] });
    shimmerTones(b, 0.0035);
    drone(b, [mtof(33), mtof(34) + 0.4], 'sine', 0.04, 200, 0.5);
    dyingInsect(b, 6, 15, 0.025);
    metalPings(b, 5, 13, 0.07);
    birds(b, ['weak'], 20, 45, 0.15, [0.6, 0.9]);
    creaks(b, 14, 30, 0.1, [1.8, 2.8]);
    uneasy(b, 18, 34, 0.04);
  },
  ruin: (b) => {
    wind(b, { color: 'pink', type: 'lowpass', fLo: 250, fHi: 600, lvl: 0.07, gLo: 0.2, dt: [3, 8], wet: 0.2 });
    wind(b, { type: 'bandpass', fLo: 1400, fHi: 2600, Q: 0.7, lvl: 0.015, dt: [3, 8] });
    dust(b, 2, 6, 0.05);
    recipeAt(b, 'crack_big', 16, 36, [0.85, 0.95], 0.18, 8);
    recipeAt(b, 'debris', 9, 20, [0.6, 0.9], 0.3);
    creaks(b, 9, 20, 0.14, [2.4, 3.4]);
    birds(b, ['crow'], 22, 45, 0.12, [0.7, 0.92]);
  },
};

export const ENV_OF: Record<AmbienceProfile, EnvName | null> = {
  silence: null,
  forest_dawn: 'forest',
  forest_day: 'forest',
  forest_dusk: 'forest',
  forest_night: 'forest',
  village: 'forest',
  canyon: 'canyon',
  cave: 'cave',
  corrupted: 'forest',
  ruin: 'forest',
};

export class Ambience {
  current: Bed | null = null;
  profile: AmbienceProfile = 'silence';
  private fading: Bed[] = [];

  constructor(private ac: BaseAudioContext, private bank: Bank, private dest: Dest, private reaper: Reaper | null) {}

  set(profile: AmbienceProfile, xfade = 3) {
    if (profile === this.profile && (this.current || profile === 'silence')) return;
    const now = this.ac.currentTime;
    const x = Math.max(0.05, xfade);
    if (this.current) {
      const old = this.current;
      old.fadeTo(0, x);
      old.dispose(now + x + 0.05);
      this.fading.push(old);
    }
    this.current = null;
    this.profile = profile;
    if (profile === 'silence' || !PROFILES[profile]) return;
    const b = new Bed(this.ac, this.bank, this.dest, this.reaper, profile);
    PROFILES[profile](b);
    b.fadeTo(1, x);
    this.current = b;
  }

  update(now: number, horizon: number) {
    this.current?.update(now, horizon);
    if (this.fading.length) this.fading = this.fading.filter((b) => !b.dead);
  }
}
