// The open fair: free roaming in the Lantern Grove. Stalls hand you food you really eat, booths run the festival
// games (alone, or with classmates in Class Mode), the Ledger wants your name, the Wall wants your gratitude, the
// fire has a ring dance to join, and the Elder is standing where the light stops. It ends when the player lights
// the first lantern at the stage.
import * as THREE from 'three';
import { audio } from '../audio';
import { getEngine } from '../core/engine';
import { input } from '../core/input';
import type { Npc } from '../story/npcs';
import { recordChoice, storyState } from '../story/state';
import { flatDist } from '../story/util';
import { subtitles, toast } from '../ui/overlay';
import type { Festival } from './festival';
import { playBooth } from './games';
import { FestNet } from './net';
import type { GameId } from './games/types';
import type { StallId } from './scene/grove';
import { V3 } from './site';
import { ANNOUNCEMENTS, FOODS, MY_NOTES, NOTES, type FoodId } from './text';

const TAU = Math.PI * 2;

export async function runFair(f: Festival) {
  const s = f.s, A = f.grove.anchors;
  s.setControl(true);
  f.net ??= FestNet.connect(f);
  f.hud.show(true);
  s.hud.setControls([['WASD', 'Move'], ['Shift', 'Run'], ['E', 'Interact']]);
  s.hud.setBars(storyState.prosperity, storyState.forest);
  s.objective('Enjoy the festival. When you’re ready, light the first lantern', A.brazier.clone().add(V3(0, 0.4, 0)), 'First lantern');
  s.hud.hint('Eat, drink, dance, play. The night lasts until <b>you</b> light the first lantern.', 8);

  stalls(f);
  booths(f);
  ledger(f);
  wall(f);
  elderAtTheEdge(f);
  ringDance(f);
  f.feast.onTasted = (id, first) => {
    if (!first) return;
    f.hud.set('taste', f.feast.tasted.size);
    if (f.feast.tasted.size === 5) {
      recordChoice('fest_feast', 'all');
      toast('You tasted everything. The old recipes, and the new ones.', 'good');
    }
    if (id === 'tea') void remark(f, f.cast.maren, 'There. Now look at the ground a while. It remembers you.', 900);
  };

  let over = false;
  void announcer(f, () => over).catch(() => undefined);

  // the brazier: ends the night, after a word of warning if there's plenty left to see
  for (;;) {
    await s.interactOnce({ id: 'fest_light', label: 'Light the first lantern', pos: A.brazier, radius: 2.3, icon: 'use', priority: 1, enabled: () => !f.feast.busy });
    const seen = f.feast.tasted.size + f.hud.get('play') + f.hud.get('dance');
    if (seen >= 3 || s.recentlyDebugSkipped) break;
    let go = 0;
    await s.talk(f.cast.crier, async () => {
      await s.say(f.cast.crier, 'So soon, cultivator? The Lantern Release ends the night! The stalls! The drums! The ring!');
      go = await s.choose(['Light the first lantern.', 'Not yet. I’ll look around.']);
    }, { approach: false });
    if (go === 0) break;
  }
  over = true;
  for (const id of ['fest_light', 'fest_ledger', 'fest_wall', 'fest_elder', 'fest_ring', ...(['cakes', 'nuts', 'drinks', 'tea'] as const).map((x) => `fest_stall_${x}`), ...(['drums', 'toss', 'tug'] as const).map((x) => `fest_booth_${x}`)]) s.interact.remove(id);
  s.objective(null);
  f.hud.show(false);
}

/** an overheard line near a character (subtitle only, never blocks) */
async function remark(f: Festival, who: Npc, text: string, delayMs = 0) {
  try {
    await f.s.wait(delayMs / 1000);
    if (f.disposed || f.s.dlg.active || f.s.minigameActive) return;
    if (flatDist(who.pos, f.s.player.pos) < 14) subtitles.show(text, { speaker: who.name, style: 'dialogue', duration: Math.max(3, text.length * 0.065) });
  } catch {
    /* the chapter moved on */
  }
}

// ======================================================================================= food and drink
function stalls(f: Festival) {
  const s = f.s, { pell, joss, sefa, maren } = f.cast;
  const menu: Record<StallId, { vendor: Npc; foods: FoodId[]; hello: string[]; again: string[] }> = {
    cakes: {
      vendor: pell, foods: ['cake'],
      hello: ['Cultivator! You first. No, really, you first. The Council said.'],
      again: ['The hives hum all night now. They used to sleep.', 'Another! I can’t bake them fast enough, and I don’t seem to get tired.', 'A bee landed on my hand this morning. It was heavy as a pebble.'],
    },
    nuts: {
      vendor: joss, foods: ['nuts'],
      hello: ['Mind your fingers.'],
      again: ['Nobody queues for these. Suits me. More for the patient.', 'My grandmother roasted them in this same clearing. You could hear the owls, then.', 'Slow food. They’ll make a law about it soon.'],
    },
    drinks: {
      vendor: sefa, foods: ['cordial', 'fizz'],
      hello: ['Look at this. Barrels of it. I spent nine years counting petals into teaspoons.'],
      again: ['Oda has gone to bed. She says the light hurts her eyes.', 'I keep reaching for the ration ledger. It isn’t there.', 'Drink up. There’s always more. There’s always more now.'],
    },
    tea: {
      vendor: maren, foods: ['tea'],
      hello: ['Oh! A customer.', 'They put me over here, where the light stops.'],
      again: ['I gather it from the north side of the roots. I have to walk further every week.', 'Sit a moment. Nobody sits, at this festival.', 'My kettle is older than the Council.'],
    },
  };
  for (const id of Object.keys(menu) as StallId[]) {
    const m = menu[id], spot = f.grove.anchors.stall[id];
    let visits = 0;
    s.addInteract({
      id: `fest_stall_${id}`,
      label: id === 'cakes' ? 'Try a silver-honey cake' : id === 'nuts' ? 'Try the root-nuts' : id === 'drinks' ? 'Get something to drink' : 'Try the moss tea',
      pos: spot.counter,
      radius: 2.9,
      icon: 'talk',
      markerRange: 14,
      enabled: () => !f.feast.busy && !f.feast.item,
      onInteract: async () => {
        subtitles.clear();
        let food = m.foods[0];
        const first = visits++ === 0;
        await s.talk(m.vendor, async () => {
          if (first) for (const t of m.hello) await s.say(m.vendor, t);
          else await s.say(m.vendor, m.again[(visits - 2) % m.again.length]);
          if (m.foods.length > 1) {
            s.holdFraming = true;
            const k = await s.choose(m.foods.map((x) => ({ text: FOODS[x].name, note: f.feast.tasted.has(x) ? '(tasted)' : undefined })));
            food = m.foods[k] ?? food;
          }
          s.holdFraming = false;
          if (!f.feast.tasted.has(food)) await s.say(m.vendor, FOODS[food].offer);
        }, { approach: false });
        f.feast.give(food);
        if (f.feast.tasted.size === 0) s.hud.hint(input.isTouch ? 'Tap the button to eat. You can walk around with it, too.' : 'Press <span class="key">E</span> to eat. You can walk around with it, too.', 6);
      },
    });
  }
}

// ======================================================================================= games
function booths(f: Festival) {
  const s = f.s, { bram, wren, tamsin } = f.cast;
  const played = new Map<GameId, number>();
  const label: Record<GameId, string> = { drums: 'Join the Drum Circle', toss: 'Play Lantern Toss', tug: 'Play Tug-of-Vine' };
  const host: Record<GameId, Npc> = { drums: bram, toss: wren, tug: tamsin };
  for (const id of ['drums', 'toss', 'tug'] as GameId[]) {
    const b = f.grove.anchors.booth[id];
    s.addInteract({
      id: `fest_booth_${id}`,
      label: label[id],
      pos: b.play.pos,
      radius: 3.3,
      icon: 'talk',
      markerRange: 16,
      enabled: () => !f.feast.busy,
      onInteract: async () => {
        subtitles.clear();
        const first = !played.has(id);
        const r = await playBooth(f, id, host[id], first);
        if (!r) return;
        played.set(id, Math.max(played.get(id) ?? 0, r.grade));
        f.hud.set('play', played.size);
        if (r.grade >= 2) {
          f.crowd.cheer(2.5);
          audio.sfx('crowd_cheer', { volume: 0.6 });
          s.world.burst('silver', s.player.pos.clone().add(V3(0, 2, 0)), 40);
        }
        if (r.grade === 3) f.show(0.35);
      },
    });
  }
}

// ======================================================================================= the Ledger
function ledger(f: Festival) {
  const s = f.s, { clerk } = f.cast, L = f.grove.anchors.ledger;
  let signed = false;
  s.addInteract({
    id: 'fest_ledger',
    label: 'Sign the Ledger',
    pos: L.book,
    radius: 2.7,
    icon: 'talk',
    markerRange: 14,
    enabled: () => !f.feast.busy,
    onInteract: async () => {
      subtitles.clear();
      if (signed) {
        await s.talk(clerk, async () => {
          await s.say(clerk, 'You’re in the book, cultivator. Once you’re in the book, you’re in the book.');
        }, { approach: false });
        return;
      }
      await s.talk(clerk, async () => {
        await s.say(clerk, 'Attendance, please. One line for your name, one line for how joyful you are.');
        const a = await s.choose(['Very joyful.', 'What happens to people who don’t come?', 'Do I have to?']);
        recordChoice('fest_ledger', ['joyful', 'asked', 'balked'][a] ?? 'joyful');
        if (a === 0) await s.say(clerk, '“Very.” Lovely. That’s the most popular answer. That’s the only answer, really.');
        else if (a === 1) {
          await s.say(clerk, 'Nothing happens to them! They simply go in the other book.');
          await s.say('player', 'What’s the other book for?');
          await s.say(clerk, 'For the people who didn’t come.');
        } else await s.say(clerk, 'Of course not! It’s voluntary. I’ve already written your name in. You only have to agree with it.');
        await s.sayNarration('I signed. The ink was silver. The page was very full.', 3.4);
      }, { approach: false });
      signed = true;
      audio.sfx('page_turn', { volume: 0.6 });
      f.hud.set('ledger', 1);
    },
  });
}

// ======================================================================================= the Gratitude Wall
function wall(f: Festival) {
  const s = f.s, W = f.grove.anchors.wall;
  let read = 0, pinned = false;
  s.addInteract({
    id: 'fest_wall',
    label: 'Read the Gratitude Wall',
    pos: W.read.pos,
    radius: 2.8,
    icon: 'look',
    markerRange: 14,
    enabled: () => !f.feast.busy,
    onInteract: async () => {
      subtitles.clear();
      const look = W.frame.p(0, 1.45, 0), from = W.frame.p(0.35, 1.6, 2.5);
      try {
        await s.talk(null, async () => {
          s.holdFraming = true;
          void s.dir.move({ pos: from, look, fov: 44 }, 0.9, 'power2.inOut');
          await s.wait(0.5);
          for (let i = 0; i < 2; i++) {
            const [t, by] = NOTES[read++ % NOTES.length];
            f.hud.note(t, by);
            audio.sfx('page_turn', { volume: 0.4 });
            await s.sayNarration(i === 0 ? 'A note, pinned straight.' : read % 3 === 0 ? 'Another. The same handwriting as the last one.' : 'Another, pinned over an older one.');
          }
          f.hud.note(null);
          if (pinned) return;
          const k = await s.choose([...MY_NOTES.map((n) => ({ text: n.text })), { text: 'Keep walking.', note: '(pin nothing yet)' }]);
          const mine = MY_NOTES[k];
          if (!mine) return;
          pinned = true;
          recordChoice('fest_note', mine.id);
          f.hud.set('note', 1);
          pinNote(f, mine.id === 'blank' ? '' : mine.text);
          audio.sfx('creak', { volume: 0.35, pitch: 2 });
          if (mine.id === 'heart') await s.sayNarration('It was true. That was the trouble with all of it. It was true.', 4);
          else if (mine.id === 'old_ways') await s.sayNarration('I pinned it at the very edge, where the wood was bare. By morning it would be gone.', 4.2);
          else await s.sayNarration('I pinned it anyway. An empty square among all that thanks.', 3.8);
        }, { approach: false });
      } finally {
        f.hud.note(null);
      }
    },
  });
}

/** the player's own note, on the board */
function pinNote(f: Festival, text: string) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 200;
  const g = c.getContext('2d')!;
  g.fillStyle = '#efe2c2';
  g.fillRect(0, 0, 256, 200);
  g.fillStyle = '#3a2c1c';
  g.font = 'italic 22px Lora, Georgia, serif';
  g.textAlign = 'center';
  const words = text.split(' ');
  let line = '', y = 62;
  for (const w of words) {
    if (g.measureText(`${line} ${w}`).width > 212) {
      g.fillText(line, 128, y);
      y += 30;
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  g.fillText(line, 128, y);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(0.36, 0.28);
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.35, side: THREE.DoubleSide });
  const m = new THREE.Mesh(geo, mat);
  const fr = f.grove.anchors.wall.frame;
  m.position.copy(f.grove.anchors.wall.pin).addScaledVector(fr.z, 0.06);
  m.rotation.set(0, fr.yaw, -0.06);
  f.grove.group.add(m);
  f.undo.push(() => {
    geo.dispose();
    mat.dispose();
    tex.dispose();
  });
}

// ======================================================================================= the Elder
function elderAtTheEdge(f: Festival) {
  const s = f.s, { elder } = f.cast;
  let talked = false;
  // once you've had a look round (or wandered close), the programme gains a line nobody printed
  void s
    .until(() => f.feast.tasted.size + f.hud.get('play') + f.hud.get('ledger') + f.hud.get('note') >= 2 || flatDist(s.player.pos, elder.pos) < 9)
    .then(() => !f.disposed && f.hud.reveal('elder'))
    .catch(() => undefined);
  s.addInteract({
    id: 'fest_elder',
    label: 'Speak with the Elder',
    pos: () => elder.pos,
    radius: 3,
    icon: 'talk',
    markerRange: 11,
    enabled: () => !f.feast.busy,
    onInteract: async () => {
      subtitles.clear();
      if (talked) {
        await s.talk(elder, async () => {
          await s.say(elder, 'Go on. Dance. I’ll keep the trees company.');
        }, { approach: false });
        return;
      }
      talked = true;
      await s.talk(elder, async () => {
        if (f.feast.tasted.has('tea')) await s.say(elder, 'You drank the tea. Good. Something tonight should taste of where it came from.');
        await s.say(elder, 'They used to light this grove once in a generation. For the dead.');
        const a = await s.choose(['It’s beautiful.', 'Why are you out here in the dark?', '(Stand with the Elder a while.)']);
        recordChoice('fest_elder', ['beautiful', 'dark', 'stood'][a] ?? 'stood');
        if (a === 0) {
          await s.say('player', 'It’s beautiful.');
          await s.say(elder, 'So it is. Beautiful things are easy to forgive.');
        } else if (a === 1) {
          await s.say('player', 'Why are you out here in the dark?');
          await s.say(elder, 'It’s easier to see the moss from here. What’s left of it.');
        } else await s.sayNarration('We listened to the drums. From here you could hear the gaps between them.', 4);
        await s.say(elder, 'I counted the lanterns tonight. Two hundred. Then I started counting the trees with no moss on the north side.');
        await s.say('player', 'How many?');
        await s.say(elder, 'I ran out of night.');
        await s.say(elder, 'You have a quiet heart now. I’m glad of it. I mean that.');
        await s.say(elder, 'Only look down, once in a while.');
      }, { approach: false });
      f.hud.set('elder', 1);
      void s.narrate('I looked down. The moss at my feet was grey.', 3.6).catch(() => undefined);
    },
  });
}

// ======================================================================================= the ring dance
function ringDance(f: Festival) {
  const s = f.s, ring = f.crowd.ring!;
  let dancing = false;
  const onRing = () => {
    const p = s.player.pos;
    const a = Math.atan2(p.x - ring.c.x, p.z - ring.c.z);
    return V3(ring.c.x + Math.sin(a) * ring.r, p.y, ring.c.z + Math.cos(a) * ring.r);
  };
  s.addInteract({
    id: 'fest_ring',
    label: 'Join the ring dance',
    pos: onRing,
    radius: 1.5,
    markerRange: 0,
    priority: -1,
    enabled: () => !dancing && !f.feast.busy && !f.feast.item,
    onInteract: async () => {
      dancing = true;
      try {
        await dance(f);
      } finally {
        dancing = false;
      }
    },
  });
}

async function dance(f: Festival) {
  const s = f.s, p = s.player, ring = f.crowd.ring!, eng = getEngine();
  const n = Math.max(1, f.crowd.dancers);
  // slip into the gap between two dancers nearest to where you stand
  const mine = Math.atan2(p.pos.x - ring.c.x, p.pos.z - ring.c.z) - ring.angle;
  const slot = ((Math.round((mine / TAU) * n - 0.5) + 0.5) / n) * TAU;
  const start = f.music.beat(), from = p.pos.clone();
  let inStep = 0, best = 0, stomps = 0, last = eng.time, jumpY = 0, leaving = false, lastStomp = -9;
  const ctl = p.control;
  p.control = false;
  p.kinematic = true;
  p.setPose('cheer');
  audio.sfx('crowd_cheer', { volume: 0.45 });
  s.hud.hint(input.isTouch ? '<b>Tap</b> on the beat to stomp. Walk to leave the ring.' : 'Press <span class="key">Space</span> on the beat to stomp. Walk to leave the ring.', 9);
  let tapped = false;
  const onTap = (e: PointerEvent) => {
    if (e.pointerType === 'touch') tapped = true;
  };
  window.addEventListener('pointerdown', onTap);
  try {
    await s.until(() => {
      const now = eng.time, dt = Math.min(0.1, now - last);
      last = now;
      if (dt <= 0) return false;
      const beat = f.music.beat(), t = beat - start;
      const into = Math.min(1, t / 1.6), k = into * into * (3 - 2 * into);
      const a = ring.angle + slot, r = ring.r + Math.sin((beat / 8) * Math.PI) * 0.35;
      const tx = ring.c.x + Math.sin(a) * r, tz = ring.c.z + Math.cos(a) * r;
      jumpY *= Math.exp(-7 * dt);
      p.pos.set(from.x + (tx - from.x) * k, 0, from.z + (tz - from.z) * k);
      p.pos.y = s.world.heightAt(p.pos.x, p.pos.z) + 0.02 + (Math.pow(Math.abs(Math.sin(beat * Math.PI)), 1.6) * 0.16 + jumpY) * k;
      const linked = Math.floor(beat / 8) % 4 === 3;
      const want = linked ? a + (ring.dir * Math.PI) / 2 : a + Math.PI + Math.sin(beat * Math.PI) * 0.22;
      let dy = want - p.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      p.yaw += dy * (1 - Math.exp(-8 * dt));
      // a stomp: how close to the beat?
      if ((input.pressed('jump') || tapped) && beat - lastStomp > 0.45) {
        lastStomp = beat;
        stomps++;
        const off = Math.abs(beat - Math.round(beat));
        const good = off < 0.17;
        jumpY = good ? 0.3 : 0.14;
        f.music.hit(good ? 'low' : 'mid', good ? 1 : 0.5);
        if (good) {
          inStep++;
          best = Math.max(best, inStep);
          s.world.burst('silver', V3(p.pos.x, p.pos.y + 0.1, p.pos.z), 10 + Math.min(20, inStep * 2));
          if (inStep === 8) {
            f.crowd.cheer(3);
            audio.sfx('crowd_cheer', { volume: 0.7 });
            subtitles.show('The whole ring stamped with me.', { style: 'story', duration: 3 });
          }
        } else inStep = 0;
      }
      tapped = false;
      if (t >= 12 && f.hud.get('dance') < 1) f.hud.set('dance', 1);
      leaving = t > 3 && (Math.hypot(input.move.x, input.move.y) > 0.4 || input.pressed('interact') || s.debugSkipping);
      return leaving || t > 128;
    });
  } finally {
    window.removeEventListener('pointerdown', onTap);
    p.kinematic = false;
    p.setPose(null);
    // step outward, clear of the ring
    const a = Math.atan2(p.pos.x - ring.c.x, p.pos.z - ring.c.z);
    const out = V3(ring.c.x + Math.sin(a) * (ring.r + 1.5), p.pos.y, ring.c.z + Math.cos(a) * (ring.r + 1.5));
    s.space.collide(out, 0.4, out.y);
    p.teleport(out, p.yaw, false);
    p.control = ctl;
    s.hud.clearHint();
  }
  if (best >= 16) recordChoice('fest_dance', 'in_step');
  if (stomps >= 4 && best >= 4) void s.narrate('For the length of a song I had no heart at all, only feet.', 3.4).catch(() => undefined);
}

// ======================================================================================= the Crier, all evening
async function announcer(f: Festival, over: () => boolean) {
  const s = f.s;
  let i = 0;
  await s.wait(24);
  while (!over() && !f.disposed) {
    // (one voice at a time: wait for the last line to leave the screen)
    const free = !document.querySelector('#subtitles')?.childElementCount && !s.dlg.active && !s.dir.inCutscene && !s.minigameActive && !s.paused && !f.feast.busy;
    if (free) {
      const crier = f.cast.crier;
      crier.setPose('cheer');
      const text = ANNOUNCEMENTS[i++ % ANNOUNCEMENTS.length];
      subtitles.show(text, { speaker: 'The Crier', style: 'dialogue', duration: Math.max(3.4, text.length * 0.062) });
      if (i % 3 === 0) {
        f.crowd.cheer(2);
        audio.sfx('crowd_cheer', { volume: 0.3 });
      }
      await s.wait(4);
      if (!f.disposed) crier.setPose('idle');
      await s.wait(34);
    } else await s.wait(3);
  }
}
