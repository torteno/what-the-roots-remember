// CHAPTER I — "The Morning Light" (Exposition). Blue hour → sunrise (5.6 → 7.2).
// Bedroom → desk → view → stairs → village vignettes → healers (ration choice) → Elder at the farms →
// slow natural cultivation → heart episode → Wren's rumour → canyon overlook.
import { audio } from '../../audio';
import { input } from '../../core/input';
import { getEngine } from '../../core/engine';
import { save } from '../../core/save';
import { fade, toast } from '../../ui/overlay';
import { HOME_TREE, TO_HOME } from '../../world/layout';
import type { Npc } from '../npcs';
import type { CameraPose } from '../player/PlayerController';
import type { ChapterOpts, ChapterResult, Story } from '../runtime';
import { addStat, recordChoice, saveStoryState, storyState } from '../state';
import { V3 } from '../util';
import { descendHomeTree, face, fadeIn, fadeOut, farmSpots, near, onGround, places, setupWorld, Steps, type Places } from './common';

export async function ch1(s: Story, o: ChapterOpts): Promise<ChapterResult> {
  const P = places(s);
  const steps = new Steps(s, o.step);
  // start where the cinematic left the light (≈6.45) so nothing jumps at the cut; later beats only move forward
  const t0 = o.fromCinematic && typeof o.timeOfDay === 'number' ? o.timeOfDay : 6.3;
  const T = (h: number) => Math.max(h, t0 + 0.05);
  setupWorld(s, {
    time: t0, grade: 'dawn', corruption: 0, ambience: 'forest_dawn', score: { intensity: 0.15, corruption: 0, mood: 'peaceful' },
    props: { curtains: 0, windowMoss: 0.3, deskFlower: 0.3, violetBasket: 1, farmBeds: 0.25, caveDoorOutside: 0 },
  });
  s.heart.reset(76);
  s.heart.cured = false;
  s.heart.enabled = false;
  s.hud.setHeartVisible(false);
  s.setBars(null);
  s.player.runSpeed = 5.8;
  s.player.walkSpeed = 3.5;
  if (!o.step) storyState.met = [];

  const npcs = spawnVillage(s, P);
  registerVignettes(s, P, npcs);

  // ---------------------------------------------------------------- 1. wake
  await steps.run('wake', async () => {
    s.player.teleport(P.spawn, face(P.spawn, P.window));
    s.player.camPitch = 0.12;
    s.setControl(false);
    let pose: CameraPose | null = o.cameraPose ?? null;
    if (!pose) {
      // establishing pose: outside the bedroom window looking in
      const out = P.window.clone().addScaledVector(TO_HOME, -7).add(V3(0, 1.2, 0));
      const cam = s.space.camera;
      cam.position.copy(out);
      cam.lookAt(P.window);
      pose = { position: out.clone(), quaternion: cam.quaternion.clone(), fov: 50 };
    }
    const cam = s.space.camera;
    cam.position.copy(pose.position);
    cam.quaternion.copy(pose.quaternion);
    cam.fov = pose.fov;
    cam.updateProjectionMatrix();
    s.player.blendFrom(pose, 3.0);
    s.hud.setVisible(true);
    if (!o.fromCinematic) {
      fade.set(1);
      void fade.to(0, 1600);
    }
    await s.narrate('The morning light arrived before the sun.', 3.2);
    s.setControl(true);
    s.hud.setControls([['WASD', 'Move'], ['Mouse', 'Look'], ['E', 'Interact'], ['Esc', 'Pause']]);
    s.hud.hint(input.isTouch ? '<b>Left thumb</b> to move · <b>drag on the right</b> to look around' : '<span class="key">W</span><span class="key">A</span><span class="key">S</span><span class="key">D</span> to move · <b>click</b> to look around with the mouse', 7);
    s.objective('Draw the curtains', P.window);
    await s.interactOnce({ id: 'curtains', label: 'Draw the curtains', pos: P.window, radius: 2.8, icon: 'use' });
    s.objective(null);
  }, () => s.player.teleport(P.spawn, face(P.spawn, P.window)));
  await steps.run('curtains', async () => {
    audio.sfx('leaves_rustle', { volume: 0.6 });
    void s.prop('curtains', 1, 1.6);
    void s.prop('windowMoss', 1, 3.5);
    s.setTime(T(6.75), 9);
    await s.narrate('Blue moss brightened along the windowsill, the way it did every morning.', 3.6);
  }, () => {
    void s.prop('curtains', 1);
    void s.prop('windowMoss', 1);
  });

  // ---------------------------------------------------------------- 2. desk
  await steps.run('desk', async () => {
    s.objective('Check on the flower at your desk', P.desk);
    await s.interactOnce({ id: 'desk', label: 'Look at the flower', pos: P.desk, radius: 2.4, icon: 'look' });
    s.objective(null);
    s.setControl(false);
    await s.approach(P.deskStand, 0.3, 2.5);
    s.player.faceToward(P.desk, false);
    await s.dir.cutscene(async () => {
      const look = P.desk.clone().add(V3(0, 0.22, 0));
      const toDesk = V3(P.desk.x - P.deskStand.x, 0, P.desk.z - P.deskStand.z).normalize();
      const side = V3(-toDesk.z, 0, toDesk.x);
      // low, side-on close-up of the drooping flower, the narrator's hand/coat soft in the background
      // low close-up across the flower toward the room (the window light behind the narrator, not the lamp)
      const a = look.clone().addScaledVector(side, -0.95).addScaledVector(toDesk, -0.15).add(V3(0, 0.1, 0));
      const b = look.clone().addScaledVector(side, -0.6).addScaledVector(toDesk, -0.1).add(V3(0, 0.04, 0));
      s.space.collide(a, 0.2, a.y - 0.5);
      s.space.collide(b, 0.2, b.y - 0.5);
      s.dir.cut({ pos: a, look, fov: 38 });
      void s.dir.move({ pos: b, look, fov: 32 }, 6, 'sine.inOut');
      void s.prop('deskFlower', 0.18, 3);
      await s.dir.narrate('Three weeks.', 2.2);
      await s.dir.narrate('Three weeks of water and light, and still it leaned toward the soil.', 3.4);
      s.heart.enabled = true;
      s.hud.setHeartVisible(true);
      s.heart.bpm = 92;
      // profile: the narrator's face over the dying flower (whichever side of the desk has room)
      const head = s.player.headPos();
      const pf = V3(Math.sin(s.player.yaw), 0, Math.cos(s.player.yaw));
      const pr = V3(-pf.z, 0, pf.x);
      const cands = [1, -1].map((sg) => {
        const want = head.clone().addScaledVector(pr, 1.35 * sg).addScaledVector(pf, 0.45).add(V3(0, -0.05, 0));
        const got = s.clearShot(want, head);
        return { got, score: got.distanceTo(head) };
      });
      const c = (cands[0].score >= cands[1].score ? cands[0] : cands[1]).got;
      s.dir.cut({ pos: c, look: head.clone().addScaledVector(pf, 0.2).add(V3(0, -0.25, 0)), fov: 42 });
      void s.dir.move({ pos: c.clone().addScaledVector(pf, 0.15), look: head.clone().addScaledVector(pf, 0.25).add(V3(0, -0.3, 0)), fov: 38 }, 5, 'sine.inOut');
      await s.dir.narrate('My heart had never been particularly strong. Even a short climb could leave it racing painfully against my ribs.', 5.2);
    }, { blendBack: 1.0 });
    s.setControl(true);
    s.codex('heart');
    s.hud.hint('That’s your <b>heart</b> (bottom-left). Sprinting and climbing raise it. Rest to calm it.', 8);
  }, () => {
    s.heart.enabled = true;
    s.hud.setHeartVisible(true);
    void s.prop('deskFlower', 0.18);
  });

  // ---------------------------------------------------------------- 3. the view
  await steps.run('view', async () => {
    s.objective('Look out over the village', P.window);
    await s.interactOnce({ id: 'view', label: 'Look out of the window', pos: P.window, radius: 2.8, icon: 'look' });
    s.objective(null);
    s.setControl(false);
    const mtMid = V3(0, 24, 0);
    await s.approach(P.windowView, 0.35, 2.5);
    s.player.faceToward(mtMid, false);
    await s.dir.cutscene(async () => {
      const toMT = V3(-P.window.x, 0, -P.window.z).normalize();
      const side = V3(-toMT.z, 0, toMT.x);
      const head = s.player.headPos();
      // from outside: the narrator's face in the round window, then the camera turns to what they see
      const win = P.window.clone().add(V3(0, 0.1, 0));
      const outside = win.clone().addScaledVector(toMT, 2.6).addScaledVector(side, 0.6).add(V3(0, 0.25, 0));
      s.dir.cut({ pos: outside, look: head.clone().add(V3(0, -0.1, 0)), fov: 40 });
      s.setTime(T(6.95), 16);
      await s.dir.wait(1.6);
      void s.dir.move({ pos: win.clone().addScaledVector(toMT, 5).addScaledVector(side, -1.5).add(V3(0, 1.2, 0)), look: mtMid, fov: 50 }, 4.5, 'sine.inOut');
      await s.dir.narrate('At the centre stood the Mother Tree.', 3.4);
      // drift toward the trunk and rise, keeping a respectful distance so the crown reads against the sky
      const p0 = win.clone().addScaledVector(toMT, 5).addScaledVector(side, -1.5).add(V3(0, 1.2, 0));
      void s.dir.path(
        [p0, V3(-36, 34, 4), V3(-30, 50, -24), V3(-6, 46, -44)],
        [mtMid, V3(0, 40, 0), V3(0, 64, 0), V3(22, 4, 22)],
        15, 'sine.inOut', 56,
      );
      await s.dir.narrate('Its crown disappeared into the morning haze; its roots ran beneath every path and garden.', 4.6);
      await s.dir.narrate('Women gathered flowers from its roots. Children crossed the branch bridges. Homes clung to the canyon walls.', 4.8);
      await s.dir.narrate('The elders said it remembered every hand that had ever touched it.', 4.2);
    }, { blendBack: 1.6 });
    s.setControl(true);
    s.codex('mother_tree');
    s.codex('utopia');
  });

  // ---------------------------------------------------------------- 4. down to the village
  await steps.run('down', async () => {
    s.setTime(T(7.1), 20);
    s.hud.setControls([['WASD', 'Move'], ['Shift', 'Hurry'], ['E', 'Interact'], ['Esc', 'Pause']]);
    await descendHomeTree(s, P, { objective: 'Head down to the village', narration: 'The last of my violet had run out the night before. The healers would have my ration.' });
    s.hud.hint(input.isTouch ? 'Tap <b>Run</b> to hurry — but watch your heart.' : 'Hold <span class="key">Shift</span> to hurry — but watch your heart.', 7);
  }, () => s.player.teleport(onGround(s, near(s, P.stairsBase, 1.5, 1.5)), face(P.stairsBase, P.healers)));

  // ---------------------------------------------------------------- 5. healers (rationing)
  await steps.run('healers', async () => {
    s.hud.hint('People with <span style="color:var(--amber)">◆</span> markers have something to say. They’re optional.', 7);
    await s.goTo(P.healersTable, { radius: 7, objective: 'Collect your violet ration from the healers', label: 'Healers', travel: near(s, P.healers, -5, -3) });
    await healersScene(s, npcs);
  }, () => s.player.teleport(near(s, P.healers, -4, -3), face(P.healers, P.farms)));

  // ---------------------------------------------------------------- 6. farms + Elder
  await steps.run('farms', async () => {
    s.setTime(T(7.35), 40);
    // via the crier's square so the marker never points through the Mother Tree's roots
    await s.goTo(P.farmsGather, { radius: 9, objective: 'Gather wild blooms from the farm beds', label: 'Farms', via: [P.crier], travel: onGround(s, near(s, P.farmsGather, 4, 5)) });
    // the Elder comes over from his rows
    const e = npcs.elder;
    const toMe = V3(s.player.pos.x - e.pos.x, 0, s.player.pos.z - e.pos.z);
    const d = toMe.length();
    if (d > 3.2) await e.walkTo(onGround(s, e.pos.clone().addScaledVector(toMe.normalize(), d - 2.4)), 1.3);
    await elderScene(s, npcs);
  }, () => s.player.teleport(near(s, P.farms, 5, 6), face(P.farms, P.farms.clone().add(V3(0, 0, -5)))));

  // ---------------------------------------------------------------- 7. gathering + episode + rumour
  await steps.run('gather', async () => {
    const beds = farmSpots(s, P, 2, s.player.pos);
    s.objective('Tend the farm beds (0/2)');
    await s.interactOnce({ id: 'bed1', label: 'Tend the farm bed', pos: beds[0], radius: 2.6, icon: 'use' });
    s.player.faceToward(beds[0]);
    s.player.setPose('kneel');
    const r = await s.minigame(() => s.mg.runCultivation({ mode: 'natural' }));
    s.player.setPose(null);
    addStat('flowersGrown');
    void s.prop('farmBeds', 0.32, 2);
    recordChoice('ch1_natural_quality', String(Math.round((r.bloomQuality ?? 0) * 100)));
    await s.narrate('One bud. A whole morning’s work, for one bud.', 3.4);
    s.objective('Tend the farm beds (1/2)');
    await s.interactOnce({ id: 'bed2', label: 'Tend the next bed', pos: beds[1], radius: 2.6, hold: 1.4, icon: 'use' });
    s.player.faceToward(beds[1]);
    await heartAttackAndRumour(s, P, npcs);
  });

  // ---------------------------------------------------------------- 8. canyon overlook
  await steps.run('overlook', async () => {
    s.setTime(T(7.7), 30);
    s.hud.setControls([['WASD', 'Move'], ['Shift', 'Hurry'], ['E', 'Interact'], ['Esc', 'Pause']]);
    await s.goTo(P.overlook, { radius: 9, objective: 'Go to the eastern caves — head east to the canyon', label: 'Canyon', travel: near(s, P.overlook, -10, 0), helpAfter: 15 });
    s.hud.setControls(null);
    await s.dir.cutscene(async () => {
      const top = P.cascadeTop.clone();
      const floor = P.canyonFloor.clone();
      s.dir.cut({ pos: P.overlook.clone().add(V3(-6, 4, 3)), look: top.clone().add(V3(30, -20, -10)), fov: 55 });
      void s.dir.path([P.overlook.clone().add(V3(-6, 4, 3)), top.clone().add(V3(8, -10, 4)), floor.clone().add(V3(-10, 40, 15)), floor.clone().add(V3(-12, 8, 12))],
        [top.clone().add(V3(30, -20, -10)), floor.clone().add(V3(10, 10, -10)), floor.clone(), P.caveEntrance.clone()], 9, 'sine.inOut');
      await s.dir.narrate('The bridges zig-zagged down the canyon wall, past homes dug into the granite.', 4.2);
      await s.dir.narrate('Nobody went down to the eastern caves. That was the point of them.', 4.0);
      await fadeOut(900);
    }, { blendBack: 0 });
  });
  return { next: 1 };
}

// ======================================================================= NPCs & vignettes
function spawnVillage(s: Story, P: Places) {
  const n = s.npcs;
  const mt = V3(0, 0, 0);
  const g = {
    gatherer1: n.spawn({ id: 'gatherer1', kind: 'gatherer', name: 'Iri', at: onGround(s, P.gatherer1), face: mt, pose: 'reach', seed: 11 }),
    gatherer2: n.spawn({ id: 'gatherer2', kind: 'gatherer', name: 'Maren', at: onGround(s, P.gatherer2), face: mt, pose: 'kneel', seed: 12 }),
    gatherer3: n.spawn({ id: 'gatherer3', kind: 'gatherer', name: 'Gatherer', at: onGround(s, P.gatherer3), face: mt, pose: 'kneel', seed: 13 }),
    wren: n.spawn({ id: 'wren', kind: 'child', name: 'Wren', at: onGround(s, P.shrineChild), face: P.shrine, pose: 'kneel', seed: 21, scale: 0.62 }),
    sefa: n.spawn({ id: 'sefa', kind: 'healer', name: 'Healer Sefa', at: onGround(s, P.healerA), face: P.healerB, pose: 'argue', seed: 31 }),
    oda: n.spawn({ id: 'oda', kind: 'healer', name: 'Healer Oda', at: onGround(s, P.healerB), face: P.healerA, pose: 'argue', seed: 32 }),
    tamsin: n.spawn({ id: 'tamsin', kind: 'builder', name: 'Tamsin', at: onGround(s, P.builder1), face: P.beam, pose: 'idle', seed: 41 }),
    builder2: n.spawn({ id: 'builder2', kind: 'builder', name: 'Builder', at: onGround(s, P.builder2), face: P.beam, pose: 'sit', seed: 42 }),
    builder3: n.spawn({ id: 'builder3', kind: 'builder', name: 'Builder', at: onGround(s, P.builder3), face: P.beam, pose: 'idle', seed: 43 }),
    mother: n.spawn({ id: 'mother', kind: 'villager', name: 'Lio’s mother', at: onGround(s, P.villMother), face: P.villChild, pose: 'kneel', seed: 51 }),
    lio: n.spawn({ id: 'lio', kind: 'child', name: 'Lio', at: onGround(s, P.villChild), face: P.villMother, pose: 'sit', seed: 52, scale: 0.6 }),
    elder: n.spawn({ id: 'elder', kind: 'elder', name: 'The Elder', at: onGround(s, P.elderFarms), face: P.farmsGather, pose: 'idle', seed: 61 }),
  };
  return g;
}
type Village = ReturnType<typeof spawnVillage>;

function metOne(s: Story, id: string) {
  if (!storyState.met.includes(id)) {
    storyState.met.push(id);
    addStat('villagersHelped', 0);
    saveStoryState();
  }
}

function registerVignettes(s: Story, P: Places, v: Village) {
  s.addInteract({
    id: 'v_gatherers', label: 'Talk to the gatherers', pos: () => v.gatherer1.pos, radius: 3.6, icon: 'talk', markerRange: 40, once: true,
    onInteract: () => s.talk(v.gatherer1, async () => {
      await s.say(v.gatherer1, 'Mind the roots, love. We’re nearly done.');
      await s.say(v.gatherer2, 'Violet for the heart, red for the arms, blue for the wounds.');
      await s.say(v.gatherer1, 'And every one of them takes months to grow. So we pick them like they’re made of glass.');
      const c = await s.choose(['Is there enough for everyone?', 'They’re beautiful.']);
      if (c === 0) await s.say(v.gatherer2, 'There’s never enough. That’s why the healers keep the baskets.');
      else await s.say(v.gatherer2, 'They are. Beautiful and slow. Like most good things.');
      s.codex('blooms');
      metOne(s, 'gatherers');
    }),
  });
  s.addInteract({
    id: 'v_shrine', label: 'Talk to the child', pos: () => v.wren.pos, radius: 3.2, icon: 'talk', markerRange: 40, once: true,
    onInteract: () => s.talk(v.wren, async () => {
      await s.say(v.wren, 'Shh. I’m leaving an offering.');
      await s.say(v.wren, 'Grandmother says the Mother Tree remembers every hand that’s ever touched it.');
      await s.say(v.wren, 'So I always say thank you. Just in case it’s listening.');
      const c = await s.choose(['(Touch the bark) Thank you.', 'What happens if you forget?', '(Walk on)']);
      if (c === 0) {
        s.player.setPose('reach');
        await s.sayNarration('The bark was warm, as if something beneath it had been waiting for my hand.', 4);
        s.player.setPose(null);
      } else if (c === 1) await s.say(v.wren, 'Then it remembers that too.');
      s.codex('roots_remember');
      metOne(s, 'shrine');
    }),
  });
  s.addInteract({
    id: 'v_builders', label: 'Talk to the builders', pos: () => v.tamsin.pos, radius: 3.8, icon: 'talk', markerRange: 45, once: true,
    onInteract: () => s.talk(v.tamsin, async () => {
      await s.say(v.tamsin, 'That beam fell in the spring storm. Six of us can’t shift it.');
      await s.say(v.tamsin, 'With red blossoms we’d lift it like a branch. The healers say the beds won’t flower for another month.');
      await s.say(v.builder2, 'So we wait. We’re good at waiting.');
      s.codex('utopia');
      metOne(s, 'builders');
    }),
  });
  s.addInteract({
    id: 'v_knee', label: 'Talk to the mother', pos: () => v.mother.pos, radius: 3.4, icon: 'talk', markerRange: 40, once: true,
    onInteract: () => s.talk(v.mother, async () => {
      await s.say(v.lio, 'It stings!');
      await s.say(v.mother, 'Hold still. That’s the last of our blue petals, so you’d better be worth it.');
      await s.sayNarration('She pressed the petals to his scraped knee. The skin drew closed, slowly, like a flower folding for the night.', 5);
      await s.say(v.mother, 'Everything here works. As long as nothing goes wrong.');
      s.codex('utopia');
      metOne(s, 'knee');
    }),
  });
}

async function healersScene(s: Story, v: Village) {
  // stop a little short, off Oda's shoulder, so the overheard two-shot frames the two healers cleanly
  {
    const mid = v.sefa.pos.clone().lerp(v.oda.pos, 0.5);
    const axis = V3(v.oda.pos.x - v.sefa.pos.x, 0, v.oda.pos.z - v.sefa.pos.z).normalize();
    const perp = V3(-axis.z, 0, axis.x);
    if (perp.dot(V3(s.player.pos.x - mid.x, 0, s.player.pos.z - mid.z)) < 0) perp.negate();
    s.setControl(false);
    await s.approach(onGround(s, mid.clone().addScaledVector(perp, 2.7).addScaledVector(axis, 1.9)), 0.4, 4);
    s.player.faceToward(mid, false);
  }
  await s.talk(v.sefa, async () => {
    // overheard: a two-shot of the healers arguing over the basket, the narrator at the edge of frame
    v.sefa.face(v.oda.pos);
    v.oda.face(v.sefa.pos);
    v.sefa.setPose('argue');
    v.oda.setPose('argue');
    const mid = v.sefa.pos.clone().lerp(v.oda.pos, 0.5).add(V3(0, 1.35, 0));
    const axis = V3(v.oda.pos.x - v.sefa.pos.x, 0, v.oda.pos.z - v.sefa.pos.z).normalize();
    const perp = V3(-axis.z, 0, axis.x);
    if (perp.dot(V3(s.player.pos.x - mid.x, 0, s.player.pos.z - mid.z)) < 0) perp.negate();
    const cam = mid.clone().addScaledVector(perp, 3.9).addScaledVector(axis, -1.3).add(V3(0, 0.1, 0));
    s.space.collide(cam, 0.25, cam.y - 1.2);
    s.holdFraming = true;
    s.dir.cut({ pos: cam, look: mid.clone().add(V3(0, -0.15, 0)), fov: 42 });
    void s.dir.move({ pos: cam.clone().addScaledVector(perp, -0.5), look: mid.clone().add(V3(0, -0.1, 0)), fov: 40 }, 9, 'sine.inOut');
    await s.say(v.oda, 'That’s the last basket until the new beds bloom. The last, Sefa.');
    await s.say(v.sefa, 'Then we ration it. Half a petal each.');
    await s.say(v.oda, 'Half a petal won’t steady a heart.');
    s.holdFraming = false;
    v.sefa.face(s.player.pos);
    v.oda.face(s.player.pos);
    v.sefa.setPose('idle');
    v.oda.setPose('idle');
    await s.say(v.sefa, 'Ah. You’re due your share. Take it. It’s what’s left.');
    await s.say(v.oda, 'The weaver’s boy hasn’t had any for a week.');
    const c = await s.choose([{ text: 'Take your ration.' }, { text: 'Leave it for the weaver’s boy.', note: 'restraint' }]);
    if (c === 0) {
      recordChoice('ration', 'took');
      void s.prop('violetBasket', 0.45, 1.2);
      s.heart.medicate(1);
      audio.sfx('pickup_flower');
      await s.say(v.sefa, 'Make it last.');
      await s.sayNarration('The petal was bitter. My heartbeat slowed — a little, for a while.', 4);
    } else {
      recordChoice('ration', 'left');
      addStat('restraint');
      void s.prop('violetBasket', 0.6, 1.2);
      await s.say(v.oda, '…Thank you.');
      await s.say(v.sefa, 'That was kind. Foolish, but kind.');
    }
    await s.say(v.sefa, 'If you want more, the farm beds are the only place. And they are slow.');
  }, { approach: false });
  s.setControl(true);
  v.sefa.setPose('argue');
  v.oda.setPose('argue');
  s.codex('rationing');
  toast('The healers ration every bloom. There is never enough.', 'info');
}

async function elderScene(s: Story, v: Village) {
  v.elder.face(s.player.pos);
  await s.talk(v.elder, async () => {
    await s.say(v.elder, 'Up before the sun again.');
    await s.say('player', 'The flower on my desk is dying. Three weeks, and it’s dying.');
    await s.say(v.elder, 'Then plant another. The beds are slow, but they’re honest.');
    v.elder.lookTarget = v.elder.pos.clone().add(V3(60, 2, 0));
    await s.say(v.elder, 'Some of the young ones have been sneaking down to the canyon floor. The eastern caves were sealed for a reason. Remember that.');
    v.elder.lookTarget = null;
    const c = await s.choose(['What reason?', 'I know.', '(Say nothing.)']);
    recordChoice('ch1_elder', ['asked', 'knew', 'silent'][c]);
    if (c === 0) await s.say(v.elder, 'Ask the carvings on the old door. Our grandparents’ grandparents left them, and they didn’t waste words.');
    else if (c === 1) await s.say(v.elder, 'Good. Knowing is the easy part.');
    else await s.sayNarration('He watched me for a moment, then went back to his rows.', 3);
  });
  s.codex('elder');
  s.codex('sealed_caves');
  v.elder.setPose('reach');
}

async function heartAttackAndRumour(s: Story, P: Places, v: Village) {
  s.setControl(false);
  s.player.setPose('kneel');
  s.allowEpisodes = false;
  await s.wait(1.2);
  await s.narrate('Then my heart lurched.', 2);
  s.heart.force(176, 1.1);
  audio.sfx('heartbeat', { volume: 0.8 });
  await s.until(() => s.heart.bpm > 160);
  audio.sfx('gasp', { volume: 1 });
  s.world.shake(0.3, 0.8);
  getEngine().post.setChromatic(0.006);
  addStat('heartEpisodes');
  const took = save.choices['ration'] === 'took';
  await s.narrate(took ? 'I reached for the violet I’d taken that morning. It had already worn off. There was none left.' : 'I reached into my pocket for a violet petal. There was none left.', 5);
  // Wren runs over
  const wren = v.wren;
  wren.place(near(s, s.player.pos, -9, 7), s.player.pos);
  await wren.walkTo(near(s, s.player.pos, -1.1, 0.9), 3.2, 'kneel');
  s.heart.force(122, 0.35);
  getEngine().post.setChromatic(0);
  await s.talk(wren, async () => {
    await s.say(wren, 'Are you alright? Your face went all grey.');
    await s.say('player', 'It passes. It always passes.');
    await s.say(wren, 'Can I tell you a secret? Tobin went down to the canyon floor. He says there’s a silver stone in the sealed tunnels.');
    await s.say(wren, 'He rubbed a dead flower with it, and it opened. Overnight!');
    const c = await s.choose(['Where exactly?', 'That’s just a story.']);
    if (c === 0) await s.say(wren, 'The eastern caves. Past the river, where the old door is. Don’t tell the Elder I told you.');
    else await s.say(wren, 'It’s not! It’s in the eastern caves, behind the old door past the river. You’ll see.');
    await s.sayNarration('Overnight. I thought of three weeks, and the dying flower on my desk.', 4.5);
  });
  s.heart.force(null);
  s.heart.endEpisode(110);
  s.player.setPose(null);
  s.allowEpisodes = true;
  wren.setPose('idle');
  void wren.walkTo(near(s, P.shrine, 1, 2), 2.6);
  s.setControl(true);
}
