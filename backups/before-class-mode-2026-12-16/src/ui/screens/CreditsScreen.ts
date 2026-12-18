// End credits: the Badlands outro clip over a slow drift across the canyon's silver stars.
import * as THREE from 'three';
import type { Screen } from '../../app';
import { app } from '../../app';
import { audio, type MusicHandle } from '../../audio';
import { AUDIO } from '../../config';
import { getEngine } from '../../core/engine';
import { input } from '../../core/input';
import { save } from '../../core/save';
import { h } from '../dom';
import { fade, letterbox } from '../overlay';

const CSS = /* css */ `
.credits { position:absolute; inset:0; overflow:hidden; background: linear-gradient(180deg, rgba(4,6,5,.35), rgba(4,6,5,.15) 40%, rgba(4,6,5,.55)); }
.credits-roll { position:absolute; left:50%; top:100%; transform: translateX(-50%); width: min(720px, 90vw); text-align:center; will-change: transform; }
.credits h1 { font-family: var(--font-title); letter-spacing:.22em; font-size: clamp(2rem, 4.6vw, 3.6rem); color:#fff6e6; margin: 0 0 .2em; text-shadow: 0 0 40px rgba(243,196,119,.35); }
.credits .by { font-family: var(--font-story); font-style: italic; color: var(--muted); font-size: 1.1rem; margin-bottom: 18vh; }
.credits .role { font-family: var(--font-title); font-size: .72rem; letter-spacing:.42em; color: var(--amber); margin-top: 7vh; }
.credits .name { font-family: var(--font-story); font-size: clamp(1.1rem, 2vw, 1.45rem); color: #f3ecdf; margin-top: .45em; line-height: 1.5; }
.credits .small { font-size: .9rem; color: var(--muted); }
.credits .quote { font-family: var(--font-story); font-style: italic; font-size: clamp(1.2rem, 2.4vw, 1.8rem); color: #fbf3e3; margin: 22vh 0 6vh; line-height: 1.6; text-shadow: 0 2px 20px #000; }
.credits .ask { font-family: var(--font-title); letter-spacing: .3em; color: var(--silver-glow); font-size: clamp(1rem, 2vw, 1.4rem); text-shadow: 0 0 24px rgba(165,243,252,.6); margin-bottom: 40vh; }
.credits-skip { position:absolute; right: 22px; bottom: 18px; z-index: 2; }
`;

export default class CreditsScreen implements Screen {
  private off: (() => void) | null = null;
  private music: MusicHandle | null = null;
  private keyHandler = (e: KeyboardEvent) => {
    if (e.code === 'Escape' || e.code === 'Enter') this.finish();
  };
  private done = false;
  private from = 'menu';

  async mount(root: HTMLElement, params?: { from?: string }) {
    this.from = params?.from ?? 'menu';
    input.exitPointerLock();
    input.setTouchControls(false);
    const engine = getEngine();
    const { createWorld } = await import('../../world/World');
    const world = await createWorld();
    world.attach();
    world.setAmbientVillagers(false);
    world.setTimeOfDay(21.2, 0);
    world.setCanyonStars(1);
    // reflect how the story ended
    const fell = save.endingsSeen.includes('fall') || save.choices['press_flower'] === 'press';
    if (this.from === 'story' && fell) {
      world.motherTree.setCollapsed();
      world.setCorruption(0.8);
    } else {
      world.motherTree.reset();
      world.setCorruption(this.from === 'story' ? 0.15 : 0);
    }
    engine.post.setGrade('night');
    engine.post.setSilver(fell ? 0.35 : 0);
    letterbox.show(true);

    const cam = world.camera;
    const start = engine.time;
    const look = new THREE.Vector3();
    this.off = engine.onUpdate((_dt, t) => {
      const k = (t - start) / 40;
      const z = -120 + k * 240;
      cam.position.set(60 - k * 25, 30 + k * 12, z);
      look.set(175, -40, z * 0.6);
      cam.lookAt(look);
    }, 10);

    audio.setScore(null, 1);
    audio.setAmbience('forest_night', 3);
    // callers (story ending, menu) may arrive faded to black: always open on the canyon
    fade.to(0, 1800);
    try {
      this.music = await audio.playMusic(AUDIO.credits, { volume: 0.9, fadeIn: 1.5 });
      this.music.onEnded(() => this.finish());
    } catch (e) {
      console.warn(e);
    }

    const roll = h('div.credits-roll',
      h('h1', 'What the Roots Remember'),
      h('div.by', 'a bio-punk dystopia'),
      h('div.role', 'Original Short Story'), h('div.name', 'Owen MacDonald'),
      h('div.name.small', 'ENG3U · Dystopian Short Story Summative'),
      h('div.role', 'Creative Direction'), h('div.name', 'Owen MacDonald'),
      h('div.role', 'Interactive Adaptation'), h('div.name', 'Built with AI assistance', h('br'), h('span.small', 'AI Level 3, as permitted by the assignment — every creative decision directed by the author')),
      h('div.role', 'Music'), h('div.name', '“Badlands” — Mumford & Sons & Gracie Abrams', h('br'), h('span.small', 'used for an educational class presentation')),
      h('div.role', 'Original Score & Sound'), h('div.name', 'Procedurally synthesised in the browser'),
      h('div.role', 'Inspired By'), h('div.name', 'Sequoia & Kings Canyon National Park'),
      h('div.role', 'Real-World Connections'), h('div.name', 'The rise of artificial intelligence · The internet', h('br'), 'Generational divides · Pandora’s box'),
      h('div.role', 'Built With'), h('div.name', 'three.js · postprocessing · Supabase · Vercel · TypeScript · Vite'),
      h('div.quote', '“Behind the fallen tree, silver flowers shone like stars along the canyon walls.', h('br'), 'My shadow stretched between them and the roots.”'),
      h('div.ask', 'Was it worth it?'),
    );
    root.appendChild(h('div.credits', h('style', CSS), roll, h('button.btn.ghost.credits-skip', { onclick: () => this.finish() }, 'Skip ›')));
    window.addEventListener('keydown', this.keyHandler);

    // scroll the roll over ~38s
    requestAnimationFrame(() => {
      const total = roll.offsetHeight + window.innerHeight;
      roll.animate([{ transform: 'translate(-50%, 0)' }, { transform: `translate(-50%, ${-total}px)` }], { duration: 38000, easing: 'linear', fill: 'forwards' });
    });
    setTimeout(() => this.finish(), 42000);
  }

  private async finish() {
    if (this.done) return;
    this.done = true;
    this.music?.stop(1.5);
    await fade.to(1, 1200);
    letterbox.show(false);
    await app.go('menu');
    fade.to(0, 1200);
  }

  unmount() {
    window.removeEventListener('keydown', this.keyHandler);
    this.off?.();
    this.music?.stop(0.5);
    letterbox.show(false);
  }
}
