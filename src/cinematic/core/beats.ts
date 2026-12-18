// Beat-map helpers (quantised cuts, beat-reactive accents).
export class BeatMap {
  constructor(readonly beats: readonly number[]) {}
  /** index of the last beat <= t (-1 before the first) */
  index(t: number): number {
    const b = this.beats;
    let lo = 0,
      hi = b.length - 1,
      r = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (b[m] <= t) (r = m), (lo = m + 1);
      else hi = m - 1;
    }
    return r;
  }
  /** nearest beat time to t (quantise a cut) */
  q(t: number): number {
    const i = this.index(t);
    const a = this.beats[Math.max(0, i)];
    const b = this.beats[Math.min(this.beats.length - 1, i + 1)];
    return Math.abs(a - t) <= Math.abs(b - t) ? a : b;
  }
  prev(t: number) {
    const i = this.index(t);
    return i >= 0 ? this.beats[i] : 0;
  }
  next(t: number) {
    return this.beats[Math.min(this.beats.length - 1, this.index(t) + 1)];
  }
  /** seconds since the last beat */
  since(t: number) {
    const i = this.index(t);
    return i >= 0 ? t - this.beats[i] : 99;
  }
  /** 1 on the beat, decaying exponentially */
  env(t: number, decay = 0.14) {
    return Math.exp(-this.since(t) / decay);
  }
  /** all beats in [a, b) — every `step`th beat starting at `offset` */
  between(a: number, b: number, step = 1, offset = 0): number[] {
    const out: number[] = [];
    let k = 0;
    for (const x of this.beats) if (x >= a && x < b) {
      if ((k - offset) % step === 0 && k >= offset) out.push(x);
      k++;
    }
    return out;
  }
}
