// Continuous heartbeat layer driven by the protagonist's BPM. Beats are scheduled ahead on the audio clock;
// BPM glides smoothly toward its target, and at high volume each beat pumps (sidechain-ducks) the other buses.
import { heartbeat } from './atoms';
import { clamp, type Bank, Rng } from './dsp';
import { type Dest, Patch, type Reaper } from './patch';

export class HeartbeatLayer {
  private bpm = 70;
  private target = 70;
  private vol = 0;
  private next = 0;
  private out: GainNode;
  private rng = new Rng();

  constructor(
    private ac: BaseAudioContext,
    private bank: Bank,
    dest: Dest,
    private reaper: Reaper | null,
    private onBeat: (t: number, vol: number) => void,
  ) {
    this.out = ac.createGain();
    this.out.gain.value = 0;
    this.out.connect(dest.dry);
  }

  get state() {
    return { bpm: this.bpm, target: this.target, volume: this.vol };
  }

  set(bpm: number, volume: number) {
    const now = this.ac.currentTime;
    const v = clamp(isFinite(volume) ? volume : 0, 0, 1);
    this.target = clamp(isFinite(bpm) ? bpm : 70, 30, 220);
    if (this.vol <= 0.001 && v > 0.001) {
      this.bpm = this.target;
      if (this.next < now + 0.05) this.next = now + 0.08;
    }
    this.vol = v;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setTargetAtTime(v, now, 0.25);
  }

  update(now: number, horizon: number) {
    if (this.vol <= 0.001) return;
    if (this.next < now - 0.2) this.next = now + 0.05;
    while (this.next < now + horizon) {
      // glide bpm toward target a bit each beat
      this.bpm += (this.target - this.bpm) * 0.3;
      const P = new Patch(this.ac, this.bank, this.rng, this.next, { dry: this.out });
      const strength = 0.85 + clamp((this.bpm - 80) / 100, 0, 0.3);
      P.out(heartbeat(P, this.next, this.bpm, strength));
      P.finish(this.reaper);
      this.onBeat(this.next, this.vol);
      this.next += (60 / this.bpm) * (1 + this.rng.range(-0.012, 0.012));
    }
  }
}
