// Story runtime: owns the gameplay frame (input.poll/endFrame), all story systems, cancellable waits,
// chapter sequencing, pause, checkpoints, and helper verbs used by the chapter scripts.
import * as THREE from 'three';
import { app } from '../app';
import { audio, type AdaptiveScoreState, type AmbienceProfile } from '../audio';
import { getCameraBVH, installBVH, type CameraBVH } from '../core/bvh';
import { getEngine, type Engine } from '../core/engine';
import { bus } from '../core/events';
import { input } from '../core/input';
import { clamp } from '../core/math';
import { persist, save } from '../core/save';
import { minigames } from '../minigames';
import { h } from '../ui/dom';
import { chapterCard, fade, letterbox, prompt, subtitles } from '../ui/overlay';
import { ANCHORS } from '../world/layout';
import type { World } from '../world/types';
import { CODEX_BY_ID, unlockCodex } from './codex';
import { Director } from './Director';
import { Dialogue, type ChoiceOpt, type SpeakerRef } from './dialogue/Dialogue';
import { overShoulder, Tweens, type EaseLike, type Shot } from './cutscene';
import { Hud } from './hud/Hud';
import { PauseMenu } from './hud/PauseMenu';
import { Interaction, type Interactable } from './Interaction';
import { Npc, NpcManager } from './npcs';
import { Heart } from './player/Heart';
import { PlayerController, type CameraPose } from './player/PlayerController';
import { caveSpace, worldSpace, type Space } from './spaces';
import { addStat, CHAPTERS, saveStoryState, storyState } from './state';
import { Cancelled, flatDist, isCancelled, pick, Scope, V3 } from './util';

export interface ChapterResult {
  next?: number;
  ending?: 'fall' | 'restraint';
}
/** Alt+Shift+N during the story: [chapter index, step] — the beats worth showing live */
export const PRESENTER_JUMPS: [number, string | null][] = [
  [0, null], // Ch I: waking in the Home Tree
  [0, 'healers'], // Ch I: the healers ration the last basket (first choice)
  [3, 'choice'], // Ch IV: the Elder at the roots — press the flower, or step back
  [4, 'summit'], // Ch V: the summit, the collapse, the leap
  [5, null], // Epilogue: the ruins and the blue seed
];

export interface ChapterOpts {
  step?: string | null;
  fromCinematic?: boolean;
  cameraPose?: CameraPose | null;
  /** time of day at the end of the opening cinematic (Ch. I starts there instead of 5.6) */
  timeOfDay?: number;
}
export type ChapterFn = (s: Story, o: ChapterOpts) => Promise<ChapterResult>;

interface Waiter {
  check: () => boolean;
  resolve: () => void;
  reject: (e: unknown) => void;
  tag?: string;
}

export class Story {
  readonly engine: Engine;
  readonly root: HTMLElement;
  readonly worldSpace: Space;
  space: Space;
  readonly tweens = new Tweens();
  readonly hud: Hud;
  readonly player: PlayerController;
  readonly heart = new Heart();
  readonly interact: Interaction;
  readonly dlg: Dialogue;
  readonly dir: Director;
  readonly npcs: NpcManager;
  readonly pause: PauseMenu;
  readonly state = storyState;
  scope = new Scope();
  chapterIndex = 0;
  paused = false;
  time = 0;
  lastDt = 0;
  realDt = 0;
  debugSkipping = false;
  minigameActive = false;
  disposed = false;
  /** set when navigating to credits so unmount keeps the ruined world */
  keepWorldState = false;

  private waiters: Waiter[] = [];
  private offs: (() => void)[] = [];
  private lastReal = performance.now();
  private savedTimeScale = 1;
  private expectUnlock = false;
  private restartRequested = false;
  private quitRequested = false;
  private jumpTo: number | null = null;
  private jumpStep: string | null = null;
  private caveDetach: (() => void) | null = null;
  private lantern: THREE.PointLight | null = null;
  private corruption = 0;
  private episodeRunning = false;
  private debugSkipT = 0;

  constructor(
    root: HTMLElement,
    readonly world: World,
  ) {
    this.engine = getEngine();
    this.root = root;
    root.classList.add('sx-root');
    root.style.pointerEvents = 'none';
    this.worldSpace = worldSpace(world);
    this.space = this.worldSpace;
    this.hud = new Hud(root);
    this.player = new PlayerController(world);
    this.player.setSpace(this.space);
    this.interact = new Interaction(this.player, this.hud.root);
    this.dlg = new Dialogue(root);
    this.dir = new Director(this);
    this.npcs = new NpcManager(world, () => this.space);
    this.pause = new PauseMenu(root, {
      resume: () => this.setPaused(false),
      restart: () => this.restartChapter(),
      quit: () => this.quit(),
      chapterLabel: () => `${CHAPTERS[this.chapterIndex]?.num ?? ''} · ${CHAPTERS[this.chapterIndex]?.title ?? ''}`,
    });
    this.dlg.onFrame = (s) => this.frameSpeaker(s);
    this.heart.onEpisode = () => void this.heartEpisode();

    const e = this.engine;
    this.offs.push(
      e.onUpdate(() => this.preFrame(), -100),
      e.onUpdate((dt) => this.tick(dt), 0),
      e.onUpdate(() => this.cameraFrame(), 40),
      e.onUpdate(() => input.endFrame(), 1000),
    );
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('keydown', this.onKeyDown);
    document.addEventListener('pointerlockchange', this.onLockChange);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  // ================================================================== frame
  private preFrame() {
    const now = performance.now();
    this.realDt = Math.min(0.1, (now - this.lastReal) / 1000);
    this.lastReal = now;
    input.poll();
  }

  private tick(dt: number) {
    if (this.disposed) return;
    const realDt = this.realDt;
    if (input.pressed('pause') && !this.minigameActive && !this.pause.overlay) {
      if (this.paused) this.setPaused(false);
      else if (this.canPause) this.setPaused(true);
    }
    if (input.pressed('codex') && !this.paused && this.canPause) {
      this.setPaused(true);
      void this.pause.openOverlay('codex');
    }
    if (this.paused) return;
    this.lastDt = dt;
    this.time += dt;
    if (this.debugSkipT > 0) {
      this.debugSkipT -= realDt;
      if (this.debugSkipT <= 0) {
        this.debugSkipping = false;
        this.dlg.fastForward = false;
      }
    }

    // heart
    const p = this.player;
    this.heart.episodesAllowed = this.allowEpisodes && this.gameplay;
    this.heart.update(dt, {
      moving: p.moving && p.control,
      sprinting: p.sprinting && p.speed > p.walkSpeed * 1.05,
      climbRate: p.climbRate,
      exertion: this.exertion,
    });
    // exertion is a per-frame signal: whoever is straining sets it again every frame (a hold's onHoldTick).
    // Letting go must let the heart recover, so it never sticks on.
    this.exertion = 0;
    p.speedMult = this.heart.speedMult;
    // the violet heart-flower on the narrator's chest pulses with the heart: brighter and quicker under stress
    if (this.heart.beat) this.heartPulse = 1;
    this.heartPulse = Math.max(0, this.heartPulse - realDt * (3 + this.heart.stress * 4));
    const glow = this.heart.enabled ? (this.heart.cured ? 1.25 : 0.75 + this.heart.stress * 0.9) + this.heartPulse * (0.35 + this.heart.stress * 0.6) : 1;
    (p.rig as { setHeartGlow?: (v: number) => void }).setHeartGlow?.(glow);
    p.update(dt);
    this.npcs.update(dt, p.headPos(this.tmpHead));
    this.interact.update(realDt, this.space.camera, this.gameplay);
    this.dlg.update(realDt);
    this.tweens.update(dt, realDt);
    this.runWaiters();
    this.hud.update(dt, realDt, this.heart, this.space.camera, p.pos);
    this.hud.updateTouch(realDt, this.gameplay, p.canSprint);
    save.stats.timePlayed += realDt;
  }
  private tmpHead = new THREE.Vector3();
  /** scripted exertion 0..1 for THIS frame (e.g. set from a hold's onHoldTick); cleared after the heart reads it */
  exertion = 0;
  private heartPulse = 0;
  /** chapters can suppress random heart episodes (scripted ones still work) */
  allowEpisodes = true;

  private cameraFrame() {
    if (this.disposed || this.paused) return;
    this.dir.update(this.realDt);
    if (!this.dir.active) this.player.updateCamera(this.lastDt, this.realDt);
    audio.setListener(this.space.camera);
  }

  /** free gameplay (player in control, nothing modal) */
  get gameplay() {
    return this.player.control && !this.dir.inCutscene && !this.dlg.active && !this.minigameActive && !this.paused;
  }
  private get canPause() {
    return !this.minigameActive && !this.pause.overlay;
  }

  // ================================================================== input glue
  private onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0 || this.paused || !this.gameplay) return;
    const t = e.target as HTMLElement;
    if (t.id === 'gl' || t === this.root || t.closest('.sx-hud') === this.hud.root) {
      if (!t.closest('button')) this.lock();
    }
  };
  private onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'F2') {
      e.preventDefault();
      this.debugSkip();
    } else if (e.code === 'F3') {
      e.preventDefault();
      this.player.setFreeCam(!this.player.freeCam);
    } else if (e.code === 'F4') {
      e.preventDefault();
      this.heart.bpm += 35;
    } else if (e.code === 'F8') {
      e.preventDefault();
      this.gotoChapter(Math.min(CHAPTERS.length - 1, this.chapterIndex + 1));
    } else if (e.altKey && e.shiftKey && /^Digit[1-5]$/.test(e.code)) {
      // presenter jump points (live demo): Alt+Shift+1..5
      e.preventDefault();
      const j = PRESENTER_JUMPS[+e.code.slice(5) - 1];
      if (j) this.gotoChapter(j[0], j[1]);
    }
  };
  private onLockChange = () => {
    if (document.pointerLockElement) return;
    if (this.expectUnlock) {
      this.expectUnlock = false;
      return;
    }
    // Esc in pointer lock is swallowed by the browser: treat losing the lock during play as "pause"
    if (this.gameplay && !this.paused && this.canPause) this.setPaused(true);
  };
  private onVisibility = () => {
    if (document.hidden && this.gameplay && !this.paused) this.setPaused(true);
  };

  lock() {
    if (!input.isTouch && !input.pointerLocked) input.requestPointerLock(document.body);
  }
  unlock() {
    if (input.pointerLocked) {
      this.expectUnlock = true;
      input.exitPointerLock();
    }
  }

  setPaused(on: boolean) {
    if (on === this.paused) return;
    this.paused = on;
    if (on) {
      this.savedTimeScale = this.engine.timeScale;
      this.engine.timeScale = 0;
      this.unlock();
      this.pause.show();
      prompt.hide();
      bus.emit('pause:toggle', { paused: true });
    } else {
      this.engine.timeScale = this.savedTimeScale || 1;
      this.pause.hide();
      if (this.gameplay) this.lock();
      bus.emit('pause:toggle', { paused: false });
    }
  }

  // ================================================================== waits
  private token = { cancelled: false };

  until(check: () => boolean, tag?: string): Promise<void> {
    const tok = this.token;
    if (tok.cancelled) return Promise.reject(new Cancelled());
    if (check()) return Promise.resolve();
    return new Promise<void>((resolve, reject) => this.waiters.push({ check, resolve, reject, tag }));
  }

  wait(seconds: number, tag?: string): Promise<void> {
    let t = 0;
    return this.until(() => (t += this.lastDt) >= seconds, tag);
  }

  /** wait in real seconds (ignores slow motion) */
  waitReal(seconds: number): Promise<void> {
    let t = 0;
    return this.until(() => (t += this.realDt) >= seconds);
  }

  /** one frame */
  frame() {
    let n = 0;
    return this.until(() => ++n > 1);
  }

  private runWaiters() {
    if (!this.waiters.length) return;
    const done: Waiter[] = [];
    for (const w of this.waiters) {
      let ok = false;
      try {
        ok = w.check();
      } catch (e) {
        console.error(e);
        ok = true;
      }
      if (ok) done.push(w);
    }
    if (done.length) {
      this.waiters = this.waiters.filter((w) => !done.includes(w));
      for (const w of done) w.resolve();
    }
  }

  /** resolve pending waits (cutscene skip / debug skip) */
  resolveWaits(tag?: string) {
    const ws = tag ? this.waiters.filter((w) => w.tag === tag) : this.waiters;
    this.waiters = tag ? this.waiters.filter((w) => w.tag !== tag) : [];
    for (const w of ws) w.resolve();
  }

  private lastDebugSkip = -1e9;
  /** a debug skip (F2) happened in the last few seconds */
  get recentlyDebugSkipped() {
    return performance.now() - this.lastDebugSkip < 3000;
  }
  debugSkip() {
    this.lastDebugSkip = performance.now();
    this.debugSkipping = true;
    this.debugSkipT = 0.35;
    this.dlg.fastForward = true;
    this.resolveWaits();
    if (this.interact.current) this.interact.trigger(this.interact.current.id);
  }

  /** cancel everything belonging to the running chapter */
  private cancelChapter() {
    this.token.cancelled = true;
    const ws = this.waiters;
    this.waiters = [];
    for (const w of ws) w.reject(new Cancelled());
    this.token = { cancelled: false };
    this.tweens.kill();
    this.dlg.cancel();
    this.interact.clear();
    this.interact.busy = false;
    this.npcs.clear();
    this.dir.inCutscene = false;
    this.dir.skipping = false;
    this.dir.release(0);
    this.scope.dispose();
    this.scope = new Scope();
    this.hud.showSkip(false);
    this.hud.setObjective(null);
    this.hud.clearHint();
    this.hud.setVisible(true);
    subtitles.clear();
    letterbox.show(false);
    prompt.hide();
    this.exertion = 0;
    this.heart.force(null);
    this.engine.timeScale = 1;
    this.player.setPose(null);
    this.player.ride = null;
    this.player.kinematic = false;
    this.player.canJump = true;
    this.minigameActive = false;
    this.episodeRunning = false;
    if (this.space.kind === 'cave') this.exitCave();
  }

  // ================================================================== chapter flow
  async run(startIndex: number, opts: ChapterOpts) {
    let index = clamp(Math.round(startIndex), 0, CHAPTERS.length - 1);
    let o: ChapterOpts = opts;
    const chapters = (await import('./chapters')).CHAPTER_FNS;
    while (!this.disposed) {
      this.chapterIndex = index;
      const info = CHAPTERS[index];
      storyState.chapter = index;
      storyState.step = o.step ?? null;
      save.chapter = Math.max(save.chapter, index);
      saveStoryState();
      bus.emit('story:chapter', { index, id: info.id, title: info.title });
      // index (or top up) the real geometry for the cameras before the chapter's first shot is composed (the screen
      // is still dark between chapters; time-sliced, and only new meshes cost anything after the first build)
      await Promise.race([this.prepareCameraBVH(), new Promise((r) => setTimeout(r, 5000))]);
      let result: ChapterResult | null = null;
      try {
        result = await chapters[index](this, o);
      } catch (e) {
        if (!isCancelled(e)) {
          console.error('[story] chapter crashed — continuing to keep the story playable', e);
          result = { next: index + 1 };
        }
      }
      if (this.disposed) return;
      if (this.quitRequested) return;
      if (this.restartRequested || this.jumpTo !== null) {
        const target = this.jumpTo ?? index;
        const step = this.jumpTo !== null ? this.jumpStep : null;
        this.restartRequested = false;
        this.jumpTo = null;
        this.jumpStep = null;
        this.cancelChapter();
        index = target;
        o = step ? { step } : {};
        fade.set(1);
        continue;
      }
      this.cancelChapter();
      if (!result) return;
      if (result.ending) {
        storyState.ending = result.ending;
        if (!save.endingsSeen.includes(result.ending)) save.endingsSeen.push(result.ending);
        saveStoryState();
        const { runReflection } = await import('./Reflection');
        await runReflection(this, result.ending);
        if (this.disposed) return;
        this.keepWorldState = true;
        storyState.chapter = 0;
        storyState.step = null;
        saveStoryState();
        void app.go('credits', { from: 'story' }).finally(() => void fade.to(0, 1600));
        return;
      }
      index = result.next ?? index + 1;
      o = {};
      if (index >= CHAPTERS.length) return;
    }
  }

  restartChapter() {
    this.setPaused(false);
    this.restartRequested = true;
    void fade.to(1, 400).then(() => this.abortRunning());
  }
  gotoChapter(i: number, step: string | null = null) {
    this.setPaused(false);
    this.jumpTo = i;
    this.jumpStep = step;
    this.abortRunning();
  }
  private abortRunning() {
    // reject every pending wait so the running chapter unwinds
    this.token.cancelled = true;
    const ws = this.waiters;
    this.waiters = [];
    for (const w of ws) w.reject(new Cancelled());
    this.dlg.cancel();
    this.tweens.kill();
    // NOTE: the token stays cancelled until the run loop starts the next chapter (cancelChapter)
  }
  quit() {
    this.quitRequested = true;
    this.setPaused(false);
    this.abortRunning();
    void app.go('menu');
  }

  /** chapter card with optional fade-in from black behind it */
  async chapterCard(index = this.chapterIndex, holdMs = 3000) {
    const c = CHAPTERS[index];
    audio.sfx('title_hit', { volume: 0.5 });
    await chapterCard(c.num, c.title, c.sub, holdMs);
  }

  // ================================================================== world helpers
  /** anchor by name with a layout fallback */
  A(name: string, fallback?: THREE.Vector3): THREE.Vector3 {
    const a = this.world.anchors?.[name] ?? (ANCHORS as Record<string, unknown>)[name];
    if (a instanceof THREE.Vector3) return a.clone();
    return (fallback ?? new THREE.Vector3()).clone();
  }
  /** position of a story prop's object (if the hero content placed it), else fallback */
  propPos(name: string, fallback: THREE.Vector3): THREE.Vector3 {
    const p = this.world.props?.[name];
    if (p?.object) {
      p.object.updateWorldMatrix(true, false);
      const v = p.object.getWorldPosition(new THREE.Vector3());
      if (v.lengthSq() > 1) return v;
    }
    return fallback.clone();
  }
  /** set a story prop (tweened when seconds > 0). Missing props are ignored. */
  prop(name: string, v: number, seconds = 0, ease: EaseLike = 'power2.inOut') {
    const p = this.world.props?.[name];
    if (!p) return Promise.resolve();
    if (seconds <= 0) {
      try {
        p.set(v);
      } catch (e) {
        console.warn('[story] prop', name, e);
      }
      return Promise.resolve();
    }
    const from = typeof p.value === 'number' ? p.value : 0;
    return this.tweens.to(seconds, (k) => p.set(from + (v - from) * k), { ease, tag: this.dir.inCutscene ? 'cutscene' : undefined });
  }

  setTime(hours: number, seconds = 0) {
    try {
      this.world.setTimeOfDay(hours, seconds);
    } catch (e) {
      console.warn(e);
    }
  }

  get corruptionLevel() {
    return this.corruption;
  }
  setCorruption(c: number, seconds = 0) {
    const apply = (v: number) => {
      this.corruption = v;
      this.world.setCorruption(v);
      this.engine.post.setSilver(clamp(v * 0.75));
      try {
        (this.world.motherTree.setLeaves as (x: number) => void)(clamp(1 - v * 0.55));
      } catch {
        /* ignore */
      }
    };
    if (seconds <= 0) return apply(c), Promise.resolve();
    const from = this.corruption;
    return this.tweens.to(seconds, (k) => apply(from + (c - from) * k), { ease: 'sine.inOut' });
  }

  setBars(prosperity: number | null, forest?: number) {
    if (prosperity !== null) {
      storyState.prosperity = prosperity;
      if (forest !== undefined) storyState.forest = forest;
    }
    this.hud.setBars(prosperity === null ? null : storyState.prosperity, storyState.forest);
  }
  addProsperity(dp: number, df: number) {
    storyState.prosperity = clamp(storyState.prosperity + dp, 0, 100);
    storyState.forest = clamp(storyState.forest + df, 0, 100);
    this.hud.setBars(storyState.prosperity, storyState.forest);
    if (dp) this.hud.pulseBar('prosperity');
    if (df) this.hud.pulseBar('forest');
    saveStoryState();
  }

  codex(id: string) {
    return unlockCodex(id);
  }
  codexTitle(id: string) {
    return CODEX_BY_ID[id]?.title ?? id;
  }

  ambience(p: AmbienceProfile, xfade = 3) {
    audio.setAmbience(p, xfade);
  }
  score(s: Partial<AdaptiveScoreState> | null, xfade = 3) {
    audio.setScore(s, xfade);
  }

  // ================================================================== gameplay verbs
  /** give/take player control (+ HUD, touch stick, pointer lock) */
  setControl(on: boolean) {
    this.player.control = on;
    input.setTouchControls(on);
    if (on && !this.paused) this.lock();
  }

  objective(text: string | null, target?: THREE.Vector3 | null, label = '') {
    this.hud.setObjective(text, target ?? null, label);
    if (text) audio.sfx('page_turn', { volume: 0.25 });
  }

  /** narration subtitle (non-blocking unless awaited) */
  narrate(text: string, seconds?: number) {
    const dur = seconds ?? Math.max(2.8, text.length * 0.068);
    subtitles.show(text, { style: 'story', duration: dur + 0.4 });
    return this.wait(dur);
  }

  /** register an interactable for this chapter; returns a remover */
  addInteract(it: Interactable) {
    const off = this.interact.add(it);
    this.scope.add(off);
    return off;
  }

  /** resolve when the player uses an interactable (it is removed afterwards) */
  interactOnce(it: Omit<Interactable, 'onInteract' | 'once'>): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let done = false;
      this.addInteract({ ...it, once: true, onInteract: () => ((done = true), resolve()) });
      // reject on cancellation / resolve on debug skip
      this.until(() => done).then(
        () => {
          this.interact.remove(it.id);
          resolve();
        },
        reject,
      );
    });
  }

  /**
   * Walk to a target. Shows the objective + waypoint. After a while offers "Hold H to travel there"
   * so nobody can get lost or stuck.
   */
  async goTo(target: THREE.Vector3, o: { radius?: number; objective?: string; label?: string; travel?: THREE.Vector3; travelYaw?: number; helpAfter?: number; via?: THREE.Vector3[] } = {}) {
    const r = o.radius ?? 4;
    // intermediate waypoints (door, stair tops…) so the marker never points through walls or floors
    const via = (o.via ?? []).map((v) => v.clone());
    const wp = () => via[0] ?? target;
    if (o.objective) this.objective(o.objective, wp(), o.label);
    else this.hud.setWaypoint(wp());
    let t = 0;
    let hintShown = false;
    let hold = 0;
    const helpAfter = o.helpAfter ?? 30;
    await this.until(() => {
      if (!this.gameplay) return false;
      const p = this.player.pos;
      // advance past any via point we've reached (or skipped by getting closer to the next one)
      while (via.length) {
        const v = via[0];
        const next = via[1] ?? target;
        const dv = Math.hypot(p.x - v.x, p.z - v.z);
        // reached it, or already past it: climbed/descended beyond it toward the next point, or (on the level)
        // clearly closer to the next point than this one is
        const rise = next.y - v.y;
        const passedVert = (rise > 2 && p.y > v.y + 2.5) || (rise < -2 && p.y < v.y - 2.5);
        const passedFlat = Math.abs(rise) <= 2 && Math.abs(p.y - v.y) < 3 && dv < 4 && flatDist(p, next) < flatDist(v, next) - 2;
        if ((dv < 1.5 && Math.abs(p.y - v.y) < 3) || passedVert || passedFlat) {
          via.shift();
          this.hud.setWaypoint(wp());
        } else break;
      }
      const dx = p.x - target.x,
        dz = p.z - target.z;
      if (Math.hypot(dx, dz) < r && Math.abs(p.y - target.y) < 4) return true;
      t += this.realDt;
      if (t > helpAfter && !hintShown) {
        hintShown = true;
        this.hud.takeTravelTap();
        if (input.isTouch) this.hud.hint('Lost? <button type="button" class="sx-travel ui-interactive" data-travel>Take me there</button>', 20);
        else this.hud.hint(`Hold <span class="key">H</span> to travel straight to the objective`, 12);
      }
      const tapped = hintShown && this.hud.takeTravelTap();
      // touch has no key to fall back on once the button fades, so offer it again later
      if (input.isTouch && hintShown && !tapped && !this.hud.hintShowing) (hintShown = false), (t = 0);
      if (hintShown && (tapped || input.keys.has('KeyH'))) {
        hold += this.realDt;
        if (tapped || hold > 0.8) {
          this.hud.clearHint();
          hold = 0;
          t = 0;
          hintShown = false;
          via.length = 0;
          this.hud.setWaypoint(target);
          void this.travel(o.travel ?? target, o.travelYaw);
        }
      } else hold = 0;
      return false;
    });
    this.hud.setWaypoint(null);
  }

  /** fade-teleport (fallback travel) */
  async travel(to: THREE.Vector3, yaw?: number) {
    const ctl = this.player.control;
    this.player.control = false;
    await fade.to(1, 450);
    this.player.teleport(to, yaw ?? this.player.yaw);
    this.player.snapCameraBehind();
    await fade.to(0, 450);
    this.player.control = ctl;
  }

  // ================================================================== dialogue
  private talkPartner: Npc | null = null;

  /** run a conversation with an NPC (dialogue box + over-the-shoulder camera) */
  async talk(npc: Npc | null, fn: () => Promise<void>, o: { letterbox?: boolean; faceEachOther?: boolean; approach?: boolean } = {}) {
    const ctl = this.player.control;
    this.player.control = false;
    this.unlock();
    this.talkPartner = npc;
    // walk up to a comfortable conversation distance so the shots are close and readable
    if (npc && o.faceEachOther !== false && o.approach !== false && flatDist(this.player.pos, npc.pos) > 3.4) await this.approach(npc.pos, 2.5);
    if (npc && o.faceEachOther !== false) {
      this.player.faceToward(npc.pos, false);
      if (npc.pose === 'idle' || npc.pose === 'walk') npc.face(this.player.pos);
      npc.lookTarget = this.player.headPos();
    }
    this.dlg.open(o.letterbox ?? true);
    try {
      await fn();
    } finally {
      this.dlg.close();
      this.holdFraming = false;
      if (npc) npc.lookTarget = null;
      for (const n of this.npcs.all()) if (n !== npc && n.lookTarget) n.lookTarget = null;
      this.talkPartner = null;
      if (this.dir.active && !this.dir.inCutscene) this.dir.release(0.9);
      this.player.control = ctl;
      if (ctl && !this.paused) this.lock();
    }
  }

  // ================================================================== camera vs the real geometry
  /** the camera BVH of the current space, once built (null while building: callers fall back gracefully) */
  get camBVH(): CameraBVH | null {
    const b = getCameraBVH(this.space.scene);
    return this.bvhReady.has(b) ? b : null;
  }
  private bvhReady = new WeakSet<CameraBVH>();
  /** index the current space's solid geometry for the cameras (time-sliced; call behind a fade). Safe to repeat:
   *  only meshes added since the last build cost anything. */
  async prepareCameraBVH() {
    // debug: ?camfix=0 measures the old behaviour (follow camera on collision proxies only, unchecked shots)
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('camfix') === '0') return;
    installBVH();
    const sc = this.space.scene;
    const b = getCameraBVH(sc);
    b.skip.add(this.player.rig.object);
    for (const n of this.npcs.all()) b.skip.add(n.rig.object);
    if (this.scene3dHeld) b.skip.add(this.scene3dHeld);
    await b.build();
    this.bvhReady.add(b);
    if (this.space.scene === sc) this.player.bvh = b;
  }
  /** can a camera move straight from a to b without passing through solid geometry? (true while unbuilt) */
  camPathClear(a: THREE.Vector3, b: THREE.Vector3, radius = 0.25) {
    const bvh = this.camBVH;
    return !bvh || bvh.pathClear(a, b, radius);
  }

  /**
   * Keep a shot's line of sight clear: if solid scenery (walls, rock, roofs, trunks, deck undersides) sits between
   * the subject (look) and the camera, pull the camera in front of it. Characters, leaves and glowing strands are
   * ignored. Returns a new vector.
   */
  clearShot(pos: THREE.Vector3, look: THREE.Vector3, minDist = 0.9): THREE.Vector3 {
    const out = pos.clone();
    // never below the ground (a lens inside the terrain sees through the back of the world)
    const ty = this.space.terrainAt(out.x, out.z);
    if (ty !== null && out.y < ty + 0.35) out.y = ty + 0.35;
    const d = out.distanceTo(look);
    if (d < 0.2) return out;
    const dir = out.clone().sub(look).divideScalar(d);
    const bvh = this.camBVH;
    if (!bvh) return out; // still indexing (first moments of a jump): leave the authored shot alone
    if (d > 14) {
      // a wide shot: what matters is the space right in front of the lens. Something crossing the view far away is
      // composition; pulling the camera in front of it would turn the wide into a close-up of the look target.
      const near = out.clone().addScaledVector(dir, -8);
      const h = bvh.ray(near, dir, 8.3);
      if (h) out.copy(near).addScaledVector(dir, Math.max(0.5, h.distance - 0.5));
      return out;
    }
    const hit = bvh.ray(look, dir, d + 0.3, 0.35);
    if (hit) out.copy(look).addScaledVector(dir, Math.max(Math.min(minDist, d), hit.distance - 0.3));
    return out;
  }

  /** scripted walk of the player toward a point (control off); stops at `stop` metres, when blocked, or after maxT */
  async approach(target: THREE.Vector3, stop = 2.4, maxT = 3.5) {
    const p = this.player;
    let t = 0,
      stuckT = 0;
    const last = p.pos.clone();
    try {
      await this.until(() => {
        const dx = target.x - p.pos.x,
          dz = target.z - p.pos.z;
        const d = Math.hypot(dx, dz);
        t += this.lastDt;
        if (d <= stop || t > maxT) return true;
        if (last.distanceToSquared(p.pos) < 0.0004 * Math.max(1, this.lastDt * 60)) stuckT += this.lastDt;
        else stuckT = 0;
        last.copy(p.pos);
        if (stuckT > 0.4) return true;
        const k = Math.min(1, (d - stop) / 0.8 + 0.35);
        p.scriptMove = { x: (dx / d) * k, z: (dz / d) * k };
        return false;
      });
    } finally {
      p.scriptMove = null;
    }
  }

  /** a dialogue line. who: an NPC, 'player', or a plain name (no framing). */
  async say(who: Npc | 'player' | string, text: string, opts: { auto?: number; narration?: boolean } = {}) {
    let name: string;
    let speaker: SpeakerRef;
    let voice = 1;
    if (who === 'player') (name = 'You'), (speaker = 'player');
    else if (typeof who === 'string') (name = who), (speaker = null);
    else (name = who.name), (speaker = { id: who.id }), (voice = who.voice);
    const tok = this.token;
    await this.dlg.say(name, text, { speaker, voice, ...opts });
    if (tok.cancelled) throw new Cancelled();
  }
  async sayNarration(text: string, auto?: number) {
    await this.dlg.say('', text, { narration: true, auto });
  }
  async choose(options: (string | ChoiceOpt)[]): Promise<number> {
    const i = await this.dlg.choose(options);
    return i;
  }

  /** when true, dialogue lines keep the current shot (e.g. an overheard two-shot) */
  holdFraming = false;
  /**
   * Class Mode: the presenter can let the whole class settle Chapter IV's question. Given the student's own answer,
   * resolves with what happens in their story (installed by src/together; null = their own answer stands).
   */
  decideTogether: ((mine: 'press' | 'step_back', at: { roots: THREE.Vector3; stand: THREE.Vector3 }) => Promise<'press' | 'step_back'>) | null = null;
  /** a prop currently held in the narrator's hand (flower, basket) */
  scene3dHeld: THREE.Object3D | null = null;

  private frameSpeaker(s: SpeakerRef) {
    if (this.dir.inCutscene || this.holdFraming) return; // cutscene controls its own camera
    // frame whoever is actually speaking (multi-NPC conversations), else the conversation partner
    const sp = s && typeof s === 'object' && 'id' in s ? this.npcs.get(s.id) : null;
    const npc = sp ?? this.talkPartner;
    if (!npc) return;
    if (sp && sp !== this.talkPartner) sp.lookTarget = this.player.headPos();
    const ph = this.player.headPos();
    const nh = npc.head();
    // keep framing stable when the narrator speaks
    if (s === 'narrator') return;
    let shot: Shot;
    if (s === 'player') {
      // the narrator's own lines: a profile two-shot (an over-the-shoulder from behind a taller NPC hides him),
      // from whichever side has more room
      const mid = ph.clone().lerp(nh, 0.45);
      const ax = V3(ph.x - nh.x, 0, ph.z - nh.z).normalize();
      const pp = V3(-ax.z, 0, ax.x);
      const dist = Math.max(2.6, flatDist(ph, nh) * 1.15 + 0.8);
      const cands = [1, -1].map((sg) => {
        const pos = mid.clone().addScaledVector(pp, dist * sg).addScaledVector(ax, 0.5).add(V3(0, 0.12, 0));
        const safe = this.clearShot(pos, mid);
        return { pos: safe, room: safe.distanceTo(mid) };
      });
      const best = cands[0].room >= cands[1].room - 0.3 ? cands[0] : cands[1];
      shot = { pos: best.pos, look: mid.clone().add(V3(0, -0.05, 0)), fov: 40 };
    } else shot = overShoulder(ph, nh, 1, 1.55, 0.22, 0.68);
    // keep the camera out of walls / trunks
    const safe = shot.pos.clone();
    this.space.collide(safe, 0.25, safe.y - 0.8);
    if (safe.distanceToSquared(shot.pos) > 0.01) {
      // blocked: fall back to a wider two-shot from the other side
      shot.pos.lerp(s === 'player' ? ph : nh, 0.35);
      this.space.collide(shot.pos, 0.25, shot.pos.y - 0.8);
    }
    const wasActive = this.dir.active;
    if (!wasActive) {
      this.dir.cut(shot);
      this.dir.pos.copy(this.space.camera.position); // start from where we are, then glide
      this.dir.look.copy(this.space.camera.position).add(this.space.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(8));
    }
    void this.dir.move(shot, wasActive ? 0.55 : 0.8, 'power2.inOut');
  }

  // ================================================================== minigames
  async minigame<T>(fn: () => Promise<T>): Promise<T> {
    const ctl = this.player.control;
    this.player.control = false;
    this.minigameActive = true;
    this.unlock();
    this.hud.setVisible(false);
    input.setTouchControls(false);
    prompt.hide();
    let res: T;
    try {
      res = await fn();
    } finally {
      this.minigameActive = false;
      this.hud.setVisible(true);
    }
    if (this.token.cancelled) throw new Cancelled();
    this.player.control = ctl;
    if (ctl) this.setControl(true);
    return res;
  }
  get mg() {
    return minigames;
  }

  // ================================================================== heart episode
  private async heartEpisode() {
    if (this.episodeRunning) return;
    this.episodeRunning = true;
    addStat('heartEpisodes');
    const p = this.player;
    const ctl = p.control;
    p.control = false;
    p.setPose('kneel');
    audio.sfx('gasp', { volume: 0.9 });
    this.world.shake(0.25, 0.6);
    this.engine.post.setChromatic(0.004);
    subtitles.show(pick(['My chest seized. I sank to one knee and waited for it to pass.', 'Too fast. Too far. My heart hammered against my ribs.', 'The world narrowed to the pounding in my chest. Breathe.']), { style: 'story', duration: 4 });
    this.heart.force(112, 0.55);
    try {
      await this.waitReal(4.2);
    } catch {
      /* cancelled */
    }
    this.engine.post.setChromatic(0);
    audio.sfx('breath_relief', { volume: 0.6 });
    this.heart.force(null);
    this.heart.endEpisode(118);
    p.setPose(null);
    if (!this.dir.inCutscene && !this.dlg.active) p.control = ctl || p.control;
    this.hud.hint('Sprinting and climbing raise your heart rate. <b>Rest</b> to let it settle.', 7);
    this.episodeRunning = false;
  }

  // ================================================================== cave
  async enterCave() {
    const cave = this.world.cave;
    try {
      await cave.build();
    } catch (e) {
      console.warn('[story] cave build failed', e);
    }
    this.caveDetach = cave.attach();
    this.space = caveSpace(cave);
    this.player.setSpace(this.space);
    this.player.bvh = null;
    await this.prepareCameraBVH();
    this.lantern = new THREE.PointLight(0xffc27a, 7, 18, 1.6);
    this.lantern.position.set(0.35, 1.35, 0.35);
    this.lantern.castShadow = false;
    this.player.rig.object.add(this.lantern);
  }

  exitCave() {
    this.caveDetach?.();
    this.caveDetach = null;
    this.lantern?.removeFromParent();
    this.lantern?.dispose();
    this.lantern = null;
    this.space = this.worldSpace;
    this.player.setSpace(this.space);
    this.player.bvh = this.camBVH;
    this.engine.setView(this.world.scene, this.world.camera);
  }

  get lanternLight() {
    return this.lantern;
  }

  // ================================================================== teardown
  dispose() {
    if (this.disposed) return;
    this.cancelChapter();
    this.disposed = true;
    for (const off of this.offs) off();
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('keydown', this.onKeyDown);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.unlock();
    input.setTouchControls(false);
    this.engine.timeScale = 1;
    this.heart.silence();
    this.interact.dispose();
    this.dlg.dispose();
    this.pause.dispose();
    this.hud.dispose();
    this.player.dispose();
    const post = this.engine.post;
    post.setChromatic(0);
    post.setVignette(0.45);
    post.fadeTo(0);
    prompt.hide();
    subtitles.clear();
    letterbox.show(false);
    persist();
  }
}

/** build a small DOM element helper for chapter-specific UI */
export const ui = h;
