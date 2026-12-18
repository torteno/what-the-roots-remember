// THE SILVER FESTIVAL — the night after the deliveries in Chapter III. The Council throws a party in the Lantern
// Grove: the cultivator is carried there in a carriage, speeches are made, food is eaten, games are played, and
// hundreds of lanterns are let go over a forest that has already begun to dim.
//
// Steps (each a checkpoint): fest_invite → fest_ride → fest_arrive → festival → fest_release.
// The grove is built once, behind a fade, and everything it changed in the world is put back at the end.
// This file owns the set and the people; the scripted scenes live in scenes.ts, the free-roaming fair in fair.ts.
import * as THREE from 'three';
import { getCameraBVH } from '../core/bvh';
import { getEngine } from '../core/engine';
import { audio } from '../audio';
import { save } from '../core/save';
import { face, fadeIn, fadeOut, type Steps } from '../story/chapters/common';
import type { Npc } from '../story/npcs';
import type { Story } from '../story/runtime';
import type { CharacterKind } from '../world/types';
import { Crowd } from './crowd';
import { runFair } from './fair';
import { Feast } from './food';
import { FestHud } from './hud';
import { FestivalMusic } from './music';
import type { FestNet } from './net';
import { buildCarriage, type Carriage } from './scene/carriage';
import { sweepGround } from './scene/clearing';
import { buildGrove, type Grove, type Spot } from './scene/grove';
import { LightBorrow } from './scene/lights';
import { Fireworks, type Hue } from './scene/sky';
import { fontsReady } from './scene/textures';
import { arrive, invite, release, ride } from './scenes';
import { findSite, V3, type FestSite } from './site';

/** how many people come, by quality level: [on benches, standing, dancing, children] */
const TURNOUT: Record<string, [number, number, number, number]> = { low: [4, 5, 5, 1], medium: [6, 7, 6, 2], high: [9, 10, 8, 3], ultra: [12, 13, 10, 4] };

const CAST = ['crier', 'steward', 'sefa', 'pell', 'joss', 'maren', 'bram', 'wren', 'tobin', 'tamsin', 'clerk', 'elder'] as const;
export type CastId = (typeof CAST)[number];
export type Cast = Record<CastId, Npc>;

/** how brightly the moss still glows at the grove (1 = a healthy forest) */
export const MOSS = 0.5;

/** per-quality pick */
export const byQuality = <T>(low: T, medium: T, high: T, ultra: T): T => {
  const q = getEngine().quality.level as string;
  return q === 'low' ? low : q === 'medium' ? medium : q === 'ultra' ? ultra : high;
};

export class Festival {
  site!: FestSite;
  grove!: Grove;
  carriage!: Carriage;
  crowd!: Crowd;
  hud!: FestHud;
  feast!: Feast;
  works!: Fireworks;
  cast!: Cast;
  readonly music = new FestivalMusic();
  /** Class Mode: the other players at the festival (null when playing alone) */
  net: FestNet | null = null;
  /** things to put back when the festival is over (run newest first) */
  readonly undo: (() => void)[] = [];
  /** the game being played, so leaving the chapter closes it too */
  stage: { destroy(): void } | null = null;
  built = false;
  disposed = false;
  /** the speech is over and the plaza is open */
  arrived = false;
  private lights: LightBorrow | null = null;
  private clearIdx: { x: number; z: number; r: number }[] | null = null;

  constructor(
    readonly s: Story,
    private steps: Steps,
  ) {
    // whatever ends the chapter (finishing it, jumping away, quitting) puts the world back
    s.scope.add(() => this.dispose());
  }

  async run() {
    await this.steps.run('fest_invite', () => invite(this));
    await this.steps.run('fest_ride', () => ride(this));
    await this.steps.run('fest_arrive', () => arrive(this));
    await this.steps.run('festival', async () => {
      await this.settle();
      await runFair(this);
    });
    await this.steps.run('fest_release', () => release(this));
    const went = this.built;
    this.dispose();
    // the release ends on black; the chapter's last scene opens on the village
    if (went) void fadeIn(1200);
  }

  // ==================================================================== building
  /** build the grove behind black (the caller fades back in) */
  async build() {
    if (this.built) return;
    const s = this.s, w = s.world;
    s.setControl(false);
    await fadeOut(650);
    const q = getEngine().quality.level;
    await fontsReady();
    await s.frame();
    this.site = findSite(s);
    await s.frame();
    this.grove = buildGrove(w, this.site, q);
    await s.frame();
    this.undo.push(sweepGround(w, this.site, this.grove.anchors.archT));
    this.carriage = buildCarriage(w, this.grove.mats, this.site.road, [
      { kind: 'builder', seed: 41 },
      { kind: 'builder', seed: 42 },
      { kind: 'villager', seed: 13 },
      { kind: 'gatherer', seed: 14 },
    ]);
    this.works = new Fireworks(w.scene);
    this.lights = new LightBorrow(w.scene);
    await this.lights.detect(() => s.frame());
    this.lights.sources.push(...this.grove.sources);
    this.lights.start();
    this.crowd = new Crowd(w, (x, z) => w.heightAt(x, z), (x, z) => this.clear(x, z), { c: this.site.c, R: this.site.R });
    this.crowd.beat = () => this.music.beat();
    this.crowd.player = () => s.player.pos;
    this.crowd.ring = { c: this.site.spots.bonfire.clone(), r: 5.35, dir: 1, angle: 0 };
    this.crowd.start();
    this.hud = new FestHud(s.root);
    this.feast = new Feast(s, this.hud);
    this.feast.baseRun = s.player.runSpeed;
    w.setAmbientVillagers(false);
    this.undo.push(() => w.setAmbientVillagers(true), () => w.setMossGlow(1));
    this.reindex();
    this.built = true;
    // let the new materials compile while the screen is black (never longer than a few seconds)
    try {
      await Promise.race([getEngine().renderer.compileAsync(w.scene, w.camera), new Promise((r) => setTimeout(r, 4500))]);
    } catch {
      /* they compile on first use instead */
    }
    await s.frame();
  }

  /** lights the festival asks the world's light pool for */
  get lightSources() {
    return this.lights!.sources;
  }

  private reindex() {
    try {
      getCameraBVH(this.s.world.scene).refresh();
    } catch (e) {
      console.warn('[festival] camera index', e);
    }
  }

  /** open ground at a point of the plaza: distance to the nearest solid thing */
  clear(x: number, z: number) {
    if (!this.clearIdx) {
      const list = (this.s.world.collision as unknown as { block?: { kind: string; x?: number; z?: number; r?: number; hx?: number; hz?: number }[] }).block ?? [];
      this.clearIdx = [];
      for (const b of list) {
        if (typeof b.x !== 'number' || typeof b.z !== 'number') continue;
        if (Math.hypot(b.x - this.site.c.x, b.z - this.site.c.z) > this.site.R + 6) continue;
        this.clearIdx.push({ x: b.x, z: b.z, r: b.kind === 'circle' ? (b.r ?? 0.5) : Math.max(b.hx ?? 1, b.hz ?? 1) });
      }
    }
    let best = 9;
    for (const c of this.clearIdx) best = Math.min(best, Math.hypot(c.x - x, c.z - z) - c.r);
    return best;
  }

  // ==================================================================== people
  private npc(id: CastId, kind: CharacterKind, name: string, at: Spot, seed: number, o: { scale?: number; noSnap?: boolean; voice?: number } = {}) {
    return this.s.npcs.spawn({ id, kind, name, at: at.pos, face: at.yaw, seed, ...o });
  }

  private populating: Promise<void> | null = null;
  /** everyone who is at the grove, created a few at a time */
  populate() {
    return (this.populating ??= this.fill());
  }
  private async fill() {
    // (leaving mid-ride jumps the ride to its end, which asks for the crowd just as everything is being put away)
    if (this.disposed) return;
    const s = this.s, a = this.grove.anchors, site = this.site;
    for (const id of ['tamsin', 'builder2', 'sefa', 'oda', 'wren', 'kid2', 'crier']) s.npcs.remove(id);
    const sp = (p: THREE.Vector3, to: THREE.Vector3): Spot => ({ pos: p, yaw: face(p, to) });
    const fire = site.spots.bonfire;
    const stageSide = a.podium.pos.clone().addScaledVector(site.side, 2.2).addScaledVector(site.axis, 0.2);
    const steward = this.npc('steward', 'healer', 'The Steward', a.podium, 905, { noSnap: true, voice: 0.82 });
    const crier = this.npc('crier', 'villager', 'The Crier', sp(stageSide, fire), 77, { noSnap: true });
    await s.frame();
    const sefa = this.npc('sefa', 'healer', 'Healer Sefa', a.stall.drinks.vendor, 31);
    const pell = this.npc('pell', 'gatherer', 'Pell the beekeeper', a.stall.cakes.vendor, 208);
    await s.frame();
    const joss = this.npc('joss', 'builder', 'Old Joss', a.stall.nuts.vendor, 317, { voice: 0.8 });
    const maren = this.npc('maren', 'villager', 'Old Maren', a.stall.tea.vendor, 422, { voice: 0.88 });
    await s.frame();
    const bram = this.npc('bram', 'builder', 'Bram the drummer', a.booth.drums.host, 133, { voice: 0.85 });
    const wren = this.npc('wren', 'child', 'Wren', a.booth.toss.host, 21, { scale: 0.62 });
    await s.frame();
    const tobin = this.npc('tobin', 'child', 'Tobin', sp(a.booth.toss.host.pos.clone().addScaledVector(site.axis, 1.1), a.booth.toss.play.pos), 22, { scale: 0.66 });
    const tamsin = this.npc('tamsin', 'builder', 'Tamsin', a.booth.tug.host, 41);
    await s.frame();
    const clerk = this.npc('clerk', 'villager', 'The Ledger Clerk', a.ledger.clerk, 618, { voice: 0.95 });
    const elder = this.npc('elder', 'elder', 'The Elder', sp(site.spots.elder, fire), 61);
    for (const n of [tamsin, wren, tobin, clerk]) n.rig.setGlow(0.5, 0xa5f3fc);
    this.cast = { crier, steward, sefa, pell, joss, maren, bram, wren, tobin, tamsin, clerk, elder };
    await s.frame();

    const [nSit, nStand, nDance, nKid] = TURNOUT[getEngine().quality.level] ?? TURNOUT.medium;
    const audience = a.crowd.filter((c) => Math.hypot(c.pos.x - fire.x, c.pos.z - fire.z) < 7.6);
    const mingle = a.crowd.filter((c) => !audience.includes(c));
    for (let i = 0; i < Math.min(nSit, a.seats.length); i++) {
      const k = (i * 5) % a.seats.length;
      this.crowd.sit(a.seats[k].pos, a.seats[k].yaw, 1200 + i * 7);
      if (i % 2) await s.frame();
    }
    for (let i = 0; i < nDance; i++) {
      const c = audience[(i * 3) % Math.max(1, audience.length)] ?? a.crowd[i % a.crowd.length];
      const spot = c.pos.clone().add(V3(((i * 37) % 10) / 14 - 0.35, 0, ((i * 53) % 10) / 14 - 0.35));
      spot.y = s.world.heightAt(spot.x, spot.z);
      this.crowd.dancer(i, nDance, 2100 + i * 11, spot, c.yaw);
      if (i % 2) await s.frame();
    }
    // the rest: first at the tables, then little knots of people between the stalls and booths
    const knots = [[-0.1, 0.62], [0.3, 0.6], [-0.48, 0.5], [-0.18, -0.62], [0.36, -0.55], [0.62, 0.2], [0.66, -0.12], [-0.5, -0.4]];
    for (let i = 0; i < nStand; i++) {
      const c = mingle[i];
      let pos: THREE.Vector3, yaw: number;
      if (c) (pos = c.pos.clone()), (yaw = c.yaw);
      else {
        const g = knots[i % knots.length];
        pos = site.at(g[0] * site.R + (i % 3) * 0.8, g[1] * site.R + ((i * 7) % 3) * 0.7);
        yaw = face(pos, fire) + (i % 2 ? 2.2 : -0.4);
      }
      this.crowd.stand(pos, yaw, 3000 + i * 13);
      if (i % 2) await s.frame();
    }
    for (let i = 0; i < nKid; i++) {
      this.crowd.kid(site.at(0.4 * site.R - i * 1.5, 0.35 * site.R), 400 + i * 9, this.sparkler());
      await s.frame();
    }
  }

  private sparkler() {
    const g = new THREE.Group();
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.34, 5), new THREE.MeshStandardMaterial({ color: 0x4a3626 }));
    stick.position.y = -0.16;
    const tip = new THREE.Mesh(new THREE.IcosahedronGeometry(0.035, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.9, 3.4), toneMapped: false }));
    tip.position.y = -0.34;
    g.add(stick, tip);
    this.undo.push(() => {
      for (const m of [stick, tip]) m.geometry.dispose(), (m.material as THREE.Material).dispose();
    });
    return g;
  }

  /** stand the player in the running festival (also the checkpoint entry) */
  async settle() {
    const s = this.s;
    const jumped = !this.built;
    await this.build();
    await this.populate();
    if (!this.arrived) {
      this.carriage.place(this.site.roadLength, 0);
      this.carriage.rest();
      this.grove.setLit(1);
      getEngine().post.setGrade('night');
      s.setTime(21.2, 0);
      s.ambience('forest_night', 2);
      s.score(null, 1);
      const p = this.site.at(0.02 * this.site.R - 2, 2.6);
      s.player.kinematic = false;
      s.player.setPose(null);
      s.player.teleport(p, face(p, this.grove.anchors.podium.pos));
      this.music.start('dance');
      this.music.setLevel(0.9, 1);
      this.music.silver = 0.35;
      if (jumped) void fadeIn(800);
    }
    this.crowd.removeAct('road');
    s.world.setMossGlow(MOSS);
    this.atEase();
    this.arrived = true;
  }

  /** put the audience on the dance floor and everyone else at ease */
  atEase() {
    this.crowd.mood = 'mill';
    this.crowd.focus = null;
    this.grove.setEffigy(1.5);
  }

  /** a volley of shells over the grove */
  show(scale = 1) {
    const st = this.site, w = this.works;
    w.onPop = (_p, big) => {
      audio.sfx('bloom_burst', { volume: 0.5 * big, pitch: 0.8 + Math.random() * 0.4 });
      if (!save.settings.reduceMotion) getEngine().post.flash(0x8fb6d8, 0.035 * big);
    };
    w.onLaunch = () => audio.sfx('whoosh', { volume: 0.25, pitch: 1.2 + Math.random() * 0.4 });
    const hues: Hue[] = ['silver', 'violet', 'amber', 'silver', 'moss', 'red', 'silver', 'violet', 'amber', 'silver', 'silver', 'violet'];
    const shapes = ['bloom', 'bloom', 'willow', 'ring', 'bloom', 'bloom', 'willow', 'bloom', 'ring', 'bloom', 'bloom', 'willow'] as const;
    const n = Math.round(12 * scale);
    for (let i = 0; i < n; i++) {
      const r = (k: number) => (((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1) + 1) % 1;
      const from = st.at(-20 - r(1) * 6, (r(2) - 0.5) * 26, 2);
      const to = from.clone().add(V3((r(3) - 0.5) * 8, 20 + r(4) * 13, (r(5) - 0.5) * 8));
      w.after(i * 0.62 + r(7) * 0.3, () => w.launch(from, to, hues[i % hues.length], 0.75 + r(6) * 0.55, shapes[i % shapes.length]));
    }
  }

  // ==================================================================== teardown
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const s = this.s;
    this.music.stop(0.8);
    const safe = (f: () => void) => {
      try {
        f();
      } catch (e) {
        console.warn('[festival] teardown', e);
      }
    };
    safe(() => this.stage?.destroy());
    safe(() => this.net?.dispose());
    this.net = null;
    safe(() => this.feast?.dispose());
    safe(() => this.hud?.dispose());
    safe(() => this.crowd?.dispose());
    safe(() => this.lights?.stop());
    safe(() => this.works?.dispose());
    safe(() => this.carriage?.dispose());
    for (const f of this.undo.reverse()) safe(f);
    if (!this.grove) return;
    safe(() => this.grove.dispose());
    safe(() => {
      s.player.kinematic = false;
      s.player.setPose(null);
      s.player.walkSpeed = 3.5;
    });
    for (const id of CAST) safe(() => s.npcs.remove(id));
    this.reindex();
  }
}
