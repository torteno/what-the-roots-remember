// Codex: dystopian traits, lore, characters and theme — unlocked through play.
// Entry data comes from src/story/codex.ts (owned by Story). Presenter mode reveals everything.
import type { Screen, ScreenId } from '../../app';
import { audio } from '../../audio';
import { save } from '../../core/save';
import { esc, h } from '../dom';
import { pageShell } from './shell';

interface Entry {
  id: string;
  title: string;
  category: string;
  trait?: string;
  body: string;
  quote?: string;
}

const codexModules = import.meta.glob('../../story/codex.ts');

const FALLBACK: Entry[] = [
  { id: 'theme', title: 'The Question', category: 'Theme', body: 'Humanity struggles to restrain itself in the face of innovation, even when it cannot see the consequences. Was the world left better than it started?' },
];

const CSS = /* css */ `
.cx { display:grid; grid-template-columns: minmax(230px, 320px) 1fr; gap: 22px; height: 100%; }
.cx-list { overflow:auto; padding-right: 6px; }
.cx-cat { font-family: var(--font-title); font-size: .66rem; letter-spacing: .4em; color: var(--amber); margin: 14px 0 6px; }
.cx-item { all: unset; display:flex; gap: 10px; align-items:center; width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 9px; cursor: pointer; font-size: .93rem; color: var(--text); }
.cx-item:hover { background: rgba(255,255,255,.04); }
.cx-item.on { background: rgba(243,196,119,.12); }
.cx-item.locked { color: rgba(163,155,141,.5); cursor: default; }
.cx-item .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--moss); box-shadow: 0 0 8px var(--moss); flex: none; }
.cx-item.locked .dot { background: #3a352f; box-shadow: none; }
.cx-item.trait .dot { background: var(--silver-glow); box-shadow: 0 0 8px var(--silver-glow); }
.cx-detail { overflow:auto; padding: 8px 18px 8px 8px; }
.cx-detail .tag { display:inline-block; font-size:.7rem; letter-spacing:.2em; text-transform: uppercase; padding: 5px 10px; border-radius: 999px; border: 1px solid rgba(165,243,252,.4); color: var(--silver-glow); margin-bottom: 14px; }
.cx-detail .tag.lore { border-color: rgba(243,196,119,.4); color: var(--amber); }
.cx-detail h2 { font-family: var(--font-title); letter-spacing: .08em; font-size: clamp(1.4rem, 2.6vw, 2.1rem); margin: 0 0 14px; color: #fff6e6; }
.cx-detail p { font-family: var(--font-story); font-size: 1.08rem; line-height: 1.75; color: rgba(239,232,219,.9); }
.cx-detail blockquote { margin: 22px 0 0; padding: 12px 18px; border-left: 2px solid var(--amber); font-family: var(--font-story); font-style: italic; color: var(--amber-hot); background: rgba(243,196,119,.05); border-radius: 0 10px 10px 0; }
.cx-traits { display:flex; flex-wrap:wrap; gap: 8px; margin-bottom: 4px; }
.cx-traits span { font-size: .72rem; padding: 5px 10px; border-radius: 999px; background: rgba(255,255,255,.05); color: rgba(163,155,141,.6); border: 1px solid rgba(255,255,255,.06); }
.cx-traits span.on { color: var(--silver); border-color: rgba(165,243,252,.45); background: rgba(165,243,252,.08); }
.cx-bar { display:flex; justify-content: space-between; align-items:center; gap: 12px; margin-bottom: 8px; flex-wrap: wrap; }
.cx-empty { color: var(--muted); font-family: var(--font-story); font-style: italic; margin-top: 30%; text-align:center; }
@media (max-width: 760px) { .cx { grid-template-columns: 1fr; } .cx-detail { display:none; } .cx-detail.show { display:block; } }
`;

export default class CodexScreen implements Screen {
  private dispose?: () => void;
  private entries: Entry[] = [];
  private reveal = false;
  private selected: string | null = null;
  private listEl!: HTMLElement;
  private detailEl!: HTMLElement;
  private traitsEl!: HTMLElement;

  async mount(root: HTMLElement, params?: { back?: ScreenId; backParams?: Record<string, any>; onBack?: () => void }) {
    const loader = codexModules['../../story/codex.ts'];
    if (loader) {
      try {
        const mod: any = await loader();
        if (Array.isArray(mod.CODEX)) this.entries = mod.CODEX;
      } catch (e) {
        console.warn('codex load failed', e);
      }
    }
    if (!this.entries.length) this.entries = FALLBACK;

    this.listEl = h('div.cx-list');
    this.detailEl = h('div.cx-detail');
    this.traitsEl = h('div.cx-traits');
    const revealBtn = h('button.btn.ghost', { style: 'font-size:.75rem;padding:.5em 1em', onclick: () => {
      this.reveal = !this.reveal;
      revealBtn.textContent = this.reveal ? 'Hide undiscovered' : 'Presenter: reveal all';
      audio.sfx('page_turn');
      this.render();
    } }, 'Presenter: reveal all');

    const shell = pageShell({ title: 'The Codex', kicker: 'What the Roots Remember', back: params?.back ?? 'menu', backParams: params?.backParams, onBack: params?.onBack },
      h('style', CSS),
      h('div.cx-bar', h('div.t-muted', { style: 'font-size:.8rem' }, 'Dystopian characteristics discovered:'), revealBtn),
      this.traitsEl,
      h('div.cx', { style: 'height: calc(100% - 70px)' }, this.listEl, this.detailEl),
    );
    this.dispose = shell.dispose;
    root.appendChild(shell.el);
    const firstUnlocked = this.entries.find((e) => this.isOpen(e));
    this.selected = firstUnlocked?.id ?? null;
    this.render();
  }

  private isOpen(e: Entry) {
    return this.reveal || save.codex.includes(e.id);
  }

  private render() {
    // trait chips
    const traits = this.entries.filter((e) => e.trait);
    this.traitsEl.replaceChildren(...traits.map((e) => h(`span${this.isOpen(e) ? '.on' : ''}`, e.trait!)));
    // list grouped by category
    const cats = [...new Set(this.entries.map((e) => e.category))];
    this.listEl.replaceChildren(
      ...cats.flatMap((c) => [
        h('div.cx-cat', c),
        ...this.entries.filter((e) => e.category === c).map((e) => {
          const open = this.isOpen(e);
          return h(`button.cx-item${open ? '' : '.locked'}${e.trait ? '.trait' : ''}${this.selected === e.id ? '.on' : ''}`, {
            onclick: () => {
              if (!open) return;
              this.selected = e.id;
              audio.sfx('page_turn', { volume: 0.6 });
              this.render();
              this.detailEl.classList.add('show');
            },
          }, h('span.dot'), open ? e.title : 'Undiscovered');
        }),
      ]),
    );
    const sel = this.entries.find((e) => e.id === this.selected && this.isOpen(e));
    if (!sel) {
      this.detailEl.replaceChildren(h('div.cx-empty', 'Explore the village and its secrets to fill the Codex.'));
      return;
    }
    this.detailEl.replaceChildren(
      h(`span.tag${sel.trait ? '' : '.lore'}`, sel.trait ? `Dystopian trait · ${sel.trait}` : sel.category),
      h('h2', sel.title),
      ...sel.body.split(/\n\n+/).map((p) => h('p', { html: esc(p) })),
      ...(sel.quote ? [h('blockquote', sel.quote)] : []),
    );
  }

  unmount() {
    this.dispose?.();
  }
}
