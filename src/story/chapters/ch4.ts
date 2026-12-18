// CHAPTER IV — "Be Careful What You Ask of It" (Climax, part 1). The following morning (6.5).
// RootWeave minigame → the Elder → FINAL CHOICE: press the flower into the roots (bloom cutscene → Ch. V)
// or step back (Restraint ending: "Some Things Grow Slowly").
import * as THREE from 'three';
import { audio } from '../../audio';
import { getEngine } from '../../core/engine';
import { save } from '../../core/save';
import type { ChapterOpts, ChapterResult, Story } from '../runtime';
import { addStat, recordChoice, storyState } from '../state';
import { V3 } from '../util';
import { face, fadeIn, fadeOut, near, onGround, places, setupWorld, Steps } from './common';

export async function ch4(s: Story, o: ChapterOpts): Promise<ChapterResult> {
  const P = places(s);
  const steps = new Steps(s, o.step);
  setupWorld(s, {
    time: 6.5, grade: 'dawn', corruption: 0.38, ambience: 'forest_dawn', score: { intensity: 0.3, corruption: 0.35, mood: 'tense' },
    props: { curtains: 1, windowMoss: 0.7, deskFlower: 0, deskSilverFlower: 1, fallenBeam: 1, farmBeds: 1, violetBasket: 1, apparatus: 0, caveDoorOutside: 1 },
  });
  s.heart.enabled = true;
  s.heart.cure();
  s.heart.cured = true;
  s.heart.reset(70);
  s.hud.setHeartVisible(true);
  s.player.runSpeed = 7.8;
  s.player.rig.setGlow(0.25, 0xa5f3fc);
  if (storyState.prosperity < 60) storyState.prosperity = 76;
  if (storyState.forest > 70) storyState.forest = 64;
  s.setBars(storyState.prosperity, storyState.forest);
  const roots = P.mtRoots.clone();
  const stand = onGround(s, P.apparatusStand.distanceTo(roots) > 0.5 ? P.apparatusStand : roots.clone().add(V3(roots.x, 0, roots.z).normalize().multiplyScalar(1.8)));
  // outward from the trunk at the roots (the side the camera can live on)
  const outward = V3(stand.x, 0, stand.z).normalize();

  await steps.run('roots', async () => {
    const approachFrom = onGround(s, stand.clone().addScaledVector(outward, 7));
    s.player.teleport(approachFrom, face(approachFrom, roots));
    s.setControl(false);
    // establishing: dawn at the foot of the Mother Tree, the narrator walking in with the apparatus
    await s.dir.cutscene(async () => {
      const side = V3(-outward.z, 0, outward.x);
      const look = roots.clone().add(V3(0, 2.2, 0));
      // high over the root flare (the roots are taller than a person), easing down toward the narrator
      const a = stand.clone().addScaledVector(outward, 17).addScaledVector(side, 6).add(V3(0, 10, 0));
      // ...settling low on the narrator's own approach path (clear ground), the trunk towering behind him against the dawn
      const b = stand.clone().addScaledVector(outward, 9.5).addScaledVector(side, 1.8).add(V3(0, 2.3, 0));
      s.dir.cut({ pos: a, look: look.clone().add(V3(0, 6, 0)), fov: 50 });
      void s.dir.move({ pos: b, look: stand.clone().add(V3(0, 3.4, 0)), fov: 46 }, 9, 'sine.inOut');
      void fadeIn(1400);
      s.player.setPose('carry');
      void s.approach(stand, 0.4, 6);
      await s.chapterCard(3);
      await s.dir.narrate('The following morning, I brought the apparatus to the Mother Tree.', 3.8);
      await s.dir.narrate('If the metal could strengthen one flower, perhaps the tree itself could sustain hundreds.', 4.6);
    }, { blendBack: 1.4 });
    s.player.setPose(null);
    s.setControl(true);
    s.objective('Weave tungsten strands through the roots', roots);
    await s.interactOnce({ id: 'weave', label: 'Set up the apparatus', pos: roots, radius: 3.5, icon: 'use' });
    s.objective(null);
    s.player.faceToward(roots);
    s.player.setPose('kneel');
    const r = await s.minigame(() => {
      // behind the weaving overlay: onto the working spot, so the shots that follow are composed from known ground
      s.player.teleport(stand, face(stand, roots));
      return s.mg.runRootWeave({ difficulty: 2 });
    });
    s.player.setPose(null);
    addStat('tungstenUsed', Math.max(3, r.strandsUsed ?? 6));
    audio.sfx('electric_hum', { volume: 0.6 });
    await s.prop('apparatus', 1, 2.2);
    void s.setCorruption(0.44, 4);
    await s.narrate('Silver strands, wound through living wood like wiring.', 3.4);
  }, () => {
    s.player.teleport(stand, face(stand, roots));
    void s.prop('apparatus', 1);
  });

  let choice = 0;
  await steps.run('choice', async () => {
    s.setControl(false);
    const side = V3(-outward.z, 0, outward.x);
    const elder = s.npcs.spawn({ id: 'elder', kind: 'elder', name: 'The Elder', at: onGround(s, stand.clone().addScaledVector(outward, 7).addScaledVector(side, -4)), face: stand, seed: 61 });
    await elder.walkTo(onGround(s, stand.clone().addScaledVector(outward, 1.6).addScaledVector(side, -1.2)), 1.1);
    elder.face(s.player.pos);
    holdFlower(s, true);
    await s.talk(elder, async () => {
      await s.say(elder, 'When I was a boy, my grandmother pressed my palm to this bark and made me promise.');
      await s.say('player', 'Promise what?');
      await s.say(elder, 'That I’d only ever take what it offered.');
      elder.lookTarget = roots.clone().add(V3(0, 0.6, 0));
      await s.sayNarration('He looked at the strands for a long time.', 2.6);
      elder.lookTarget = null;
      await s.say(elder, 'Be careful what you ask of it.');
      // the decision beat: everything drops away except the heart and the hum of the flower
      s.holdFraming = true;
      const head = s.player.headPos();
      const hand = head.clone().add(V3(0, -0.55, 0)).addScaledVector(V3(roots.x - stand.x, 0, roots.z - stand.z).normalize(), 0.3);
      // from beside the Elder (open ground, nothing between): the narrator and the humming flower, the wired roots
      // behind him as background; a slow push-in while he decides
      const eDir = V3(elder.pos.x - head.x, 0, elder.pos.z - head.z);
      const eDist = Math.max(1.2, eDir.length());
      eDir.normalize();
      const ePerp = V3(-eDir.z, 0, eDir.x);
      if (ePerp.dot(side) < 0) ePerp.negate();
      const subj = hand.clone().lerp(head, 0.45);
      const cam = head.clone().addScaledVector(eDir, eDist + 1.1).addScaledVector(ePerp, 1.25).add(V3(0, 0.05, 0));
      s.dir.cut({ pos: cam, look: subj, fov: 40 });
      void s.dir.move({ pos: cam.clone().lerp(subj, 0.3).add(V3(0, 0.1, 0)), look: subj, fov: 34 }, 10, 'sine.inOut');
      s.score({ intensity: 0.08, corruption: 0.5, mood: 'tense' }, 2.5);
      audio.duck(0.35, 6);
      s.heart.force(96, 0.3);
      audio.sfx('electric_hum', { volume: 0.35 });
      await s.sayNarration('The silver flower hummed in my hand. The whole village could have what it gave me. Or I could stop, here.', 5);
      choice = await s.choose([
        { text: 'Press the flower into the roots.', tone: 'silver' },
        { text: 'Step back.', note: 'restraint' },
      ]);
    });
    s.heart.force(null);
    recordChoice('press_flower', choice === 0 ? 'press' : 'step_back');
  }, () => {
    // picked up again while the class was deciding: the answer was already given
    if (o.step !== 'council') return;
    choice = save.choices.press_flower === 'step_back' ? 1 : 0;
    const side = V3(-outward.z, 0, outward.x);
    s.npcs.spawn({ id: 'elder', kind: 'elder', name: 'The Elder', at: onGround(s, stand.clone().addScaledVector(outward, 1.6).addScaledVector(side, -1.2)), face: stand, seed: 61 });
    holdFlower(s, true);
  });

  // Class Mode, when the presenter lets the class decide: the answer above is one voice among many (src/together)
  await steps.run('council', async () => {
    if (o.step === 'council') await s.waitReal(2); // (the class layer finds the story a moment after it starts)
    if (s.decideTogether) choice = (await s.decideTogether(choice === 0 ? 'press' : 'step_back', { roots, stand })) === 'press' ? 0 : 1;
  });

  if (choice === 1) return restraintEnding(s, roots, stand);

  await steps.run('bloom', async () => {
    await bloomCutscene(s, roots);
  });
  return { next: 4 };
}

async function restraintEnding(s: Story, roots: ReturnType<typeof V3>, stand: ReturnType<typeof V3>): Promise<ChapterResult> {
  addStat('restraint', 2);
  const elder = s.npcs.get('elder');
  await s.dir.cutscene(async () => {
    const c = roots.clone().add(V3(0, 0.8, 0));
    const outward = V3(stand.x, 0, stand.z).normalize();
    const side = V3(-outward.z, 0, outward.x);
    s.player.setPose('kneel');
    s.dir.cut({ pos: c.clone().addScaledVector(outward, 5).addScaledVector(side, 1.2).add(V3(0, 2.0, 0)), look: c.clone().lerp(s.player.headPos(), 0.45), fov: 40 });
    audio.sfx('wilt', { volume: 0.6 });
    void s.prop('apparatus', 0, 6);
    void s.setCorruption(0.2, 10);
    s.score({ intensity: 0.2, corruption: 0.1, mood: 'hope' }, 4);
    s.setTime(11.5, 18);
    await s.dir.narrate('I unwound the strands one by one. The silver came away from the roots like thread from a wound.', 5);
    void s.dir.move({ pos: stand.clone().addScaledVector(outward, 5).addScaledVector(side, 2.5).add(V3(0, 2.4, 0)), look: stand.clone().add(V3(0, 0.8, 0)), fov: 42 }, 10, 'sine.inOut');
    if (elder) {
      void elder.walkTo(near(s, stand, -0.9, 0.6), 0.9, 'sit');
    }
    s.player.setPose('sit');
    s.player.rig.setGlow(0, 0xa5f3fc);
    await s.dir.narrate('The flower in my hand dimmed, curled, and was gone by noon.', 4.2);
    holdFlower(s, false);
    s.heart.cured = false;
    s.heart.bpm = 84;
    await s.dir.narrate('The Elder sat beside me, and for a long time neither of us said anything.', 4.6);
    await s.dir.narrate('My heart was still weak. The tree was still standing.', 4);
    await s.dir.narrate('Some things grow slowly.', 3.6);
    await fadeOut(1800);
  }, { blendBack: 0 });
  getEngine().post.setGrade('day');
  return { ending: 'restraint' };
}

async function bloomCutscene(s: Story, roots: ReturnType<typeof V3>) {
  const mt = s.world.motherTree;
  await s.dir.cutscene(async () => {
    const c = roots.clone().add(V3(0, 0.6, 0));
    const outward = V3(roots.x, 0, roots.z).normalize();
    const side = V3(-outward.z, 0, outward.x);
    s.player.faceToward(roots);
    s.player.setPose('kneel');
    // back and above the wired roots, between the strands (they arch close overhead nearer in)
    const c0 = c.clone().addScaledVector(outward, 5).addScaledVector(side, 1.2).add(V3(0, 2.2, 0));
    const cl = c.clone().lerp(s.player.headPos(), 0.4);
    s.dir.cut({ pos: c0, look: cl, fov: 42 });
    addStat('tungstenUsed', 5);
    await s.dir.narrate('I pressed the flower into the exposed roots.', 3);
    holdFlower(s, false);
    audio.sfx('rumble', { volume: 0.9 });
    s.world.shake(0.4, 2.5);
    await s.dir.wait(1.2);
    s.score({ intensity: 0.85, corruption: 0.55, mood: 'wonder' }, 2);
    audio.sfx('tungsten_infuse', { volume: 0.9 });
    // silver light up the bark
    void s.tweens.to(6, (k) => mt.setVeins(k), { tag: 'cutscene', ease: 'power1.in' });
    void s.dir.path([s.dir.pos.clone(), V3(roots.x * 2.2, 10, roots.z * 2.2), V3(roots.x * 3.4, 34, roots.z * 3.4)], [c, V3(0, 14, 0), V3(0, 50, 0)], 7, 'sine.inOut', 55);
    await s.dir.narrate('Silver light travelled beneath the bark, like veins beneath skin.', 4.2);
    audio.sfx('bloom_burst', { volume: 1 });
    void s.tweens.to(5, (k) => mt.setBloom(k), { tag: 'cutscene', ease: 'power2.out' });
    s.world.burst('petals', V3(0, 6, 0), 140);
    s.world.burst('silver', V3(0, 20, 0), 120);
    void s.setCorruption(0.58, 8);
    await s.dir.narrate('Flowers burst from the soil. Vines climbed the trunk and raced toward the canyon.', 4.4);
    // village gathers
    const P = places(s);
    const crowd = [
      s.npcs.spawn({ id: 'c1', kind: 'builder', name: 'Tamsin', at: near(s, P.gatherers, 2, 3), face: P.motherTree, pose: 'cheer', seed: 41 }),
      s.npcs.spawn({ id: 'c2', kind: 'healer', name: 'Sefa', at: near(s, P.gatherers, -2, 4), face: P.motherTree, pose: 'cheer', seed: 31 }),
      s.npcs.spawn({ id: 'c3', kind: 'child', name: 'Wren', at: near(s, P.shrine, 1, 2), face: P.motherTree, pose: 'cheer', seed: 21, scale: 0.62 }),
      s.npcs.spawn({ id: 'c4', kind: 'villager', name: 'Villager', at: near(s, P.shrine, -2, 3), face: P.motherTree, pose: 'cheer', seed: 71 }),
    ];
    for (const n of crowd) n.rig.setGlow(0.7, 0xa5f3fc);
    audio.sfx('crowd_cheer', { volume: 0.9 });
    s.dir.cut({ pos: V3(P.shrine.x - 10, 5, P.shrine.z + 14), look: V3(0, 12, 0), fov: 50 });
    void s.dir.move({ pos: V3(P.shrine.x - 16, 9, P.shrine.z + 20), look: V3(0, 22, 0), fov: 54 }, 6);
    await s.dir.narrate('The village gathered. Red blossoms strengthened the builders; blue closed every wound. Children leapt between the platforms.', 5.4);
    audio.sfx('tree_groan', { volume: 0.6 });
    await s.dir.narrate('Beneath the ground, something groaned. Nobody listened.', 3.8);
    // time-lapse to evening; canyon stars
    s.setTime(19.5, 7);
    getEngine().post.setGrade('night');
    s.ambience('forest_night', 5);
    void s.tweens.to(7, (k) => s.world.setCanyonStars(k), { tag: 'cutscene' });
    s.dir.cut({ pos: V3(70, 30, -40), look: V3(175, -40, -20), fov: 55 });
    void s.dir.move({ pos: V3(95, 22, -25), look: V3(190, -50, 10), fov: 50 }, 8, 'sine.inOut');
    await s.dir.wait(2.5);
    await s.dir.narrate('By evening, silver vines had reached the canyon walls, and their flowers glowed as though the canyon had grown its own stars.', 6);
    s.world.setCanyonStars(1);
    await fadeOut(1200);
  }, { blendBack: 0 });
  mt.setVeins(1);
  mt.setBloom(1);
  s.world.setCanyonStars(1);
  storyState.prosperity = 100;
  storyState.forest = 22;
  s.codex('canyon_stars');
  s.player.setPose(null);
}

/** the silver flower in the narrator's right hand (rig.attach when the hero rig supports it) */
function holdFlower(s: Story, on: boolean) {
  const rig = s.player.rig as unknown as { attach?: (o: THREE.Object3D, bone: string, off?: THREE.Vector3) => void };
  const prev = s.scene3dHeld;
  if (prev) {
    prev.removeFromParent();
    s.scene3dHeld = null;
  }
  if (!on || !rig.attach) return;
  try {
    const f = s.world.createFlower('silver');
    f.scale.setScalar(0.55);
    f.rotation.set(-0.4, 0, 0.2);
    rig.attach(f, 'handR', new THREE.Vector3(0, -0.06, 0.04));
    s.scene3dHeld = f;
    s.scope.add(() => f.removeFromParent());
  } catch (e) {
    console.warn('[story] flower attach', e);
  }
}
