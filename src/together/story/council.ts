// THE COUNCIL AT THE ROOTS — Chapter IV when the presenter has chosen "the class decides". The student answers the
// Elder for themselves first, exactly as in the story. Then, instead of a waiting screen, the village is theirs to
// wander (with everything in it to do) until the count closes; the class's answer arrives as a scene at the roots,
// and the story goes on from there. If the room is lost, or the presenter hands the choice back, their own answer stands.
import * as THREE from 'three';
import { audio } from '../../audio';
import { getEngine } from '../../core/engine';
import { input } from '../../core/input';
import type { Story } from '../../story/runtime';
import type { DecisionResult, Voice } from '../decision';
import type { TogetherClient } from '../TogetherClient';
import type { ClassHud } from './hud';
import { glowTexture } from './wisps';

const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const PRESS_LIGHT = 0xa5f3fc;
const BACK_LIGHT = 0xcfe88a;
/** no word from the class room for this long: let the student go on without it */
const QUIET_MS = 40_000;

export interface CouncilHost {
  s: Story;
  c: TogetherClient;
  hud: ClassHud;
  /** the layer has gone (kicked, room closed) */
  gone(): boolean;
  /** the story isn't busy with a scene, a conversation or a game */
  free(): boolean;
  /** open the list of things to do with the class */
  openPanel(): void;
}

/** a point on the ground by the roots: `o` metres out from where the question is asked, `a` metres across */
function byRoots(s: Story, stand: THREE.Vector3, o: number, a: number) {
  const out = V3(stand.x, 0, stand.z).normalize();
  const p = stand.clone().add(V3(out.x * o - out.z * a, 0, out.z * o + out.x * a));
  p.y = s.space.groundAt(p.x, stand.y + 2.5, p.z, 4) ?? stand.y;
  return p;
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const word = (n: number) => WORDS[n] ?? (n < 100 ? `${['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'][Math.floor(n / 10)]}${n % 10 ? `-${WORDS[n % 10]}` : ''}` : String(n));
const Word = (n: number) => word(n).replace(/^./, (x) => x.toUpperCase());

/** what the narrator says as the answer comes in: the class's count, then where that leaves their own hand */
export function answerLines(mine: Voice, r: DecisionResult): [string, string] {
  const all = r.p + r.b, n = r.v === 'press' ? r.p : r.b;
  if (r.tie) return ['Half of us held out the flower. Half of us stepped back.', mine === 'press' ? 'You do not wake a tree on half an answer. I lowered my hand.' : 'You do not wake a tree on half an answer. The flower stayed where it was.'];
  const everyone = n === all;
  const count = all === 1 ? '' : everyone ? `All ${word(all)} of us` : `${Word(n)} of the ${word(all)} of us`;
  if (r.v === 'press') {
    if (all === 1) return ['I was the only one at the roots to answer.', 'So the answer was mine.'];
    return [`${count} held out the flower.`, mine === 'press' ? 'Mine was one of those hands.' : 'I had stepped back. But the village had answered, and it was my hand that held the flower.'];
  }
  if (all === 1) return ['I was the only one at the roots to answer.', 'So the answer was mine.'];
  return [`${count} stepped back.`, mine === 'step_back' ? 'I was one of them. The flower stayed in my hand.' : 'I had wanted to press it in. But one hand does not speak for a village. I lowered it.'];
}

export async function holdCouncil(h: CouncilHost, mine: Voice, at: { roots: THREE.Vector3; stand: THREE.Vector3 }): Promise<Voice> {
  const { s, c, hud } = h;
  const inClass = () => !h.gone() && c.status === 'joined' && c.opts.outcome === 'class';
  if (!inClass()) return mine;
  const result = () => c.snap?.dec?.r ?? null;
  const early = !!result();
  const elder = s.npcs.get('elder');
  if (!early) {
    // the answer is given; now it belongs to everybody
    if (elder)
      await s.talk(elder, async () => {
        await s.say(elder, 'That is your answer. But this tree does not belong to one of us.');
        await s.say(elder, 'The others are still making up their minds. Walk a while. I will send for you when the village has spoken.');
      });
    // a few steps clear of the strands, with the village in front of them and the Elder settled by the roots
    void elder?.walkTo(byRoots(s, at.stand, 7, -2.2), 1.1, 'sit').catch(() => undefined);
    const clear = byRoots(s, at.stand, 4.6, 0.6);
    await s.approach(clear, 0.6, 4);
    if (s.player.pos.distanceTo(clear) > 1.8) s.player.teleport(clear); // (up on a root: step down)
    s.player.faceToward(byRoots(s, at.stand, 30, 4), true);
    s.setControl(true);
    s.heart.reset(74);
    s.score({ intensity: 0.22, corruption: 0.3, mood: 'peaceful' }, 4);
    s.ambience('village', 4);
    s.setTime(Math.max(s.world.timeOfDay, 7.7), 240);
    let said = false, quiet = false;
    s.objective('Wander while your class decides');
    const draw = () => {
      const d = c.snap?.dec;
      if (!d || quiet) return;
      hud.showCouncil({ n: d.n, of: d.of, seconds: d.ends ? Math.max(0, (d.ends - c.hostNow()) / 1000) : null, all: !!d.all });
    };
    const alone = s.addInteract({
      id: 'tg_alone', label: 'Go on with your own answer', pos: at.roots, radius: 4, icon: 'use', markerRange: 200,
      enabled: () => quiet, once: true,
      onInteract: () => {
        said = true;
      },
    });
    let t = 0;
    try {
      c.reportNow();
      if (c.opts.moments) s.hud.hint(input.isTouch ? 'Tap your <b>class badge</b> (top right) for things to do together while you wait.' : 'Press <span class="key">G</span> for things to do together while you wait.', 10);
      await s.until(() => {
        if ((t -= s.realDt) <= 0) {
          t = 0.25;
          const lost = performance.now() - c.snapAt > QUIET_MS;
          if (lost !== quiet) {
            quiet = lost;
            if (lost) {
              hud.hideCouncil();
              s.objective('The class has gone quiet. Wait, or go on from the roots', at.roots);
            } else s.objective('Wander while your class decides');
          }
          draw();
        }
        return said || !inClass() || !!result();
      });
    } finally {
      alone();
      hud.hideCouncil();
      if (!s.disposed) s.objective(null);
    }
    const r = result();
    if (!r) {
      // the room closed, or the presenter handed the choice back to each student
      await s.until(() => h.free());
      await s.narrate(said || h.gone() || c.status !== 'joined' ? 'The others had gone quiet. The answer was mine, after all.' : 'The Elder found me. The answer, he said, was mine to give.', 3.6);
      await backToRoots(s, at, 'Go back to the Mother Tree’s roots');
      return mine;
    }
    // finish whatever they were in the middle of, then walk back
    await s.until(() => h.free());
    audio.sfx('metal_ring', { volume: 0.5, pitch: 0.7 });
    hud.notice('The class has decided. The Elder is calling everyone back to the roots.', { kind: 'silver', ms: 8000 });
    await backToRoots(s, at, 'Your class has decided. Go back to the roots');
  }
  const r = result()!;
  await answerScene(h, mine, r, at, early);
  return r.v;
}

async function backToRoots(s: Story, at: { roots: THREE.Vector3; stand: THREE.Vector3 }, objective: string) {
  s.setControl(true);
  const d = Math.hypot(s.player.pos.x - at.stand.x, s.player.pos.z - at.stand.z);
  if (d > 9 || Math.abs(s.player.pos.y - at.stand.y) > 4) await s.goTo(at.stand, { radius: 7, objective, label: 'Roots', travel: at.stand, helpAfter: 5 });
  s.objective(null);
  s.setControl(false);
  await s.approach(byRoots(s, at.stand, 4.6, 0.4), 0.6, 4);
  s.player.faceToward(at.roots, false);
}

// ------------------------------------------------------------------------------------------------ the answer comes in
interface Light {
  o: THREE.Group;
  core: THREE.SpriteMaterial;
  halo: THREE.SpriteMaterial;
  at: THREE.Vector3;
  press: boolean;
  me: boolean;
  seed: number;
}

/** one light per voice rises around the roots; the larger side brightens and goes to the tree (or settles in the grass) */
async function answerScene(h: CouncilHost, mine: Voice, r: DecisionResult, at: { roots: THREE.Vector3; stand: THREE.Vector3 }, late: boolean) {
  const { s } = h;
  const out = V3(at.stand.x, 0, at.stand.z).normalize();
  const side = V3(-out.z, 0, out.x);
  const total = Math.max(1, r.p + r.b), shown = Math.min(40, total);
  const pressed = Math.round((r.p / total) * shown);
  const group = new THREE.Group();
  group.name = 'tg-council';
  s.world.scene.add(group);
  const tex = glowTexture();
  const mk = (color: number, k: number, size: number) => {
    const m = new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(color).multiplyScalar(k), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const sp = new THREE.Sprite(m);
    sp.scale.setScalar(size);
    return { sp, m };
  };
  // the two sides of the question stand on the two sides of the roots
  const lights: Light[] = [];
  let mineDone = false;
  for (let i = 0; i < shown; i++) {
    const press = i < pressed;
    const n = press ? pressed : shown - pressed, k = press ? i : i - pressed;
    const me = !mineDone && press === (mine === 'press');
    if (me) mineDone = true;
    // four deep at most, like people standing: one side of the clearing for each answer
    const rows = Math.min(4, Math.max(1, Math.ceil(n / 3))), row = k % rows, col = Math.floor(k / rows), cols = Math.ceil(n / rows);
    const gap = Math.min(0.95, 4.4 / Math.max(1, cols - 1));
    const at2 = byRoots(s, at.stand, 7.4 + row * 1.05 + Math.sin(i * 5.3) * 0.22, (press ? 1 : -1) * (1.9 + col * gap + (row % 2) * gap * 0.45 + Math.sin(i * 3.1) * 0.12));
    const o = new THREE.Group();
    const c = mk(press ? PRESS_LIGHT : BACK_LIGHT, 2.2, me ? 0.34 : 0.24), g = mk(press ? PRESS_LIGHT : BACK_LIGHT, 0.55, (me ? 1.5 : 1.15) * (shown > 12 ? 0.82 : 1));
    o.add(c.sp, g.sp);
    group.add(o);
    lights.push({ o, core: c.m, halo: g.m, at: at2, press, me, seed: i * 1.7 });
  }
  let t = 0, rise = 0, fadeOut = 0, settle = 0;
  const off = getEngine().onUpdate(() => {
    const dt = s.paused ? 0 : s.realDt || 1 / 60;
    t += dt;
    for (const l of lights) {
      const won = l.press === (r.v === 'press');
      const up = Math.max(0, Math.min(1, rise * 1.8 - (l.seed % 8) * 0.1));
      const e = up * up * (3 - 2 * up);
      l.o.position.set(l.at.x, l.at.y + 0.1 + e * (1.25 + (l.seed % 3) * 0.16) + Math.sin(t * 1.3 + l.seed) * 0.07, l.at.z);
      if (settle > 0) {
        const k1 = Math.min(1, Math.max(0, settle * 1.45 - (l.seed % 9) * 0.05)), k = k1 * k1 * (3 - 2 * k1);
        if (won && r.v === 'press') l.o.position.lerp(at.roots.clone().add(V3(0, 0.7, 0)), k * 0.94);
        else if (won) l.o.position.y += (0.25 - 1.25) * k * 0.7;
        else l.o.position.y -= 0.9 * k;
      }
      const dim = won ? 1 + settle * 0.35 : 1 - settle * 0.82;
      const op = e * dim * (1 - fadeOut) * (0.86 + 0.14 * Math.sin(t * 2.1 + l.seed * 2));
      l.core.opacity = Math.min(1, op);
      l.halo.opacity = Math.min(1, op * 0.7);
    }
  }, 44);
  const stop = () => {
    off();
    group.removeFromParent();
    for (const l of lights) {
      l.core.dispose();
      l.halo.dispose();
    }
  };
  const [count, where] = answerLines(mine, r);
  s.setControl(false);
  try {
    await s.dir.cutscene(async () => {
      // from out in the village: the two sides in the clearing, the narrator and the Elder between them and the tree
      const look = byRoots(s, at.stand, 7, 0).add(V3(0, 1.35, 0));
      s.player.teleport(byRoots(s, at.stand, 4.8, 0.5));
      s.player.faceToward(at.roots, false);
      s.npcs.get('elder')?.place(byRoots(s, at.stand, 5.9, -0.9), at.roots);
      s.npcs.get('elder')?.setPose('idle');
      const { openShot } = await import('../../story/chapters/common');
      const wide = openShot(s, look, out.clone().addScaledVector(side, 0.12), 12, 2.1);
      s.dir.cut({ pos: wide, look, fov: 48 });
      void s.dir.move({ pos: wide.clone().lerp(look, 0.2), look: look.clone().add(V3(0, 0.15, 0)), fov: 44 }, 12, 'sine.inOut');
      s.score({ intensity: 0.4, corruption: 0.3, mood: 'wonder' }, 2);
      audio.sfx('shimmer', { volume: 0.5 });
      void s.tweens.to(3.2, (k) => (rise = k), { tag: 'cutscene', ease: 'none' });
      await s.dir.narrate(late ? 'By the time I gave my answer, the village had already given theirs.' : 'One light for every one of us who had stood here and answered.', 4);
      await s.dir.narrate(count, 3.4);
      audio.sfx(r.v === 'press' ? 'tungsten_infuse' : 'breath_relief', { volume: 0.55 });
      void s.tweens.to(3, (k) => (settle = k), { tag: 'cutscene', ease: 'sine.inOut' });
      await s.dir.narrate(where, 4.2);
      void s.tweens.to(1, (k) => (fadeOut = k), { tag: 'cutscene' });
      await s.dir.wait(0.7);
      // (the next scene is composed around the spot where the question was asked)
      s.player.teleport(at.stand);
      s.player.faceToward(at.roots, false);
    }, { skippable: true, blendBack: 0 });
  } finally {
    stop();
    if (!s.disposed) {
      s.player.teleport(at.stand);
      s.player.faceToward(at.roots, false);
    }
  }
}
