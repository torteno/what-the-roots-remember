// CLASS MODE — the presenter's setup. Two ways to run a class:
//   • Story Together (recommended): every student plays the full story on their own device; classmates appear as
//     lanterns, a few optional shared moments are woven in, and the projector follows along and ends with a reveal.
//   • The Grove (classic): the original projector game — one shared Mother Tree, phones as controllers.
// Routes: ?host / ?host=grove → the Grove (as before) · ?host=story → Story Together · menu → this chooser.
// The Grove's own navigation (intro cinematic, play again) passes resume / fresh and goes straight through.
import type { Screen } from '../app';
import { app } from '../app';
import { audio } from '../audio';
import { getEngine } from '../core/engine';
import { input } from '../core/input';
import { h } from '../ui/dom';
import { loadPersistedHost } from '../multiplayer/GroveHost';
import { outcomePick } from './outcome';
import { DEFAULT_OPTS, type TOpts, type TToggle } from './protocol';
import { loadPersistedTogether } from './TogetherHost';
import { villageDrift } from './backdrop';
import './together.css';

type Mode = 'grove' | 'story' | 'choose';

/** the ?host= flag applies to the first visit only (later visits come from the menu and show the chooser) */
let urlConsumed = false;
function urlMode(): Mode | null {
  if (urlConsumed) return null;
  urlConsumed = true;
  const p = new URLSearchParams(location.search);
  if (!p.has('host')) return null;
  const v = (p.get('host') || '').toLowerCase();
  if (v === 'story' || v === 'together') return 'story';
  if (v === 'choose' || v === 'setup') return 'choose';
  return 'grove';
}

function decide(params: Record<string, any>): Mode {
  if (params.mode === 'grove' || params.mode === 'story') return params.mode;
  // the Grove's own round trips (intro cinematic → resume, "play again" → fresh)
  if (params.resume || params.fresh || params.from === 'opening') return 'grove';
  return urlMode() ?? 'choose';
}

const OPTS_KEY = 'wtr_together_opts_v1';
function loadOpts(): TOpts {
  try {
    return { ...DEFAULT_OPTS, ...(JSON.parse(localStorage.getItem(OPTS_KEY) || '{}') as Partial<TOpts>) };
  } catch {
    return { ...DEFAULT_OPTS };
  }
}
function saveOpts(o: TOpts) {
  try {
    localStorage.setItem(OPTS_KEY, JSON.stringify(o));
  } catch {
    /* ignore */
  }
}

export default class ClassHostScreen implements Screen {
  private inner: Screen | null = null;
  private offs: (() => void)[] = [];

  async mount(root: HTMLElement, params: Record<string, any> = {}) {
    const mode = decide(params);
    if (mode === 'grove') {
      const { default: GroveHost } = await import('../multiplayer/HostScreen');
      this.inner = new GroveHost();
      return this.inner.mount(root, params);
    }
    if (mode === 'story') {
      const { default: Projector } = await import('./HostProjector');
      this.inner = new Projector();
      return this.inner.mount(root, params);
    }
    this.chooser(root);
  }

  // ------------------------------------------------------------------ chooser
  private chooser(root: HTMLElement) {
    input.exitPointerLock();
    input.setTouchControls(false);
    // the chooser has no room to come back to: drop ?host= so a later refresh doesn't land here again
    this.offs.push(() => {
      const p = new URLSearchParams(location.search);
      if (!p.has('host')) return;
      p.delete('host');
      const q = p.toString();
      history.replaceState(null, '', `${location.pathname}${q ? `?${q}` : ''}`);
    });
    const engine = getEngine();
    engine.renderingEnabled = true;
    this.offs.push(villageDrift());
    audio.setAmbience('forest_dawn', 2.5);
    audio.setScore({ mood: 'peaceful', intensity: 0.12, corruption: 0 }, 3);

    const opts = loadOpts();
    const toggle = (key: TToggle, title: string, sub: string) => {
      const box = h('input', { type: 'checkbox' }) as HTMLInputElement;
      box.checked = opts[key];
      box.addEventListener('change', () => {
        opts[key] = box.checked;
        saveOpts(opts);
        audio.sfx('ui_click', { volume: 0.5 });
      });
      return h('label.tg-opt', box, h('span.tg-opt-box'), h('span.tg-opt-text', h('b', title), h('span', sub)));
    };

    const story = persistedStory();
    const grove = persistedGrove();

    const go = (params: Record<string, any>) => {
      audio.sfx('ui_confirm');
      void app.go('host', params);
    };

    const storyCard = h(
      'section.tg-mode.story.panel',
      h('div.tg-mode-badge', 'Recommended'),
      h('div.tg-mode-kicker', 'Everyone plays the story'),
      h('h2.tg-mode-title', 'Story Together'),
      h(
        'p.tg-mode-text',
        'Each student plays the full story on their own device, at their own pace. Classmates drift through the village as lanterns, with plenty to do together along the way. ',
        h('em', 'All of it is optional'),
        ', and nobody ever has to wait for anybody. The projector follows the class and ends with a reveal.',
      ),
      h(
        'ul.tg-mode-list',
        h('li', h('b', 'Eight class games'), ': five to open from anywhere, three at the Silver Festival, for up to eight players or one'),
        h('li', h('b', 'Moments in the story'), ': the fallen beam, names in the stone, silver to share, lights for the tree'),
        h('li', h('b', 'Things the class makes'), ': a cairn, ribbons on the Mother Tree, a sky of your own constellations'),
        h('li', h('b', 'Hidden wind-bells'), ': nineteen of them. Whoever finds one rings it for everybody'),
      ),
      h(
        'div.tg-mode-opts',
        outcomePick(opts.outcome, (v) => {
          opts.outcome = v;
          saveOpts(opts);
        }).el,
        toggle('moments', 'Lanterns, games & shared moments', 'Off = everyone plays the original story; the projector still follows along'),
        toggle('names', 'Show names above lanterns', ''),
        toggle('opening', 'Play the opening cinematic on every device', ''),
      ),
      h(
        'div.tg-mode-go',
        h('button.btn.primary.big', { onclick: () => go({ mode: 'story', opts: { ...opts }, fresh_story: true }) }, 'Open a Story room'),
        story ? h('button.btn.ghost', { onclick: () => go({ mode: 'story', resume_story: true }) }, `Resume room ${story.code} · ${story.players} joined`) : null,
      ),
      h('div.tg-mode-meta', 'Laptops or tablets (phones work too) · about 25–35 minutes · students can join late'),
    );

    const groveCard = h(
      'section.tg-mode.grove.panel',
      h('div.tg-mode-kicker', 'The classic class game'),
      h('h2.tg-mode-title', 'The Grove'),
      h(
        'p.tg-mode-text',
        'The original Class Mode: one shared Mother Tree on the projector, every phone a grove of blooms. Tungsten makes you grow faster — and corrodes everyone’s tree. Five days, a council vote each night, and one question at the end.',
      ),
      h('div.tg-mode-meta', 'Phones or laptops · houses & leaderboard · about 10 minutes'),
      h('div.tg-mode-go', h('button.btn.silver.big', { onclick: () => go({ mode: 'grove' }) }, grove ? `Resume Grove ${grove}` : 'Host a Grove')),
    );

    const el = h(
      'div.tg-setup',
      h('header.tg-setup-head', h('div.tg-kicker', 'Class Mode'), h('h1.tg-setup-title', 'How will your class play?')),
      h('div.tg-setup-cards', storyCard, groveCard),
      h('footer.tg-setup-foot', h('button.btn.ghost', { onclick: () => { audio.sfx('ui_confirm'); void app.go('menu'); } }, '← Back to the menu'), h('span', 'Students join from the QR code or room code on the projector.')),
    );
    root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('in'));
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') void app.go('menu');
    };
    window.addEventListener('keydown', onKey);
    this.offs.push(() => window.removeEventListener('keydown', onKey));
  }

  async unmount() {
    this.offs.forEach((f) => f());
    this.offs = [];
    const inner = this.inner;
    this.inner = null;
    if (inner) await inner.unmount();
  }
}

function persistedStory(): { code: string; players: number } | null {
  const s = loadPersistedTogether();
  return s ? { code: s.code, players: s.players.filter((p) => !s.kicked.includes(p.id)).length } : null;
}
function persistedGrove(): string | null {
  try {
    const g = loadPersistedHost() as { code?: string; phase?: string } | null;
    return g && g.code && g.phase !== 'ended' ? g.code : null;
  } catch {
    return null;
  }
}
