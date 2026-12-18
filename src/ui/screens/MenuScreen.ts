// Main menu: title + menu over a slow cinematic drift around the live 3D world.
import * as THREE from 'three';
import type { Screen } from '../../app';
import { app } from '../../app';
import { audio } from '../../audio';
import { getEngine } from '../../core/engine';
import { input } from '../../core/input';
import { save, resetStory } from '../../core/save';
import { h } from '../dom';
import { fade } from '../overlay';
import { HAS_SUPABASE } from '../../config';

const CHAPTER_NAMES = ['The Morning Light', 'The Sealed Caves', 'Three Weeks', 'Be Careful What You Ask of It', 'The Fall', 'What the Roots Remember'];

interface Item {
  label: string;
  sub?: string;
  action: () => void;
  accent?: 'silver' | 'amber';
}

export default class MenuScreen implements Screen {
  private root!: HTMLElement;
  private off: (() => void) | null = null;
  private keyHandler = (e: KeyboardEvent) => this.onKey(e);
  private items: Item[] = [];
  private buttons: HTMLElement[] = [];
  private sel = 0;
  private t0 = 0;

  async mount(root: HTMLElement) {
    this.root = root;
    input.exitPointerLock();
    input.setTouchControls(false);
    const engine = getEngine();
    engine.renderingEnabled = true;
    engine.timeScale = 1;

    // world backdrop
    const { createWorld } = await import('../../world/World');
    const world = await createWorld();
    world.attach();
    world.setAmbientVillagers(true);
    world.setTimeOfDay(5.9, 0);
    world.setCorruption(0);
    world.setCanyonStars(0);
    world.setMossGlow(1);
    world.motherTree.reset();
    engine.post.setGrade('dawn');
    engine.post.setStress(0);
    engine.post.setSilver(0);
    engine.post.setDOF(160, 120, 0);
    engine.post.fadeTo(0, 0x000000, 1.2);
    const cam = world.camera;
    const look = new THREE.Vector3();
    this.t0 = engine.time;
    this.off = engine.onUpdate((_dt, t) => {
      const a = (t - this.t0) * 0.018 + 2.2;
      const r = 150 + Math.sin((t - this.t0) * 0.05) * 18;
      cam.position.set(Math.cos(a) * r, 55 + Math.sin((t - this.t0) * 0.07) * 8, Math.sin(a) * r);
      look.set(Math.cos(a + 0.9) * 25, 90, Math.sin(a + 0.9) * 25);
      cam.lookAt(look);
    }, 10);

    audio.setAmbience('forest_dawn', 2.5);
    audio.setScore({ mood: 'peaceful', intensity: 0.15, corruption: 0 }, 3);

    const hasProgress = save.chapter > 0;
    this.items = [
      hasProgress
        ? { label: 'Continue', sub: `Chapter ${roman(save.chapter + 1)} — ${CHAPTER_NAMES[save.chapter] ?? ''}`, action: () => this.go('story', { chapter: save.chapter }) }
        : { label: 'Begin the Story', sub: 'Single player · about 25–30 minutes', action: () => this.newStory() },
      ...(hasProgress ? [{ label: 'New Story', sub: 'Watch the opening and start again', action: () => this.newStory() }] : []),
      { label: 'Class Mode', sub: 'Host on the projector — play the story together, or the Grove', action: () => this.go('host'), accent: 'silver' as const },
      { label: 'Join a Class', sub: 'Enter the room code from the projector', action: () => this.join() },
      { label: 'Solo Grove', sub: 'Practice against AI villagers', action: () => this.go('solo-grove') },
      { label: 'Codex', sub: `${save.codex.length} entries discovered`, action: () => this.go('codex') },
      { label: 'Leaderboards', sub: HAS_SUPABASE ? 'Live class results' : 'Local results', action: () => this.go('leaderboard') },
      { label: 'Settings', action: () => this.go('settings', { back: 'menu' }) },
      { label: 'Credits', action: () => this.go('credits', { from: 'menu' }) },
    ];

    root.appendChild(
      h('div.menu', { style: MENU_CSS_ROOT },
        h('style', MENU_CSS),
        h('div.menu-left',
          h('div.menu-kicker', 'A Bio-Punk Dystopia'),
          h('h1.menu-title', 'What the', h('br'), 'Roots Remember'),
          h('div.menu-by', 'from the short story by Owen MacDonald'),
          h('div.menu-quote', '“Just because something grows quickly doesn’t mean it can sustain itself.”'),
          h('nav.menu-list', ...this.items.map((it, i) => {
            const b = h(`button.menu-item${it.accent === 'silver' ? '.silver' : ''}`, {
              onclick: () => { audio.sfx('ui_confirm'); it.action(); },
              onmouseenter: () => this.select(i, true),
            }, h('span.mi-label', it.label), it.sub ? h('span.mi-sub', it.sub) : null);
            this.buttons.push(b);
            return b;
          })),
        ),
        h('div.menu-foot', h('span', input.isTouch ? 'Tap to choose' : '↑ ↓ to choose · Enter to select'), h('span', 'Best with headphones')),
      ),
    );
    this.select(0, false);
    window.addEventListener('keydown', this.keyHandler);
    requestAnimationFrame(() => root.querySelector('.menu')?.classList.add('in'));
  }

  private select(i: number, sound: boolean) {
    if (i === this.sel && this.buttons[i]?.classList.contains('sel')) return;
    this.sel = (i + this.items.length) % this.items.length;
    this.buttons.forEach((b, j) => b.classList.toggle('sel', j === this.sel));
    if (sound) audio.sfx('ui_hover', { volume: 0.5 });
  }

  private onKey(e: KeyboardEvent) {
    if (e.code === 'ArrowDown' || e.code === 'KeyS') this.select(this.sel + 1, true);
    else if (e.code === 'ArrowUp' || e.code === 'KeyW') this.select(this.sel - 1, true);
    else if (e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      audio.sfx('ui_confirm');
      this.items[this.sel]?.action();
    }
  }

  private async newStory() {
    resetStory();
    await this.go('opening', { then: 'story' });
  }

  private join() {
    window.removeEventListener('keydown', this.keyHandler);
    const inputEl = h('input.join-code', { maxlength: 4, placeholder: 'ROOT', autocomplete: 'off', spellcheck: false }) as HTMLInputElement;
    const close = () => {
      modal.remove();
      window.addEventListener('keydown', this.keyHandler);
    };
    const submit = () => {
      const clean = inputEl.value.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
      // the join screen asks the room what it is: Story Together continues on this device, a Grove reloads as ?join=
      if (clean.length === 4) {
        modal.remove();
        void this.go('join', { code: clean });
      }
      else inputEl.classList.add('bad');
    };
    inputEl.addEventListener('input', () => {
      inputEl.value = inputEl.value.toUpperCase().replace(/[^A-Z]/g, '');
      inputEl.classList.remove('bad');
    });
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submit();
      if (e.key === 'Escape') close();
    });
    const modal = h('div.join-modal', { onclick: (e: Event) => e.target === modal && close() },
      h('div.panel.join-card',
        h('div.t-title', { style: 'font-size:.8rem;letter-spacing:.4em;color:var(--amber)' }, 'Join a Class'),
        h('p.t-story', { style: 'margin:.6em 0 1em;color:var(--muted)' }, 'Enter the four-letter code on the projector.'),
        inputEl,
        h('div', { style: 'display:flex;gap:10px;justify-content:center;margin-top:18px' },
          h('button.btn.ghost', { onclick: close }, 'Cancel'),
          h('button.btn.primary', { onclick: submit }, 'Join')),
      ));
    this.root.appendChild(modal);
    setTimeout(() => inputEl.focus(), 50);
  }

  private async go(id: Parameters<typeof app.go>[0], params?: Record<string, any>) {
    this.root.querySelector('.menu')?.classList.remove('in');
    if (id === 'opening' || id === 'story') {
      audio.setScore(null, 1.5);
      await fade.to(1, 700);
      await app.go(id, params);
      fade.to(0, 900);
    } else {
      await app.go(id, params);
    }
  }

  unmount() {
    window.removeEventListener('keydown', this.keyHandler);
    this.off?.();
  }
}

function roman(n: number) {
  return ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'][n - 1] ?? String(n);
}

const MENU_CSS_ROOT = 'position:absolute;inset:0;pointer-events:none;';
const MENU_CSS = /* css */ `
.menu { position:absolute; inset:0; background: radial-gradient(ellipse at 15% 50%, rgba(5,8,7,.82) 0%, rgba(5,8,7,.55) 38%, rgba(5,8,7,0) 70%); opacity:0; transition: opacity 1.6s var(--ease); }
.menu.in { opacity:1; }
.menu > * { pointer-events:auto; }
.menu-left { position:absolute; left: clamp(24px, 7vw, 120px); top: 50%; transform: translateY(-50%); max-width: min(560px, 86vw); }
.menu-kicker { font-family: var(--font-title); letter-spacing:.5em; font-size:.72rem; color: var(--moss); text-shadow: 0 0 12px rgba(127,240,220,.5); }
.menu-title { font-family: var(--font-title); font-weight: 700; font-size: clamp(2rem, min(5.6vw, 8.2vh), 4.6rem); line-height: 1.02; margin: .25em 0 .2em; letter-spacing: .06em; color: #fbf4e6; text-shadow: 0 0 50px rgba(243,196,119,.25), 0 4px 30px rgba(0,0,0,.8); }
.menu-by { font-family: var(--font-story); font-style: italic; color: var(--muted); font-size: 1.02rem; }
.menu-quote { margin: clamp(10px, 2.6vh, 22px) 0 clamp(12px, 3.4vh, 30px); font-family: var(--font-story); font-style: italic; color: rgba(239,232,219,.72); font-size: .98rem; max-width: 440px; border-left: 2px solid rgba(243,196,119,.4); padding-left: 14px; }
.menu-list { display:flex; flex-direction:column; gap: 2px; }
.menu-item { all: unset; cursor: pointer; display:flex; flex-direction:column; padding: clamp(5px, 1.1vh, 9px) 16px clamp(5px, 1.1vh, 9px) 18px; border-radius: 10px; position: relative; transition: background .3s var(--ease), padding .3s var(--ease); }
.menu-item::before { content:''; position:absolute; left:0; top:50%; width:3px; height:0; background: var(--amber); transform: translateY(-50%); border-radius: 3px; transition: height .35s var(--ease); box-shadow: 0 0 12px var(--amber); }
.menu-item.silver::before { background: var(--silver-glow); box-shadow: 0 0 14px var(--silver-glow); }
.menu-item .mi-label { font-family: var(--font-title); font-size: clamp(0.95rem, min(1.7vw, 2.6vh), 1.3rem); letter-spacing: .14em; color: rgba(239,232,219,.78); transition: color .3s; text-transform: uppercase; }
.menu-item .mi-sub { font-size: .78rem; color: var(--muted); max-height: 0; overflow: hidden; opacity: 0; transition: max-height .35s var(--ease), opacity .35s; }
.menu-item.sel { background: linear-gradient(90deg, rgba(243,196,119,.10), rgba(243,196,119,0)); padding-left: 24px; }
.menu-item.silver.sel { background: linear-gradient(90deg, rgba(165,243,252,.12), rgba(165,243,252,0)); }
.menu-item.sel::before { height: 70%; }
.menu-item.sel .mi-label { color: #fff7e8; }
.menu-item.silver.sel .mi-label { color: var(--silver); }
.menu-item.sel .mi-sub { max-height: 2.4em; opacity: 1; margin-top: 3px; }
.menu-foot { position:absolute; left: clamp(24px, 7vw, 120px); right: 32px; bottom: 22px; display:flex; justify-content: space-between; font-size: .74rem; color: rgba(163,155,141,.8); letter-spacing: .08em; }
@media (max-width: 700px) { .menu { background: rgba(5,8,7,.7); } .menu-quote { display:none; } }
@media (max-height: 760px) { .menu-quote { display:none; } .menu-title { margin: .15em 0 .1em; } .menu-by { margin-bottom: 14px; } }
@media (max-height: 560px) { .menu-kicker, .menu-by { display:none; } .menu-foot { display:none; } }
.join-modal { position:absolute; inset:0; display:grid; place-items:center; background: rgba(3,5,4,.6); backdrop-filter: blur(6px); z-index: 5; animation: toastIn .4s var(--ease) both; }
.join-card { padding: 30px 34px; text-align:center; width: min(92vw, 420px); }
.join-code { width: 100%; font: 700 2.6rem var(--font-title); letter-spacing: .5em; text-align:center; padding: 14px 0 14px .5em; background: rgba(0,0,0,.35); border: 1px solid rgba(243,196,119,.35); border-radius: 12px; color: var(--amber-hot); outline: none; text-transform: uppercase; }
.join-code:focus { border-color: var(--amber); box-shadow: 0 0 24px -6px rgba(243,196,119,.6); }
.join-code.bad { border-color: var(--danger); animation: shakeX .35s; }
@keyframes shakeX { 25% { transform: translateX(-6px);} 75% { transform: translateX(6px);} }
`;
