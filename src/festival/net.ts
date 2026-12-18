// Class Mode at the festival: finding the others, gathering at a booth, and keeping score together. Talks to the
// class room through the live TogetherClient (src/together); with no class, the festival never creates one of these.
import type { FestSnap } from '../together/fest';
import { gatherCircle, playRound, SEATS } from '../together/play/circle';
import type { StoryLayer } from '../together/story/layer';
import type { TogetherClient } from '../together/TogetherClient';
import { audio } from '../audio';
import { esc } from '../ui/dom';
import type { Festival } from './festival';
import type { GameId, GameResult, LiveRound } from './games/types';

const TITLE: Record<GameId, string> = { drums: 'Drum Circle', toss: 'Lantern Toss', tug: 'Tug-of-Vine' };
const HOWTO: Record<GameId, string> = {
  drums: 'Everyone plays the same song at the same moment. Strike each drum as its ember lands. Best time wins.',
  toss: 'The same baskets and the same wind for everybody. Forty-five seconds. Most points wins.',
  tug: 'You’ll be dealt into two sides. Heave on the beat: the side that pulls better together takes the vine.',
};

export class FestNet {
  private offs: (() => void)[] = [];
  private close: (() => void) | null = null;
  private told = new Set<string>();

  /** the class this device is in, if it's connected and its shared moments are switched on */
  static connect(f: Festival): FestNet | null {
    const t = (window as unknown as { __together?: { client: TogetherClient; layer: StoryLayer } }).__together;
    return t && t.client.status === 'joined' && t.client.opts.moments ? new FestNet(f, t.client, t.layer) : null;
  }

  private constructor(
    private f: Festival,
    private c: TogetherClient,
    private layer: StoryLayer,
  ) {
    this.offs.push(c.events.on((e) => e.k === 'snap' && this.invite()));
  }

  /** circles at the three booths (the games that can be played anywhere have their own lobby: src/together/play) */
  private get rounds(): (FestSnap & { g: GameId })[] {
    return (this.c.snap?.fest ?? []).filter((r): r is FestSnap & { g: GameId } => r.g in TITLE);
  }
  private name(id: string) {
    return this.c.snap?.roster.find((r) => r[0] === id)?.[1] ?? 'Someone';
  }
  private get connected() {
    return this.c.status === 'joined' && this.c.opts.moments;
  }

  /** classmates in the grove right now */
  others() {
    if (!this.connected || !this.c.snap) return 0;
    const g = this.f.site.c;
    return this.c.snap.roster.filter((r) => r[0] !== this.c.id && r[9] === 1 && r[3] === 2 && r[4] === 0 && !r[8].includes('W') && Math.hypot(r[5] - g.x, r[7] - g.z) < 60).length;
  }
  /** names already waiting at a booth */
  waiting(id: GameId): string[] {
    if (!this.connected) return [];
    return this.rounds.filter((r) => r.g === id && !r.on && r.m.length < SEATS).flatMap((r) => r.m).filter((x) => x !== this.c.id).map((x) => this.name(x));
  }

  /** somebody has sat down at a booth: let this player know, once */
  private invite() {
    const s = this.f.s;
    if (!this.f.arrived || s.minigameActive || s.dir.inCutscene || s.dlg.active) return;
    for (const r of this.rounds) {
      if (r.on || this.told.has(r.k) || r.m.includes(this.c.id) || !r.m.length) continue;
      this.told.add(r.k);
      this.layer.notice(`<b>${esc(this.name(r.m[0]))}</b> wants players for <b>${TITLE[r.g]}</b>. Go to the booth to join in.`, { kind: 'warm', ms: 11000 });
      audio.sfx('sparkle', { volume: 0.35 });
    }
  }

  /** The circle at a booth, then the round. null = stepped away; 'solo' = tired of waiting, play alone. */
  async lobby(id: GameId, play: (round: LiveRound) => Promise<GameResult>): Promise<GameResult | null | 'solo'> {
    const r = await gatherCircle(this.c, {
      g: id, title: TITLE[id], how: HOWTO[id],
      connected: () => this.connected,
      alone: () => {
        const about = this.others();
        return about ? `Calling to ${about === 1 ? 'your classmate' : `${about} classmates`} in the grove…` : 'Nobody else from your class is in the grove yet.';
      },
      hold: (close) => (this.close = close),
    });
    if (typeof r === 'string') return r === 'solo' ? 'solo' : null;
    return playRound(this.c, r, play);
  }

  dispose() {
    this.close?.();
    for (const o of this.offs.splice(0)) o();
  }
}
