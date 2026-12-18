// EPILOGUE — "What the Roots Remember" (Denouement). Night after, dust in the air.
// Fallen tree, ironic villagers, the Elder's blue seed, the final shot, then the reflection screen.
import { audio } from '../../audio';
import { getEngine } from '../../core/engine';
import { MOTHER_TREE, TO_HOME } from '../../world/layout';
import type { ChapterOpts, ChapterResult, Story } from '../runtime';
import { V3 } from '../util';
import { face, fadeIn, fadeOut, near, onGround, places, setupWorld, Steps } from './common';

export async function epilogue(s: Story, o: ChapterOpts): Promise<ChapterResult> {
  const P = places(s);
  const steps = new Steps(s, o.step);
  setupWorld(s, {
    time: 21.2, grade: 'ruin', corruption: 0.85, stars: 1, dust: 0.6, tree: 'fallen', veins: 1, bloom: 0.6,
    ambience: 'ruin', score: { intensity: 0.2, corruption: 0.8, mood: 'grief' }, villagers: false,
    props: { apparatus: 1, fallenBeam: 1, farmBeds: 1, blueSeed: 0, caveDoorOutside: 1 },
  });
  s.heart.enabled = true;
  s.heart.cure();
  s.heart.cured = true;
  s.heart.reset(70);
  s.hud.setHeartVisible(true);
  s.player.runSpeed = 7.8;
  s.player.rig.setGlow(0.2, 0xa5f3fc);
  s.setBars(100, 8);
  void s.tweens.to(30, (k) => s.world.setDust(0.6 - 0.25 * k));

  // the torn root plate sits at the trunk base; the Elder kneels between the Home Tree and it
  const seed = s.world.anchors.seedCrack ? P.seedCrack.clone() : s.propPos('blueSeed', V3(TO_HOME.x * (MOTHER_TREE.flareRadius + 1), 0, TO_HOME.z * (MOTHER_TREE.flareRadius + 1)));
  const seedG = onGround(s, seed);
  const kneelAt = onGround(s, P.seedKneel.distanceTo(seed) < 3 ? P.seedKneel : seed);
  const start = onGround(s, near(s, P.stairsBase, 3, -2));

  // villagers collecting silver flowers among the ruins (irony)
  const v1 = s.npcs.spawn({ id: 'v1', kind: 'gatherer', name: 'Maren', at: near(s, P.gatherers, -14, 10), face: P.motherTree, pose: 'reach', seed: 12 });
  const v2 = s.npcs.spawn({ id: 'v2', kind: 'builder', name: 'Tamsin', at: near(s, start, 14, -6), face: P.motherTree, pose: 'carry', seed: 41 });
  const v3 = s.npcs.spawn({ id: 'v3', kind: 'villager', name: 'Villager', at: near(s, seedG, -9, 9), face: V3(175, 0, -20), pose: 'idle', seed: 71 });
  for (const n of [v1, v2, v3]) n.rig.setGlow(0.6, 0xa5f3fc);
  const barks: [typeof v1, string][] = [
    [v1, 'The new blooms work better anyway.'],
    [v2, 'We’ll build the platforms back. Faster, this time. We have silver now.'],
    [v3, 'Have you seen the canyon tonight? Isn’t it beautiful?'],
  ];
  for (const [n, line] of barks) {
    s.addInteract({
      id: `bark_${n.id}`, label: `Talk to ${n.name}`, pos: () => n.pos, radius: 3.6, icon: 'talk', once: true,
      onInteract: () => s.talk(n, async () => {
        await s.say(n, line);
      }),
    });
  }

  await steps.run('ruins', async () => {
    s.player.teleport(start, face(start, seedG));
    s.setControl(false);
    // establishing: the fallen trunk across the village in the dust, then the narrator among the ruins
    await s.dir.cutscene(async () => {
      const fall = MOTHER_TREE.fallDir.clone();
      const side = V3(-fall.z, 0, fall.x);
      const a = fall.clone().multiplyScalar(30).addScaledVector(side, -55).add(V3(0, 22, 0));
      s.dir.cut({ pos: a, look: fall.clone().multiplyScalar(34).add(V3(0, 4, 0)), fov: 50 });
      void s.dir.move({ pos: a.clone().addScaledVector(side, 10).add(V3(0, -6, 0)), look: fall.clone().multiplyScalar(22).add(V3(0, 3, 0)), fov: 46 }, 11, 'sine.inOut');
      void fadeIn(2200);
      await s.chapterCard(5);
      await s.dir.narrate('The Mother Tree lay across the village. Its roots had twisted out of the earth, and they did not move.', 5);
    }, { blendBack: 1.8 });
    s.setControl(true);
    s.hud.setControls([['WASD', 'Move'], ['E', 'Interact']]);
    // passive barks when walking past
    void (async () => {
      const said = new Set<string>();
      for (;;) {
        await s.wait(0.5);
        for (const [n, line] of barks) {
          if (!said.has(n.id) && n.pos.distanceTo(s.player.pos) < 9 && s.gameplay) {
            said.add(n.id);
            s.interact.remove(`bark_${n.id}`);
            await s.dir.line(n.name, line, 3.6);
          }
        }
        if (said.size >= barks.length) return;
      }
    })().catch(() => undefined);
    await s.goTo(seedG, { radius: 9, objective: 'Find the Elder by the torn roots', label: 'Roots', travel: near(s, seedG, 5, 5) });
  }, () => s.player.teleport(near(s, seedG, 5, 5), face(near(s, seedG, 5, 5), seedG)));

  await steps.run('seed', async () => {
    s.setControl(false);
    const elder = s.npcs.spawn({ id: 'elder', kind: 'elder', name: 'The Elder', at: kneelAt, face: seedG, pose: 'kneel', seed: 61 });
    elder.lookAtPlayer = false;
    await s.dir.cutscene(async () => {
      // side-on to the Elder and the crack, from the open ground (away from the torn root plate)
      const c = seedG.clone().add(V3(0, 0.4, 0));
      const axis = V3(seedG.x - kneelAt.x, 0, seedG.z - kneelAt.z).normalize();
      const sd = V3(-axis.z, 0, axis.x);
      if (sd.dot(V3(seedG.x, 0, seedG.z)) < 0) sd.negate();
      const mid = seedG.clone().lerp(kneelAt, 0.5).add(V3(0, 0.6, 0));
      // (kept close: further out, the torn roots come between the lens and the crack)
      s.dir.cut({ pos: mid.clone().addScaledVector(sd, 2.6).add(V3(0, 0.8, 0)), look: c, fov: 40 });
      void s.dir.move({ pos: mid.clone().addScaledVector(sd, 2.1).add(V3(0, 0.55, 0)), look: c, fov: 36 }, 7, 'sine.inOut');
      await s.dir.wait(1.5);
      audio.sfx('soil_dig', { volume: 0.6 });
      await s.prop('blueSeed', 0.5, 2);
      await s.dir.narrate('The Elder pressed a small, worn blue seed into a crack between two roots.', 4.4);
      elder.setPose('idle');
      elder.face(s.player.pos);
      await s.dir.wait(1.4);
      await s.dir.narrate('He looked at me for a moment. Then he walked away.', 3.4);
      void elder.walkTo(near(s, seedG, -18, 14), 1.0);
      await s.dir.wait(2);
    }, { blendBack: 1 });
    s.setControl(true);
    s.objective('Kneel by the seed', seedG);
    await s.interactOnce({ id: 'seed', label: 'Kneel by the seed', pos: seedG, radius: 3, icon: 'use' });
    s.objective(null);
    s.setControl(false);
    await s.approach(kneelAt, 0.3, 2.5);
    s.player.faceToward(seedG);
    s.player.setPose('kneel');
    audio.sfx('sparkle', { volume: 0.6 });
    await s.prop('blueSeed', 1, 4, 'sine.inOut');
    s.codex('blue_seed');
    await s.narrate('The soil around it began to glow. Faintly. Blue.', 3.8);
  });

  await steps.run('final', async () => {
    s.hud.setControls(null);
    await s.dir.cutscene(async () => {
      const me = s.player.pos.clone();
      s.dir.cut({ pos: me.clone().add(V3(-2.5, 1.6, 3)), look: me.clone().add(V3(0, 0.8, 0)), fov: 45 });
      s.score({ intensity: 0.25, corruption: 0.6, mood: 'hope' }, 4);
      void s.dir.path(
        // rise steeply (over the torn root plate) before turning to the canyon
        [me.clone().add(V3(-2.5, 1.6, 3)), me.clone().addScaledVector(TO_HOME, 8).add(V3(0, 17, 0)), me.clone().addScaledVector(TO_HOME, 26).add(V3(0, 36, 0))],
        [me.clone().add(V3(0, 0.8, 0)), V3(60, 8, -24), V3(170, -30, -30)],
        16, 'sine.inOut', 55,
      );
      await s.dir.wait(3);
      await s.dir.narrate('Behind the fallen tree, silver flowers shone like stars along the canyon walls.', 5.5);
      await s.dir.narrate('My shadow stretched between them and the roots.', 5);
      await s.dir.wait(2);
      await fadeOut(2500);
    }, { skippable: true, blendBack: 0 });
    s.codex('real_world');
    s.codex('the_fall');
    getEngine().post.setGrade('night');
  });
  return { ending: 'fall' };
}
