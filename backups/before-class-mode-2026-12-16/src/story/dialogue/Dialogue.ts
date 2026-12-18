// Cinematic dialogue: speaker name, typewriter text (click/E/Space to finish or advance), choice buttons
// (1/2/3 keys + click), camera framing callbacks (over-the-shoulder via the Director), letterbox, voice blips.
import { audio } from '../../audio';
import { input } from '../../core/input';
import { h } from '../../ui/dom';
import { letterbox } from '../../ui/overlay';
import { Cancelled } from '../util';

export type SpeakerRef = 'player' | 'narrator' | { id: string } | null;

export interface SayOpts {
  /** who to frame with the camera */
  speaker?: SpeakerRef;
  /** narration style (italic, no name plate) */
  narration?: boolean;
  /** auto-advance after this many seconds once fully typed (still skippable) */
  auto?: number;
  /** pitch of the voice blips (character flavour) */
  voice?: number;
}

export interface ChoiceOpt {
  text: string;
  /** small grey note under the choice, e.g. "(restraint)" */
  note?: string;
  tone?: 'silver' | 'normal';
}

export class Dialogue {
  readonly el: HTMLElement;
  private nameEl: HTMLElement;
  private textEl: HTMLElement;
  private nextEl: HTMLElement;
  private choicesEl: HTMLElement;
  active = false;
  /** frames the camera when a line starts (provided by the runtime/Director) */
  onFrame: ((s: SpeakerRef) => void) | null = null;
  /** debug: auto-advance everything */
  fastForward = false;
  /** debug: which option fast-forward picks (clamped to the last) */
  debugChoice: number | null = null;
  private full = '';
  private shown = 0;
  private typing = false;
  private waitT = 0;
  private autoT: number | null = null;
  private resolveLine: (() => void) | null = null;
  private rejectLine: ((e: unknown) => void) | null = null;
  private resolveChoice: ((i: number) => void) | null = null;
  private choiceCount = 0;
  private blipAcc = 0;
  private voice = 1;
  private clicked = false;
  private openedAt = 0;

  constructor(parent: HTMLElement) {
    this.nameEl = h('div.sx-dlg-name');
    this.textEl = h('div.sx-dlg-text');
    this.nextEl = h('div.sx-dlg-next', '▾');
    this.choicesEl = h('div.sx-dlg-choices');
    this.el = h('div.sx-dlg', h('div.sx-dlg-box', this.nameEl, this.textEl, this.nextEl), this.choicesEl);
    parent.appendChild(this.el);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('pointerdown', this.onPointer);
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this.active || !this.resolveChoice) return;
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= this.choiceCount) {
      e.preventDefault();
      this.pick(n - 1);
    }
  };
  private onPointer = (e: PointerEvent) => {
    if (!this.active || this.resolveChoice) return;
    const t = e.target as HTMLElement;
    if (t.closest('button, .sx-pause, .sx-skip')) return;
    if (performance.now() - this.openedAt < 250) return;
    this.clicked = true;
  };

  open(useLetterbox = true) {
    if (this.active) return;
    this.active = true;
    this.openedAt = performance.now();
    if (useLetterbox) letterbox.show(true);
    this.el.classList.add('open');
    audio.duck(0.35, 0.5);
  }

  close() {
    if (!this.active) return;
    this.active = false;
    this.el.classList.remove('open', 'show', 'choosing');
    letterbox.show(false);
    audio.duck(0, 0.8);
    this.choicesEl.replaceChildren();
  }

  /** Show a line; resolves when the player advances. */
  say(name: string, text: string, opts: SayOpts = {}): Promise<void> {
    if (!this.active) this.open();
    this.onFrame?.(opts.narration ? 'narrator' : (opts.speaker ?? null));
    this.full = text;
    this.shown = 0;
    this.typing = true;
    this.waitT = 0;
    this.autoT = opts.auto ?? null;
    this.voice = opts.voice ?? 1;
    this.clicked = false;
    this.nameEl.textContent = opts.narration ? '' : name;
    this.nameEl.dataset.kind = name === 'You' ? 'player' : 'npc';
    this.el.classList.toggle('narration', !!opts.narration);
    this.textEl.textContent = '';
    this.el.classList.add('show');
    this.el.classList.remove('choosing');
    this.nextEl.classList.remove('show');
    return new Promise<void>((res, rej) => {
      this.resolveLine = res;
      this.rejectLine = rej;
    });
  }

  /** Present choices; resolves with the chosen index. */
  choose(options: (string | ChoiceOpt)[], promptName = 'You'): Promise<number> {
    if (!this.active) this.open();
    input.exitPointerLock();
    this.onFrame?.('player');
    const opts = options.map((o) => (typeof o === 'string' ? { text: o } : o));
    this.choiceCount = opts.length;
    this.nameEl.textContent = promptName;
    this.nameEl.dataset.kind = 'player';
    this.textEl.textContent = '';
    this.el.classList.remove('narration');
    this.el.classList.add('show', 'choosing');
    this.nextEl.classList.remove('show');
    this.choicesEl.replaceChildren(
      ...opts.map((o, i) =>
        h(`button.sx-choice${o.tone === 'silver' ? '.silver' : ''}.ui-interactive`, {
          onclick: (e: Event) => {
            e.stopPropagation();
            this.pick(i);
          },
          onmouseenter: () => audio.sfx('ui_hover', { volume: 0.25 }),
        }, h('span.key', String(i + 1)), h('span.sx-choice-text', o.text), o.note ? h('span.sx-choice-note', o.note) : null),
      ),
    );
    if (this.fastForward) setTimeout(() => this.pick(Math.min(opts.length - 1, this.debugChoice ?? 0)), 50);
    return new Promise<number>((res, rej) => {
      this.resolveChoice = res;
      this.rejectLine = rej;
    });
  }

  private pick(i: number) {
    const r = this.resolveChoice;
    if (!r) return;
    this.resolveChoice = null;
    this.rejectLine = null;
    audio.sfx('choice_select', { volume: 0.7 });
    const btns = this.choicesEl.querySelectorAll('.sx-choice');
    btns.forEach((b, j) => b.classList.add(j === i ? 'picked' : 'faded'));
    setTimeout(() => {
      this.choicesEl.replaceChildren();
      this.el.classList.remove('choosing');
      r(i);
    }, 260);
  }

  /** per frame (real time) */
  update(realDt: number) {
    if (!this.active || !this.resolveLine) {
      this.clicked = false;
      return;
    }
    const adv = this.clicked || input.pressed('interact') || input.pressed('confirm') || input.pressed('jump') || this.fastForward;
    this.clicked = false;
    if (this.typing) {
      const cps = 46;
      const before = Math.floor(this.shown);
      this.shown = adv ? this.full.length : Math.min(this.full.length, this.shown + realDt * cps);
      const now = Math.floor(this.shown);
      if (now !== before) {
        this.textEl.textContent = this.full.slice(0, now);
        this.blipAcc += now - before;
        if (this.blipAcc >= 3 && !this.el.classList.contains('narration')) {
          this.blipAcc = 0;
          audio.sfx('ui_hover', { volume: 0.06, pitch: this.voice * (0.9 + Math.random() * 0.25) });
        }
      }
      if (now >= this.full.length) {
        this.typing = false;
        this.waitT = 0;
        this.nextEl.classList.add('show');
      }
      return;
    }
    this.waitT += realDt;
    const autoDone = this.autoT !== null && this.waitT >= this.autoT;
    if ((adv && this.waitT > 0.12) || autoDone || (this.fastForward && this.waitT > 0.05)) {
      const r = this.resolveLine;
      this.resolveLine = null;
      this.rejectLine = null;
      this.nextEl.classList.remove('show');
      audio.sfx('page_turn', { volume: 0.12 });
      r?.();
    }
  }

  /** abort pending lines/choices (chapter cancelled) */
  cancel() {
    const rej = this.rejectLine;
    this.resolveLine = null;
    this.resolveChoice = null;
    this.rejectLine = null;
    this.close();
    rej?.(new Cancelled());
  }

  dispose() {
    this.cancel();
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('pointerdown', this.onPointer);
    this.el.remove();
  }
}
