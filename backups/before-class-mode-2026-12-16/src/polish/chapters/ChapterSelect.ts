// CHAPTER SELECT (main menu → Chapters). The live 3D world behind the menu IS the preview:
// choosing a chapter flies the camera to that chapter's place and turns the sky to its hour.
// Chapters you have reached can be replayed; a presenter can unlock all of them for a class demo.
import * as THREE from 'three';
import { app } from '../../app';
import { audio, type AmbienceProfile } from '../../audio';
import { getEngine } from '../../core/engine';
import { save } from '../../core/save';
import { h } from '../../ui/dom';
import { fade } from '../../ui/overlay';
import { ANCHORS, HOME_TREE, TO_HOME, canyonCenterX } from '../../world/layout';
import { playRecap } from '../recap';
import { openLayer } from '../ui/layer';

interface Shot {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fov: number;
  hour: number;
  stars: number;
  corruption: number;
  dust: number;
  when: string;
  ambience: AmbienceProfile;
  mood: 'peaceful' | 'wonder' | 'tense' | 'eerie' | 'triumph' | 'collapse' | 'grief' | 'hope';
  synopsis: string;
  sky: string;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// Vantage points were chosen from screenshots of the live world (scripts/polish-shot.mjs): wide enough
// to read as a place, with the subject right of centre because the chapter text covers the left side.
function shots(): Shot[] {
  const home = HOME_TREE.pos;
  // the world moves the cave door down to the canyon floor; the layout point sits ~13 m up the wall
  const cave: THREE.Vector3 = (window as any).__world?.anchors?.caveEntrance ?? ANCHORS.caveEntrance;
  return [
    {
      // west of the Home Tree in the blue hour: its trunk and the Mother Tree against the dawn
      pos: home.clone().add(V(-24, 40, 40)), look: V(-17, 46, -17), fov: 50,
      hour: 5.75, stars: 0, corruption: 0, dust: 0, ambience: 'forest_dawn', mood: 'peaceful', when: 'Blue hour',
      synopsis: 'Your violet flower is wilting, the healers are rationing, and your heart has never been strong. Walk the village before the sun comes up.',
      sky: 'linear-gradient(180deg,#2b3a63,#8a6f8f 60%,#e7a77f)',
    },
    {
      // out over the canyon from the west rim, looking down the river toward the sealed east wall
      pos: V(canyonCenterX(-5) - 62, ANCHORS.canyonOverlook.y - 2, -5), look: cave.clone().add(V(0, 12, 0)), fov: 50,
      hour: 9.6, stars: 0, corruption: 0, dust: 0, ambience: 'canyon', mood: 'tense', when: 'Morning',
      synopsis: 'Down the cascading bridges to the canyon floor, where an old stone door has been sealed for generations.',
      sky: 'linear-gradient(180deg,#5d86b8,#a8c3d6 60%,#d9cbb0)',
    },
    {
      // the Home Tree in the late afternoon, from the forest behind it
      pos: home.clone().add(V(-26, 34, 28)), look: home.clone().add(V(0, HOME_TREE.homePlatformY + 2, 0)), fov: 48,
      hour: 17.4, stars: 0, corruption: 0.12, dust: 0, ambience: 'forest_dusk', mood: 'wonder', when: 'Afternoon',
      synopsis: 'Back at your desk with a handful of grey dust from the dark. Normally, a flower takes months to grow.',
      sky: 'linear-gradient(180deg,#5e7fb0,#e3b27c 65%,#f2c48a)',
    },
    {
      // low beside the Mother Tree's roots, looking up the trunk
      pos: V(30, 6, 30), look: V(-6, 30, 4), fov: 55,
      hour: 6.7, stars: 0, corruption: 0.2, dust: 0, ambience: 'forest_dawn', mood: 'eerie', when: 'Morning',
      synopsis: 'The next morning, at the Mother Tree’s exposed roots. If the metal could strengthen one flower, perhaps the tree itself could sustain hundreds.',
      sky: 'linear-gradient(180deg,#46619a,#c99a8f 62%,#f1c08d)',
    },
    {
      // high in the canopy at the highest platform, the canyon glowing beyond
      pos: TO_HOME.clone().multiplyScalar(30).add(V(0, 66, 0)), look: V(canyonCenterX(-10), 4, -10), fov: 55,
      hour: 19.7, stars: 1, corruption: 0.35, dust: 0, ambience: 'forest_night', mood: 'wonder', when: 'Evening',
      synopsis: 'The canyon walls glitter. For years, you stopped halfway up the platforms.',
      sky: 'linear-gradient(180deg,#141d3c,#3b3f73 55%,#a5f3fc33)',
    },
    {
      // the forest edge at night, looking out over the canyon's silver stars
      pos: V(70, 30, 45), look: V(canyonCenterX(-30), -30, -30), fov: 55,
      hour: 22.4, stars: 1, corruption: 0.55, dust: 0.25, ambience: 'ruin', mood: 'grief', when: 'Night',
      synopsis: 'The night after.',
      sky: 'linear-gradient(180deg,#05070f,#111a2e 60%,#a5f3fc22)',
    },
  ];
}

let open = false;
let presenterUnlock = false;

export async function openChapterSelect() {
  if (open || app.current !== 'menu') return;
  open = true;
  try {
    await run();
  } finally {
    open = false;
  }
}

async function run() {
  const { CHAPTERS } = await import('../../story/state');
  const { createWorld } = await import('../../world/World');
  const world: any = await createWorld();
  const engine = getEngine();
  const cam = engine.camera;
  const S = shots();
  const n = Math.min(S.length, CHAPTERS.length);
  const reached = () => Math.max(0, Math.min(n - 1, save.chapter));
  const unlocked = (i: number) => presenterUnlock || i === 0 || i <= reached();

  let sel = Math.min(reached(), n - 1);
  // camera blend state
  const curPos = cam.position.clone();
  const curLook = cam.position.clone().add(new THREE.Vector3(0, 0, -50).applyQuaternion(cam.quaternion));
  let fromPos = curPos.clone();
  let fromLook = curLook.clone();
  let fromFov = cam.fov;
  let blendT = 0;
  const blendDur = 2.6;
  let closing = false;
  let closeT = 0;
  let corr = 0;
  let stars = 0;
  let dust = 0;
  let t = 0;
  let started = false;

  const goShot = (i: number) => {
    fromPos = curPos.clone();
    fromLook = curLook.clone();
    fromFov = cam.fov;
    blendT = 0;
    const s = S[i];
    try {
      world.setTimeOfDay(s.hour, 2.4);
      audio.setAmbience(s.ambience, 2.5);
      audio.setScore({ mood: s.mood, intensity: 0.18, corruption: s.corruption }, 2.5);
    } catch {
      /* ignore */
    }
  };

  const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  const off = engine.onUpdate((dt) => {
    const rdt = Math.min(0.05, engine.stats.frameMs / 1000 || 1 / 60);
    t += rdt;
    if (closing) {
      // hand the camera back to the menu's own drift (it has just written its pose this frame)
      closeT += rdt;
      const k = ease(Math.min(1, closeT / 1.8));
      const menuPos = cam.position.clone();
      const menuLook = menuPos.clone().add(new THREE.Vector3(0, 0, -50).applyQuaternion(cam.quaternion));
      curPos.lerpVectors(fromPos, menuPos, k);
      curLook.lerpVectors(fromLook, menuLook, k);
      cam.position.copy(curPos);
      cam.lookAt(curLook);
      cam.fov = THREE.MathUtils.lerp(fromFov, 55, k);
      cam.updateProjectionMatrix();
      corr = THREE.MathUtils.damp(corr, 0, 2, rdt);
      stars = THREE.MathUtils.damp(stars, 0, 2, rdt);
      dust = THREE.MathUtils.damp(dust, 0, 2, rdt);
      applyWorld();
      if (k >= 1) {
        off();
        world.setCorruption(0);
        world.setCanyonStars(0);
        world.setDust(0);
      }
      return;
    }
    const s = S[sel];
    blendT += rdt;
    const k = ease(Math.min(1, blendT / blendDur));
    // slow drift around the shot so the preview breathes
    const right = new THREE.Vector3().subVectors(s.look, s.pos).cross(new THREE.Vector3(0, 1, 0)).normalize();
    const drift = s.pos.clone().addScaledVector(right, Math.sin(t * 0.13) * 2.2).add(new THREE.Vector3(0, Math.sin(t * 0.09) * 0.9, 0));
    curPos.lerpVectors(fromPos, drift, k);
    curLook.lerpVectors(fromLook, s.look, k);
    cam.position.copy(curPos);
    cam.lookAt(curLook);
    cam.fov = THREE.MathUtils.lerp(fromFov, s.fov, k);
    cam.updateProjectionMatrix();
    corr = THREE.MathUtils.damp(corr, s.corruption, 1.2, rdt);
    stars = THREE.MathUtils.damp(stars, s.stars, 1.2, rdt);
    dust = THREE.MathUtils.damp(dust, s.dust, 1.2, rdt);
    applyWorld();
  }, 45);

  function applyWorld() {
    try {
      world.setCorruption(corr);
      world.setCanyonStars(stars);
      world.setDust(dust);
    } catch {
      /* ignore */
    }
  }

  // ------------------------------------------------------------------------------ UI
  document.body.classList.add('wtr-chapters');
  const layer = openLayer({
    className: 'wp-chapters',
    z: 60,
    onKey: (e) => {
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') return select(sel + 1), true;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') return select(sel - 1), true;
      if (e.key === 'Enter' || e.key === ' ') return play(), true;
      return false;
    },
    onClose: () => {
      document.body.classList.remove('wtr-chapters');
      if (!started) {
        fromPos = curPos.clone();
        fromLook = curLook.clone();
        fromFov = cam.fov;
        closing = true;
        try {
          world.setTimeOfDay(5.9, 2);
          audio.setAmbience('forest_dawn', 2.5);
          audio.setScore({ mood: 'peaceful', intensity: 0.15, corruption: 0 }, 3);
        } catch {
          /* ignore */
        }
      }
    },
  });

  const numEl = h('div.wp-ch-num');
  const titleEl = h('div.wp-ch-title');
  const subEl = h('div.wp-ch-sub');
  const synEl = h('p.wp-ch-syn');
  const chipsEl = h('div.wp-ch-chips');
  const playBtn = h('button.btn.primary.big', { type: 'button', onclick: () => play() }, 'Play Chapter') as HTMLButtonElement;
  const unlockBtn = h('button.btn.ghost.wp-mini', { type: 'button', onclick: () => {
    presenterUnlock = !presenterUnlock;
    unlockBtn.textContent = presenterUnlock ? 'Lock unreached chapters' : 'Presenter: unlock all';
    audio.sfx('page_turn', { volume: 0.5 });
    renderStrip();
    renderInfo();
  } }, presenterUnlock ? 'Lock unreached chapters' : 'Presenter: unlock all');

  const strip = h('div.wp-ch-strip');
  const roman = ['I', 'II', 'III', 'IV', 'V', '✦'];
  function renderStrip() {
    strip.replaceChildren(...S.slice(0, n).map((s, i) => {
      const ok = unlocked(i);
      const c = CHAPTERS[i];
      const done = i < reached() || save.endingsSeen.length > 0 && i <= reached();
      const card = h(`button.wp-ch-card${i === sel ? '.on' : ''}${ok ? '' : '.locked'}`, { type: 'button', onclick: () => select(i), onmouseenter: () => audio.sfx('ui_hover', { volume: 0.2 }) },
        h('div.wp-ch-card-sky', { style: `background:${s.sky}` }, h('span.wp-ch-card-rn', roman[i])),
        h('div.wp-ch-card-t', ok ? c.title : 'Locked'),
        h('div.wp-ch-card-w', ok ? `${c.num === 'Epilogue' ? 'Epilogue' : c.num} · ${s.when}` : c.num),
        done && ok ? h('span.wp-ch-card-done', '✓') : null,
        ok ? null : h('span.wp-ch-card-lock', { html: '<svg viewBox="0 0 24 24" width="14" height="14"><rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>' }),
      );
      return card;
    }));
  }
  function renderInfo() {
    const c = CHAPTERS[sel];
    const s = S[sel];
    const ok = unlocked(sel);
    numEl.textContent = c.num;
    titleEl.textContent = ok ? c.title : '? ? ?';
    subEl.textContent = ok ? `“${c.sub}”` : '';
    synEl.textContent = ok ? s.synopsis : 'Reach this chapter in the story to replay it from here.';
    const status = sel < reached() ? h('span.ok', 'Completed') : sel === reached() ? h('span', 'Furthest reached') : null;
    chipsEl.replaceChildren(...[h('span', `Day ${c.day}`), h('span', s.when), status].filter((x): x is HTMLElement => !!x));
    playBtn.disabled = !ok;
    playBtn.textContent = ok ? (sel === 0 ? 'Play from the Beginning' : 'Play Chapter') : 'Locked';
  }
  function select(i: number) {
    const ni = (i + n) % n;
    if (ni === sel) return;
    sel = ni;
    audio.sfx('ui_hover', { volume: 0.45 });
    renderStrip();
    renderInfo();
    goShot(sel);
    strip.querySelector('.wp-ch-card.on')?.scrollIntoView({ inline: 'nearest', behavior: 'smooth', block: 'nearest' });
  }
  async function play() {
    if (!unlocked(sel) || started) return;
    started = true;
    audio.sfx('ui_confirm');
    layer.close();
    audio.setScore(null, 1.5);
    await playRecap(sel).catch((e) => console.warn('[polish] recap failed', e)); // over this chapter's view
    await fade.to(1, 700);
    off();
    await app.go('story', { chapter: sel });
    void fade.to(0, 900);
  }

  layer.el.append(
    h('div.wp-ch-shade'),
    h('div.wp-ch-info',
      h('div.wp-kicker', 'Chapter Select'),
      numEl, titleEl, subEl, chipsEl, synEl,
      h('div.wp-ch-btns', playBtn, h('button.btn.ghost', { type: 'button', onclick: () => layer.close() }, 'Back')),
    ),
    h('div.wp-ch-top', unlockBtn),
    h('div.wp-ch-bottom', strip, h('div.wp-ch-hint', h('span.key', '←'), h('span.key', '→'), ' choose  ·  ', h('span.key', 'Enter'), ' play  ·  ', h('span.key', 'Esc'), ' back')),
  );
  renderStrip();
  renderInfo();
  goShot(sel);
  await layer.closed;
}
