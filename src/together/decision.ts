// THE CLASS DECISION — Chapter IV asks every student the same question: press the silver flower into the Mother
// Tree's roots, or step back? The presenter chooses who settles it (TOpts.outcome):
//   'each'  everybody's own answer is their own ending, as in the original story
//   'class' every answer is a voice, and the whole class lives with what most of them said
// This file is the host's side of 'class': counting voices, closing the count and remembering the result. The split
// stays secret until the count closes, so nobody is voting with the crowd.
export type Outcome = 'class' | 'each';
export type Voice = 'press' | 'step_back';

export interface DecisionResult {
  v: Voice;
  /** voices for pressing the flower in, and for stepping back, when the count closed */
  p: number;
  b: number;
  at: number;
  /** an even split: the flower needs more than half, so the class steps back */
  tie?: 1;
}

export interface DecisionSnap {
  /** voices given */
  n: number;
  /** voices given + students still on their way to the roots */
  of: number;
  /** students waiting at the roots right now */
  w: number;
  /** host-clock ms when the count closes (0 = still open) */
  ends: number;
  /** the count is closing because every voice is in (not because the presenter called it) */
  all?: 1;
  r?: DecisionResult;
}

export interface DecisionState {
  ends: number;
  all: boolean;
  r: DecisionResult | null;
}

/** how long students have to reach the roots once the presenter calls for the last voices */
export const CALL_MS = 45_000;
const ALL_IN_MS = 7_000;
/** a student this quiet for this long is not holding the class up */
const GONE_MS = 60_000;

export interface Voter {
  voice: string | undefined;
  online: boolean;
  lastSeen: number;
  finished: boolean;
  waiting: boolean;
}

export const freshDecision = (): DecisionState => ({ ends: 0, all: false, r: null });

/** who wins: pressing needs more than half of the voices */
export function settle(p: number, b: number, at: number): DecisionResult {
  return { v: p > b ? 'press' : 'step_back', p, b, at, ...(p === b ? { tie: 1 as const } : {}) };
}

export class DecisionDesk {
  /** something changed that people are waiting to see */
  urgent = false;

  constructor(
    private st: DecisionState,
    private voters: () => Voter[],
    private active: () => boolean,
    private decided: (r: DecisionResult) => void,
  ) {}

  get result() {
    return this.st.r;
  }
  get ends() {
    return this.st.ends;
  }

  counts() {
    let p = 0, b = 0, coming = 0, w = 0;
    for (const v of this.voters()) {
      if (v.voice === 'press') p++;
      else if (v.voice === 'step_back') b++;
      else if (v.online && !v.finished) coming++;
      if (v.waiting && v.online) w++;
    }
    return { p, b, n: p + b, of: p + b + coming, w };
  }

  /** the presenter calls for the last voices; a second call closes the count there and then */
  call(now = Date.now()) {
    if (!this.active() || this.st.r || !this.counts().n) return;
    if (this.st.ends && !this.st.all) return this.close(now);
    this.st.ends = now + CALL_MS;
    this.st.all = false;
    this.urgent = true;
  }
  cancelCall() {
    if (this.st.r || !this.st.ends) return;
    this.st.ends = 0;
    this.st.all = false;
    this.urgent = true;
  }
  close(now = Date.now()) {
    if (this.st.r) return;
    const c = this.counts();
    if (!c.n) return;
    this.st.r = settle(c.p, c.b, now);
    this.st.ends = 0;
    this.st.all = false;
    this.urgent = true;
    this.decided(this.st.r);
  }

  /** true when a snapshot should go out now rather than at the next regular one */
  tick(now: number) {
    if (!this.active()) {
      if (this.st.ends) this.cancelCall();
      return this.urgent;
    }
    if (!this.st.r) {
      const vs = this.voters();
      const voiced = vs.filter((v) => v.voice === 'press' || v.voice === 'step_back');
      // everybody who can still speak has spoken (and somebody is there to hear the answer)
      const allIn = voiced.some((v) => v.online) && vs.every((v) => voiced.includes(v) || v.finished || (!v.online && now - v.lastSeen > GONE_MS));
      // (a count the presenter has already called needn't run its full course either)
      if (allIn && !this.st.all && (!this.st.ends || this.st.ends > now + ALL_IN_MS)) {
        this.st.ends = now + ALL_IN_MS;
        this.st.all = true;
        this.urgent = true;
      } else if (!allIn && this.st.all) this.cancelCall();
      if (this.st.ends && now >= this.st.ends) this.close(now);
    }
    return this.urgent;
  }

  snap(): DecisionSnap | undefined {
    if (!this.active()) return undefined;
    const c = this.counts();
    return { n: c.n, of: c.of, w: c.w, ends: this.st.ends, ...(this.st.all ? { all: 1 as const } : {}), ...(this.st.r ? { r: this.st.r } : {}) };
  }
}
