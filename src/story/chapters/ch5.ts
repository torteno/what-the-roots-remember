// CHAPTER V — "The Fall" (Climax, part 2). Evening, canyon stars (19.5).
// Free run up the Mother Tree → summit view → the trunk splits → sprint along the tilting branch (the player
// rides the tipping platform: a moving local surface driven by motherTree.getTopPlatformMatrix) → slow-motion
// LEAP prompt → catch the Home Tree platform as the Mother Tree strikes the earth. Failing: "Not yet." + retry.
import * as THREE from 'three';
import { audio } from '../../audio';
import { input } from '../../core/input';
import { getEngine } from '../../core/engine';
import { lerp } from '../../core/math';
import { save } from '../../core/save';
import { subtitles } from '../../ui/overlay';
import { HOME_TREE, LEAP, MOTHER_TREE, TO_HOME } from '../../world/layout';
import type { RideSurface } from '../player/PlayerController';
import type { ChapterOpts, ChapterResult, Story } from '../runtime';
import { recordChoice } from '../state';
import { V3 } from '../util';
import { face, fadeIn, fadeOut, motherHasStairs, onGround, places, setupWorld, Steps, worldRoute } from './common';

const TOP_Y = MOTHER_TREE.platforms[2].y;

export async function ch5(s: Story, o: ChapterOpts): Promise<ChapterResult> {
  const P = places(s);
  const steps = new Steps(s, o.step);
  setupWorld(s, {
    time: 19.5, grade: 'night', corruption: 0.62, stars: 1, veins: 1, bloom: 1, ambience: 'forest_night',
    score: { intensity: 0.55, corruption: 0.6, mood: 'wonder' },
    props: { apparatus: 1, fallenBeam: 1, farmBeds: 1, violetBasket: 1, deskSilverFlower: 0, deskFlower: 0, caveDoorOutside: 1 },
  });
  s.heart.enabled = true;
  s.heart.cure();
  s.heart.cured = true;
  s.heart.reset(72);
  s.hud.setHeartVisible(true);
  s.player.runSpeed = 8.2;
  s.player.rig.setGlow(0.3, 0xa5f3fc);
  s.setBars(100, 22);

  const ringPoint = (y: number, dir: THREE.Vector3, extra = 0.5) => {
    const p = MOTHER_TREE.platforms.find((q) => q.y === y)!;
    const r = MOTHER_TREE.radiusAt(y) + p.outer * extra;
    return V3(dir.x * r, y, dir.z * r);
  };
  const fall = MOTHER_TREE.fallDir.clone();

  await steps.run('climb', async () => {
    const base = onGround(s, P.mtStairsBase);
    s.player.teleport(base, face(base, V3(0, base.y, 0)));
    s.setControl(false);
    // establishing: the glowing Mother Tree from the edge of the village, then down to the narrator at the stairs
    await s.dir.cutscene(async () => {
      const vv = P.villageView.clone();
      s.dir.cut({ pos: vv, look: V3(0, 34, 0), fov: 46 });
      void s.dir.move({ pos: vv.clone().lerp(V3(0, 30, 0), 0.25), look: V3(0, 40, 0), fov: 50 }, 9, 'sine.inOut');
      void fadeIn(1600);
      await s.chapterCard(4);
      await s.dir.narrate('That evening, the whole village glowed.', 3.2);
    }, { blendBack: 1.8 });
    s.setControl(true);
    s.hud.setControls([['WASD', 'Move'], ['Shift', 'Run'], ['E', 'Interact']]);
    if (motherHasStairs(s) && s.world.anchors.motherTreeStairsTop) {
      // the real stairs: base → lower deck → middle deck → highest deck
      const A = (n: string) => s.A(n);
      // the tree's own stair route (helix flights and deck arcs), so the marker leads up the steps, not through the trunk
      const via = worldRoute('mtClimb', s.player.pos, P.mtTop) ?? [P.mtStairsBase, P.mtStairsTop, A('motherTreeS1Base'), A('motherTreeS2Base'), A('motherTreeS2Top')].filter(Boolean);
      let said = 0;
      const watcher = () => {
        if (said === 0 && s.player.pos.y > MOTHER_TREE.platforms[1].y - 1) {
          said = 1;
          void s.narrate('For years, I had stopped halfway.', 3.2);
        } else if (said === 1 && s.player.pos.y > TOP_Y - 8) {
          said = 2;
          void s.narrate('Now I ran.', 2.6);
        }
      };
      const off = s.engine.onUpdate(watcher, 50);
      s.scope.add(off);
      await s.goTo(P.mtTop, { radius: 6, objective: 'Run up the Mother Tree to the highest platform', label: 'Summit', via, travel: P.mtTop, helpAfter: 50 });
      off();
    } else {
      // fallback: scripted spiral run around the trunk (hold forward)
      await s.interactOnce({ id: 'climb', label: 'Climb the Mother Tree', pos: base, radius: 5, icon: 'use' });
      await scriptedClimb(s, base);
    }
  });

  await steps.run('summit', async () => {
    subtitles.clear();
    const top = ringPoint(TOP_Y, fall, 0.5);
    s.player.kinematic = false;
    s.player.teleport(top, face(V3(0, TOP_Y, 0), top));
    await s.dir.cutscene(async () => {
      const head = s.player.headPos();
      // the narrator on the left third, the glittering canyon beyond
      const sd = V3(-fall.z, 0, fall.x);
      s.dir.cut({ pos: head.clone().addScaledVector(fall, -2.6).addScaledVector(sd, -1.6).add(V3(0, 0.5, 0)), look: head.clone().addScaledVector(fall, 30).addScaledVector(sd, 6).add(V3(0, -10, 0)), fov: 52 });
      void s.dir.move({ pos: head.clone().addScaledVector(fall, -4.2).addScaledVector(sd, -2.6).add(V3(0, 1.6, 0)), look: V3(175, -45, -30), fov: 58 }, 9, 'sine.inOut');
      await s.dir.narrate('From the highest platform, I could see the whole canyon glittering.', 4);
      await s.dir.narrate('For the first time in my life, my heart wasn’t the loudest thing I could hear.', 4.2);
      audio.sfx('tree_groan', { volume: 0.9 });
      s.world.motherTree.shudder(0.4);
      s.world.burst('leaves', head.clone().add(V3(0, 10, 0)), 60);
      await s.dir.narrate('Below me, the tree groaned. Louder, this time.', 3.4);
    }, { blendBack: 0.6 });
  });

  // ---------------------------------------------------------------- escape loop
  let attempt = 0;
  for (;;) {
    const ok = await escape(s, attempt);
    if (ok) break;
    attempt++;
    recordChoice('leap_attempts', String(attempt + 1));
  }
  return { next: 5 };
}

async function scriptedClimb(s: Story, base: THREE.Vector3) {
  const p = s.player;
  p.kinematic = true;
  p.control = true; // read input but pos is scripted
  const a0 = Math.atan2(base.z, base.x);
  let k = 0;
  let said = 0;
  s.objective('Run up the Mother Tree — hold W');
  await s.until(() => {
    const fwd = Math.max(0, p.control ? Math.abs(s.player.speed) > 0.5 || (window as any).__storyAutoClimb ? 1 : 0 : 0);
    const dt = s.lastDt;
    k = Math.min(1, k + dt * 0.045 * (fwd || 0.25));
    const y = k * TOP_Y;
    const a = a0 + k * Math.PI * 5;
    const r = MOTHER_TREE.radiusAt(y) + 2.2;
    p.pos.set(Math.cos(a) * r, y, Math.sin(a) * r);
    p.yaw = Math.atan2(-Math.sin(a), Math.cos(a)) + Math.PI; // tangent
    p.setPose(fwd ? 'run' : 'climb');
    if (said === 0 && y > MOTHER_TREE.platforms[1].y) {
      said = 1;
      void s.narrate('For years, I had stopped halfway.', 3.2);
    } else if (said === 1 && y > TOP_Y * 0.85) {
      said = 2;
      void s.narrate('Now I ran.', 2.6);
    }
    return k >= 1;
  });
  p.setPose(null);
  p.kinematic = false;
  s.objective(null);
}

// =====================================================================================================
async function escape(s: Story, attempt: number): Promise<boolean> {
  const retry = attempt > 0;
  const mt = s.world.motherTree;
  const engine = getEngine();
  const p = s.player;
  const r0 = MOTHER_TREE.radiusAt(TOP_Y),
    r1 = r0 + MOTHER_TREE.platforms[2].outer;
  const M0 = mt.getTopPlatformMatrix(new THREE.Matrix4()).clone();
  const inv0 = M0.clone().invert();
  const ly0 = V3(0, TOP_Y, 0).applyMatrix4(inv0).y;
  const toRest = (lx: number, lz: number) => V3(lx, ly0, lz).applyMatrix4(M0);
  const along = (w: THREE.Vector3) => w.x * TO_HOME.x + w.z * TO_HOME.z;
  const branchLen = LEAP.branchEnd.clone().setY(0).length();
  // Walkable cells of the real top deck + walkway, sampled once at the rest pose (the colliders don't tip with the
  // tree, so the ride surface carries them along). Falls back to the analytic ring + branch if nothing is found.
  const grid = sampleTopDeck(s, r1 + 3);
  const CELL = 0.5;
  // the escape waypoint leads round the deck in its outer lane
  const TAU = Math.PI * 2;
  const homeA = Math.atan2(TO_HOME.z, TO_HOME.x);
  const lane = r1 - 1.9;
  const surface: RideSurface = {
    matrix: () => mt.getTopPlatformMatrix(new THREE.Matrix4()),
    heightAt(lx, lz) {
      const w = toRest(lx, lz);
      if (grid.size > 40) {
        const g = grid.get(`${Math.round(w.x / CELL)},${Math.round(w.z / CELL)}`);
        return g === undefined ? null : V3(w.x, g, w.z).applyMatrix4(inv0).y;
      }
      const r = Math.hypot(w.x, w.z);
      if (r > r0 + 0.5 && r < r1 - 0.3) return ly0;
      // branch toward the Home Tree: segment along TO_HOME, half-width 1.5
      const a = along(w);
      const perp = Math.abs(w.x * -TO_HOME.z + w.z * TO_HOME.x);
      if (a > r1 - 1 && a < branchLen + 0.2 && perp < 1.5) return ly0;
      return null;
    },
  };
  const restLocal = (w: THREE.Vector3) => w.clone().applyMatrix4(inv0);

  // start position
  let startW = retry ? LEAP.branchStart.clone() : V3(MOTHER_TREE.fallDir.x * (r0 + 3.5), TOP_Y, MOTHER_TREE.fallDir.z * (r0 + 3.5));
  if (grid.size > 40) {
    let best: THREE.Vector3 | null = null;
    let bd = Infinity;
    for (const [k, g] of grid) {
      const [ix, iz] = k.split(',').map(Number);
      const c = V3(ix * CELL, g, iz * CELL);
      const d = c.distanceToSquared(startW);
      if (d < bd) (bd = d), (best = c);
    }
    if (best) startW = best;
  }
  p.kinematic = false;
  p.teleport(startW, retry ? face(startW, LEAP.landing) : face(startW, V3(-MOTHER_TREE.fallDir.z, TOP_Y, MOTHER_TREE.fallDir.x).add(startW)));
  p.snapCameraBehind(0.25);
  p.startRide(surface);
  p.rideLocal.copy(restLocal(startW));
  p.rideLocal.y = ly0;
  p.canJump = false;

  const debris = new Debris(s);
  s.scope.add(() => debris.dispose());
  s.score({ intensity: 1, corruption: 0.8, mood: 'collapse' }, 1);
  s.ambience('corrupted', 1);
  if (retry) {
    await fadeIn(900);
  } else {
    audio.sfx('crack_big', { volume: 1 });
    engine.post.flash(0xffffff, 0.4);
    s.world.shake(0.8, 1.5);
    mt.shudder(1);
    subtitles.show('The platform shuddered. The trunk split down its centre.', { style: 'story', duration: 3.5 });
  }
  void s.tweens.to(retry ? 0.1 : 3, (k) => mt.setDamage(0.4 + 0.5 * k));
  s.objective('RUN! Along the branch toward your home — and jump!', LEAP.branchEnd, 'Branch');
  s.setControl(true);
  s.hud.hint(input.isTouch ? 'Tap <b>Run</b> and follow the branch toward your home' : 'Hold <span class="key">Shift</span> and run along the branch toward your home', 5);
  debris.active = true;

  let t = 0;
  let shudderT = 0;
  let failed = false;
  // the fall itself is held back until the narrator has landed (so it plays on screen, whole); during the run the
  // tree only shudders, groans and sheds bark, worse the longer you stay on the branch, which gives way after ~8 s
  let branchT = -1;
  const BRANCH_LIMIT = 8;
  await s.until(() => {
    const dt = s.lastDt;
    t += dt;
    shudderT -= dt;
    const urgency = branchT >= 0 ? Math.min(1, branchT / BRANCH_LIMIT) : 0;
    if (shudderT <= 0) {
      shudderT = lerp(1.4, 0.55, urgency) + Math.random() * lerp(1, 0.4, urgency);
      mt.shudder(0.5 + urgency * 0.5);
      s.world.shake(0.25 + urgency * 0.3, 0.5);
      audio.sfx(Math.random() < 0.5 ? 'creak' : 'debris', { volume: 0.7 + urgency * 0.3 });
    }
    if (branchT >= 0) branchT += dt;
    const w = p.rideLocal.clone().applyMatrix4(M0);
    const a = along(w);
    // waypoint: a few metres ahead in the deck's outer lane (clear of the stairwell, huts and stalls), then the branch end
    let wpRest = LEAP.branchEnd;
    const round = homeA - Math.atan2(w.z, w.x);
    let gap = ((round % TAU) + TAU) % TAU;
    if (gap > TAU * 0.75) gap -= TAU; // a little past the branch: come back
    if (a < r1 && Math.abs(gap) > 0.14) {
      const at = homeA - gap + Math.sign(gap) * Math.min(0.34, Math.abs(gap));
      wpRest = V3(Math.cos(at) * lane, TOP_Y, Math.sin(at) * lane);
    }
    s.hud.setWaypoint(restLocal(wpRest).applyMatrix4(surface.matrix()));
    if (branchT < 0 && a > r1 + 0.8) {
      // stepping off the deck onto the branch: the trunk cracks below
      branchT = 0;
      audio.sfx('crack_big', { volume: 0.9 });
      engine.post.flash(0xffffff, 0.15);
      mt.shudder(1);
      s.world.shake(0.6, 0.8);
    }
    if (a > branchLen - 1.6) return true;
    if (t > 28 || branchT > BRANCH_LIMIT) {
      failed = true;
      return true;
    }
    return false;
  });
  s.objective(null);
  s.hud.setWaypoint(null);

  let ok = false;
  if (!failed) {
    // slow motion + LEAP prompt
    p.control = false;
    const head = p.headPos();
    s.dir.take();
    s.dir.cut({ pos: head.clone().add(V3(TO_HOME.z * 5, 1.2, -TO_HOME.x * 5)).addScaledVector(TO_HOME, -2), look: head.clone().addScaledVector(TO_HOME, 4), fov: 50 });
    s.dir.track = (pos, look) => look.lerp(p.headPos(), 0.15);
    audio.sfx('whoosh', { volume: 0.8 });
    // the world drops away: slow motion, the score falls silent, only the heart and the wind
    audio.duck(0.15, 4);
    audio.sfx('heartbeat', { volume: 1 });
    engine.post.setChromatic(0.0018);
    engine.post.setVignette(0.75);
    debris.clear();
    s.world.shake(0.2, 0.6);
    await s.tweens.to(0.35, (k) => (engine.timeScale = lerp(1, 0.18, k)), { realtime: true });
    // accessibility: the timing window widens after each miss; after 4 misses the leap simply succeeds
    const windowMs = attempt >= 2 ? 1900 : attempt >= 1 ? 1450 : 1100;
    if (attempt >= 4 || s.recentlyDebugSkipped) ok = true;
    else ok = await s.minigame(() => s.mg.runLeapPrompt({ windowMs, label: 'LEAP!' }));
  }
  debris.active = false;
  p.ride = null;
  p.kinematic = true;
  engine.post.setChromatic(0);
  engine.post.setVignette(0.45);

  if (ok) {
    await leapSuccess(s);
    return true;
  }
  // ---- failure: "Not yet."
  const from = p.pos.clone();
  p.setPose('fall');
  void s.tweens.to(0.6, (k) => (engine.timeScale = lerp(engine.timeScale, 1, k)), { realtime: true });
  await s.tweens.to(1.4, (k) => p.pos.set(from.x, from.y - 14 * k * k, from.z), { ease: 'none' });
  await fadeOut(500);
  engine.timeScale = 1;
  subtitles.show('Not yet.', { style: 'story', duration: 2.6 });
  s.dir.release(0);
  debris.clear();
  await s.waitReal(2);
  p.setPose(null);
  p.kinematic = false;
  await s.waitReal(1.2);
  return false;
}

async function leapSuccess(s: Story) {
  letterboxNarrate(s);
  const p = s.player;
  const engine = getEngine();
  const mt = s.world.motherTree;
  const from = p.pos.clone();
  const edge = LEAP.landing.clone().addScaledVector(TO_HOME, -0.7);
  const hangPos = edge.clone().add(V3(0, -1.5, 0));
  p.setPose('fall');
  p.yaw = face(from, LEAP.landing);
  audio.sfx('jump', { volume: 1 });
  // camera: side-on to the leap
  const mid = from.clone().lerp(edge, 0.5);
  const side = V3(-TO_HOME.z, 0, TO_HOME.x);
  s.dir.track = null;
  s.dir.cut({ pos: mid.clone().addScaledVector(side, 9).add(V3(0, 1.5, 0)), look: from.clone().add(V3(0, 1, 0)), fov: 52 });
  s.dir.track = (pos, look) => look.lerp(p.headPos(), 0.25);
  void s.tweens.to(1.6, (k) => (engine.timeScale = lerp(0.18, 1, k)), { realtime: true, ease: 'power2.in' });
  await s.tweens.to(1.2, (k) => {
    p.pos.lerpVectors(from, hangPos, k);
    p.pos.y += Math.sin(Math.PI * k) * 2.4;
  }, { ease: 'none' });
  engine.timeScale = 1;
  p.setPose('hang');
  audio.sfx('grab', { volume: 1 });
  s.world.shake(0.3, 0.4);
  await s.wait(1.0);
  p.setPose('climb');
  await s.tweens.to(0.9, (k) => p.pos.lerpVectors(hangPos, LEAP.landing, k));
  p.setPose('kneel');

  // ---- the fall, seen whole: side-on to the fall line so the tip and the long arc read left to right
  const F = MOTHER_TREE.fallDir.clone().setY(0).normalize();
  const S = V3(-F.z, 0, F.x); // camera side: the tree falls toward screen-right
  const above = (v: THREE.Vector3, clear: number, min: number) => {
    v.y = Math.max(min, s.world.heightAt(v.x, v.z) + clear);
    return v;
  };
  const snap = () => engine.post.snap();
  let impacted = false;
  letterboxNarrate(s);
  s.score({ intensity: 0.55, corruption: 0.8, mood: 'tense' }, 1.5);
  const collapse = mt
    .playCollapse({
      duration: 11,
      onSplit: () => audio.sfx('crack_big', { volume: 1 }),
      onTip: () => audio.sfx('tree_groan', { volume: 1 }),
      onImpact: () => (impacted = true),
    })
    .catch(() => undefined);
  // 1) far out, the whole tree in frame (0-160 m): she splits, groans, and begins to lean. Camera spots come from a
  //    raycast survey: abreast of the far end of the fall line, nothing stands between the lens and the tree
  const lookA = F.clone().multiplyScalar(45).add(V3(0, 72, 0));
  const camA = above(F.clone().multiplyScalar(80).addScaledVector(S, 178), 42, 42);
  s.dir.track = null;
  s.dir.cut({ pos: camA, look: lookA, fov: 56 });
  snap();
  void s.dir.move({ pos: camA.clone().addScaledVector(S, -16).add(V3(0, -4, 0)), look: lookA.clone().add(V3(0, -10, 0)), fov: 54 }, 7, 'sine.inOut');
  await s.until(() => impacted || mt.collapseProgress > 0.16);
  // 2) closer and lower, village trees in the foreground for scale; slow motion as the crown comes down
  const camB = above(F.clone().multiplyScalar(85).addScaledVector(S, 112), 22, 22);
  s.dir.cut({ pos: camB, look: F.clone().multiplyScalar(45).add(V3(0, 48, 0)), fov: 62 });
  snap();
  void s.dir.move({ pos: camB.clone().add(V3(0, 3, 0)), look: F.clone().multiplyScalar(85).add(V3(0, 12, 0)), fov: 62 }, 4.2, 'sine.in');
  const slow = save.settings.reduceMotion ? 1 : 0.5;
  void s.tweens.to(0.5, (k) => (engine.timeScale = lerp(1, slow, k)), { realtime: true });
  await s.until(() => impacted || mt.collapseProgress >= 0.999);
  // 3) impact on the wide shot: the light, the shake, the dust wall rolling across the village
  engine.timeScale = 1;
  void s.prepareCameraBVH(); // the fallen trunk is new scenery for the cameras (meshes moved in place are tracked already)
  audio.sfx('tree_fall_impact', { volume: 1 });
  audio.sfx('debris', { volume: 1, delay: 0.3 });
  engine.post.flash(0xfff3dd, 0.5);
  s.world.shake(save.settings.reduceMotion ? 0.4 : 1.3, 3);
  for (const d of [55, 90, 125]) s.world.burst('dust', F.clone().multiplyScalar(d).add(V3(0, 4, 0)), 90);
  void s.tweens.to(4, (k) => s.world.setDust(0.95 * k));
  s.score({ intensity: 0.4, corruption: 0.85, mood: 'grief' }, 2);
  s.ambience('ruin', 3);
  void s.dir.move({ pos: camB.clone().addScaledVector(S, 8).add(V3(0, 6, 0)), look: F.clone().multiplyScalar(85).add(V3(0, 8, 0)), fov: 58 }, 5, 'sine.out');
  await s.narrate('The Mother Tree struck the earth.', 3.2);
  // 4) the narrator on her knees at the edge of the Home Tree deck, facing the dust: three-quarter front, in the
  //    open air off the deck edge (so nothing of the house stands between the lens and her face)
  const toFall = F.clone().multiplyScalar(80).sub(p.pos).setY(0).normalize();
  p.yaw = Math.atan2(toFall.x, toFall.z);
  const hd = p.pos.clone().add(V3(0, 0.95, 0)); // kneeling head height
  const sideR = V3(-toFall.z, 0, toFall.x);
  // three-quarter front, slightly below her eye line, from whichever side puts open sky (not the Home Tree's trunk)
  // behind her
  const camC = [1, -1]
    .map((sg) => {
      const c = hd.clone().addScaledVector(toFall, 1.3).addScaledVector(sideR, 1.7 * sg).add(V3(0, -0.18, 0));
      const back = hd.clone().addScaledVector(hd.clone().sub(c).setY(0).normalize(), 9);
      return { c, open: Math.hypot(back.x - HOME_TREE.pos.x, back.z - HOME_TREE.pos.z) };
    })
    .sort((a, b) => b.open - a.open)[0].c;
  s.dir.cut({ pos: s.clearShot(camC, hd), look: hd.clone().add(V3(0, 0.06, 0)), fov: 40 });
  snap();
  void s.dir.move({ pos: s.clearShot(camC.clone().lerp(hd, 0.2), hd), look: hd.clone().add(V3(0, 0.06, 0)), fov: 36 }, 6, 'sine.inOut');
  await s.narrate('Platforms shattered, roofs collapsed, and dust swallowed the village.', 4.6);
  await Promise.race([collapse, s.waitReal(2.5)]);
  s.codex('the_fall');
  await fadeOut(1500);
  s.dir.release(0);
  p.kinematic = false;
  p.setPose(null);
}

function letterboxNarrate(s: Story) {
  s.hud.setVisible(false);
}

/** Falling bark/debris chunks around the player during the escape (visual only). */
class Debris {
  active = false;
  private group = new THREE.Group();
  private items: { m: THREE.Mesh; v: THREE.Vector3; life: number; spin: THREE.Vector3 }[] = [];
  private spawnT = 0;
  private off: () => void;
  private mat = new THREE.MeshStandardMaterial({ color: 0x6b4a36, roughness: 0.95 });
  private geo = new THREE.BoxGeometry(0.32, 0.12, 0.7);
  constructor(private s: Story) {
    s.space.scene.add(this.group);
    this.off = getEngine().onUpdate((dt) => this.update(dt), 5);
  }
  private update(dt: number) {
    if (this.active) {
      this.spawnT -= dt;
      if (this.spawnT <= 0) {
        this.spawnT = 0.18 + Math.random() * 0.25;
        const p = this.s.player.pos;
        const m = new THREE.Mesh(this.geo, this.mat);
        const sc = 0.6 + Math.random() * 0.9;
        m.scale.setScalar(sc);
        m.position.set(p.x + (Math.random() - 0.5) * 22, p.y + 14 + Math.random() * 10, p.z + (Math.random() - 0.5) * 22);
        this.group.add(m);
        this.items.push({ m, v: V3(0, -4, 0), life: 4, spin: V3(Math.random() * 4, Math.random() * 4, Math.random() * 4) });
      }
    }
    for (const it of this.items) {
      it.v.y -= 16 * dt;
      it.m.position.addScaledVector(it.v, dt);
      it.m.rotation.x += it.spin.x * dt;
      it.m.rotation.y += it.spin.y * dt;
      it.life -= dt;
    }
    const dead = this.items.filter((i) => i.life <= 0);
    for (const d of dead) d.m.removeFromParent();
    if (dead.length) this.items = this.items.filter((i) => i.life > 0);
  }
  /** drop everything in flight (before slow motion, where chunks would hang in the sky) */
  clear() {
    for (const it of this.items) it.m.removeFromParent();
    this.items = [];
  }
  dispose() {
    this.off();
    this.group.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}

/** sample walkable, unobstructed ground on the Mother Tree's highest deck and the walkway toward the Home Tree */
function sampleTopDeck(s: Story, R: number): Map<string, number> {
  const out = new Map<string, number>();
  const CELL = 0.5;
  const probe = new THREE.Vector3();
  const tryCell = (ix: number, iz: number) => {
    const k = `${ix},${iz}`;
    if (out.has(k)) return;
    const x = ix * CELL,
      z = iz * CELL;
    const g = s.space.groundAt(x, TOP_Y + 1.5, z, 3);
    if (g === null || Math.abs(g - TOP_Y) > 2.5) return;
    probe.set(x, g, z);
    s.space.collide(probe, 0.3, g);
    if (Math.hypot(probe.x - x, probe.z - z) > 0.12) return;
    out.set(k, g);
  };
  try {
    const n = Math.ceil(R / CELL);
    for (let ix = -n; ix <= n; ix++) for (let iz = -n; iz <= n; iz++) if (Math.hypot(ix, iz) * CELL <= R) tryCell(ix, iz);
    // walkway / branch toward the Home Tree
    const a = s.A('walkwayStart', LEAP.branchStart);
    const b = s.A('walkwayEnd', LEAP.branchEnd);
    const len = a.distanceTo(b) + 2;
    const dir = b.clone().sub(a).setY(0).normalize();
    const side = V3(-dir.z, 0, dir.x);
    for (let t = -1; t <= len; t += CELL * 0.8)
      for (let o = -2.5; o <= 2.5; o += CELL * 0.8) {
        const p = a.clone().addScaledVector(dir, t).addScaledVector(side, o);
        tryCell(Math.round(p.x / CELL), Math.round(p.z / CELL));
      }
  } catch (e) {
    console.warn('[story] deck sampling', e);
  }
  return out;
}
