// SHARED MOMENTS — new, optional scenes layered on top of the story for a class playing together. None of them
// replaces or blocks a story beat; each is skipped by simply walking past it, and each works alone.
//   Chapter I    Many Hands       — classmates put their hands to the builders' fallen beam at the same time.
//   Chapter II   Marks            — beneath the ancestors' warning, the names of every classmate who came anyway.
//   Chapter III  Pass it on       — give a silver bloom to a classmate's lantern (handled in layer.ts, with greetings).
//   Epilogue     Lights           — a path of lights, one per classmate, leading to the torn roots.
import * as THREE from 'three';
import { audio } from '../../audio';
import type { Story } from '../../story/runtime';
import { storyState } from '../../story/state';
import { esc, h } from '../../ui/dom';
import type { TogetherClient } from '../TogetherClient';
import type { Bloom } from '../blooms';
import type { Place } from '../panel';
import type { ClassHud } from './hud';
import type { Wisps } from './wisps';

const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const isCancel = (e: unknown) => e instanceof Error && e.message === 'story:cancelled';

/** "Ava", "Ava and Ben", "Ava, Ben and Chloe" */
export function listNames(names: string[], max = 4) {
  if (names.length <= max) return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
}

interface Host {
  /** the members of the gathering you're in are shown even while the story owns the camera */
  forced: Set<string>;
}

export class Moments {
  private chapter = -1;
  private objs: THREE.Object3D[] = [];
  private disposers: (() => void)[] = [];
  private beamBusy = false;
  private beamPos: THREE.Vector3 | null = null;
  private lights: LightPath | null = null;
  private glints: THREE.Group | null = null;
  private glintCount = -1;
  private invitedKey = '';

  constructor(
    private s: Story,
    private c: TogetherClient,
    private wisps: Wisps,
    private hud: ClassHud,
    private host: Host,
  ) {}

  get on() {
    return this.c.opts.moments;
  }

  /** (re)build the shared moments for the chapter the story is running */
  setup(chapter: number) {
    this.teardown();
    this.chapter = chapter;
    if (!this.on) return;
    if (chapter === 0) this.setupBeam();
    else if (chapter === 1) this.setupMarks();
    else if (chapter === 5) this.setupLights();
  }

  /** what's here for the list in the Together panel */
  places(): Place[] {
    if (!this.on || this.c.status !== 'joined') return [];
    const step = storyState.step ?? '';
    if (this.chapter === 0 && this.beamPos && !['', 'wake', 'curtains', 'desk', 'view'].includes(step)) {
      const open = this.openCircle();
      return [{ id: 'beam', title: 'Many Hands', line: open ? `${this.nameOf(open.m[0]).name} is at the fallen beam and needs help.` : 'Lift the builders’ fallen beam with whoever is near.', pos: this.beamPos, done: this.c.hasDone('beam') }];
    }
    if (this.chapter === 1 && this.markBase && this.s.space.kind === 'world' && ['canyon', 'carvings', 'pry'].includes(step)) return [{ id: 'marks', title: 'Names in the stone', line: 'Beneath the warning by the sealed door.', pos: this.markBase.carv, done: this.c.hasDone('marks') }];
    if (this.chapter === 5 && this.lights && step === 'ruins') return [{ id: 'light', title: 'A light for the Mother Tree', line: 'Set one along the path with everybody else’s.', pos: this.lights.spot, done: this.c.hasDone('light') }];
    return [];
  }

  private teardown() {
    for (const o of this.objs) o.removeFromParent();
    this.objs = [];
    this.disposers.forEach((f) => f());
    this.disposers = [];
    this.lights?.dispose();
    this.lights = null;
    this.glints = null;
    this.glintCount = -1;
    this.beamPos = null;
    this.hud.setBeacon(null);
  }

  dispose() {
    this.teardown();
  }

  // ================================================================== Chapter I — Many Hands
  private setupBeam() {
    const s = this.s;
    const beam = s.propPos('fallenBeam', s.A('fallenBeam', V3(46, 0, -22)));
    beam.y = s.world.heightAt(beam.x, beam.z);
    this.beamPos = beam;
    const early = ['wake', 'curtains', 'desk', 'view'];
    const off = s.addInteract({
      id: 'tg_beam',
      label: 'Put your hands to the fallen beam',
      pos: () => beam,
      radius: 4.2,
      icon: 'use',
      markerRange: 34,
      priority: -0.5,
      enabled: () => this.on && !this.beamBusy && !this.c.hasDone('beam') && !early.includes(storyState.step ?? 'wake') && this.c.status === 'joined',
      onInteract: () => this.runBeam(beam),
    });
    this.disposers.push(off);
  }

  /** an open circle at the beam that I'm not in (to invite me) */
  private openCircle() {
    const snap = this.c.snap;
    if (!snap) return null;
    return snap.gath.find((g) => g.g === 'beam' && !g.m.includes(this.c.id)) ?? null;
  }

  private nameOf(id: string): { name: string; bloom: Bloom } {
    const r = this.c.snap?.roster.find((x) => x[0] === id);
    return { name: r?.[1] ?? 'A classmate', bloom: r?.[2] ?? 'violet' };
  }

  private async runBeam(beam: THREE.Vector3) {
    if (this.beamBusy) return;
    const s = this.s;
    this.beamBusy = true;
    const ctl = s.player.control;
    s.player.control = false;
    s.unlock();
    let result: { ids: string[]; names: string[] } | null = null;
    try {
      // a spot at the beam on my side of it
      const p = s.player.pos;
      const dir = V3(p.x - beam.x, 0, p.z - beam.z);
      if (dir.lengthSq() < 0.01) dir.set(1, 0, 0);
      dir.normalize();
      const stand = beam.clone().addScaledVector(dir, 1.7);
      stand.y = s.space.groundAt(stand.x, stand.y + 2, stand.z, 3) ?? s.world.heightAt(stand.x, stand.z);
      await s.approach(stand, 0.35, 2.5);
      s.player.faceToward(beam, false);
      s.player.setPose('reach');
      audio.sfx('creak', { volume: 0.45 });
      this.c.gatherJoin('beam');
      result = await this.waitForCircle();
      if (result) await this.beamOutcome(beam, result);
    } catch (e) {
      if (!isCancel(e)) console.warn('[together] beam', e);
    } finally {
      this.hud.hideGather();
      this.host.forced.clear();
      if (!s.disposed) {
        s.player.setPose(null);
        void s.prop('fallenBeam', 0);
        if (!s.dir.inCutscene && !s.dlg.active) s.player.control = ctl || s.player.control;
        if (s.player.control && !s.paused) s.lock();
      }
      this.beamBusy = false;
    }
  }

  /** waits for the host to resolve my circle; null if I step away */
  private waitForCircle(): Promise<{ ids: string[]; names: string[] } | null> {
    return new Promise((resolve) => {
      const s = this.s;
      let done = false;
      const startedAt = performance.now();
      const finish = (r: { ids: string[]; names: string[] } | null) => {
        if (done) return;
        done = true;
        clearInterval(timer);
        offEvents();
        window.removeEventListener('keydown', onKey, true);
        this.hud.onLift = this.hud.onStepAway = null;
        resolve(r);
      };
      const lift = () => {
        audio.sfx('ui_confirm', { volume: 0.4 });
        this.c.gatherLift('beam');
      };
      const away = () => {
        this.c.gatherLeave('beam');
        finish(null);
      };
      this.hud.onLift = lift;
      this.hud.onStepAway = away;
      const onKey = (e: KeyboardEvent) => {
        if (s.paused) return;
        if (e.code === 'Enter' || e.code === 'NumpadEnter') {
          e.preventDefault();
          lift();
        } else if (e.code === 'KeyQ') {
          e.preventDefault();
          away();
        }
      };
      window.addEventListener('keydown', onKey, true);
      const offEvents = this.c.events.on((ev) => {
        if (ev.k === 'gres' && ev.g === 'beam') finish({ ids: ev.ids, names: ev.names });
        if (ev.k === 'status' && (ev.status === 'closed' || ev.status === 'kicked')) finish({ ids: [this.c.id], names: [this.c.name] });
      });
      let lastHands = 0;
      const render = () => {
        if (s.disposed) return finish(null);
        const snap = this.c.snap;
        const circle = snap?.gath.find((g) => g.g === 'beam' && g.m.includes(this.c.id)) ?? null;
        const ids = circle?.m ?? [this.c.id];
        this.host.forced = new Set(ids.filter((id) => id !== this.c.id));
        const hands = ids.map((id) => ({ ...this.nameOf(id), me: id === this.c.id }));
        if (hands.length > lastHands && lastHands > 0) {
          audio.sfx('sparkle', { volume: 0.35 });
          const newest = hands[hands.length - 1];
          if (!newest.me) this.hud.notice(`<b>${esc(newest.name)}</b> put their hands to the beam beside you.`, { bloom: newest.bloom, kind: 'warm' });
        }
        lastHands = hands.length;
        this.hud.showGather({
          title: 'Many Hands',
          place: 'The fallen beam · a shared moment',
          hands,
          secondsLeft: circle ? (circle.ends - this.c.hostNow()) / 1000 : null,
          target: 6,
        });
        // the host never confirmed (offline room?): after a while, lift with whoever is here
        if (!circle && performance.now() - startedAt > 9000) finish({ ids: [this.c.id], names: [this.c.name] });
      };
      render();
      const timer = window.setInterval(render, 250);
    });
  }

  private async beamOutcome(beam: THREE.Vector3, r: { ids: string[]; names: string[] }) {
    const s = this.s;
    const n = Math.max(1, r.ids.length);
    const others = r.names.filter((_, i) => r.ids[i] !== this.c.id);
    this.c.markDone('beam');
    this.host.forced = new Set(r.ids.filter((id) => id !== this.c.id));
    this.hud.hideGather();
    const lift = n >= 8 ? 0.5 : n >= 6 ? 0.24 : n >= 4 ? 0.06 : n >= 2 ? 0.015 : 0;
    const tamsin = s.npcs.get('tamsin');
    await s.dir.cutscene(async () => {
      const me = s.player.pos.clone();
      const side = V3(-(beam.z - me.z), 0, beam.x - me.x).normalize();
      const cam = beam.clone().lerp(me, 0.5).addScaledVector(side, 6.5).add(V3(0, 2.4, 0));
      cam.y = Math.max(cam.y, s.world.heightAt(cam.x, cam.z) + 1.4);
      s.space.collide(cam, 0.3, cam.y - 1);
      const look = beam.clone().lerp(me, 0.35).add(V3(0, 0.9, 0));
      s.dir.cut({ pos: cam, look, fov: 46 });
      void s.dir.move({ pos: cam.clone().addScaledVector(side, -1.2).add(V3(0, -0.4, 0)), look, fov: 42 }, 9, 'sine.inOut');
      const T = (sec: number) => (s.dir.skipping ? 0 : sec);
      if (n === 1) {
        await s.dir.narrate('I set my shoulder to the beam and pushed until my heart hammered.', 3.6);
        s.world.shake(0.08, 0.8);
        audio.sfx('creak', { volume: 0.6 });
        await s.dir.narrate('It didn’t move. Not a finger’s width.', 3);
        if (tamsin) await s.dir.line('Tamsin', 'Six of us couldn’t. But I like the try.', 3);
        return;
      }
      await s.dir.narrate(`We braced together — ${listNames(others)} and I — and heaved.`, 3.6);
      audio.sfx('rumble', { volume: 0.5 });
      s.world.shake(0.12 + n * 0.025, 1.6);
      await s.prop('fallenBeam', lift, T(1.8), 'power2.out');
      if (n < 4) {
        await s.dir.narrate('It didn’t rise. But under all our hands, for a heartbeat, I felt it give.', 3.6);
        await s.prop('fallenBeam', 0, T(0.6), 'power2.in');
        if (tamsin) await s.dir.line('Tamsin', 'Felt that, did you? Bring more hands.', 3);
        return;
      }
      if (n < 6) {
        await s.dir.narrate('It shifted in the moss, groaned, and settled back where it fell.', 3.6);
        await s.prop('fallenBeam', 0, T(0.9), 'power2.in');
        s.world.burst('dust', beam.clone().add(V3(0, 0.4, 0)), 26);
        if (tamsin) await s.dir.line('Tamsin', 'Closer than the six of us got. Not close enough.', 3.2);
        return;
      }
      if (n < 8) {
        await s.dir.narrate('The beam rose a hand’s width off the moss. For one long breath, it held.', 4);
      } else {
        await s.dir.narrate('So many hands I couldn’t feel my own. The beam rose past our knees, almost to where it belonged.', 4.6);
      }
      await s.dir.wait(0.8);
      await s.prop('fallenBeam', 0, T(1.4), 'power2.in');
      s.world.shake(0.2, 0.7);
      s.world.burst('dust', beam.clone().add(V3(0, 0.4, 0)), 40);
      audio.sfx('creak', { volume: 0.5 });
      await s.dir.narrate(n < 8 ? 'Then we set it down, laughing.' : 'We couldn’t hold it there. But for a moment, we had.', 3.2);
      if (tamsin) await s.dir.line('Tamsin', n < 8 ? 'No flowers. Just hands. Huh.' : 'Remember this, when they tell you we need the flowers.', 3.4);
    }, { skippable: true, blendBack: 1.1 });
    void s.prop('fallenBeam', 0);
    if (n === 1 && s.heart.enabled && !s.heart.cured) s.heart.bpm = Math.min(150, s.heart.bpm + 28);
  }

  // ================================================================== Chapter II — the marks beneath the warning
  private setupMarks() {
    const s = this.s;
    const carv = s.A('caveCarvings', V3(185, -82.7, -64.5));
    const door = s.A('caveDoorFront', V3(183.3, -82.7, -61));
    // read them from the side of the carvings away from the door, so prying the seal is never in the way
    const away = V3(carv.x - door.x, 0, carv.z - door.z).normalize();
    const spot = carv.clone().addScaledVector(away, 1.4);
    const off = s.addInteract({
      id: 'tg_marks',
      label: 'Look at the newer scratches',
      pos: () => spot,
      radius: 2.6,
      icon: 'look',
      markerRange: 14,
      priority: -0.5,
      enabled: () => this.on && s.space.kind === 'world' && ['carvings', 'pry', 'enter'].includes(storyState.step ?? '') && !this.c.hasDone('marks'),
      onInteract: () => this.runMarks(),
    });
    this.disposers.push(off);
    // glints under the carvings: one per mark
    const g = new THREE.Group();
    g.name = 'tg-marks';
    s.world.scene.add(g);
    this.objs.push(g);
    this.glints = g;
    this.markBase = { carv, away };
  }
  private markBase: { carv: THREE.Vector3; away: THREE.Vector3 } | null = null;

  private syncGlints() {
    const g = this.glints;
    const b = this.markBase;
    if (!g || !b) return;
    const n = Math.min(40, this.c.snap?.marks.length ?? 0) + (this.pendingMark ? 1 : 0);
    if (n === this.glintCount) return;
    this.glintCount = n;
    g.clear();
    if (!n) return;
    // facing direction of the wall ≈ toward the canyon's centre (−x); spread the marks along the wall
    const along = b.away.clone();
    const toward = V3(-1, 0, 0);
    const mat = new THREE.SpriteMaterial({ color: new THREE.Color(0xd8f6ff).multiplyScalar(2.2), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < n; i++) {
      const sp = new THREE.Sprite(mat);
      const col = i % 8,
        row = Math.floor(i / 8);
      sp.position.copy(b.carv).addScaledVector(along, -1.2 + col * 0.34 + (row % 2) * 0.17).addScaledVector(toward, 0.35);
      sp.position.y += 0.55 + row * 0.22 + ((i * 37) % 7) * 0.012;
      sp.scale.set(0.1, 0.03, 1);
      g.add(sp);
    }
  }
  private pendingMark = false;

  private async runMarks() {
    const s = this.s;
    const names = (this.c.snap?.marks ?? []).filter((n) => n !== this.c.name);
    let scratched = false;
    let recorded = false;
    const record = () => {
      if (recorded) return;
      recorded = true;
      this.c.markDone('marks');
      this.c.choice('tg_mark', scratched ? 'scratched' : 'left');
      if (scratched) {
        this.c.mark();
        this.pendingMark = true;
        audio.sfx('tungsten_chip', { volume: 0.5 });
      }
    };
    await s.talk(null, async () => {
      if (names.length) {
        await s.sayNarration('Beneath the ancestors’ warning, the stone was crowded with newer scratches.', 3.6);
        await s.sayNarration(`Names. ${listNames(names, 5)}.`, 3.6);
        await s.sayNarration('They had read the warning too. They had all come anyway.', 3.4);
      } else {
        await s.sayNarration('Beneath the ancestors’ warning, the stone was smooth.', 3);
        await s.sayNarration('No one had added anything. Not yet.', 2.6);
      }
      const c = await s.choose(['Scratch your mark beside theirs.', 'Leave the stone as it is.']);
      scratched = c === 0;
      record(); // tell the class now, not after the narration (a tab in the background would hold it)
      if (scratched) await s.sayNarration('I scratched my name into the stone with the edge of a pebble. It looked very small beside theirs.', 4);
      else await s.sayNarration('I left the stone as I found it. The warning was enough to carry.', 3.4);
    });
    record();
  }

  // ================================================================== Epilogue — lights for the Mother Tree
  private setupLights() {
    const s = this.s;
    const seed = s.world.anchors.seedCrack ? s.A('seedCrack') : s.propPos('blueSeed', V3(-14.7, 0, 8.5));
    const base = s.A('homeStairsBase', V3(-30, 0, 24));
    const start = V3(base.x + 3, 0, base.z - 2);
    this.lights = new LightPath(s, seed, start, this.hud.root);
    const spot = this.lights.spot;
    const off = s.addInteract({
      id: 'tg_light',
      label: 'Leave a light for the Mother Tree',
      pos: () => spot,
      radius: 3,
      icon: 'use',
      markerRange: 24,
      priority: -0.5,
      enabled: () => this.on && storyState.step === 'ruins' && !this.c.hasDone('light'),
      onInteract: () => this.runLight(),
    });
    this.disposers.push(off);
  }

  private async runLight() {
    const s = this.s;
    const lp = this.lights;
    if (!lp) return;
    const ctl = s.player.control;
    s.player.control = false;
    s.unlock();
    try {
      const others = (this.c.snap?.lights ?? []).filter((n) => n !== this.c.name);
      const slot = lp.nextSlot();
      await s.approach(slot, 0.6, 3);
      s.player.faceToward(lp.seed, false);
      s.player.setPose('kneel');
      await s.wait(0.6);
      lp.addMine(this.c.name);
      audio.sfx('sparkle', { volume: 0.5 });
      this.c.light();
      this.c.markDone('light');
      await s.narrate('I set a small light in the earth, facing the roots.', 3.2);
      if (others.length) await s.narrate(others.length === 1 ? `Beside it, one other was already burning. ${others[0]} had been here.` : `Along the path, ${others.length} lights were already burning. ${listNames(others, 3)} had been here.`, 4.2);
      else await s.narrate('It was the first. It looked very small against the dark.', 3.4);
    } catch (e) {
      if (!isCancel(e)) console.warn('[together] light', e);
    } finally {
      if (!s.disposed) {
        s.player.setPose(null);
        if (!s.dir.inCutscene && !s.dlg.active) s.player.control = ctl || s.player.control;
        if (s.player.control && !s.paused) s.lock();
      }
    }
  }

  // ================================================================== per frame
  update(dt: number, camera: THREE.Camera, free: boolean) {
    const s = this.s;
    if (!this.on) return;
    // Chapter I: someone's waiting at the beam → point the way
    if (this.chapter === 0 && this.beamPos) {
      const open = this.openCircle();
      const early = ['wake', 'curtains', 'desk', 'view'].includes(storyState.step ?? 'wake');
      const show = !!open && !this.beamBusy && !this.c.hasDone('beam') && !early;
      this.hud.setBeacon(show ? this.beamPos : null, 'Many Hands');
      if (show && open && open.k !== this.invitedKey) {
        this.invitedKey = open.k;
        const first = this.nameOf(open.m[0]);
        this.hud.notice(`<b>${esc(first.name)}</b> is at the builders’ fallen beam. It needs many hands — will you help?`, { bloom: first.bloom, kind: 'warm', ms: 7000 });
      }
    }
    if (this.chapter === 1) this.syncGlints();
    if (this.chapter === 5) this.lights?.update(dt, camera, s.player.pos, this.c.snap?.lights ?? [], free);
  }
}

// ------------------------------------------------------------------------------------------------ the light path
/** Warm lanterns set along the path from the Home Tree to the torn roots, one per classmate, in the order they came. */
class LightPath {
  readonly spot: THREE.Vector3;
  readonly seed: THREE.Vector3;
  private group = new THREE.Group();
  private items: { name: string; obj: THREE.Group; core: THREE.Sprite; halo: THREE.Sprite; label: HTMLElement; seed: number }[] = [];
  private dir: THREE.Vector3;
  private perp: THREE.Vector3;
  private layer: HTMLElement;
  private mine: string | null = null;
  private t = 0;
  private readonly v = new THREE.Vector3();

  constructor(
    private s: Story,
    seed: THREE.Vector3,
    start: THREE.Vector3,
    hudRoot: HTMLElement,
  ) {
    this.seed = seed.clone();
    this.dir = V3(seed.x - start.x, 0, seed.z - start.z);
    const len = this.dir.length();
    this.dir.normalize();
    this.perp = V3(-this.dir.z, 0, this.dir.x);
    // the offering spot: a few steps along the path from where the epilogue begins
    this.spot = this.ground(start.clone().addScaledVector(this.dir, Math.min(4, len * 0.25)));
    this.group.name = 'tg-lights';
    s.world.scene.add(this.group);
    this.layer = h('div.tg-wlabels');
    hudRoot.appendChild(this.layer);
  }

  private ground(p: THREE.Vector3) {
    const g = this.s.space.groundAt(p.x, 6, p.z, 8);
    p.y = g ?? this.s.world.heightAt(p.x, p.z);
    return p;
  }

  slot(i: number) {
    // from the roots back toward the Home Tree, alternating sides of the path
    const back = 11 + Math.floor(i / 2) * 1.55;
    const side = (i % 2 ? 1 : -1) * (2 + ((i * 7) % 3) * 0.25);
    return this.ground(this.seed.clone().addScaledVector(this.dir, -back).addScaledVector(this.perp, side));
  }
  nextSlot() {
    return this.slot(this.items.length);
  }

  addMine(name: string) {
    this.mine = name;
    this.ensure(name, this.items.length);
  }

  private ensure(name: string, i: number) {
    if (this.items.some((x) => x.name === name)) return;
    const p = this.slot(i);
    const obj = new THREE.Group();
    obj.position.copy(p);
    const mk = (scale: number, color: number, intensity: number, opacity: number) => {
      const m = new THREE.SpriteMaterial({ map: lightTexture(), color: new THREE.Color(color).multiplyScalar(intensity), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
      const sp = new THREE.Sprite(m);
      sp.scale.setScalar(scale);
      return sp;
    };
    const halo = mk(1.6, 0xffb35c, 1.1, 0.5);
    halo.position.y = 0.35;
    const core = mk(0.26, 0xffe3a8, 2.6, 1);
    core.position.y = 0.32;
    // a little stake of woven root under the flame
    const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.3, 5), new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.9 }));
    stake.position.y = 0.14;
    obj.add(stake, halo, core);
    this.group.add(obj);
    const label = h('div.tg-wlabel.light', h('i'), h('span', name));
    this.layer.appendChild(label);
    this.items.push({ name, obj, core, halo, label, seed: Math.random() * 10 });
    // a new light settles in with a little burst
    this.s.world.burst('embers', p.clone().add(V3(0, 0.4, 0)), 10, 0xffc27a);
  }

  update(dt: number, camera: THREE.Camera, from: THREE.Vector3, names: string[], free: boolean) {
    this.t += dt;
    names.forEach((n, i) => this.ensure(n, i));
    const W = window.innerWidth,
      H = window.innerHeight;
    for (const it of this.items) {
      const fl = 0.85 + Math.sin(this.t * 9 + it.seed) * 0.08 + Math.sin(this.t * 23 + it.seed * 3) * 0.06;
      (it.core.material as THREE.SpriteMaterial).opacity = fl;
      it.halo.scale.setScalar(1.5 + fl * 0.25);
      const d = it.obj.position.distanceTo(from);
      let op = 0;
      if (free && d < 7) {
        this.v.copy(it.obj.position);
        this.v.y += 0.9;
        this.v.project(camera);
        if (this.v.z < 1) {
          op = Math.min(1, (7 - d) / 3);
          it.label.style.transform = `translate(${((this.v.x + 1) / 2) * W}px, ${((1 - this.v.y) / 2) * H}px) translate(-50%, -100%)`;
        }
      }
      it.label.style.opacity = op.toFixed(2);
      it.label.classList.toggle('mine', it.name === this.mine);
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.layer.remove();
  }
}

let lightTex: THREE.Texture | null = null;
function lightTexture() {
  if (lightTex) return lightTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.7)');
  grd.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  lightTex = new THREE.CanvasTexture(c);
  lightTex.colorSpace = THREE.SRGBColorSpace;
  return lightTex;
}

