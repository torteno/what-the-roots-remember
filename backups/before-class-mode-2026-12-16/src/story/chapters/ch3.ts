// CHAPTER III — "Three Weeks" (Rising action). Afternoon → sunset (15 → 18.8).
// Tungsten cultivation at the desk → the Elder (verbatim dialogue, colouring choices) → press the flower
// (heart cured, sprint unlocked) → silver beds → deliveries (builders, healers, children) → the crier.
import { audio } from '../../audio';
import { input } from '../../core/input';
import { getEngine } from '../../core/engine';
import { runFestival } from '../../festival';
import { toast } from '../../ui/overlay';
import type { Npc } from '../npcs';
import type { ChapterOpts, ChapterResult, Story } from '../runtime';
import { addStat, recordChoice, storyState } from '../state';
import { V3 } from '../util';
import { RING_PATH_R } from '../../world/hero/heroLayout';
import { descendHomeTree, face, fadeIn, fadeOut, farmSpots, near, onGround, places, setupWorld, Steps } from './common';

export async function ch3(s: Story, o: ChapterOpts): Promise<ChapterResult> {
  const P = places(s);
  const steps = new Steps(s, o.step);
  setupWorld(s, {
    time: 15, grade: 'day', corruption: 0, ambience: 'forest_day', score: { intensity: 0.25, corruption: 0.05, mood: 'peaceful' },
    props: { curtains: 1, windowMoss: 0.95, deskFlower: 0.08, deskSilverFlower: 0, caveDoorOutside: 1, violetBasket: 0.3, farmBeds: 0.3, fallenBeam: 0 },
  });
  s.heart.enabled = true;
  s.hud.setHeartVisible(true);
  s.heart.cured = false;
  s.player.runSpeed = 5.8;
  s.setBars(null);
  storyState.prosperity = 10;
  storyState.forest = 100;

  // ---------------------------------------------------------------- 1. cultivation
  await steps.run('cultivate', async () => {
    s.player.teleport(P.deskStand, face(P.deskStand, P.desk));
    s.heart.reset(88);
    s.setControl(false);
    // establishing: the desk in afternoon light — the drooping violet, the mortar, the grey dust
    await s.dir.cutscene(async () => {
      const look = P.desk.clone().add(V3(0, 0.18, 0));
      const toDesk = V3(P.desk.x - P.deskStand.x, 0, P.desk.z - P.deskStand.z).normalize();
      const side = V3(-toDesk.z, 0, toDesk.x);
      s.dir.cut({ pos: look.clone().addScaledVector(side, -1.1).addScaledVector(toDesk, -0.5).add(V3(0, 0.35, 0)), look, fov: 40 });
      void s.dir.move({ pos: look.clone().addScaledVector(side, -0.7).addScaledVector(toDesk, -0.35).add(V3(0, 0.15, 0)), look, fov: 34 }, 9, 'sine.inOut');
      void fadeIn(1400);
      await s.chapterCard(2);
      await s.dir.narrate('I ground the fragments into dust and mixed a little into the soil.', 3.8);
    }, { blendBack: 1.2 });
    s.setControl(true);
    s.objective('Cultivate the flower at your desk', P.desk);
    await s.interactOnce({ id: 'cultivate', label: 'Cultivate the flower', pos: P.desk, radius: 2.6, icon: 'use' });
    s.objective(null);
    const r = await s.minigame(() => s.mg.runCultivation({ mode: 'tungsten' }));
    const dose = Math.max(0.1, r.tungstenDose ?? 0.5);
    recordChoice('dose', dose.toFixed(2));
    addStat('tungstenUsed', Math.round(1 + dose * 4));
    addStat('flowersGrown');
    void s.prop('deskFlower', 0, 1.5);
    void s.prop('deskSilverFlower', 1, 3.5);
    audio.sfx('bloom', { volume: 0.8 });
    s.world.burst('silver', P.desk.clone().add(V3(0, 1, 0)), 30);
    await s.narrate('Three weeks. A silver thread ran up the stem like a vein.', 3.6);
  }, () => {
    s.player.teleport(P.deskStand, face(P.deskStand, P.desk));
    void s.prop('deskFlower', 0);
    void s.prop('deskSilverFlower', 1);
  });

  // ---------------------------------------------------------------- 2. the Elder
  await steps.run('elder', async () => {
    s.setControl(false);
    const elder = s.npcs.spawn({ id: 'elder', kind: 'elder', name: 'The Elder', at: onGround(s, P.doorInside), face: s.player.pos, seed: 61 });
    audio.sfx('creak', { volume: 0.5 });
    const spot = P.elderDesk.distanceTo(s.player.pos) > 1.2 ? onGround(s, P.elderDesk) : near(s, s.player.pos, 0, 0).addScaledVector(dirTo(s.player.pos, P.homeDoor), 1.9);
    await elder.walkTo(spot, 1.1);
    elder.face(s.player.pos);
    await elderScene(s, elder);
    await elder.walkTo(onGround(s, P.homeDoor), 1.1);
    s.npcs.remove('elder');
  });

  // ---------------------------------------------------------------- 3. press the flower to your chest
  await steps.run('press', async () => {
    s.setControl(false);
    await s.dir.cutscene(async () => {
      const w = P.window.clone().add(V3(0, 0.3, 0));
      s.dir.cut({ pos: w.clone().add(V3(0, 0.4, 0)), look: w.clone().add(V3(-8, -2, 5)), fov: 50 });
      s.setTime(17.7, 5);
      await s.dir.narrate('By sunset, the flower had opened.', 3.4);
    }, { blendBack: 0.8 });
    getEngine().post.setGrade('dusk');
    s.heart.bpm = 112;
    s.setControl(true);
    s.objective('Press the flower to your chest', P.desk);
    await s.interactOnce({ id: 'press', label: 'Press the flower to your chest', pos: P.desk, radius: 2.6, icon: 'use' });
    s.objective(null);
    await s.dir.cutscene(async () => {
      const head = s.player.headPos();
      const fwd = dirTo(s.player.pos, P.desk);
      s.dir.cut({ pos: head.clone().addScaledVector(fwd, 1.5).add(V3(0.4, -0.1, 0)), look: head.clone().add(V3(0, -0.35, 0)), fov: 38 });
      s.player.setPose('reach');
      s.heart.force(66, 0.45);
      audio.sfx('shimmer', { volume: 0.8 });
      s.player.rig.setGlow(0.7, 0xa5f3fc);
      s.score({ intensity: 0.6, corruption: 0.15, mood: 'wonder' }, 2);
      await s.dir.narrate('I pressed it to my chest. The pounding eased.', 3.8);
      audio.sfx('breath_relief', { volume: 0.8 });
      await s.dir.wait(1.2);
      await s.dir.narrate('For the first time, I wondered what else it could do.', 4.2);
    }, { blendBack: 1 });
    s.player.setPose(null);
    s.player.rig.setGlow(0.25, 0xa5f3fc);
    s.heart.force(null);
    s.heart.cure();
    s.heart.reset(68);
    s.heart.cured = true;
    s.player.runSpeed = 7.8;
    toast('Your heart is steady. You can run as far as you like.', 'good');
    s.hud.hint(input.isTouch ? 'Tap <b>Run</b>. Your heart can take it now.' : 'Hold <span class="key">Shift</span> to <b>run</b>. Your heart can take it now.', 8);
  }, () => {
    s.heart.cure();
    s.heart.cured = true;
    s.player.runSpeed = 7.8;
    s.player.rig.setGlow(0.25, 0xa5f3fc);
    getEngine().post.setGrade('dusk');
    s.setTime(17.7, 0);
  });

  // ---------------------------------------------------------------- 4. distribution
  await steps.run('distribute', async () => {
    s.setTime(18.8, 170);
    s.score({ intensity: 0.45, corruption: 0.2, mood: 'triumph' }, 3);
    s.ambience('village', 3);
    s.setBars(storyState.prosperity, storyState.forest);
    s.hud.setControls([['WASD', 'Move'], ['Shift', 'Run'], ['E', 'Interact']]);
    if (s.player.pos.y > 12) await descendHomeTree(s, P, { objective: 'Take the silver dust down to the farms', narration: 'I took the rest of the dust down to the farms before the light went.', faceTo: P.farmsGather });
    // silver beds at the farms
    // from the Home Tree side the straight line ends against the leg of the root arch: lead along the painted ring path
    // (under the arch) instead
    const ringAt = (deg: number) => onGround(s, V3(P.motherTree.x + Math.cos((deg * Math.PI) / 180) * RING_PATH_R, 0, P.motherTree.z + Math.sin((deg * Math.PI) / 180) * RING_PATH_R));
    const west = s.player.pos.x < -18 && s.player.pos.z > -18;
    await s.goTo(P.farmsGather, { radius: 8, objective: 'Take the silver dust to the farm beds', label: 'Farms', via: west ? [ringAt(-148), ringAt(-128), ringAt(-104)] : [], travel: onGround(s, near(s, P.farmsGather, 4, 5)) });
    const beds = farmSpots(s, P, 3, s.player.pos);
    for (let i = 0; i < beds.length; i++) {
      s.objective(`Grow silver blooms in the farm beds (${i}/3)`, beds[i]);
      await s.interactOnce({ id: `sbed${i}`, label: 'Plant silver dust', pos: beds[i], radius: 2.8, hold: 0.8, icon: 'use' });
      s.player.faceToward(beds[i]);
      audio.sfx('bloom_burst', { volume: 0.8 });
      s.world.burst('silver', beds[i].clone().add(V3(0, 0.6, 0)), 40);
      s.world.burst('petals', beds[i].clone().add(V3(0, 0.6, 0)), 20, 0xe6f2ff);
      void s.prop('farmBeds', 0.3 + (i + 1) * 0.233, 1.2);
      addStat('flowersGrown');
      addStat('tungstenUsed');
      s.addProsperity(6, -4);
      void s.setCorruption(s.corruptionLevel + 0.035, 2);
      if (i === 0) await s.narrate('It took a heartbeat. In the old beds, it took a season.', 3.2);
    }
    await deliveries(s);
  });

  // ---------------------------------------------------------------- 5. the Silver Festival (src/festival)
  await runFestival(s, steps);

  // ---------------------------------------------------------------- 6. night
  await steps.run('night', async () => {
    s.hud.setControls(null);
    s.setControl(false);
    await s.dir.cutscene(async () => {
      s.setTime(Math.max(19.2, s.world.timeOfDay), 6);
      const mt = V3(0, 40, 0);
      s.dir.cut({ pos: V3(-40, 30, 60), look: mt, fov: 52 });
      void s.dir.move({ pos: V3(-55, 38, 48), look: V3(0, 50, 0), fov: 50 }, 9, 'sine.inOut');
      await s.dir.narrate('Somewhere above us, a bird stopped singing. I noticed. I told myself I hadn’t.', 4.6);
      await s.dir.narrate('That night, for the first time in years, I fell asleep without counting my heartbeats.', 5);
      await fadeOut(1200);
    }, { blendBack: 0 });
  });
  return { next: 3 };
}

function dirTo(a: { x: number; z: number }, b: { x: number; z: number }) {
  return V3(b.x - a.x, 0, b.z - a.z).normalize();
}

async function elderScene(s: Story, elder: Npc) {
  await s.talk(elder, async () => {
    // verbatim exchange (Owen); choices colour the narrator's tone, not the plot
    await s.say(elder, 'You haven’t eaten.');
    const a = await s.choose(['I’ll eat when it’s finished.', 'I’m not hungry.', '(Keep working in silence.)']);
    recordChoice('elder_eat', ['finished', 'not_hungry', 'silent'][a]);
    if (a === 0) await s.say('player', 'I’ll eat when it’s finished.');
    else if (a === 1) await s.say('player', 'I’m not hungry.');
    else await s.sayNarration('I didn’t look up from the soil.', 2.6);
    elder.lookTarget = s.player.pos.clone().add(V3(0, 1, 0)).lerp(elder.pos, 0);
    await s.say(elder, 'Where did you get that?');
    const b = await s.choose(['The eastern caves.', 'Does it matter? Look at it.', 'It washed down the river.']);
    recordChoice('elder_source', ['honest', 'defiant', 'lie'][b]);
    if (b === 0) {
      await s.say('player', 'The eastern caves.');
      await s.say(elder, 'Those tunnels were sealed for a reason.');
    } else if (b === 1) {
      await s.say('player', 'Does it matter? Look at it.');
      await s.say(elder, 'I am looking. That silver didn’t grow in any soil of ours. Those tunnels were sealed for a reason.');
    } else {
      await s.say('player', 'It washed down the river.');
      await s.say(elder, 'That’s not river silt, and you know it. Those tunnels were sealed for a reason.');
    }
    const c = await s.choose(['They’ve been sealed for generations.', 'Nobody even remembers why.']);
    await s.say('player', c === 0 ? 'They’ve been sealed for generations.' : 'Nobody even remembers why.');
    await s.say(elder, 'And perhaps there’s a reason for that, too.');
    await s.say('player', 'Look. It took three weeks. Normally, it would take months.');
    await s.say(elder, 'Just because something grows quickly doesn’t mean it can sustain itself.');
    s.heart.force(112, 0.6);
    const d = await s.choose(['Neither can I.', '(Press a hand to your chest. Say nothing.)']);
    recordChoice('elder_heart', d === 0 ? 'spoke' : 'silent');
    if (d === 0) {
      await s.sayNarration('I felt the tightness in my chest.', 2.6);
      await s.say('player', 'Neither can I.');
      await s.sayNarration('He said nothing.', 2.4);
    } else await s.sayNarration('He looked at my hand for a long time, and said nothing.', 3.4);
    s.heart.force(null);
  });
  elder.lookTarget = null;
  s.codex('elder');
}

async function deliveries(s: Story) {
  const P = places(s);
  const n = s.npcs;
  const tamsin = n.spawn({ id: 'tamsin', kind: 'builder', name: 'Tamsin', at: onGround(s, P.builder1), face: P.beam, seed: 41 });
  const b2 = n.spawn({ id: 'builder2', kind: 'builder', name: 'Builder', at: onGround(s, P.builder2), face: P.beam, pose: 'sit', seed: 42 });
  const sefa = n.spawn({ id: 'sefa', kind: 'healer', name: 'Healer Sefa', at: onGround(s, P.healerA), face: P.healersTable, seed: 31 });
  const oda = n.spawn({ id: 'oda', kind: 'healer', name: 'Healer Oda', at: onGround(s, P.healerB), face: P.healersTable, pose: 'kneel', seed: 32 });
  const wren = n.spawn({ id: 'wren', kind: 'child', name: 'Wren', at: onGround(s, P.shrineChild), face: P.motherTree, seed: 21, scale: 0.62 });
  const kid2 = n.spawn({ id: 'kid2', kind: 'child', name: 'Tobin', at: near(s, P.shrineChild, -1.4, 1.2), face: P.motherTree, seed: 22, scale: 0.66 });
  const done = new Set<string>();
  let crier: Npc | null = null;
  const progress = () => s.objective(`Share the silver blooms with the village (${done.size}/3)`);
  progress();

  const finishOne = async (id: string) => {
    done.add(id);
    addStat('flowersGiven');
    addStat('villagersHelped');
    s.addProsperity(22, -12);
    void s.setCorruption(Math.min(0.36, s.corruptionLevel + 0.075), 3);
    s.world.burst('leaves', s.player.pos.clone().add(V3(0, 12, 0)), 40);
    progress();
    if (done.size === 2 && !crier) crier = startCrier(s);
  };

  s.addInteract({
    id: 'give_builders', label: 'Give the builders a silver bloom', pos: () => tamsin.pos, radius: 4, icon: 'talk', markerRange: 200, once: true,
    onInteract: async () => {
      await s.talk(tamsin, async () => {
        await s.say(tamsin, 'Silver? …It’s warm. It’s humming.');
        tamsin.rig.setGlow(0.9, 0xa5f3fc);
        b2.rig.setGlow(0.9, 0xa5f3fc);
        b2.setPose('idle');
        await s.say(tamsin, 'My arms… Come on, all of you. Lift!');
      });
      await s.dir.cutscene(async () => {
        const c = P.beam.clone().add(V3(0, 2, 0));
        s.dir.cut({ pos: c.clone().add(V3(-9, 3, 7)), look: c, fov: 48 });
        tamsin.setPose('carry');
        b2.setPose('carry');
        audio.sfx('creak', { volume: 0.8 });
        await s.prop('fallenBeam', 1, 2.6, 'power2.out');
        tamsin.setPose('cheer');
        b2.setPose('cheer');
        audio.sfx('crowd_cheer', { volume: 0.7 });
        await s.dir.line('Tamsin', 'We lifted it like a branch!', 2.6);
      }, { blendBack: 0.9 });
      await finishOne('builders');
    },
  });
  s.addInteract({
    id: 'give_healers', label: 'Give the healers a silver bloom', pos: () => sefa.pos, radius: 4, icon: 'talk', markerRange: 200, once: true,
    onInteract: async () => {
      await s.talk(sefa, async () => {
        await s.say(sefa, 'Three weeks? This took three weeks?');
        await s.say(oda, 'Sefa — the cut on the weaver’s hand. Look. It’s closing. It’s closing already.');
        void s.prop('violetBasket', 1, 2);
        await s.say(sefa, 'We could fill every basket in the village by the next moon.');
        await s.say(sefa, 'No more half petals.');
      });
      await finishOne('healers');
    },
  });
  s.addInteract({
    id: 'give_children', label: 'Give the children a silver bloom', pos: () => wren.pos, radius: 4, icon: 'talk', markerRange: 200, once: true,
    onInteract: async () => {
      await s.talk(wren, async () => {
        await s.say(wren, 'Is that from the caves? Is that the silver stone?');
        await s.say(wren, 'Ooh, my legs feel like springs! Tobin, watch!');
      });
      wren.rig.setGlow(0.8, 0xa5f3fc);
      kid2.rig.setGlow(0.8, 0xa5f3fc);
      // the children leap — bounding up the roots toward the lower platform
      const hop = async (k: Npc, to: { x: number; z: number }) => {
        k.setPose('cheer');
        const from = k.pos.clone();
        await s.tweens.to(1.1, (t) => {
          k.pos.set(from.x + (to.x - from.x) * t, from.y + Math.sin(Math.PI * t) * 3.2, from.z + (to.z - from.z) * t);
        }, { ease: 'none' });
        audio.sfx('child_laugh', { volume: 0.6 });
      };
      void hop(wren, near(s, P.shrine, 3, -3));
      void hop(kid2, near(s, P.shrine, 1, -4));
      await s.wait(1.4);
      await finishOne('children');
    },
  });

  // Wren waits in an alcove on the far side of the Mother Tree from the farms. Her marker shows straight through the
  // trunk, and walking at it ends against the roots, so lead round on the ring path until she is in front.
  const tree = P.motherTree;
  let turn = 0;
  let guiding = false;
  const guideToWren = () => {
    const px = s.player.pos.x - tree.x, pz = s.player.pos.z - tree.z;
    const on = !done.has('children') && s.gameplay && (done.size === 2 || Math.hypot(px, pz) < 48);
    if (!on) {
      if (guiding) s.hud.setWaypoint(null, '');
      guiding = false;
      turn = 0;
      return;
    }
    guiding = true;
    const a = Math.atan2(pz, px), gap = Math.atan2(wren.pos.z - tree.z, wren.pos.x - tree.x) - a;
    const d = Math.atan2(Math.sin(gap), Math.cos(gap));
    if (Math.abs(d) < 0.4) return s.hud.setWaypoint(wren.pos, 'Wren');
    if (!turn || Math.abs(d) < 2.4) turn = Math.sign(d); // keep the same way round while she is right opposite
    const at = a + turn * Math.min(0.45, Math.abs(d));
    s.hud.setWaypoint(onGround(s, V3(tree.x + Math.cos(at) * RING_PATH_R, 0, tree.z + Math.sin(at) * RING_PATH_R)), 'Wren');
  };
  await s.until(() => {
    guideToWren();
    return done.size >= 3;
  });
  s.hud.setWaypoint(null, '');
  s.objective(null);
  s.codex('propaganda');
  await s.narrate('Prosperity, the crier called it. The Forest bar fell a little every time. I told myself it would grow back.', 5.2);
}

function startCrier(s: Story): Npc {
  const P = places(s);
  const spot = onGround(s, P.crier);
  const crier = s.npcs.spawn({ id: 'crier', kind: 'villager', name: 'The Crier', at: spot, face: P.healers, pose: 'cheer', seed: 77 });
  const lines = ['Silver is the future!', 'Three weeks, not three months!', 'Bring your seeds to the roots!', 'No more rationing! No more waiting!'];
  void (async () => {
    for (let i = 0; i < 12; i++) {
      const d = crier.pos.distanceTo(s.player.pos);
      if (d < 70) await s.dir.line('The Crier', lines[i % lines.length], 3);
      else await s.wait(3);
      await s.wait(4);
    }
  })().catch(() => undefined);
  return crier;
}
