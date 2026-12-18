// PLACES — optional things to do with the class, standing in the world where the story already goes. Walk past any of
// them and nothing is lost; none of them ever holds the story up.
//   games     a spot for each of the games that can be played anywhere (src/together/play)
//   cairn     the class cairn at the offering shrine, bigger every time somebody stacks stones
//   bells     wind-bells hidden off the path (Chapters I, III, IV): whoever finds one rings it for the whole class
//   ribbons   tied to the Mother Tree's rails, for whoever climbs after you (Chapters IV, V)
//   reasons   at the roots, while the class decides: say why (kept for the reveal, so it can't sway anybody)
import * as THREE from 'three';
import { audio } from '../../audio';
import type { Story } from '../../story/runtime';
import { storyState } from '../../story/state';
import { esc } from '../../ui/dom';
import { MT_DECK } from '../../world/hero/heroLayout';
import { BLOOM_INFO } from '../blooms';
import { BELLS, BELL_TOTAL } from '../commons';
import type { PlayGame } from '../fest';
import { openGames, type Place } from '../panel';
import { GAME_INFO } from '../play/info';
import { note, PENTA } from '../play/paint';
import type { TogetherClient } from '../TogetherClient';
import type { Voice } from '../decision';
import type { ClassHud } from './hud';
import { BellProp, BreathProp, CairnProp, EchoProp, JarProp, RibbonsProp, SkipStonesProp, type Prop, type RibbonSpot } from './props';

const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const isCancel = (e: unknown) => e instanceof Error && e.message === 'story:cancelled';

/** roughly where each bell hangs; the nearest open ground is used */
export const BELL_AT: Record<number, [number, number]> = {
  0: [-36, -31], 1: [25, -45], 2: [53, 9], 3: [-13, 53], 4: [39, 45], 5: [-51, 3], 6: [-21, -59],
  10: [61, -31], 11: [-45, 43], 12: [7, -67], 13: [-59, -15], 14: [15, 51], 15: [31, -13],
  20: [-27, -5], 21: [45, 23], 22: [-5, 39], 23: [13, -41], 24: [-43, -39], 25: [57, -9],
};

export const REASONS: Record<Voice, [string, string][]> = {
  press: [
    ['heal', 'So nobody has to go without again.'],
    ['works', 'Because it works. We can all see it working.'],
    ['brave', 'Because being afraid isn’t a reason.'],
    ['late', 'Because I’ve already started.'],
  ],
  step_back: [
    ['warned', 'Because we were warned.'],
    ['ask', 'Because it isn’t ours to ask that of it.'],
    ['slow', 'Because the slow things are the ones that last.'],
    ['unsure', 'Because I don’t know what happens next.'],
  ],
};

export interface PlacesHost {
  /** open a game from here */
  play(g: PlayGame): void;
  /** the student's own answer, while the class is still deciding */
  voice(): Voice | null;
}

interface GameSpot {
  g: PlayGame;
  id: string;
  title: string;
  line: string;
  label: string;
  pos: THREE.Vector3;
  on(): boolean;
}
interface Bell {
  i: number;
  prop: BellProp;
  pos: THREE.Vector3;
  next: number;
}

/** before the player is out and about (or in the story's own solitary stretches) */
const ALONE: Record<number, string[]> = { 0: ['wake', 'curtains', 'desk', 'view'], 2: ['cultivate', 'elder', 'press'], 4: ['summit'], 5: ['seed', 'end', 'reflect'] };

export class Places {
  private chapter = -1;
  private space = '';
  private props: Prop[] = [];
  private offs: (() => void)[] = [];
  private spots: GameSpot[] = [];
  private bells: Bell[] = [];
  private cairn: CairnProp | null = null;
  private ribbons: RibbonsProp | null = null;
  private ribbonCount = [0, 0, 0];
  private decks: { pos: THREE.Vector3; angle: number; deck: number; tie: boolean }[] = [];
  private knownBells: Set<number> | null = null;
  private guide: Place | null = null;
  private t = 0;
  private reasonAt: THREE.Vector3 | null = null;
  private busy = false;

  constructor(
    private s: Story,
    private c: TogetherClient,
    private hud: ClassHud,
    private host: PlacesHost,
  ) {}

  private get on() {
    return this.c.opts.moments && this.c.status === 'joined';
  }
  private get out() {
    return !(ALONE[this.chapter] ?? []).includes(storyState.step ?? ALONE[this.chapter]?.[0] ?? '');
  }

  // ------------------------------------------------------------------------------------------------ building
  setup(chapter: number) {
    this.teardown();
    this.chapter = chapter;
    this.space = this.s.space.kind;
    if (!this.c.opts.moments) return;
    try {
      if (this.space === 'cave') return this.buildCave();
      if (chapter === 1) this.buildRiver();
      else if (chapter === 5) this.buildRuins();
      else this.buildVillage();
    } catch (e) {
      console.warn('[together] places', e);
    }
  }
  /** the player has gone into the caves, or come out */
  onSpace() {
    if (this.chapter >= 0 && this.space !== this.s.space.kind) this.setup(this.chapter);
  }

  private teardown() {
    for (const p of this.props) p.dispose();
    this.props = [];
    for (const f of this.offs.splice(0)) f();
    this.spots = [];
    this.bells = [];
    this.decks = [];
    this.cairn = null;
    this.ribbons = null;
    this.ribbonCount = [0, 0, 0];
    this.reasonAt = null;
    this.show(null);
  }
  dispose() {
    this.teardown();
  }

  /** the nearest open, level ground to a spot */
  private ground(x: number, z: number, y: number | null = null, room = 0.7, reach = 7) {
    const s = this.s;
    const test = (px: number, pz: number) => {
      const from = y ?? s.world.heightAt(px, pz);
      const g = s.space.groundAt(px, from + 1.5, pz, 2.2);
      if (g === null || Math.abs(g - from) > 1.6) return null;
      const p = V3(px, g, pz), q = p.clone();
      s.space.collide(q, room, g);
      if (q.distanceToSquared(p) > 0.003) return null;
      for (const [dx, dz] of [[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]]) {
        const n = s.space.groundAt(px + dx, g + 1, pz + dz, 1.6);
        if (n === null || Math.abs(n - g) > 0.45) return null;
      }
      return p;
    };
    for (let r = 0; r <= reach; r += 0.9)
      for (let k = 0, n = r ? Math.ceil(r * 5) : 1; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + r, p = test(x + Math.cos(a) * r, z + Math.sin(a) * r);
        if (p) return p;
      }
    return null;
  }

  private put(p: Prop, at: THREE.Vector3, turn = 0) {
    p.root.position.copy(at);
    p.root.rotation.y = turn;
    this.s.space.scene.add(p.root);
    p.root.updateMatrixWorld(true);
    this.props.push(p);
  }
  private solid(at: THREE.Vector3, r: number) {
    const col = this.s.world.collision;
    if (this.space !== 'world' || !col?.addBlocker) return;
    const b = col.addBlocker({ kind: 'circle', x: at.x, z: at.z, r, y0: at.y - 0.5, y1: at.y + 1.6, tag: 'tg-place' });
    this.offs.push(() => (b.enabled = false));
  }

  private addGame(o: Omit<GameSpot, 'id' | 'title' | 'line' | 'on'> & { title?: string; line?: string; on?: () => boolean; radius?: number }) {
    const spot: GameSpot = { id: `game-${o.g}`, title: o.title ?? GAME_INFO[o.g].title, line: o.line ?? GAME_INFO[o.g].line, on: o.on ?? (() => true), g: o.g, label: o.label, pos: o.pos };
    this.spots.push(spot);
    const it = {
      id: `tg_${spot.id}`, label: o.label, pos: spot.pos, radius: o.radius ?? 3, icon: 'use' as const, markerRange: 26, priority: -0.5,
      enabled: () => {
        if (!this.on || !this.out || !spot.on() || this.busy) return false;
        // (somebody is already there: say so in the prompt)
        const r = openGames(this.c).find((x) => x.g === o.g);
        const who = r ? this.c.snap?.roster.find((x) => x[0] === r.m[0])?.[1] : null;
        it.label = who ? `${o.label} with ${who}` : o.label;
        return true;
      },
      onInteract: () => this.host.play(o.g),
    };
    this.offs.push(this.s.addInteract(it));
  }

  private buildVillage() {
    const s = this.s, ch = this.chapter;
    // ---- the class cairn, beside the offering shrine
    const sh = s.A('offeringShrine', V3(-6, 0, 15));
    const at = this.ground(sh.x - 2.6, sh.z + 3.2, sh.y, 1.5, 6);
    if (at) {
      this.cairn = new CairnProp(this.c.snap?.com?.st ?? 0);
      this.put(this.cairn, at);
      this.solid(at, 0.8);
      this.addGame({ g: 'cairn', label: 'Stack stones on the class cairn', pos: at, title: 'The class cairn', line: 'Stack a pile of your own. Every stone goes on the cairn.', radius: 3.2 });
    }
    // ---- sitting with the tree (not where Chapter IV's question is asked)
    if (ch === 0 || ch === 3) {
      const p = this.ground(17, -12, null, 0.9, 8);
      if (p) {
        this.put(new BreathProp(), p);
        this.addGame({ g: 'breath', label: 'Sit and breathe with the Mother Tree', pos: p, line: 'A quiet place between the roots. A minute, no more.' });
      }
    }
    // ---- fireflies come out in the evening
    if (ch === 2 || ch === 4) {
      const fp = s.world.anchors.firePits ? V3(-30, 0, -18) : V3(-30, 0, -18), p = this.ground(fp.x + 5.5, fp.z + 6, null, 0.8, 8);
      if (p) {
        this.put(new JarProp(), p, 1.2);
        this.addGame({ g: 'flies', label: 'Call the fireflies', pos: p, title: 'Fireflies by the fire pit', on: () => this.s.world.timeOfDay > 17.4 || this.s.world.timeOfDay < 5 });
      }
    }
    this.buildBells();
    if (ch === 3 || ch === 4) this.buildRibbons();
    if (ch === 3) this.buildReasons();
  }

  private buildRiver() {
    const s = this.s, w = s.A('riverBridgeWest', V3(157.5, -95.4, -55)), e = s.A('riverBridgeEast', V3(176, -95, -58));
    const along = V3(e.x - w.x, 0, e.z - w.z).normalize(), side = V3(-along.z, 0, along.x);
    // on the near bank, a few steps up or down the river from the bridge
    for (const k of [6, -6, 9, -9]) {
      const q = w.clone().addScaledVector(side, k).addScaledVector(along, -1.5), p = this.ground(q.x, q.z, w.y, 0.9, 4);
      if (!p) continue;
      this.put(new SkipStonesProp(), p, 0.6);
      this.solid(p, 0.6);
      this.addGame({ g: 'skip', label: 'Skip stones across the river', pos: p, title: 'Flat stones by the bridge', radius: 3 });
      break;
    }
  }

  private buildCave() {
    const a = this.s.world.cave?.anchors ?? {}, pool = a.sulfurPool ?? a.entrance;
    if (!pool) return;
    // just off the way in, between the pool and the chamber
    const to = a.veinChamber ?? pool, d = V3(to.x - pool.x, 0, to.z - pool.z);
    if (d.lengthSq() > 0.1) d.normalize();
    for (const k of [0, 3, -3, 6]) {
      const p = this.ground(pool.x + d.x * k, pool.z + d.z * k, pool.y, 0.8, 5);
      if (!p) continue;
      this.put(new EchoProp(), p, Math.atan2(-d.x, -d.z));
      this.addGame({ g: 'echo', label: 'Sing to the echo stones', pos: p, title: 'The echo stones', radius: 2.8 });
      break;
    }
  }

  /** the epilogue: what the class built is still standing */
  private buildRuins() {
    const s = this.s, n = this.c.snap?.com?.st ?? 0;
    if (!n) return;
    const b = s.A('homeStairsBase', V3(-30, 0, 24)), p = this.ground(b.x + 6, b.z + 3, null, 1.3, 8);
    if (!p) return;
    this.cairn = new CairnProp(n);
    this.put(this.cairn, p);
    this.solid(p, 0.9);
    let said = false;
    this.offs.push(
      s.addInteract({
        id: 'tg_cairn_after', label: 'Look at the cairn', pos: p, radius: 3.2, icon: 'look', markerRange: 20, priority: -0.5,
        enabled: () => this.on && storyState.step === 'ruins' && !said,
        onInteract: async () => {
          said = true;
          await s.narrate(`The cairn was still standing. ${n === 1 ? 'One stone' : `${n} stones`}, put there one at a time.`, 4);
          await s.narrate('Nobody had asked it to grow any faster.', 3.4);
        },
      }),
    );
  }

  // ------------------------------------------------------------------------------------------------ wind-bells
  private buildBells() {
    const set = BELLS[this.chapter];
    if (!set) return;
    const have = new Set((this.c.snap?.com?.b ?? []).map((b) => b[0]));
    for (let i = set.from; i < set.from + set.n; i++) {
      const [x, z] = BELL_AT[i], p = this.ground(x, z, null, 0.6, 9);
      if (!p) continue;
      const prop = new BellProp(have.has(i));
      this.put(prop, p, (i * 2.4) % 6.28);
      const bell: Bell = { i, prop, pos: p, next: 1 + Math.random() * 3 };
      this.bells.push(bell);
      const it = {
        id: `tg_bell${i}`, label: 'Ring the wind-bell', pos: () => prop.at(), radius: 2.4, icon: 'use' as const, markerRange: 0, priority: -0.6,
        enabled: () => {
          const by = this.finder(i);
          it.label = by ? `Ring the wind-bell ${by === this.c.name ? 'you' : by} found` : 'Ring the wind-bell';
          return this.on && this.out;
        },
        onInteract: () => this.ring(bell),
      };
      this.offs.push(this.s.addInteract(it));
    }
  }
  private finder(i: number) {
    return this.c.snap?.com?.b.find((b) => b[0] === i)?.[1] ?? null;
  }
  private ring(b: Bell) {
    b.prop.ring(1);
    b.next = 6;
    const f = [0, 2, 4, 7].map((k) => PENTA[(k + b.i) % 8] * 2);
    f.forEach((x, k) => note(x, { v: 0.8, len: 2.4, delay: k * 0.11 }));
    const who = this.finder(b.i);
    if (who || this.c.hasDone(`bell${b.i}`)) return;
    this.c.markDone(`bell${b.i}`);
    this.knownBells?.add(b.i);
    this.c.add('bell', { i: b.i });
    this.s.world.burst('pollen', b.prop.at(), 26, 0xffd9a0);
    const n = (this.c.snap?.com?.b.length ?? 0) + 1;
    this.hud.notice(`You found a hidden wind-bell. The whole class heard it. <b>${n} of ${BELL_TOTAL}</b>.`, { kind: 'silver', ms: 6000 });
  }
  /** somebody else has found one, somewhere */
  private hearBells(free: boolean) {
    const b = this.c.snap?.com?.b ?? [];
    if (!this.knownBells) {
      if (this.c.snap) this.knownBells = new Set(b.map((x) => x[0]));
      return;
    }
    if (!free) return;
    for (const [i, name] of b) {
      if (this.knownBells.has(i)) continue;
      this.knownBells.add(i);
      this.bells.find((x) => x.i === i)?.prop.ring(1);
      [0, 2, 4].forEach((k) => note(PENTA[(k + i) % 8] * 2, { v: 0.22, len: 2, delay: k * 0.09 }));
      this.hud.notice(`Far off, a bell. <b>${esc(name)}</b> found it. ${b.length} of ${BELL_TOTAL}.`, { kind: 'silver', ms: 5200 });
      return; // (one at a time)
    }
  }

  // ------------------------------------------------------------------------------------------------ ribbons
  private buildRibbons() {
    const s = this.s;
    if (!s.world.anchors.motherTreeLowerDeck) return;
    const A = ['motherTreeLowerDeck', 'motherTreeMiddleDeck', 'motherTreeHighestDeck'].map((k) => s.world.anchors[k]);
    this.ribbons = new RibbonsProp(72);
    this.put(this.ribbons, V3(0, 0, 0));
    A.forEach((a, deck) => {
      if (!a) return;
      const angle = Math.atan2(a.z, a.x) + 0.2, r = MT_DECK[deck].r1 - 1;
      const pos = V3(Math.cos(angle) * r, a.y, Math.sin(angle) * r);
      // (in Chapter V the story takes over the moment you reach the top)
      const tie = this.chapter !== 4 || deck < 2;
      this.decks.push({ pos, angle, deck, tie });
      if (!tie) return;
      this.offs.push(
        s.addInteract({
          id: `tg_ribbon${deck}`, label: 'Tie a ribbon to the rail', pos, radius: 3, icon: 'use', markerRange: 18, priority: -0.5,
          enabled: () => this.on && this.out && !this.busy && !this.c.hasDone(`ribbon${deck}`),
          onInteract: () => this.tie(deck),
        }),
      );
    });
    // sitting down for a moment, halfway up (Chapter V only: the story never stops you there)
    if (this.chapter === 4 && A[1]) {
      const angle = Math.atan2(A[1].z, A[1].x) - 0.28, r = (MT_DECK[1].r0 + MT_DECK[1].r1) / 2, p = this.ground(Math.cos(angle) * r, Math.sin(angle) * r, A[1].y, 0.6, 2.5);
      if (p) {
        this.put(new BreathProp(), p);
        this.addGame({ g: 'breath', label: 'Catch your breath with the tree', pos: p, title: 'Halfway up', line: 'Stop for a minute and breathe with the Mother Tree.', radius: 2.4 });
      }
    }
    this.syncRibbons(true);
  }
  private knot(deck: number, k: number): RibbonSpot {
    const d = this.decks.find((x) => x.deck === deck)!, r = MT_DECK[deck].r1 - 0.2;
    // outward from where you tie them, one side then the other
    const a = d.angle + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * (0.21 / r) + 0.02, out = V3(Math.cos(a), 0, Math.sin(a));
    return { p: V3(out.x * (r - 0.1), MT_DECK[deck].y + 1.03, out.z * (r - 0.1)), out };
  }
  private syncRibbons(now = false) {
    const rb = this.ribbons;
    if (!rb) return;
    const list = this.c.snap?.com?.r ?? [], have = [0, 0, 0];
    for (const [, bloom, deck] of list) {
      if (!this.decks.some((x) => x.deck === deck)) continue;
      if (have[deck] >= this.ribbonCount[deck]) {
        rb.add(this.knot(deck, this.ribbonCount[deck]), BLOOM_INFO[bloom]?.hex ?? 0xb79cff, now);
        this.ribbonCount[deck]++;
      }
      have[deck]++;
    }
  }
  private async tie(deck: number) {
    const s = this.s;
    if (this.busy) return;
    this.busy = true;
    const ctl = s.player.control;
    s.player.control = false;
    try {
      const before = (this.c.snap?.com?.r ?? []).filter((r) => r[2] === deck && r[0] !== this.c.name);
      const k = this.knot(deck, this.ribbonCount[deck]);
      s.player.faceToward(k.p, false);
      s.player.setPose('reach');
      await s.wait(0.7);
      this.ribbons?.add(k, BLOOM_INFO[this.c.bloom].hex);
      this.ribbonCount[deck]++;
      this.c.markDone(`ribbon${deck}`);
      this.c.add('ribbon', { i: deck });
      audio.sfx('pickup_flower', { volume: 0.5 });
      note(PENTA[deck * 2 + 1] * 2, { v: 0.6, len: 1.6 });
      await s.wait(0.5);
      const last = before[before.length - 1];
      this.hud.notice(
        last
          ? `You tied your ribbon next to <b>${esc(last[0])}</b>’s. ${before.length + 1} on this rail now.`
          : 'The first ribbon on this rail. Whoever climbs after you will see it.',
        { bloom: this.c.bloom, ms: 5500 },
      );
    } catch (e) {
      if (!isCancel(e)) console.warn('[together] ribbon', e);
    } finally {
      this.busy = false;
      if (!s.disposed) {
        s.player.setPose(null);
        if (!s.dir.inCutscene && !s.dlg.active) s.player.control = ctl || s.player.control;
      }
    }
  }

  // ------------------------------------------------------------------------------------------------ reasons
  private buildReasons() {
    const s = this.s, at = s.A('apparatusSpot', s.propPos('apparatus', V3(-13.4, 0, 7.8)));
    this.reasonAt = at.clone();
    this.offs.push(
      s.addInteract({
        id: 'tg_why', label: 'Tell the tree why', pos: this.reasonAt, radius: 3.6, icon: 'talk', markerRange: 60, priority: -0.3,
        enabled: () => this.on && !!this.host.voice() && !this.c.hasDone('why') && !this.busy,
        onInteract: () => this.why(),
      }),
    );
  }
  private async why() {
    const s = this.s, v = this.host.voice();
    if (!v) return;
    const list = REASONS[v];
    await s.talk(null, async () => {
      await s.sayNarration(v === 'press' ? 'I put my palm to the bark. If I was going to ask this of it, it could at least know why.' : 'I put my palm to the bark. It had not asked for a reason. I had one anyway.', 4);
      const i = await s.choose(list.map((r) => r[1]));
      this.c.choice('tg_why', list[i][0]);
      this.c.markDone('why');
      await s.sayNarration('The tree said nothing. It has heard a great many reasons.', 3.4);
    });
  }

  // ------------------------------------------------------------------------------------------------ the list in the panel
  list(): (Place & { d: number })[] {
    if (!this.on || !this.out) return [];
    const me = this.s.player.pos, out: (Place & { d: number })[] = [];
    const add = (p: Place) => out.push({ ...p, d: p.pos ? p.pos.distanceTo(me) : 0 });
    if (this.reasonAt && this.host.voice()) add({ id: 'why', title: 'Tell the tree why', line: 'Back at the roots. It’s kept for the reveal.', pos: this.reasonAt, done: this.c.hasDone('why') });
    for (const g of this.spots) if (g.on()) add({ id: g.id, title: g.title, line: g.line, pos: g.pos });
    if (this.decks.length) {
      const next = this.decks.filter((d) => d.tie && !this.c.hasDone(`ribbon${d.deck}`)).sort((a, b) => a.deck - b.deck)[0];
      add({ id: 'ribbons', title: 'Ribbons on the rail', line: next ? 'Tie one on as you climb, for whoever comes after you.' : 'Yours are on the rail. They’ll know you were here.', pos: next?.pos, done: !next });
    }
    if (this.bells.length) {
      const left = this.bells.filter((b) => !this.finder(b.i) && !this.c.hasDone(`bell${b.i}`)).length;
      add({ id: 'bells', title: 'Hidden wind-bells', line: left ? `${left} still to find in this chapter, off the path. Listen for them.` : 'The class has found every one in this chapter.', done: !left });
    }
    return out.sort((a, b) => Number(!!a.done) - Number(!!b.done) || (a.pos ? a.d : 1e4) - (b.pos ? b.d : 1e4));
  }
  get guiding() {
    return this.guide?.id ?? null;
  }
  show(p: Place | null) {
    this.guide = p?.pos ? p : null;
    this.hud.setGuide(this.guide?.pos ?? null, p?.title ?? '');
  }

  // ------------------------------------------------------------------------------------------------ every frame
  update(dt: number, camera: THREE.Camera, free: boolean) {
    this.t += dt;
    const s = this.s, me = s.player.pos;
    for (const p of this.props) {
      const d = p === this.ribbons ? 0 : p.root.position.distanceTo(camera.position);
      p.root.visible = d < 140;
      if (d < 60) p.update(this.t, dt);
    }
    if (!this.on) return;
    if (this.cairn && this.cairn.set(this.c.snap?.com?.st ?? 0)) {
      if (this.cairn.root.position.distanceTo(me) < 40) {
        s.world.burst('dust', this.cairn.top(), 12);
        audio.sfx('door_stone', { volume: 0.18, pitch: 1.9 });
      }
    }
    this.syncRibbons();
    this.hearBells(free);
    // a bell you haven't found yet can be heard from a little way off
    if (free)
      for (const b of this.bells) {
        const d = b.pos.distanceTo(me);
        if (d > 19 || (b.next -= dt) > 0) continue;
        b.next = 2.6 + Math.random() * 2.4;
        if (this.finder(b.i)) continue;
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), to = b.pos.clone().sub(me).normalize(), v = Math.pow(1 - d / 19, 1.6);
        b.prop.ring(0.35);
        note(PENTA[b.i % 8] * 4, { v: 0.1 + v * 0.4, len: 1.8, pan: right.dot(to) * 0.8 });
        note(PENTA[(b.i + 2) % 8] * 4, { v: 0.06 + v * 0.25, len: 1.5, pan: right.dot(to) * 0.8, delay: 0.16 });
      }
    if (this.guide?.pos && (this.guide.pos.distanceTo(me) < 4.5 || !this.out)) this.show(null);
  }
}
