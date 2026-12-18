// OPENING CINEMATIC SCREEN — plays the Badlands-synced opening, then hands off seamlessly.
// params.then: 'story' (default) → app.go('story', { fromCinematic, camera: {position, quaternion, fov}, target, timeOfDay })
//              'menu'  → fade out to the menu · 'host' → app.go('host', { resume: true })
// Sandbox/dev params: startAt (song s), freeze (pause there).
import * as THREE from 'three';
import type { Screen } from '../app';
import { app } from '../app';
import { audio } from '../audio';
import type { AmbienceProfile, MusicHandle } from '../audio/types';
import { AUDIO } from '../config';
import { OPENING_BEATS } from '../badlandsMap';
import { getEngine } from '../core/engine';
import { input } from '../core/input';
import { persist, save } from '../core/save';
import { fade, letterbox } from '../ui/overlay';
import type { CharacterPose } from '../world/types';
import { BeatMap } from './core/beats';
import { Director } from './core/director';
import { CineOverlay, SkipControl } from './core/overlay';
import { InsertStage } from './sets/insertStage';
import { Birds } from './sets/birds';
import { CUTS, buildOpening, globalFade, type OpeningCtx, type RigName } from './opening/opening';

export type OpeningThen = 'story' | 'menu' | 'host';

export interface CinematicHandoff {
  fromCinematic: true;
  skipped: boolean;
  camera: { position: [number, number, number]; quaternion: [number, number, number, number]; fov: number };
  /** where the camera is looking (bedroom window interior) */
  target: [number, number, number];
  timeOfDay: number;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(220,240,255,0.55)');
  gr.addColorStop(1, 'rgba(200,230,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export default class OpeningScreen implements Screen {
  private director: Director<OpeningCtx> | null = null;
  private overlay: CineOverlay | null = null;
  private skip: SkipControl | null = null;
  private stage: InsertStage | null = null;
  private birds: Birds | null = null;
  private ctx: OpeningCtx | null = null;
  private offUpdate: (() => void) | null = null;
  private then: OpeningThen = 'story';
  private finishing = false;
  private disposed = false;
  private music: MusicHandle | null = null;
  private propOrig: Record<string, number> = {};
  private temp: THREE.Object3D[] = [];
  private lastAmb = '';
  private finalLook = new THREE.Vector3();

  async mount(_root: HTMLElement, params: Record<string, any> = {}) {
    this.then = (['story', 'menu', 'host'].includes(params.then) ? params.then : 'story') as OpeningThen;
    const startAt = Math.max(0, Number(params.startAt) || 0);
    const freeze = !!params.freeze;
    const engine = getEngine();
    engine.renderingEnabled = true;
    engine.timeScale = 1;
    input.exitPointerLock();
    input.setTouchControls(false);
    engine.post.setFade(1, 0x000000);

    const { createWorld } = await import('../world/World');
    const world = await createWorld();
    if (this.disposed) return;
    const cam = world.camera;
    if (engine.camera !== cam || engine.scene !== world.scene) engine.setView(world.scene, cam);
    try {
      world.motherTree.reset();
      world.setCorruption(0);
    } catch {
      /* stub */
    }

    // set dressing owned by the cinematic
    try {
      this.stage = new InsertStage(world, engine.renderer);
    } catch (e) {
      console.warn('[cine] insert stage failed', e);
    }
    this.birds = new Birds(world.scene);
    const windowLight = new THREE.PointLight(0x6ff2dc, 0, 5, 2);
    const caveLight = new THREE.PointLight(0xdff3ff, 0, 22, 2);
    const caveGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xcfeaff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    caveGlow.scale.set(3, 4, 1); // no wider than the doorway: it faces the camera, so a bigger one swings out past the stones
    // The window / cave point lights stay OUT of the world scene: adding a light changes the light count,
    // which recompiles every lit material in the world twice (on entry, and again at the story hand-off) —
    // ~15 s of shader compiles on D3D11. Shots still drive their intensity; glow sprites carry the look.
    caveGlow.visible = false;
    world.scene.add(caveGlow);
    this.temp.push(caveGlow);

    const beats = new BeatMap(OPENING_BEATS);
    const reduceMotion = !!save.settings.reduceMotion;
    const rigs: OpeningCtx['rigs'] = {};
    const mk = (name: RigName, kind: 'protagonist' | 'child' | 'gatherer', seed: number) => {
      try {
        const r = world.createCharacter({ kind, seed, name: `cine-${name}` });
        if (!r.object.parent) world.scene.add(r.object);
        r.object.visible = false;
        rigs[name] = r;
      } catch (e) {
        console.warn('[cine] createCharacter failed', name, e);
      }
    };
    mk('protagonist', 'protagonist', 1);
    mk('child', 'child', 7);
    mk('gathererA', 'gatherer', 3);
    mk('gathererB', 'gatherer', 11);

    const ctx: OpeningCtx = {
      engine,
      world,
      cam,
      reduceMotion,
      beats,
      t: startAt,
      dt: 0,
      stageScene: this.stage?.scene ?? null,
      stage: this.stage,
      birds: this.birds,
      rigs,
      data: {},
      lights: { window: windowLight, cave: caveLight, caveGlow },
      setBirds: (v) => this.birds?.setVisible(v),
      sfx: (name, opts) => {
        try {
          audio.sfx(name, opts);
        } catch {
          /* audio optional */
        }
      },
      prop: (name, v) => {
        const p = world.props?.[name];
        if (!p) return;
        if (!(name in this.propOrig)) this.propOrig[name] = p.value;
        if (Math.abs(p.value - v) > 1e-4) p.set(v);
      },
      restoreProp: (name) => {
        const p = world.props?.[name];
        if (p && name in this.propOrig) p.set(this.propOrig[name]);
      },
      ambience: (p: AmbienceProfile, x = 2) => {
        if (this.lastAmb === p) return;
        this.lastAmb = p;
        try {
          audio.setAmbience(p, x);
        } catch {
          /* optional */
        }
      },
      rig: (name, at, face, pose: CharacterPose = 'idle') => {
        const r = rigs[name];
        if (!r) return;
        if (!at) {
          r.object.visible = false;
          return;
        }
        r.object.position.copy(at);
        if (face) r.object.rotation.y = Math.atan2(face.x, face.z);
        const was = r.object.visible ? (r.object.userData.cinePose as CharacterPose | undefined) : undefined;
        r.setPose(pose);
        r.object.userData.cinePose = pose;
        r.object.visible = true;
        // shots cut onto a held pose: settle the cross-fade at once (also keeps seeks/frozen frames right)
        if (was !== pose) for (let i = 0; i < 4; i++) r.update(0.5, 0);
        // a cut onto the rig is a teleport for its cloth / hair
        if (!was) r.resetSecondary?.();
      },
      music: () => this.music,
      shake: (i, d) => {
        try {
          world.shake(i, d);
        } catch {
          /* optional */
        }
      },
    };
    ctx.data.windowMossOrig = world.props?.windowMoss?.value;
    this.ctx = ctx;

    const film = buildOpening(ctx);
    this.finalLook.copy(film.finalLook);
    this.overlay = new CineOverlay(film.groups, film.title);
    letterbox.show(true);

    this.director = new Director<OpeningCtx>({
      ctx,
      shots: film.shots,
      events: film.events,
      beats,
      end: film.end,
      onFrame: (c, t) => this.onFrame(c, t),
      onJump: (c) => {
        for (const r of Object.values(c.rigs)) {
          if (!r?.object.visible) continue;
          r.resetSecondary?.();
        }
      },
      onEnd: () => void this.finish('end'),
      startMusic: async (at) => {
        const vol = at < CUTS.musicFade ? 1 : Math.max(0, (CUTS.handoff - at) / (CUTS.handoff - CUTS.musicFade));
        const h = await audio.playMusic(AUDIO.opening, { volume: vol, startAt: at });
        if (this.disposed) {
          h.stop(0);
          return null;
        }
        if (at >= CUTS.musicFade) h.fadeTo(0, Math.max(0.1, CUTS.handoff - at));
        this.music = h;
        return h;
      },
      stopMusic: () => {
        this.music?.stop(0.25);
        this.music = null;
      },
    });

    this.skip = new SkipControl(1.1, () => void this.finish('skip'));
    (window as any).__cine = {
      seek: (t: number) => this.director?.seek(t),
      pause: () => this.director?.pause(),
      resume: () => this.director?.resume(),
      get t() {
        return ctx.t;
      },
      get shot() {
        return OpeningScreen.cur?.director?.shot ?? '';
      },
      get clock() {
        return OpeningScreen.cur?.director?.clock.mode ?? '';
      },
      shots: film.shots.map((s) => ({ id: s.id, start: s.start, end: s.end, scene: s.look?.scene ?? 'world' })),
      evalPose: (t: number) => {
        const p = this.director?.evalPose(t);
        return p ? { pos: p.pos.toArray(), look: p.look.toArray(), fov: p.fov } : null;
      },
      cuts: CUTS,
    };
    OpeningScreen.cur = this;

    let lastNow = performance.now();
    this.offUpdate = engine.onUpdate(() => {
      // raw wall dt (independent of engine.timeScale) feeds the song clock
      const now = performance.now();
      // unclamped (up to 2 s): a stalled frame advances song time by exactly the stall, no catch-up
      const dt = Math.min(2, (now - lastNow) / 1000);
      lastNow = now;
      if (this.finishing && this.director?.finished) return;
      // nothing runs (cards, cues, camera) until the film is started after the prewarm
      if (!this.started) return;
      this.director?.update(dt);
      this.skip?.update(dt);
    }, 5);
    const offLate = engine.onUpdate(() => this.director?.lateUpdate(), 60);
    const offEarly = this.offUpdate;
    this.offUpdate = () => {
      offEarly();
      offLate();
    };

    // load the music while every program / texture / buffer the film will need is prepared behind black
    const musicReady = audio.preload(AUDIO.opening).catch(() => undefined);
    await this.rehearse(film.shots);
    await musicReady;
    if (this.disposed) return;
    this.started = true;
    await this.director.start(startAt, !freeze);
  }

  private static cur: OpeningScreen | null = null;

  private onFrame(c: OpeningCtx, t: number) {
    if (this.rehearsing) c.engine.post.setFade(1);
    else {
      const [f, col] = globalFade(t, c.reduceMotion);
      c.engine.post.setFade(f, col);
      if (!this.finishing) letterbox.show(t < CUTS.letterboxOut);
      this.overlay?.render(t, c.reduceMotion);
    }
    this.stage?.update(t, c.cam, window.innerHeight);
    this.birds?.update(t);
    for (const r of Object.values(c.rigs)) if (r?.object.visible) r.update(c.dt, 0);
  }

  private handoffParams(skipped: boolean): CinematicHandoff {
    const cam = this.ctx!.cam;
    cam.updateMatrixWorld();
    return {
      fromCinematic: true,
      skipped,
      camera: { position: cam.position.toArray() as [number, number, number], quaternion: cam.quaternion.toArray() as [number, number, number, number], fov: cam.fov },
      target: this.finalLook.toArray() as [number, number, number],
      timeOfDay: this.ctx!.world.timeOfDay,
    };
  }

  private async finish(kind: 'end' | 'skip') {
    if (this.finishing || !this.director) return;
    this.finishing = true;
    save.seenIntro = true;
    persist();
    this.skip?.hide();
    const d = this.director;
    if (this.then === 'story') {
      if (kind === 'skip') {
        audio.stopMusic(0.6);
        this.music = null;
        await fade.to(1, 550);
        // jump to the exact final frame of the film so Story blends from the same pose either way
        d.pause();
        d.seek(CUTS.handoff);
        d.update(0);
      } else {
        audio.stopMusic(0.4);
        this.music = null;
      }
      letterbox.show(false);
      const params = this.handoffParams(kind === 'skip');
      d.pause();
      await app.go('story', params as unknown as Record<string, any>);
      if (kind === 'skip') void fade.to(0, 900);
    } else {
      const ms = kind === 'skip' ? 600 : 1300;
      audio.stopMusic(ms / 1000);
      this.music = null;
      await fade.to(1, ms);
      d.pause();
      letterbox.show(false);
      if (this.then === 'host') await app.go('host', { resume: true });
      else await app.go('menu');
      void fade.to(0, 900);
    }
  }

  /**
   * Rehearsal: before the music starts, behind a full black fade, step the director through a moment inside
   * every shot and let the engine render each one for real (same scene swaps, looks, props, rigs, post chain,
   * transmission and shadow passes as the film). Every shader variant, texture and buffer the film needs is
   * compiled / uploaded here instead of at a cut. (engine.prewarm compiled ~100 programs — 10–16 s on D3D11 —
   * and still missed the transmission / physical variants that only a real render produces.)
   */
  private async rehearse(shots: { start: number; end: number }[]) {
    const d = this.director;
    if (!d || new URLSearchParams(location.search).get('cinePrewarm') === '0') return;
    const t0 = performance.now();
    this.rehearsing = true;
    this.ctx?.engine.post.setFade(1);
    d.clock.paused = true;
    const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
    this.overlay?.warm(true);
    try {
      for (const s of shots) {
        const ts = [s.start + (s.end - s.start) * 0.4];
        if (s.end - s.start > 3) ts.push(s.start + (s.end - s.start) * 0.85);
        for (const t of ts) {
          d.seek(t);
          d.update(0);
          await frame();
          await frame();
          if (this.disposed) return;
        }
      }
    } catch (e) {
      console.warn('[cine] rehearsal failed', e);
    } finally {
      this.overlay?.warm(false);
      this.rehearsing = false;
    }
    (window as { __cinePrewarmMs?: number }).__cinePrewarmMs = performance.now() - t0;
  }

  private rehearsing = false;
  private started = false;

  unmount() {
    this.disposed = true;
    if (OpeningScreen.cur === this) OpeningScreen.cur = null;
    delete (window as any).__cine;
    this.offUpdate?.();
    this.offUpdate = null;
    if (!this.finishing) audio.stopMusic(0.5);
    this.director?.restoreGodRays();
    this.skip?.dispose();
    this.overlay?.dispose();
    letterbox.show(false);
    const ctx = this.ctx;
    const engine = getEngine();
    if (ctx) {
      const w = ctx.world;
      for (const [name, v] of Object.entries(this.propOrig)) {
        try {
          w.props[name]?.set(v);
        } catch {
          /* ignore */
        }
      }
      try {
        w.setMossGlow(1);
        w.setCanyonStars(0);
        w.setAmbientVillagers(true);
        w.setFog(1, 0);
        w.motherTree.setVeins(0);
      } catch {
        /* stub */
      }
      for (const r of Object.values(ctx.rigs)) {
        try {
          r?.dispose();
          r?.object.removeFromParent();
        } catch {
          /* ignore */
        }
      }
      // keep the camera exactly where the film left it (Story blends from this pose)
      if (engine.scene !== w.scene) {
        engine.scene = w.scene;
        engine.post.setView(w.scene, ctx.cam);
      }
    }
    for (const o of this.temp) {
      o.removeFromParent();
      if (o instanceof THREE.Sprite) {
        o.material.map?.dispose();
        o.material.dispose();
      }
    }
    this.temp = [];
    this.birds?.dispose();
    this.stage?.dispose();
    const post = engine.post;
    post.setFade(0);
    post.setChromatic(0);
    post.setSilver(0);
    post.setStress(0);
    post.setDOF(200, 120, 0);
    post.setBloom(1.1);
    post.setVignette(0.45);
    this.director = null;
  }
}
