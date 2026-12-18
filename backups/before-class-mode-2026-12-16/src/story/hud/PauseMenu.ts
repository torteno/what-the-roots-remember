// Pause menu (Esc / P): Resume · Settings · Codex · Restart chapter · Quit to menu.
// Settings & Codex open as overlays on top of the running story (no routing, state is kept).
import { audio } from '../../audio';
import { input } from '../../core/input';
import { h } from '../../ui/dom';
import { openCodex, openSettings } from '../../ui/overlayScreens';

export interface PauseActions {
  resume(): void;
  restart(): void;
  quit(): void;
  chapterLabel(): string;
}

export class PauseMenu {
  readonly el: HTMLElement;
  open = false;
  /** an overlay screen (settings/codex) is showing */
  overlay = false;
  private confirmEl: HTMLElement | null = null;

  constructor(
    parent: HTMLElement,
    private actions: PauseActions,
  ) {
    this.el = h('div.sx-pause');
    parent.appendChild(this.el);
  }

  show() {
    this.open = true;
    this.render();
    this.el.classList.add('show');
    audio.sfx('page_turn', { volume: 0.5 });
    audio.duck(0.6, 0.3);
  }
  hide() {
    this.open = false;
    this.el.classList.remove('show');
    audio.duck(0, 0.4);
  }

  private btn(label: string, fn: () => void, cls = '') {
    return h(`button.btn${cls}`, {
      onclick: () => {
        audio.sfx('ui_click', { volume: 0.6 });
        fn();
      },
      onmouseenter: () => audio.sfx('ui_hover', { volume: 0.25 }),
    }, label);
  }

  private render() {
    this.confirmEl = null;
    const panel = h('div.sx-pause-panel.panel',
      h('div.t-title.sx-pause-title', 'Paused'),
      h('div.sx-pause-sub', this.actions.chapterLabel()),
      h('div.sx-pause-btns',
        this.btn('Resume', () => this.actions.resume(), '.primary'),
        this.btn('Settings', () => this.openOverlay('settings'), '.ghost'),
        this.btn('Codex', () => this.openOverlay('codex'), '.ghost'),
        this.btn('Restart chapter', () => this.confirm('Restart this chapter from the beginning?', () => this.actions.restart()), '.ghost'),
        this.btn('Quit to menu', () => this.confirm('Quit to the main menu? Progress is saved at the start of each chapter.', () => this.actions.quit()), '.ghost'),
      ),
      input.isTouch ? null : h('div.sx-pause-hint.t-muted', 'Esc to resume'),
    );
    this.el.replaceChildren(panel);
  }

  private confirm(text: string, yes: () => void) {
    const panel = h('div.sx-pause-panel.panel',
      h('div.sx-pause-sub', { style: 'margin:6px 0 18px;font-size:1.05rem' }, text),
      h('div.sx-pause-btns.row', this.btn('Yes', yes, '.primary'), this.btn('No', () => this.render(), '.ghost')),
    );
    this.confirmEl = panel;
    this.el.replaceChildren(panel);
  }

  async openOverlay(which: 'settings' | 'codex') {
    if (this.overlay) return;
    this.overlay = true;
    this.el.classList.remove('show');
    try {
      if (which === 'settings') await openSettings();
      else await openCodex();
    } catch (e) {
      console.warn('[story] overlay failed', e);
    }
    this.overlay = false;
    if (this.open) {
      this.render();
      this.el.classList.add('show');
    }
  }

  dispose() {
    this.el.remove();
  }
}
