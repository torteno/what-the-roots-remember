// CHAPTER II — "The Sealed Caves" (Inciting incident). Canyon floor → warning carvings → pry the seal
// (BPM rises) → cave interior (separate scene, lantern) → sulphur pools, whispers → Resonance minigame → exit.
import * as THREE from 'three';
import { audio } from '../../audio';
import { input } from '../../core/input';
import { getEngine } from '../../core/engine';
import { fade, subtitles } from '../../ui/overlay';
import type { ChapterOpts, ChapterResult, Story } from '../runtime';
import { recordChoice } from '../state';
import { flatDist, V3 } from '../util';
import { face, fadeIn, fadeOut, isFree, near, onGround, openShot, places, setupWorld, Steps } from './common';

export async function ch2(s: Story, o: ChapterOpts): Promise<ChapterResult> {
  const P = places(s);
  const steps = new Steps(s, o.step);
  fade.set(1);
  setupWorld(s, {
    time: 7.8, grade: 'day', corruption: 0, ambience: 'canyon', score: { intensity: 0.3, corruption: 0, mood: 'tense' },
    props: { curtains: 1, windowMoss: 1, deskFlower: 0.18, caveDoorOutside: 0 },
  });
  s.heart.enabled = true;
  s.heart.cured = false;
  s.hud.setHeartVisible(true);
  s.setBars(null);
  s.player.runSpeed = 5.8;
  const door = P.caveEntrance.clone();
  // where the narrator stands to read the carvings / pry the seal (hero anchor), and the carvings themselves
  const front = onGround(s, P.caveDoor);
  const carv = P.caveCarvings.clone();
  const bridgeW = s.A('riverBridgeWest', P.cascadeBottom);
  const bridgeE = s.A('riverBridgeEast', front);

  await steps.run('canyon', async () => {
    // start a few steps back from the bridge, on its axis, so the way across reads at once
    const bdir = V3(bridgeE.x - bridgeW.x, 0, bridgeE.z - bridgeW.z).normalize();
    let start = onGround(s, bridgeW.clone().addScaledVector(bdir, -5));
    if (!isFree(s, start) || Math.abs(start.y - bridgeW.y) > 3) start = onGround(s, P.cascadeBottom);
    s.player.teleport(start, face(start, bridgeW));
    s.heart.reset(84);
    s.setControl(false);
    // establishing shot: the canyon floor, the river bridge and the dark seam of the cave in the far wall
    await s.dir.cutscene(async () => {
      // (both ends checked against the real canyon walls: from behind the narrator, swinging to open air if needed)
      const mid = bridgeW.clone().lerp(front, 0.5);
      const midLook = mid.clone().add(V3(0, 2, 0));
      const doorLook = front.clone().add(V3(0, 2.5, 0));
      const back = V3(start.x - front.x, 0, start.z - front.z);
      const cam = openShot(s, midLook, back, flatDist(start, midLook) + 9, 7);
      const end = openShot(s, doorLook, back, flatDist(start, doorLook) + 5, 3.4);
      s.dir.cut({ pos: cam, look: midLook, fov: 50 });
      void s.dir.move({ pos: end, look: doorLook, fov: 44 }, 7, 'sine.inOut');
      void fadeIn(1600);
      await s.chapterCard(1);
    }, { skippable: true, letterbox: false, blendBack: 1.6 });
    s.setControl(true);
    s.hud.setControls([['WASD', 'Move'], ['Shift', 'Hurry'], ['E', 'Interact']]);
    await s.goTo(front, { radius: 3.5, objective: 'Cross the river and find the sealed door', label: 'Door', travel: front, via: [bridgeW, bridgeE], helpAfter: 45 });
  }, () => s.player.teleport(front, face(front, door)));

  await steps.run('carvings', async () => {
    s.objective('Examine the carvings beside the door', carv);
    await s.interactOnce({ id: 'carvings', label: 'Examine the carvings', pos: carv, radius: 4, icon: 'look' });
    s.objective(null);
    s.player.faceToward(carv, false);
    await s.dir.cutscene(async () => {
      // the warning panel: the carvings anchor is the viewing spot 2.6 m in front of the left-hand panel, which is
      // set 0.79 m into the doorway recess, 2 m up, facing out of the wall (the way the door faces)
      const facing = V3(front.x - door.x, 0, front.z - door.z).normalize();
      const pside = V3(-facing.z, 0, facing.x);
      const panel = carv.clone().addScaledVector(facing, -3.39).add(V3(0, 2.0, 0));
      // 1) over the narrator's shoulder, the root-bound door
      const head = s.player.headPos();
      const dLook = door.clone().add(V3(0, 1.8, 0));
      const back = V3(head.x - dLook.x, 0, head.z - dLook.z).normalize();
      const side = V3(-back.z, 0, back.x);
      s.dir.cut({ pos: head.clone().addScaledVector(back, 1.4).addScaledVector(side, 0.6).add(V3(0, 0.25, 0)), look: dLook, fov: 45 });
      await s.dir.narrate('Roots had grown over the door, thick as my arm.', 3.4);
      // 2) the panel itself, square on, easing in until it fills the frame
      // (positions checked against the real rock: the authored square-on spot if it is open, else the nearest open angle)
      const pA = openShot(s, panel, facing.clone().addScaledVector(pside, 0.24), 3.9, -0.35);
      const pB = pA.clone().lerp(panel, 0.36);
      s.dir.cut({ pos: pA, look: panel, fov: 42 });
      void s.dir.move({ pos: pB, look: panel, fov: 38 }, 8.5, 'sine.inOut');
      await s.dir.narrate('Beneath them, carved into the stone: a great tree, falling. Silver lines ran through its roots, like veins.', 5.2);
      await s.dir.narrate('Someone had wanted us to remember.', 3.2);
    });
    s.codex('warning');
  });

  await steps.run('pry', async () => {
    s.objective(`Pry open the seal (hold ${input.isTouch ? 'the button' : 'E'} — it will strain your heart)`, door);
    let creak = 0;
    await s.interactOnce({
      id: 'pry', label: 'Pry the seal', pos: door, radius: 5, hold: 4.5, icon: 'use',
      onHoldTick: (dt, k) => {
        s.exertion = 1;
        creak -= dt;
        if (creak <= 0) {
          creak = 0.9;
          audio.sfx('creak', { volume: 0.5 });
        }
        void s.prop('caveDoorOutside', k * 0.25);
        if (s.heart.bpm > 145) s.hud.hint('Your heart is racing — <b>let go</b> and breathe, then try again.', 3);
      },
    });
    s.exertion = 0;
    s.objective(null);
    await s.dir.cutscene(async () => {
      const out = V3(front.x - door.x, 0, front.z - door.z).normalize();
      // aim just in front of the sealing stones (the entrance anchor sits inside them, which would pin the lens)
      const look = door.clone().addScaledVector(out, 1.0).add(V3(0, 1.5, 0));
      const side = V3(-out.z, 0, out.x);
      // a three-quarter on the door from the open canyon floor, from whichever side has the clearer view
      const cands = [1, -1].map((sg) => {
        const pos = door.clone().addScaledVector(out, 6.5).addScaledVector(side, 2.6 * sg).add(V3(0, 2.2, 0));
        const safe = s.clearShot(pos, look);
        return { pos: safe, room: safe.distanceTo(look) };
      });
      const best = cands[0].room >= cands[1].room - 0.5 ? cands[0] : cands[1];
      s.dir.cut({ pos: best.pos, look, fov: 48 });
      void s.dir.move({ pos: best.pos.clone().lerp(look, 0.18), look, fov: 44 }, 7, 'sine.inOut');
      audio.sfx('door_stone', { volume: 1 });
      s.world.shake(0.35, 1.4);
      // no dust burst here: the haze is pale and rises into the opening, and the dark inside is the point of the shot
      // (the stones' own fall, the shake and the stone groan carry the impact)
      void s.prop('caveDoorOutside', 1, 2.6);
      await s.dir.wait(1.4);
      await s.dir.narrate('Cold air breathed out of the dark. It smelled of struck matches.', 3.8);
    });
  }, () => void s.prop('caveDoorOutside', 1));

  await steps.run('enter', async () => {
    s.hud.setControls(null);
    await s.goTo(door, { radius: 3.2, objective: 'Enter the caves', label: 'Caves', travel: door });
    s.setControl(false);
    await fadeOut(700);
  });

  // ---------------------------------------------------------------- inside the caves
  await s.enterCave();
  const cave = s.world.cave;
  try {
    cave.setDoorOpen(1);
  } catch {
    /* optional */
  }
  const A = (n: string, f: THREE.Vector3) => (cave.anchors?.[n] ? cave.anchors[n].clone() : f.clone());
  const entrance = A('entrance', V3(0, 0, 0));
  const pool = A('sulfurPool', entrance.clone().add(V3(4, 0, -14)));
  const chamber = A('veinChamber', entrance.clone().add(V3(0, 0, -30)));
  const exit = A('exit', entrance);
  getEngine().post.setGrade('cave');
  s.ambience('cave', 1.5);
  s.score({ intensity: 0.35, corruption: 0.1, mood: 'eerie' });

  await steps.run('cave', async () => {
    s.player.teleport(onGround(s, entrance), face(entrance, chamber));
    s.player.snapCameraBehind(0.12);
    await fadeIn(1200);
    s.setControl(true);
    await s.narrate('My lantern barely reached the walls.', 2.8);
    // whispers along the way
    void (async () => {
      const lines = ['…sealed…', '…for a reason…', '…remember…'];
      for (const l of lines) {
        await s.wait(7);
        if (s.space.kind !== 'cave') return;
        subtitles.show(l, { style: 'dialogue', speaker: '', duration: 2.5 });
        audio.sfx('wind_gust', { volume: 0.25, pitch: 0.6 });
      }
    })().catch(() => undefined);
    await s.goTo(pool, { radius: 5, objective: 'Follow the glow deeper', travel: pool });
    audio.sfx('water_drip', { volume: 0.6 });
    await s.narrate('Yellow pools hissed in the dark. The air tasted of struck matches.', 3.8);
    if (cave.anchors?.carvings) {
      s.addInteract({
        id: 'inner_carvings', label: 'Examine the carvings', pos: cave.anchors.carvings.clone(), radius: 3.5, icon: 'look', once: true,
        onInteract: () => s.narrate('The same falling tree, carved again and again, as if someone had been afraid we would miss it.', 4.5),
      });
    }
  }, () => s.player.teleport(onGround(s, pool), face(pool, chamber)));

  await steps.run('veins', async () => {
    const veins = cave.veins.length ? cave.veins : [];
    // the vein nearest the chamber (the glow the narrator has been following), not the first one in the list
    const vein = veins.length ? veins.reduce((a, b) => (a.position.distanceToSquared(chamber) <= b.position.distanceToSquared(chamber) ? a : b)) : null;
    const vpos = vein ? vein.position.clone() : chamber.clone().add(V3(0, 1, -2));
    await s.goTo(chamber, { radius: 6, objective: 'Find the source of the glow', travel: chamber });
    s.objective('Chip tungsten from the glowing veins', vpos);
    await s.interactOnce({ id: 'vein', label: 'Chip the vein', pos: vpos, radius: 4, icon: 'use' });
    s.objective(null);
    s.player.faceToward(vpos);
    s.player.setPose('reach');
    const r = await s.minigame(() => s.mg.runResonance({ fragmentsNeeded: 3 }));
    s.player.setPose(null);
    recordChoice('fragments', String(r.fragments ?? 3));
    recordChoice('shattered', String(r.shattered ?? 0));
    for (let i = 0; i < Math.min(3, veins.length); i++) {
      try {
        cave.mineVein(i);
      } catch {
        /* ignore */
      }
    }
    audio.sfx('tungsten_chip', { volume: 0.8 });
    s.codex('tungsten');
    await s.narrate('Three fragments, cold and heavier than they looked. They hummed faintly against my palm.', 4.5);
    await s.narrate('One petal of an ordinary violet steadied me for an hour. I wondered what a silver one would do.', 4.5);
  });

  await steps.run('exit', async () => {
    await s.goTo(exit, { radius: 4, objective: 'Leave the caves', travel: exit, helpAfter: 40 });
    s.setControl(false);
    await fadeOut(900);
  });
  s.exitCave();
  return { next: 2 };
}
