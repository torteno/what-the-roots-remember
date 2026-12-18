// STORY LAYER — everything Story Together adds inside a running story, installed on top of the live Story instance
// (window.__story) without touching the story's own files: classmates' lanterns, greeting / sharing with them, the
// class HUD, the "roots remember" echoes after key choices, and the shared moments. It also tells the class room
// where this student is. If anything here fails, the story itself carries on exactly as in single player.
import * as THREE from 'three';
import { audio } from '../../audio';
import { getEngine } from '../../core/engine';
import { bus } from '../../core/events';
import type { Story } from '../../story/runtime';
import { storyState } from '../../story/state';
import { esc } from '../../ui/dom';
import { toast } from '../../ui/overlay';
import { HOME_TREE } from '../../world/layout';
import { BLOOM_INFO, type Bloom } from '../blooms';
import type { Space } from '../protocol';
import type { TogetherClient } from '../TogetherClient';
import type { Voice } from '../decision';
import type { PlayGame } from '../fest';
import { openGames, openTogether, type CatchUp, type Place } from '../panel';
import { GAME_INFO } from '../play/info';
import { openSkyEditor } from '../skyEditor';
import { isPlaying, playWithClass } from '../play/games';
import type { Layer } from '../../polish/ui/layer';
import { app } from '../../app';
import { input } from '../../core/input';
import { holdCouncil } from './council';
import { ClassHud } from './hud';
import { Moments } from './moments';
import { Places } from './places';
import { ClassStars } from './stars';
import { Wisps, type WispTarget } from './wisps';
import '../together.css';

const GREET_RANGE = 3.4;
const SHOW_RANGE = 120;
const MAX_SHOWN = 14;

/** Is the player somewhere the class shouldn't follow (their own home, the climax's solitary run)? */
function spaceOf(s: Story): Space {
  if (s.space.kind === 'cave') return 1;
  const p = s.player.pos;
  if (p.y > HOME_TREE.homePlatformY - 3 && Math.hypot(p.x - HOME_TREE.pos.x, p.z - HOME_TREE.pos.z) < 17) return 2;
  if (s.chapterIndex === 4 && storyState.step && storyState.step !== 'climb') return 2;
  return 0;
}

export class StoryLayer {
  private wisps: Wisps;
  private hud: ClassHud;
  private moments: Moments;
  private places: Places;
  private stars: ClassStars;
  private panel: Layer | null = null;
  /** circles this student has already been told about */
  private told = new Set<string>();
  private callTold = 0;
  private drawing = false;
  private lookedUp = false;
  private offs: (() => void)[] = [];
  private disposed = false;
  private alpha = 0;
  private greetIds = new Set<string>();
  private cooldown = new Map<string, number>();
  private shared = new Set<string>();
  private forced = new Set<string>();
  private lastSpace: string | null = null;
  private time = 0;
  private stripT = 0;
  private welcomed = false;
  /** answered at the roots, waiting for the class */
  private deciding: Voice | null = null;
  private readonly tmp = new THREE.Vector3();

  constructor(
    private c: TogetherClient,
    private s: Story,
  ) {
    this.wisps = new Wisps(s.root);
    this.hud = new ClassHud(s.root);
    const host = this;
    this.moments = new Moments(s, c, this.wisps, this.hud, {
      get forced() {
        return host.forced;
      },
      set forced(v: Set<string>) {
        host.forced = v;
      },
    });
    this.moments.setup(s.chapterIndex);
    this.places = new Places(s, c, this.hud, { play: (g) => void this.playGame(g), voice: () => (this.c.snap?.dec?.r ? null : this.deciding) });
    this.places.setup(s.chapterIndex);
    this.stars = new ClassStars(s.world.scene, this.hud.root, c);
    this.hud.onStrip = () => this.openPanel();
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyG' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
      this.openPanel();
    };
    window.addEventListener('keydown', onKey);
    this.offs.push(() => window.removeEventListener('keydown', onKey));
    c.setReporter(() => this.report());
    s.decideTogether = async (mine, at) => {
      this.deciding = mine;
      try {
        return await holdCouncil({ s, c, hud: this.hud, gone: () => this.disposed, free: () => this.free && s.player.control, openPanel: () => this.openPanel() }, mine, at);
      } finally {
        this.deciding = null;
        this.c.reportNow();
      }
    };
    const engine = getEngine();
    this.offs.push(
      engine.onUpdate(() => this.update(), 45),
      bus.on('story:chapter', ({ index }) => {
        this.wisps.clear();
        this.greetIds.clear();
        // the runtime clears every interactable between chapters; rebuild ours for the new one
        queueMicrotask(() => {
          if (this.disposed) return;
          this.moments.setup(index);
          this.places.setup(index);
        });
        c.reportNow();
      }),
      bus.on('story:choice', ({ id, value }) => this.onChoice(id, value)),
      c.events.on((e) => {
        if (e.k === 'greet') this.onGreeted(e.from, e.name, e.kind);
        else if (e.k === 'status' && (e.status === 'kicked' || e.status === 'closed')) {
          if (e.status === 'kicked') toast('The host removed you from the class. Your story carries on.', 'info', '', 8000);
          this.dispose();
        } else if (e.k === 'bye') {
          toast('The class room has closed. Your story carries on.', 'info', '', 8000);
        } else if (e.k === 'phase' && e.phase === 'reveal') {
          this.hud.notice('Your class is gathering for the reveal. Finish when you’re ready — or <b>pause → Quit</b> to join them now.', { kind: 'warm', ms: 12000 });
        }
      }),
    );
    (window as any).__together = { client: c, layer: this };
  }

  /** a line in the class notices, from elsewhere in the story (the festival's booths) */
  notice(html: string, o?: Parameters<ClassHud['notice']>[1]) {
    if (!this.disposed) this.hud.notice(html, o);
  }

  private report() {
    const s = this.s;
    if (s.disposed) return null;
    const p = s.player.pos;
    return { ch: s.chapterIndex, st: storyState.step ?? '', sp: spaceOf(s), x: p.x, y: p.y, z: p.z, deciding: !!this.deciding && !this.c.snap?.dec?.r };
  }

  /** the story owns the screen (cutscene, conversation, minigame, pause) */
  private get free() {
    const s = this.s;
    return !s.paused && !s.dir.inCutscene && !s.dlg.active && !s.minigameActive && s.hud.visible && !this.panel && !this.drawing && !isPlaying();
  }

  private update() {
    const s = this.s;
    if (this.disposed) return;
    if (s.disposed) return this.dispose();
    const dt = s.realDt || 1 / 60;
    this.time += dt;
    const snap = this.c.snap;
    const moments = this.c.opts.moments;
    const free = this.free;
    const mySpace = spaceOf(s);
    const camera = s.space.camera;

    // lanterns live in whichever scene the player is in (the caves are a separate scene)
    const spaceKey = s.space.kind;
    if (spaceKey !== this.lastSpace) {
      this.lastSpace = spaceKey;
      this.wisps.clear();
      this.wisps.attach(s.space.scene);
      this.places.onSpace();
    }

    // ---------------------------------------------------------- who to show
    const targets: WispTarget[] = [];
    if (snap && moments && mySpace !== 2) {
      const me = s.player.pos;
      const cands = snap.roster
        .filter((r) => r[0] !== this.c.id && r[9] === 1 && r[3] === s.chapterIndex && r[4] === mySpace && !r[8].includes('W'))
        .map((r) => ({ r, d: Math.hypot(r[5] - me.x, r[7] - me.z) }))
        .filter((x) => x.d < SHOW_RANGE || this.forced.has(x.r[0]))
        .sort((a, b) => a.d - b.d)
        .slice(0, MAX_SHOWN);
      for (const { r } of cands) targets.push({ id: r[0], name: r[1], bloom: r[2], pos: new THREE.Vector3(r[5], r[6], r[7]), forced: this.forced.has(r[0]) });
    }
    this.wisps.set(targets);
    this.alpha += ((free ? 1 : 0) - this.alpha) * (1 - Math.exp(-dt * (free ? 2.5 : 6)));
    this.wisps.update(dt, camera, this.alpha, this.c.opts.names, s.player.pos);

    // ---------------------------------------------------------- greet / share
    this.syncGreetings(targets, free && moments);

    // ---------------------------------------------------------- HUD
    this.hud.setVisible(s.hud.visible && !s.paused);
    this.stripT -= dt;
    if (this.stripT <= 0 && snap) {
      this.stripT = 0.5;
      const playing = snap.roster.filter((r) => r[9] === 1).length;
      const near = targets.filter((t) => t.pos.distanceTo(s.player.pos) < 30).length;
      this.hud.setStrip(this.c.code, playing, moments ? near : 0, this.c.status === 'joined' ? 'ok' : 'wait', moments ? openGames(this.c).length : 0);
      if (moments && free) this.invite();
      this.callToRoots(free);
      if (free && !this.lookedUp && this.stars.count) {
        this.lookedUp = true;
        const n = this.stars.count;
        this.hud.notice(`Look up. ${n === 1 ? 'There’s a constellation' : `There are ${n} constellations`} in this sky that your class drew.`, { kind: 'silver', ms: 7000 });
      }
    }
    if (moments && !this.welcomed && free && mySpace === 0 && s.chapterIndex <= 1) {
      this.welcomed = true;
      if (!this.c.hasDone('welcome')) {
        this.c.markDone('welcome');
        this.hud.notice('Your classmates’ lanterns drift through the village. Walk up to one to greet them. ' + (input.isTouch ? 'Tap your <b>class badge</b>' : 'Press <b>G</b>') + ' for games and things to do together, whenever you like.', { kind: 'warm', ms: 11000 });
      }
    }
    try {
      this.moments.update(dt, camera, free);
      this.places.update(dt, camera, free);
      this.stars.update(dt, this.time, camera, s.world.timeOfDay, s.space.kind === 'world' && moments, free);
      this.hud.update(camera, s.player.pos, free);
    } catch (e) {
      console.warn('[together] moments', e);
    }
  }

  // ------------------------------------------------------------------ things to do together
  /** the list of everything on offer (G, or the class badge) */
  openPanel() {
    const s = this.s;
    if (this.disposed || this.panel || !this.free || !s.player.control || this.c.status !== 'joined') return;
    if (!this.c.opts.moments) return this.hud.notice('Your teacher has switched the shared games off for this class.', { ms: 4000 });
    s.player.control = false;
    s.unlock();
    this.panel = openTogether({
      c: this.c,
      play: (g) => void this.playGame(g),
      places: () => {
        const me = s.player.pos;
        return [...this.moments.places().map((p) => ({ ...p, d: p.pos ? p.pos.distanceTo(me) : 0 })), ...this.places.list()];
      },
      show: (p: Place) => {
        this.places.show(p.id === this.places.guiding ? null : p);
        if (s.player.control && !s.paused) s.lock();
      },
      draw: () => void this.drawStars(),
      shown: this.places.guiding,
      catchUp: () => this.catchUp(),
      onClose: (next) => {
        this.panel = null;
        if (s.disposed) return;
        if (!s.dir.inCutscene && !s.dlg.active) s.player.control = true;
        if (!next && s.player.control && !s.paused) s.lock();
      },
    });
  }

  /** the drawing screen, with the story held still behind it */
  private async drawStars() {
    const s = this.s;
    s.player.control = false;
    this.drawing = true;
    try {
      await openSkyEditor(this.c);
    } finally {
      this.drawing = false;
      if (!s.disposed && !s.dir.inCutscene && !s.dlg.active) {
        s.player.control = true;
        if (!s.paused) s.lock();
      }
    }
  }

  private async playGame(g: PlayGame) {
    const s = this.s;
    if (this.disposed || s.disposed || s.minigameActive || s.dir.inCutscene || s.dlg.active) return;
    try {
      await s.minigame(() => playWithClass(this.c, g));
    } catch (e) {
      if (!(e instanceof Error && e.message === 'story:cancelled')) console.warn('[together] game', e);
    }
  }

  /** somebody is looking for players: say so once per circle */
  private invite() {
    for (const r of openGames(this.c)) {
      if (this.told.has(r.k)) continue;
      this.told.add(r.k);
      const who = this.c.snap?.roster.find((x) => x[0] === r.m[0]);
      this.hud.notice(`<b>${esc(who?.[1] ?? 'A classmate')}</b> wants players for <b>${GAME_INFO[r.g].title}</b>. ${input.isTouch ? 'Tap your class badge' : 'Press <b>G</b>'} to join in from here.`, { bloom: who?.[2], kind: 'warm', ms: 8000 });
      audio.sfx('sparkle', { volume: 0.3 });
      return; // (one at a time)
    }
  }

  // ------------------------------------------------------------------ the class is deciding without them
  /** the student hasn't reached the Elder's question yet */
  private get behind() {
    const ch = this.s.chapterIndex, st = storyState.step ?? '';
    return ch < 3 || (ch === 3 && !this.deciding && ['', 'roots'].includes(st));
  }
  private callToRoots(free: boolean) {
    if (this.deciding) return; // (the council shows its own card)
    const d = this.c.snap?.dec, on = this.c.opts.outcome === 'class' && !!d && !!d.ends && !d.all && !d.r && this.behind;
    if (!on) {
      if (this.callTold) this.hud.hideCouncil();
      this.callTold = 0;
      return;
    }
    const left = Math.max(0, (d!.ends - this.c.hostNow()) / 1000);
    if (this.callTold !== d!.ends) {
      this.callTold = d!.ends;
      if (free) audio.sfx('metal_ring', { volume: 0.35, pitch: 0.8 });
    }
    this.hud.showCall(left, `${input.isTouch ? 'Tap your class badge' : 'Press <b>G</b>'} to go to the roots now and give your voice. Or carry on: your story will catch up with the answer.`);
  }
  /** skipping ahead is always the student's own choice */
  private catchUp(): CatchUp | null {
    const d = this.c.snap?.dec;
    if (this.c.opts.outcome !== 'class' || !d || !this.behind) return null;
    const call = !!d.ends && !d.all && !d.r, reveal = this.c.phase === 'reveal';
    if (!call && !reveal) return null;
    const ch = this.s.chapterIndex;
    const skip = ['the sealed caves and the first silver flowers', 'the first silver flowers and the festival', 'the rest of the silver weeks', 'the last few steps'][Math.min(3, ch)];
    return {
      title: call ? `Your class is deciding. ${Math.ceil(Math.max(0, (d.ends - this.c.hostNow()) / 1000))} seconds left.` : 'Your class is ready to look back together.',
      text: ch === 3 ? 'You can be at the Mother Tree’s roots in a moment.' : `You can go straight to the Mother Tree’s roots. You’d skip ${skip}; you can play them afterwards from the Chapters menu.`,
      button: 'Go to the roots now',
      go: () => {
        audio.sfx('ui_confirm');
        void app.go('story', { chapter: 3, step: 'choice' });
      },
    };
  }

  private syncGreetings(targets: WispTarget[], on: boolean) {
    const s = this.s;
    const now = this.time;
    const me = s.player.pos;
    const near = new Set<string>();
    if (on) {
      for (const t of targets) {
        const f = this.wisps.feetOf(t.id);
        if (!f) continue;
        if (Math.hypot(f.x - me.x, f.z - me.z) < GREET_RANGE && Math.abs(f.y - me.y) < 2.6 && (this.cooldown.get(t.id) ?? -1) < now) near.add(t.id);
      }
    }
    for (const id of [...this.greetIds]) {
      if (!near.has(id) || !s.interact.has(`tg_greet_${id}`)) {
        s.interact.remove(`tg_greet_${id}`);
        this.greetIds.delete(id);
      }
    }
    for (const id of near) {
      if (this.greetIds.has(id)) continue;
      const t = targets.find((x) => x.id === id)!;
      const sharing = s.chapterIndex === 2 && storyState.step === 'distribute' && !this.shared.has(id);
      this.greetIds.add(id);
      s.addInteract({
        id: `tg_greet_${id}`,
        label: sharing ? `Share a silver bloom with ${t.name}` : `Greet ${t.name}`,
        pos: () => this.wisps.feetOf(id) ?? this.tmp.set(0, -999, 0),
        radius: GREET_RANGE,
        icon: 'talk',
        markerRange: 0,
        priority: -1,
        once: true,
        onInteract: () => this.greet(id, t.name, t.bloom, sharing),
      });
    }
  }

  private greet(id: string, name: string, bloom: Bloom, silver: boolean) {
    const s = this.s;
    this.cooldown.set(id, this.time + (silver ? 2 : 6));
    this.greetIds.delete(id);
    this.c.greet(id, silver ? 'silver' : 'wave');
    this.wisps.pulse(id);
    const at = this.wisps.lightOf(id)?.clone() ?? s.player.pos.clone().add(new THREE.Vector3(0, 1.5, 0));
    if (silver) {
      this.shared.add(id);
      s.world.burst('silver', at, 26);
      audio.sfx('shimmer', { volume: 0.5 });
      s.addProsperity(2, -1);
      this.hud.notice(`You shared a silver bloom with <b>${esc(name)}</b>. It went from hand to hand, the way the silver always did.`, { bloom, kind: 'silver' });
    } else {
      s.world.burst('pollen', at, 16, BLOOM_INFO[bloom].hex);
      audio.sfx('sparkle', { volume: 0.4 });
      this.hud.notice(`You greeted <b>${esc(name)}</b>.`, { bloom, ms: 3200 });
    }
  }

  private onGreeted(from: string, name: string, kind: 'wave' | 'silver') {
    const s = this.s;
    const r = this.c.snap?.roster.find((x) => x[0] === from);
    const bloom: Bloom = r?.[2] ?? 'violet';
    this.wisps.pulse(from);
    if (kind === 'silver') {
      this.hud.notice(`<b>${esc(name)}</b> pressed a silver bloom into your hand. It hummed.`, { bloom, kind: 'silver', ms: 6500 });
      if (this.free) s.world.burst('silver', s.player.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 22);
      audio.sfx('shimmer', { volume: 0.45 });
    } else {
      this.hud.notice(`<b>${esc(name)}</b> waves to you.`, { bloom, ms: 4200 });
      audio.sfx('sparkle', { volume: 0.3 });
    }
  }

  /** after the choices the whole class faces, show how the class chose (counts from before yours arrives) */
  private onChoice(id: string, value: string) {
    if (!this.c.opts.moments) return;
    const t = this.c.snap?.tally ?? {};
    const n = (k: string, v: string) => t[k]?.[v] ?? 0;
    const show = (lines: string[]) => setTimeout(() => !this.disposed && this.hud.echo('The roots remember', lines), 1400);
    if (id === 'ration') {
      const took = n('ration', 'took'),
        left = n('ration', 'left');
      if (took + left === 0) show(['You are the first of your class to stand before the healers.', value === 'took' ? 'You took your ration.' : 'You left it for the weaver’s boy.']);
      else show([`<b>${took}</b> of your class took their ration. <b>${left}</b> left it for the weaver’s boy.`, value === 'took' ? 'You took yours.' : 'You left yours.']);
    } else if (id === 'press_flower') {
      if (this.c.opts.outcome === 'class') return; // (one voice among many: story/council.ts takes it from here)
      const press = n('press_flower', 'press'),
        back = n('press_flower', 'step_back');
      if (press + back === 0) show(['No one in your class has stood at these roots before you.', value === 'press' ? 'You pressed the flower in.' : 'You stepped back.']);
      else show([`<b>${press}</b> of your class pressed the flower into the roots. <b>${back}</b> stepped back.`, value === 'press' ? 'You pressed it in.' : 'You stepped back.']);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.offs.forEach((f) => f());
    this.offs = [];
    for (const id of this.greetIds) this.s.interact.remove(`tg_greet_${id}`);
    this.greetIds.clear();
    try {
      this.moments.dispose();
      this.places.dispose();
      this.stars.dispose();
      this.panel?.close();
    } catch {
      /* ignore */
    }
    this.wisps.dispose();
    this.hud.dispose();
    this.s.decideTogether = null;
    this.c.setReporter(null);
    if ((window as any).__together?.layer === this) delete (window as any).__together;
  }
}

/** Installs the layer whenever the story screen mounts while a class is live. Returns an uninstaller. */
export function watchStory(c: TogetherClient): () => void {
  let layer: StoryLayer | null = null;
  let poll = 0;
  const tryInstall = () => {
    clearInterval(poll);
    let tries = 0;
    poll = window.setInterval(() => {
      const s = (window as any).__story as Story | null;
      if (s && !s.disposed) {
        clearInterval(poll);
        layer?.dispose();
        try {
          layer = new StoryLayer(c, s);
        } catch (e) {
          console.warn('[together] story layer failed — the story carries on without it', e);
        }
      } else if (++tries > 200) clearInterval(poll);
    }, 100);
  };
  const off = bus.on('screen:changed', ({ to }) => {
    if (to === 'story') {
      c.markStarted();
      tryInstall();
    } else {
      layer?.dispose();
      layer = null;
    }
  });
  if ((window as any).__story) tryInstall();
  return () => {
    off();
    clearInterval(poll);
    layer?.dispose();
    layer = null;
  };
}
