// The scripted scenes of the Silver Festival: the Crier's invitation, the carriage ride through the forest, the
// arrival and the Steward's speech, and the Lantern Release that ends the night.
import * as THREE from 'three';
import { audio } from '../audio';
import { getEngine } from '../core/engine';
import { input } from '../core/input';
import { clamp } from '../core/math';
import { save } from '../core/save';
import { face, fadeIn, fadeOut, onGround, places } from '../story/chapters/common';
import { recordChoice } from '../story/state';
import type { Shot } from '../story/cutscene';
import type { Story } from '../story/runtime';
import { chapterCard, subtitles } from '../ui/overlay';
import { byQuality, MOSS, type Festival } from './festival';
import { SEAT } from './scene/carriage';
import { LanternFlight } from './scene/sky';
import { V3 } from './site';
import { RIDE_LINES } from './text';

type Track = (pos: THREE.Vector3, look: THREE.Vector3) => void;

/** Cuts, and moves that end at the next cut. A Director move always runs its full length: when a line finishes a
 *  little early, its last frames would drag the lens back into the shot that's already over. */
let shotNo = 0;
function cut(s: Story, shot: Shot) {
  shotNo++;
  s.dir.cut(shot);
}
function glide(s: Story, shot: Shot, seconds: number, ease: 'sine.inOut' | 'power2.inOut' = 'sine.inOut') {
  const d = s.dir, me = ++shotNo, to = s.clearShot(shot.pos, shot.look);
  // something in the way: let the Director find the way round
  if (!s.camPathClear(d.pos, to)) return d.move(shot, seconds, ease);
  const p = d.pos.clone(), l = d.look.clone(), f0 = d.fov, f1 = shot.fov ?? f0;
  return d.tween(seconds, (k) => {
    if (me !== shotNo) return;
    d.pos.lerpVectors(p, to, k);
    d.look.lerpVectors(l, shot.look, k);
    d.fov = f0 + (f1 - f0) * k;
  }, ease);
}

/** how far along the road the carriage waits for you: past the last huts, in front of the first arch */
const WAIT_AT = 22;

// ======================================================================================= 1. the invitation
export async function invite(f: Festival) {
  const s = f.s, P = places(s);
  s.hud.setControls(null);
  s.hud.clearHint();
  // this afternoon's crier is still calling his lines on a timer: send that voice out of earshot
  const old = s.npcs.get('crier');
  if (old) old.pos.set(0, -999, 0);
  await f.build();
  for (const n of s.npcs.all()) s.npcs.remove(n.id);
  getEngine().post.setGrade('dusk');
  s.setTime(18.3, 0);
  s.score({ intensity: 0.35, corruption: 0.25, mood: 'triumph' }, 2);

  const road = f.site.road;
  f.carriage.place(WAIT_AT, 0);
  f.grove.setLit(0.12);
  const at = onGround(s, P.crier);
  // facing the last of the sunset, with the whole village behind
  const fwd = V3(-0.98, 0, -0.2).normalize();
  const right = V3(fwd.z, 0, -fwd.x);
  const crier = s.npcs.spawn({ id: 'crier', kind: 'villager', name: 'The Crier', at, face: at.clone().add(fwd), seed: 77, lookAtPlayer: false });
  const listeners = [[-1.6, 3.4], [0.1, 4.2], [1.9, 3.6], [-3, 4.8], [3.3, 5.1], [-0.8, 5.6], [1.2, 6]].slice(0, byQuality(4, 6, 7, 7)).map(([r, d], i) => {
    const p = onGround(s, at.clone().addScaledVector(right, r).addScaledVector(fwd, d));
    return f.crowd.stand(p, face(p, at), 5000 + i * 17);
  });
  f.crowd.mood = 'listen';
  f.crowd.focus = at.clone().add(V3(0, 1.6, 0));
  f.undo.push(cryingLamp(f, at.clone().addScaledVector(right, 0.95).addScaledVector(fwd, 0.35), fwd, right));
  // the player waits on the road, a few steps behind the carriage
  const tan = road.getTangentAt(0.01).setY(0).normalize();
  const side = V3(tan.z, 0, -tan.x);
  const c = f.carriage.group.position.clone();
  const stand = onGround(s, c.clone().addScaledVector(tan, -7.4).addScaledVector(side, -1.3));
  s.player.teleport(stand, face(stand, c));

  await s.dir.cutscene(async () => {
    const head = at.clone().add(V3(0, 1.55, 0));
    cut(s, { pos: head.clone().addScaledVector(fwd, 2.7).addScaledVector(right, -1.1).add(V3(0, -0.35, 0)), look: head.clone().add(V3(0, 0.08, 0)), fov: 40 });
    void glide(s, { pos: head.clone().addScaledVector(fwd, 2.1).addScaledVector(right, -0.5).add(V3(0, -0.3, 0)), look: head.clone().add(V3(0, 0.08, 0)), fov: 38 }, 7, 'sine.inOut');
    void fadeIn(900);
    audio.sfx('round_start', { volume: 0.5 });
    crier.setPose('cheer');
    await s.dir.line('The Crier', 'Hear it! Hear it! By order of the Council!', 2.8);
    crier.setPose('argue');
    await s.dir.line('The Crier', 'Every roof raised! Every basket full! And so tonight… nobody works!', 3.8);
    // over the crowd's heads
    cut(s, { pos: at.clone().addScaledVector(fwd, 9).addScaledVector(right, 2.6).add(V3(0, 2.5, 0)), look: at.clone().add(V3(0, 1.5, 0)), fov: 46 });
    void glide(s, { pos: at.clone().addScaledVector(fwd, 8).addScaledVector(right, 1.2).add(V3(0, 2.7, 0)), look: at.clone().add(V3(0, 1.6, 0)), fov: 44 }, 5, 'sine.inOut');
    crier.setPose('cheer');
    f.crowd.cheer(3);
    audio.sfx('crowd_cheer', { volume: 0.6 });
    await s.dir.line('The Crier', 'Tonight: the Silver Festival, in the Lantern Grove! Attendance is joy!', 3.8);
    // dusk falls on the waiting carriage; its lanterns come up
    s.setTime(19.1, 0);
    s.setTime(20.2, 6.5);
    cut(s, { pos: c.clone().addScaledVector(tan, 8.2).addScaledVector(side, 4.4).add(V3(0, 1.35, 0)), look: c.clone().add(V3(0, 1.45, 0)), fov: 44 });
    void glide(s, { pos: c.clone().addScaledVector(tan, 6.4).addScaledVector(side, 2.6).add(V3(0, 1.7, 0)), look: c.clone().add(V3(0, 1.5, 0)), fov: 42 }, 8, 'sine.inOut');
    void s.dir.tween(3.2, (k) => f.grove.setLit(0.12 + 0.88 * k), 'power2.in');
    audio.sfx('shimmer', { volume: 0.5 });
    await s.dir.line('The Crier', 'And our cultivator rides at the head of it all!', 3);
    await s.dir.narrate('Nobody had asked me. They had simply built a carriage.', 3.8);
  }, { blendBack: 1.4 });
  f.grove.setLit(1);
  s.setTime(20.2, 0);
  for (const x of listeners) f.crowd.remove(x);
  s.npcs.remove('crier');
  f.crowd.mood = 'mill';
  f.crowd.focus = null;
  s.setControl(true);
  s.hud.setControls([['WASD', 'Move'], ['Shift', 'Run'], ['E', 'Interact']]);
  void lineRoad(f);
  subtitles.show('Up you get, cultivator. Don’t argue. I already lost that one.', { speaker: 'Tamsin', style: 'dialogue', duration: 4.2 });
  const seat = f.carriage.seatWorld();
  s.objective('Climb into the carriage', seat.clone().add(V3(0, 0.6, 0)), 'Carriage');
  await s.interactOnce({ id: 'fest_board', label: 'Climb into the carriage', pos: seat, radius: 3.4, icon: 'use' });
  s.objective(null);
  s.hud.setControls(null);
}

/** the Crier's lamp: a Council lantern on a pole, and the light it throws on that face */
function cryingLamp(f: Festival, foot: THREE.Vector3, fwd: THREE.Vector3, right: THREE.Vector3) {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.9 });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 1.5, 0.6), toneMapped: false });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number) => {
    const me = new THREE.Mesh(geo, m);
    me.position.set(x, y, 0);
    me.castShadow = m === wood;
    g.add(me);
  };
  add(new THREE.CylinderGeometry(0.035, 0.05, 2.5, 7), wood, 0, 1.25);
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 5).rotateZ(Math.PI / 2), wood, -0.2, 2.46);
  add(new THREE.CylinderGeometry(0.1, 0.075, 0.2, 6), glow, -0.4, 2.24);
  add(new THREE.ConeGeometry(0.15, 0.1, 6), wood, -0.4, 2.39);
  g.position.copy(foot);
  g.rotation.y = Math.atan2(-right.z, right.x);
  f.s.world.scene.add(g);
  const src = { pos: foot.clone().addScaledVector(right, -0.55).addScaledVector(fwd, 1.5).add(V3(0, 2.1, 0)), color: new THREE.Color(1, 0.72, 0.42), intensity: 9, distance: 9, flicker: 0.15, must: true };
  f.lightSources.push(src);
  return () => {
    g.removeFromParent();
    g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    wood.dispose();
    glow.dispose();
    const i = f.lightSources.indexOf(src);
    if (i >= 0) f.lightSources.splice(i, 1);
  };
}

/** villagers waiting along the road */
async function lineRoad(f: Festival) {
  if (f.crowd.list.some((x) => x.act === 'road')) return;
  const s = f.s, road = f.site.road;
  const n = byQuality(7, 10, 15, 18);
  try {
    for (let i = 0; i < n && !f.disposed; i++) {
      const u = 0.07 + (i / n) * 0.74;
      const p = road.getPointAt(u), t = road.getTangentAt(u).setY(0).normalize();
      const q = p.clone().addScaledVector(V3(t.z, 0, -t.x), (i % 2 ? 1 : -1) * (2.35 + ((i * 7) % 4) * 0.22));
      if (f.site.index.clearance(q.x, q.z, 2, q.y) < 0.4) continue;
      q.y = s.world.heightAt(q.x, q.z);
      f.crowd.road(q, face(q, p), 6000 + i * 19, i % 4 === 1);
      await s.frame();
    }
  } catch {
    /* the chapter moved on */
  }
}

// ======================================================================================= 2. the ride
function seatPlayer(f: Festival) {
  const p = f.s.player, c = f.carriage;
  c.seatWorld(p.pos);
  p.yaw = c.yaw;
  p.rig.object.position.copy(p.pos);
  p.rig.object.rotation.set(0, c.yaw, 0);
}
function board(f: Festival) {
  const p = f.s.player;
  p.kinematic = true;
  p.setPose('sit');
  seatPlayer(f);
  p.rig.resetSecondary?.();
}

/** distance along the ride (0..1) at time t (0..1): lean in, cruise, ease off */
function rideCurve(t: number) {
  const a = 0.1, v = 1 / (1 - a);
  if (t < a) return (v * t * t) / (2 * a);
  return v * (t - a / 2) - (t > 1 - a ? (v * (t - (1 - a)) ** 2) / (2 * a) : 0);
}

export async function ride(f: Festival) {
  const s = f.s, eng = getEngine();
  const fresh = !f.built;
  await f.build();
  if (fresh) void lineRoad(f);
  f.grove.setLit(1);
  s.setControl(false);
  eng.post.setGrade('night');
  s.setTime(20.2, 0);
  s.setTime(21.2, 34);
  s.ambience('forest_night', 5);
  s.score(null, 4);
  f.music.start('far');
  f.music.silver = 0.12;
  const c = f.carriage, L = f.site.roadLength;
  const from = WAIT_AT, to = f.grove.anchors.archT * L - 5;
  c.place(from, 0);
  board(f);
  const DUR = 38;
  const eyes = riderEyes(f);
  let last = eng.time, line = 0, creak = 0, shot = -1;
  // two children race the wheels for a while
  const kids = byQuality(0, 1, 2, 2);
  const racers = Array.from({ length: kids }, (_, i) => {
    const x = f.crowd.road(V3(c.group.position.x, -999, c.group.position.z), 0, 7000 + i * 5, true);
    x.act = 'race';
    return x;
  });
  s.hud.hint(input.isTouch ? '<b>Drag</b> to look around as you ride' : 'Look around with the <b>mouse</b> as you ride', 7);
  await s.dir.cutscene(async () => {
    if (fresh) void fadeIn(900);
    await s.dir.tween(DUR, (k) => {
      const now = eng.time, dt = clamp(now - last, 0, 0.1);
      last = now;
      c.place(from + (to - from) * clamp(rideCurve(k)), dt);
      seatPlayer(f);
      f.crowd.passing = c.group.position;
      // the moss dims as the lanterns brighten
      s.world.setMossGlow(1 - 0.5 * k);
      // the music grows out of the forest ahead
      f.music.setLevel(0.12 + 0.55 * k * k, 0.04 + 0.5 * k, 0.4);
      if ((creak -= dt) < 0 && c.speed > 1) {
        creak = 2.1 + Math.random() * 1.6;
        audio.sfx('creak', { volume: 0.16, pitch: 0.85 + Math.random() * 0.3 });
      }
      while (line < RIDE_LINES.length && k >= RIDE_LINES[line][2]) {
        const [who, text] = RIDE_LINES[line++];
        if (s.dir.skipping) continue;
        if (who) subtitles.show(text, { speaker: who, style: 'dialogue', duration: 3.6 });
        else subtitles.show(text, { style: 'story', duration: 5.2 });
        if (who === 'The Crier') audio.sfx('crowd_cheer', { volume: 0.35 });
        if (who === 'A child') audio.sfx('child_laugh', { volume: 0.5 });
      }
      racers.forEach((x, i) => {
        const on = k > 0.33 + i * 0.015 && k < 0.6 - i * 0.02;
        if (!on) {
          x.pos.y = -999;
          return;
        }
        const ahead = 0.8 + i * 1.3 + Math.sin(now * 0.9 + i * 2) * 0.9 - Math.max(0, (k - 0.52) / 0.06) * 3;
        const q = V3((i ? -1 : 1) * (1.95 + 0.15 * Math.sin(now * 1.7 + i)), 0, ahead).applyMatrix4(c.matrix);
        x.pos.set(q.x, s.world.heightAt(q.x, q.z), q.z);
        x.yaw = c.yaw;
        x.speed = Math.max(1.5, c.speed);
      });
      const want = k < 0.12 ? 0 : k < 0.36 ? 1 : k < 0.48 ? 2 : k < 0.7 ? 3 : k < 0.8 ? 4 : 5;
      if (want !== shot) {
        shot = want;
        if (!s.dir.skipping) eng.post.snap();
        rideShot(f, shot, eyes.track);
      }
    }, 'none');
  }, { blendBack: 0, keepCamera: true });
  eyes.stop();
  s.dir.track = null;
  s.hud.clearHint();
  for (const x of racers) f.crowd.remove(x);
  f.crowd.passing = null;
}

/** the seat's free-look camera: the rider's eyes, turning with the carriage */
function riderEyes(f: Festival): { track: Track; stop(): void } {
  let yaw = 0, pitch = -0.03, idle = 9;
  let dx = 0, dy = 0;
  const onMove = (e: MouseEvent) => {
    if (!input.pointerLocked && e.buttons & 1) (dx += e.movementX), (dy += e.movementY);
  };
  window.addEventListener('mousemove', onMove);
  const stop = () => window.removeEventListener('mousemove', onMove);
  f.undo.push(stop);
  const sway = save.settings.reduceMotion ? 0 : 1;
  const track: Track = (pos, look) => {
    const c = f.carriage, dt = f.s.realDt || 1 / 60;
    const k = 0.0022 * (save.settings.mouseSensitivity || 1);
    const lx = input.look.x + dx, ly = input.look.y + dy;
    dx = dy = 0;
    if (Math.abs(lx) + Math.abs(ly) > 0.4) idle = 0;
    idle += dt;
    yaw = clamp(yaw - lx * k, -2.3, 2.3);
    pitch = clamp(pitch + ly * k * (save.settings.invertY ? -1 : 1), -0.75, 0.55);
    if (idle > 3) {
      // nobody at the wheel: ease back to the road ahead
      yaw *= Math.exp(-0.7 * dt);
      pitch += (-0.03 - pitch) * (1 - Math.exp(-0.7 * dt));
    }
    pos.set(0, SEAT.y + 1.22, SEAT.z + 0.36).applyMatrix4(c.matrix);
    pos.y += Math.sin(f.s.time * 6.1) * 0.012 * sway;
    const a = c.yaw + yaw;
    look.set(pos.x + Math.sin(a) * Math.cos(pitch) * 10, pos.y - Math.sin(pitch) * 10, pos.z + Math.cos(a) * Math.cos(pitch) * 10);
  };
  return { track, stop };
}

function rideShot(f: Festival, i: number, rider: Track) {
  const s = f.s, c = f.carriage, road = f.site.road, L = f.site.roadLength;
  s.dir.take();
  /** a fixed lens on the verge ahead; the carriage comes past it */
  const verge = (ahead: number, lateral: number, h: number) => {
    const u = clamp((c.s + ahead) / L);
    const p = road.getPointAt(u), t = road.getTangentAt(u).setY(0).normalize();
    const q = p.clone().addScaledVector(V3(t.z, 0, -t.x), lateral);
    q.y = s.world.heightAt(q.x, q.z) + h;
    return q;
  };
  const aim = (l: THREE.Vector3, h: number) => l.copy(c.group.position).setY(c.group.position.y + h);
  if (i === 0 || i === 4) {
    const q = i === 0 ? verge(12.5, 2.7, 0.95) : verge(13.5, -4.2, 0.55);
    // nobody stands in front of the lens
    for (const x of f.crowd.list) if (x.act === 'road' && Math.hypot(x.pos.x - q.x, x.pos.z - q.z) < 4.2) x.home.y = x.pos.y = -999;
    s.dir.fov = i === 0 ? 40 : 44;
    s.dir.track = (p, l) => {
      p.copy(q);
      aim(l, i === 0 ? 1.35 : 0.95);
    };
  } else if (i === 2) {
    s.dir.fov = 50;
    const want = V3(), l0 = V3();
    let first = true;
    s.dir.track = (p, l) => {
      want.set(5.2, 7.2, -10.5).applyMatrix4(c.matrix);
      l0.set(0, 1.2, 4).applyMatrix4(c.matrix);
      const safe = s.clearShot(want, l0);
      if (first) p.copy(safe);
      else p.lerp(safe, 1 - Math.exp(-3 * (s.realDt || 1 / 60)));
      first = false;
      l.copy(l0);
    };
  } else {
    s.dir.fov = 62;
    s.dir.track = rider;
  }
}

// ======================================================================================= 3. arrival, speech, toast
export async function arrive(f: Festival) {
  const s = f.s, eng = getEngine();
  const jumped = !f.built;
  await f.build();
  const st = f.site, R = st.R;
  const at = (u: number, v: number, h = 0) => st.at(u, v, h);
  s.setControl(false);
  eng.post.setGrade('night');
  s.setTime(21.2, 0);
  s.ambience('forest_night', 2);
  s.score(null, 1);
  const c = f.carriage, L = st.roadLength, start = f.grove.anchors.archT * L - 5;
  if (jumped) {
    c.place(start, 0);
    board(f);
    f.grove.setLit(1);
    f.music.start('dance');
    await f.populate();
  } else f.music.setMode('dance');
  const peopled = f.populate();
  const podium = f.grove.anchors.podium.pos;
  await s.dir.cutscene(async () => {
    if (jumped) void fadeIn(700);
    // -------- the reveal: in under the arch, up over the heads, the whole grove alight
    let last = eng.time;
    cut(s, { pos: at(R + 13, 2.6, 1.6), look: at(R + 2, 0, 3.2), fov: 50 });
    const roll = s.dir.tween(7.5, (k) => {
      const dt = clamp(eng.time - last, 0, 0.1);
      last = eng.time;
      c.place(start + (L - start) * k, dt);
      seatPlayer(f);
      f.music.setLevel(0.7 + 0.2 * k, 0.6 + 0.4 * k, 0.3);
    }, 'sine.out');
    void s.dir.path([at(R + 13, 2.6, 1.6), at(R + 6, 1.1, 2.6), at(R - 1, -1.6, 3.5), at(R - 6.5, -4, 4.7)], [at(R + 2, 0, 3.2), at(0, 0, 2.4), at(-6, 0, 2), at(-8, 0, 2)], 8.2, 'sine.inOut', 58);
    await s.dir.wait(1.4);
    audio.sfx('crowd_cheer', { volume: 0.9 });
    f.crowd.cheer(4);
    if (!s.dir.skipping) void chapterCard('Nightfall', 'The Silver Festival', 'By order of the Council', 2900);
    await roll;
    c.rest();
    await peopled;
    await s.dir.wait(1.2);
    // -------- down from the carriage, into the crowd
    const spot = at(-0.74 * R + 9.6, 1.5);
    s.player.kinematic = false;
    s.player.setPose(null);
    s.player.teleport(spot, face(spot, podium));
    f.crowd.mood = 'listen';
    f.crowd.focus = podium.clone().add(V3(0, 1.5, 0));
    f.music.setMode('hush');
    const crier = f.cast.crier;
    crier.setPose('cheer');
    const cr = crier.pos.clone().add(V3(0, 1.5, 0));
    cut(s, { pos: cr.clone().addScaledVector(st.axis, 3.2).addScaledVector(st.side, 1.3).add(V3(0, -0.5, 0)), look: cr, fov: 42 });
    await s.dir.line('The Crier', 'There! In the front! The cultivator has come!', 2.6);
    crier.setPose('idle');
    await s.dir.line('The Crier', 'Silence for the Steward! …That means clap quietly!', 3);
    await speech(f);
  }, { blendBack: 0, keepCamera: true });
  await toast(f);
  f.arrived = true;
}

async function speech(f: Festival) {
  const s = f.s, st = f.site, steward = f.cast.steward;
  const { axis, side } = st;
  const foot = f.grove.anchors.podium.pos;
  const head = foot.clone().add(V3(0, 1.56, 0));
  /** a lens placed in the stage's own frame: out toward the crowd, along the stage, height over the boards */
  const P = (out: number, along: number, h: number) => foot.clone().addScaledVector(axis, out).addScaledVector(side, along).add(V3(0, h, 0));
  const say = (t: string, sec?: number) => s.dir.line('The Steward', t, sec);
  steward.lookAtPlayer = false;
  steward.lookTarget = P(12, 0, 0.2);
  f.cast.elder.lookAtPlayer = false;
  // from the back of the crowd: the stage like a lit box in the dark
  cut(s, { pos: P(12.5, -2.4, 1.15), look: P(0, 0, 2.25), fov: 46 });
  void glide(s, { pos: P(9.5, -1.4, 1.3), look: P(0, 0, 2.15), fov: 42 }, 9, 'sine.inOut');
  steward.setPose('argue');
  await say('Friends. Neighbours. For a hundred years we were told to wait.', 3.8);
  await say('Wait for the roots. Wait for the season. Wait, and ration, and bury the ones who couldn’t.', 5);
  // closer
  cut(s, { pos: P(2.5, 0.9, 1.1), look: P(0, 0, 1.6), fov: 38 });
  void glide(s, { pos: P(2, 0.6, 1.18), look: P(0, 0, 1.6), fov: 35 }, 6, 'sine.inOut');
  await say('Tonight, the waiting ends.', 2.8);
  steward.setPose('cheer');
  f.crowd.cheer(3);
  audio.sfx('crowd_cheer', { volume: 0.85 });
  // the crowd, seen from the stage
  const mid = st.at(-0.02 * st.R, 0, 1.3);
  cut(s, { pos: P(0.9, 1.6, 1.7), look: mid, fov: 48 });
  void glide(s, { pos: P(1.1, -0.8, 1.66), look: mid, fov: 46 }, 5, 'sine.inOut');
  await say('The ration ledgers are closed! No healer in this village will ever count petals again!', 4.4);
  steward.setPose('argue');
  // the effigy of the Mother Tree wakes behind the stage, threaded in silver
  cut(s, { pos: st.at(2.5, 11.5, 5), look: st.at(-17, -1, 6), fov: 48 });
  void glide(s, { pos: st.at(0.2, 9.6, 3.9), look: st.at(-17.5, -0.6, 7.4), fov: 46 }, 6, 'sine.inOut');
  void s.dir.tween(2.6, (k) => f.grove.setEffigy(1 + 1.4 * k), 'power2.out');
  audio.sfx('shimmer', { volume: 0.7 });
  f.music.silver = 0.35;
  await say('Because one of us went where the elders would not go.', 3.6);
  // you
  const me = s.player.headPos();
  const pf = V3(Math.sin(s.player.yaw), 0, Math.cos(s.player.yaw)), pr = V3(pf.z, 0, -pf.x);
  cut(s, { pos: me.clone().addScaledVector(pf, 2).addScaledVector(pr, 0.8).add(V3(0, -0.08, 0)), look: me.clone().add(V3(0, -0.06, 0)), fov: 36 });
  void glide(s, { pos: me.clone().addScaledVector(pf, 1.7).addScaledVector(pr, 0.5).add(V3(0, -0.06, 0)), look: me.clone().add(V3(0, -0.06, 0)), fov: 34 }, 5, 'sine.inOut');
  await s.dir.narrate('Every face in the grove turned to look at me. I smiled. It seemed rude not to.', 4.4);
  // the Steward leans in
  cut(s, { pos: P(1.75, -0.75, 1.31), look: P(0, 0, 1.59), fov: 34 });
  await say('Some will tell you the old seals were there for a reason.', 3.6);
  // one face at the edge of the light isn't clapping
  const e = f.cast.elder.head();
  const toFire = V3(st.spots.bonfire.x - e.x, 0, st.spots.bonfire.z - e.z).normalize(), ex = V3(toFire.z, 0, -toFire.x);
  cut(s, { pos: e.clone().addScaledVector(toFire, 3).addScaledVector(ex, 0.9).add(V3(0, -0.2, 0)), look: e.clone().add(V3(0, -0.15, 0)), fov: 36 });
  void glide(s, { pos: e.clone().addScaledVector(toFire, 2.4).addScaledVector(ex, 0.6).add(V3(0, -0.15, 0)), look: e.clone().add(V3(0, -0.12, 0)), fov: 34 }, 4, 'sine.inOut');
  await say('I say: look around you!', 2.8);
  cut(s, { pos: P(6.5, 1.8, 0.75), look: P(0, 0, 1.85), fov: 42 });
  steward.setPose('cheer');
  f.crowd.cheer(3.4);
  audio.sfx('crowd_cheer', { volume: 1 });
  await say('Children who will never sit up at night, listening to a parent’s heart give out! Who would seal that away?', 5.4);
  steward.setPose('argue');
}

async function toast(f: Festival) {
  const s = f.s, st = f.site, { steward, crier, elder } = f.cast;
  const me = s.player.headPos(), head = f.grove.anchors.podium.pos.clone().add(V3(0, 1.5, 0));
  const back = V3(me.x - head.x, 0, me.z - head.z).normalize(), rt = V3(back.z, 0, -back.x);
  const lens = me.clone().addScaledVector(back, 1.9).addScaledVector(rt, 0.95).add(V3(0, 0.28, 0));
  cut(s, { pos: lens, look: head.clone().lerp(me, 0.18).add(V3(0, 0.2, 0)), fov: 46 });
  f.crowd.lens = { p: lens, r: 2.2 };
  subtitles.clear();
  document.getElementById('chapter-card')?.classList.remove('show');
  await s.talk(null, async () => {
    s.holdFraming = true;
    await s.say(steward, 'Raise your cup, cultivator. You woke the silver. You choose the words.');
    const pick = await s.choose(['To silver, and no more waiting!', 'To the Mother Tree.', 'To being careful what we ask of it.', '(Raise the cup. Say nothing.)']);
    recordChoice('fest_toast', ['silver', 'tree', 'caution', 'silent'][pick] ?? 'silent');
    if (pick === 0) {
      await s.say('player', 'To silver, and no more waiting!');
      await s.say(steward, 'And no more waiting!');
    } else if (pick === 1) {
      await s.say('player', 'To the Mother Tree.');
      await s.say(steward, 'To the Tree! May she drink as deep as we do!');
    } else if (pick === 2) {
      await s.say('player', 'To being careful what we ask of it.');
      crier.setPose('cheer');
      await s.say(crier, 'Ha! Our cultivator! Always so modest!');
      crier.setPose('idle');
    } else await s.sayNarration('I raised the cup. They cheered as if I had said something wonderful.', 3.4);
    await s.say(steward, 'The roots remember every hand that feeds them. Let them remember ours, raised together!');
  }, { approach: false, faceEachOther: false });

  f.crowd.lens = null;

  // -------- spore fireworks
  await s.dir.cutscene(async () => {
    steward.setPose('cheer');
    f.atEase();
    f.crowd.mood = 'cheer';
    f.music.setMode('dance');
    f.music.setLevel(0.95, 1);
    s.player.setPose('cheer');
    const c = st.c, { axis, side } = st;
    cut(s, { pos: st.at(0.5 * st.R, -4.5, 1.35), look: st.at(-15, 0, 16), fov: 62 });
    void glide(s, { pos: st.at(0.42 * st.R, -2.6, 1.6), look: st.at(-17, 0, 19), fov: 66 }, 9, 'sine.inOut');
    audio.sfx('crowd_cheer', { volume: 1 });
    f.show(1);
    await s.dir.line('The Crier', 'LET THE FESTIVAL BEGIN!', 3);
    await s.dir.wait(2.8);
    // over the treetops, shells opening level with the lens
    const a0 = Math.atan2(axis.x * 34 + side.x * 22, axis.z * 34 + side.z * 22), a1 = Math.atan2(axis.x * 34 - side.x * 2, axis.z * 34 - side.z * 2);
    cut(s, { pos: V3(c.x + Math.sin(a0) * 42, c.y + 24, c.z + Math.cos(a0) * 42), look: V3(c.x, c.y + 15, c.z), fov: 60 });
    void s.dir.orbit(V3(c.x, c.y + 15, c.z), 42, 9, a0, a1, 7.5);
    await s.dir.wait(1.2);
    await s.dir.narrate('For one night, nobody in the village counted anything.', 4);
    await s.dir.wait(1.4);
  }, { blendBack: 1.6 });
  steward.setPose('idle');
  steward.lookTarget = null;
  steward.lookAtPlayer = elder.lookAtPlayer = true;
  s.player.setPose(null);
  s.player.snapCameraBehind(0.16);
}

// ======================================================================================= 5. the Lantern Release
export async function release(f: Festival) {
  const s = f.s;
  if (!f.arrived) await f.settle();
  const st = f.site, A = f.grove.anchors, { axis, side } = st;
  s.setControl(false);
  f.hud.show(false);
  f.feast.drop();
  s.objective(null);
  s.hud.setControls(null);
  const hold = A.brazierStand;
  s.player.teleport(hold.pos, hold.yaw);
  const fwd = V3(Math.sin(hold.yaw), 0, Math.cos(hold.yaw)), rt = V3(fwd.z, 0, -fwd.x);

  const n = byQuality(70, 120, 200, 260);
  const hands = s.player.pos.clone().addScaledVector(fwd, 0.4).add(V3(0, 1.08, 0));
  const starts = [hands.clone()];
  for (let i = 1; i < n; i++) {
    const a = i * 2.39996, r = 2.6 + Math.sqrt(i / n) * (st.R + 3);
    const p = V3(st.spots.bonfire.x + Math.sin(a) * r, 0, st.spots.bonfire.z + Math.cos(a) * r);
    p.y = s.world.heightAt(p.x, p.z) + 1.5 + ((i * 7) % 5) * 0.12;
    starts.push(p);
  }
  // the wind takes them east: over the village, toward the Mother Tree
  const wind = V3(-st.c.x, 0, -st.c.z).normalize().multiplyScalar(0.85);
  const fl = new LanternFlight(s.world.scene, starts, wind, 90);
  f.undo.push(() => fl.dispose());
  // only the first lantern is lit at the start: the others appear in people's hands as they let go
  for (let i = 0; i < n; i++) fl.held.add(i);
  fl.mesh.count = 1;
  fl.resize(0, 0.78);
  f.grove.setBrazier(0); // banked low: the lens is right beside it
  f.music.setMode('release');
  f.music.setLevel(0.9, 1, 1);
  f.crowd.mood = 'still';
  f.crowd.focus = st.c.clone().add(V3(0, 22, 0));
  await s.dir.cutscene(async () => {
    s.player.setPose('carry');
    const H = (out: number, right: number, up: number) => hands.clone().addScaledVector(fwd, out).addScaledVector(rt, right).add(V3(0, up, 0));
    cut(s, { pos: H(1.45, -0.95, 0.4), look: H(0, 0.1, 0.24), fov: 36 });
    void glide(s, { pos: H(1.55, -0.6, 0.3), look: H(0, 0.05, 0.36), fov: 39 }, 7, 'sine.inOut');
    audio.sfx('bloom', { volume: 0.5 });
    await s.dir.narrate('They gave me the first lantern. It weighed almost nothing.', 3.8);
    fl.release(0);
    s.player.setPose('reach');
    audio.sfx('wind_gust', { volume: 0.35 });
    await s.dir.wait(1.8);
    // the rest of the grove follows
    f.grove.setBrazier(1);
    fl.mesh.count = n;
    for (let i = 1; i < n; i++) fl.release(i, 0.2 + (i / n) * 5 + ((i * 13) % 7) * 0.12);
    cut(s, { pos: st.at(0.62 * st.R, -2.5, 1.3), look: st.at(-2, 0, 5), fov: 56 });
    void glide(s, { pos: st.at(0.5 * st.R, -3.4, 1.7), look: st.at(-6, 0, 15), fov: 64 }, 8, 'sine.inOut');
    audio.sfx('crowd_gasp', { volume: 0.7 });
    await s.dir.wait(1.4);
    await s.dir.line('Wren', 'Make a wish! Every lantern is a wish!', 3);
    await s.dir.wait(2.6);
    // up through the branches with them
    const c = st.c;
    fl.ahead(13, 2, 1.5);
    cut(s, { pos: V3(c.x - axis.x * 16, c.y + 12, c.z - axis.z * 16), look: V3(c.x + axis.x * 20, c.y + 18, c.z + axis.z * 20), fov: 58 });
    void glide(s, { pos: V3(c.x - axis.x * 24, c.y + 42, c.z - axis.z * 24), look: V3(0, 46, 0), fov: 46 }, 10, 'sine.inOut');
    void s.dir.tween(8, (k) => s.world.motherTree.setVeins(0.5 * k), 'sine.in');
    await s.dir.narrate('They drifted east, over the village, toward the Mother Tree.', 4.2);
    await s.dir.narrate('She was threaded with light, root to crown. We thought it was beautiful.', 5);
    await s.dir.wait(0.8);
    // one of them comes down
    f.music.setLevel(0.35, 0.35, 1.2);
    fl.setVisible(false);
    const ground = st.at(st.R + 26, 15);
    const lone = new LanternFlight(s.world.scene, [ground.clone().add(V3(0, 5.5, 0))], V3(), 60);
    f.undo.push(() => lone.dispose());
    lone.held.add(0);
    const G = (out: number, along: number, h: number) => ground.clone().addScaledVector(axis, out).addScaledVector(side, along).add(V3(0, h, 0));
    cut(s, { pos: G(3.6, -2.2, 0.75), look: G(0, 0, 1.4), fov: 40 });
    void s.dir.tween(4.6, (k) => lone.mesh.position.set(Math.sin(k * 5) * 0.3, -5.25 * k, 0), 'sine.out');
    await s.dir.wait(3.4);
    void s.dir.tween(3, (k) => s.world.setMossGlow(MOSS * (1 - 0.8 * k)), 'sine.in');
    void glide(s, { pos: G(3, -1.8, 0.6), look: G(0, 0, 0.45), fov: 36 }, 5, 'sine.inOut');
    await s.dir.narrate('None of us watched where the lanterns came down.', 4.4);
    await fadeOut(1300);
  }, { blendBack: 0, keepCamera: true });
  f.music.stop(1.5);
  s.world.motherTree.setVeins(0);
  recordChoice('fest_done', '1');
}
