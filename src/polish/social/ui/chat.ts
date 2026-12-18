// The class chat, drawn from a SocialLink's log. Two shapes:
//   'dock'   in the story: recent lines float bottom-left and fade; T (or the chat button) opens it to type.
//   'panel'  in the class lobby / waiting room: always open, with the emote bar under it. On a narrow screen it folds
//            into a button with an unread count.
import { audio } from '../../../audio';
import { h } from '../../../ui/dom';
import { BLOOM_INFO } from '../../../together/blooms';
import { REJECT_TEXT } from '../filter';
import { icon } from '../icons';
import type { ChatLine, SocialLink } from '../link';
import { EMOTES, MAX_CHAT, PHRASES, STUCK_PHRASE, type EmoteId, type Reject } from '../protocol';

export interface ChatViewOpts {
  kind: 'dock' | 'panel';
  touch: boolean;
  /** show the emote bar (panel) */
  emotes?: boolean;
  /** a line arrived from a classmate (for sounds) */
  onIncoming?: (line: ChatLine) => void;
  onEmote?: (e: EmoteId) => Reject | null;
  /** the dock opened or closed (the story frees or recaptures the mouse) */
  onOpenChange?: (open: boolean, how: 'send' | 'cancel' | 'open') => void;
}

const FRESH_S = 10;
const DOCK_LINES = 5;

interface LineView {
  el: HTMLElement;
  line: ChatLine;
  fresh: number;
}

export class ChatView {
  readonly el: HTMLElement;
  isOpen = false;
  /** the screen is showing the chat (not hidden behind a cutscene or a setting) */
  visible = true;
  private logEl: HTMLElement;
  private form: HTMLFormElement;
  private input: HTMLInputElement;
  private count: HTMLElement;
  private phrases: HTMLElement;
  private noteEl: HTMLElement;
  private modeEl: HTMLElement;
  private emoteBar: HTMLElement | null = null;
  private fab: HTMLButtonElement | null = null;
  private badge: HTMLElement | null = null;
  private unread = 0;
  private views = new Map<string, LineView>();
  private offs: (() => void)[] = [];
  private noteT = 0;
  private tick = 0;
  private hidden = false;

  constructor(
    parent: HTMLElement,
    private link: SocialLink,
    private o: ChatViewOpts,
  ) {
    this.logEl = h('div.ws-log', { role: 'log', 'aria-live': 'polite' });
    this.input = h('input.ws-input', {
      type: 'text',
      maxlength: MAX_CHAT,
      placeholder: 'Message your class…',
      autocomplete: 'off',
      spellcheck: 'true',
      enterkeyhint: 'send',
      'aria-label': 'Message to your class',
    }) as HTMLInputElement;
    this.count = h('span.ws-count');
    const send = h('button.ws-send', { type: 'submit', title: 'Send', 'aria-label': 'Send', html: icon('send') });
    this.form = h('form.ws-form', this.input, this.count, send) as HTMLFormElement;
    this.phrases = h(
      'div.ws-phrases',
      ...PHRASES.map((p, i) =>
        h(`button.ws-chip${i === STUCK_PHRASE ? '.stuck' : ''}`, { type: 'button', onclick: () => this.send({ q: i }) }, p),
      ),
    );
    // a mouse has no sideways scroll: its wheel moves the row along
    this.phrases.addEventListener(
      'wheel',
      (e) => {
        if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || this.phrases.scrollWidth <= this.phrases.clientWidth) return;
        e.preventDefault();
        this.phrases.scrollLeft += e.deltaY;
      },
      { passive: false },
    );
    this.noteEl = h('div.ws-note');
    this.modeEl = h('span.ws-mode');
    const close = h('button.ws-x', { type: 'button', title: 'Close (Esc)', 'aria-label': 'Close chat', html: icon('close'), onclick: () => this.close('cancel') });
    const head = h('div.ws-head', h('span.ws-title', 'Class chat'), this.modeEl, close);
    const body = h('div.ws-body', this.logEl, this.noteEl, this.phrases, this.form);
    if (o.kind === 'panel' && o.emotes) {
      this.emoteBar = h(
        'div.ws-emobar',
        ...EMOTES.map((em) =>
          h('button.ws-emobtn', {
            type: 'button',
            title: em.label,
            'aria-label': em.label,
            html: icon(em.id),
            onclick: () => {
              const why = this.o.onEmote?.(em.id);
              if (why && why !== 'empty') this.note(why === 'off' ? 'Emotes are off for this class.' : REJECT_TEXT[why]);
            },
          }),
        ),
      );
      body.appendChild(this.emoteBar);
    }
    // (ui-interactive: the game's touch stick and look ignore touches that start here)
    this.el = h(`div.ws-chat.ui-interactive.${o.kind}${o.touch ? '.touch' : ''}`, head, body);
    if (o.kind === 'panel') {
      this.isOpen = true;
      this.el.classList.add('open');
      this.badge = h('span.ws-badge');
      this.fab = h('button.ws-fab', { type: 'button', 'aria-label': 'Class chat', onclick: () => this.toggleSheet() }, h('span', { html: icon('chat') }), this.badge) as HTMLButtonElement;
      parent.appendChild(this.fab);
    }
    parent.appendChild(this.el);

    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = this.input.value;
      if (!v.trim()) {
        if (o.kind === 'dock') this.close('send');
        return;
      }
      if (this.send({ text: v })) {
        this.input.value = '';
        this.updateCount();
        if (o.kind === 'dock') this.close('send');
      }
    });
    this.input.addEventListener('input', () => this.updateCount());
    this.input.addEventListener('keydown', (e) => {
      // typing belongs to the chat: nothing else on the page reacts to these keys
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close('cancel');
      }
    });
    // (key-ups are left alone, so a movement key let go while typing doesn't stay held in the game)

    this.offs.push(
      link.events.on((e) => {
        if (e.k === 'line') {
          this.addLine(e.line, true);
          if (!e.line.mine) {
            this.o.onIncoming?.(e.line);
            if (this.o.kind === 'panel' && this.el.classList.contains('folded')) this.setUnread(this.unread + 1);
          }
        } else if (e.k === 'update') this.patch(e.line);
        else if (e.k === 'remove') this.dropLine(e.key);
        else if (e.k === 'reset') this.renderAll();
        else if (e.k === 'state') this.applyState();
        else if (e.k === 'refused') this.note(REJECT_TEXT[e.why]);
      }),
    );
    this.renderAll();
    this.applyState();
    this.tick = window.setInterval(() => this.age(0.5), 500);
    if (o.touch) this.followKeyboard();
  }

  /** a phone's on-screen keyboard covers the bottom of the page without resizing it: sit on top of the keyboard */
  private followKeyboard() {
    const vv = window.visualViewport;
    if (!vv) return;
    const place = () => {
      if (Math.abs(vv.scale - 1) > 0.02) return; // pinch-zoomed, not a keyboard
      const covered = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      this.el.style.setProperty('--kb', `${Math.round(covered)}px`);
      this.el.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
      this.el.classList.toggle('kb', covered > 80);
    };
    vv.addEventListener('resize', place);
    vv.addEventListener('scroll', place);
    this.offs.push(() => {
      vv.removeEventListener('resize', place);
      vv.removeEventListener('scroll', place);
    });
  }

  // ------------------------------------------------------------------ sending
  /** returns true if the line went out */
  private send(o: { text?: string; q?: number }) {
    const why = this.link.say(o);
    if (why) {
      if (why !== 'empty') {
        this.note(REJECT_TEXT[why]);
        audio.sfx('ui_error', { volume: 0.35 });
      }
      return false;
    }
    audio.sfx('ui_click', { volume: 0.4 });
    if (o.q !== undefined && this.o.kind === 'dock') this.close('send');
    return true;
  }

  private updateCount() {
    const n = Array.from(this.input.value).length;
    this.count.textContent = n > MAX_CHAT - 20 ? String(MAX_CHAT - n) : '';
  }

  note(text: string) {
    if (!text) return;
    clearTimeout(this.noteT);
    this.noteEl.textContent = text;
    this.noteEl.classList.add('in');
    this.el.classList.add('noting');
    this.noteT = window.setTimeout(() => {
      this.noteEl.classList.remove('in');
      this.el.classList.remove('noting');
    }, 4200);
  }

  // ------------------------------------------------------------------ open / close (dock) · fold (narrow panel)
  open() {
    if (this.o.kind !== 'dock' || this.isOpen) return;
    if (this.link.state.chat === 'off') return this.note(REJECT_TEXT.off);
    this.isOpen = true;
    this.el.classList.add('open');
    for (const v of this.views.values()) v.el.classList.remove('gone');
    this.logEl.scrollTop = this.logEl.scrollHeight;
    this.o.onOpenChange?.(true, 'open');
    // on touch the keyboard waits for a tap on the text box: a quick phrase may be all they want
    if (this.link.state.chat === 'open' && !this.o.touch) setTimeout(() => this.input.focus({ preventScroll: true }), 0);
    audio.sfx('ui_hover', { volume: 0.3 });
  }

  close(how: 'send' | 'cancel') {
    if (this.o.kind === 'panel') {
      if (this.el.classList.contains('sheet')) this.fold(true);
      return;
    }
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.remove('open');
    this.input.blur();
    this.age(0);
    this.o.onOpenChange?.(false, how);
  }

  private toggleSheet() {
    this.fold(!this.el.classList.contains('folded'));
  }

  /** narrow screens: the panel becomes a sheet behind a button */
  fold(folded: boolean) {
    this.el.classList.toggle('folded', folded);
    this.fab?.classList.toggle('active', !folded);
    if (!folded) {
      this.setUnread(0);
      this.logEl.scrollTop = this.logEl.scrollHeight;
    }
  }

  setSheet(on: boolean) {
    if (this.el.classList.contains('sheet') === on) return;
    this.el.classList.toggle('sheet', on);
    this.fab?.classList.toggle('show', on);
    this.fold(on);
  }

  private setUnread(n: number) {
    this.unread = n;
    if (!this.badge) return;
    this.badge.textContent = n > 9 ? '9+' : String(n);
    this.badge.classList.toggle('show', n > 0);
  }

  /** the story hides the dock during cutscenes, dialogue and menus (lines keep their time on screen for later) */
  setVisible(v: boolean) {
    this.visible = v;
    this.el.classList.toggle('ws-hidden', !v || this.hidden);
    if (!v && this.isOpen) this.close('cancel');
  }

  /** the player turned class chat off in Settings */
  setSuppressed(off: boolean) {
    this.hidden = off;
    this.el.classList.toggle('ws-hidden', !this.visible || off);
    this.fab?.classList.toggle('ws-hidden', off);
  }

  // ------------------------------------------------------------------ the teacher's setting
  private applyState() {
    const s = this.link.state;
    this.el.dataset.chat = s.chat;
    this.el.dataset.emotes = s.emotes ? '1' : '0';
    this.modeEl.textContent = s.chat === 'phrases' ? 'Quick phrases' : s.chat === 'off' ? 'Off' : '';
    if (s.chat === 'off' && this.o.kind === 'dock' && this.isOpen) this.close('cancel');
    if (this.o.kind === 'dock' && this.isOpen && s.chat === 'open' && !this.o.touch) this.input.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------ lines
  private renderAll() {
    this.logEl.replaceChildren();
    this.views.clear();
    for (const l of this.link.lines) this.addLine(l, false);
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }

  private addLine(line: ChatLine, fresh: boolean) {
    const name = h('b.ws-n', line.mine ? 'You' : line.n);
    const el = h(
      `div.ws-line${line.mine ? '.mine' : ''}${line.q === STUCK_PHRASE ? '.stuck' : ''}${line.q !== undefined ? '.phrase' : ''}`,
      { style: `--bc:${BLOOM_INFO[line.b]?.css ?? '#f3c477'}` },
      h('i.ws-dot'),
      name,
      h('span.ws-m', line.m),
    );
    const stick = this.logEl.scrollHeight - this.logEl.scrollTop - this.logEl.clientHeight < 40;
    this.logEl.appendChild(el);
    const v: LineView = { el, line, fresh: fresh ? FRESH_S : 0 };
    this.views.set(line.key, v);
    this.patch(line);
    if (stick || line.mine) this.logEl.scrollTop = this.logEl.scrollHeight;
    this.age(0);
  }

  private patch(line: ChatLine) {
    const v = this.views.get(line.key);
    if (!v) return;
    v.line = line;
    v.el.classList.toggle('pending', line.st === 'pending');
    v.el.classList.toggle('failed', line.st === 'failed');
    v.el.title = line.st === 'failed' ? 'Not delivered — the projector didn’t answer' : '';
  }

  private dropLine(key: string) {
    const v = this.views.get(key);
    if (!v) return;
    this.views.delete(key);
    v.el.classList.add('out');
    setTimeout(() => v.el.remove(), 380);
  }

  /** closed dock: lines show for a while after they arrive (only counting time the dock is on screen), latest few */
  private age(dt: number) {
    if (this.o.kind !== 'dock') return;
    const list = [...this.views.values()];
    const showing = this.visible && !this.hidden;
    list.forEach((v, i) => {
      if (showing && !this.isOpen) v.fresh = Math.max(0, v.fresh - dt);
      const recent = i >= list.length - DOCK_LINES;
      v.el.classList.toggle('gone', !this.isOpen && (v.fresh <= 0 || !recent));
    });
  }

  dispose() {
    clearInterval(this.tick);
    clearTimeout(this.noteT);
    this.offs.forEach((f) => f());
    this.offs = [];
    this.el.remove();
    this.fab?.remove();
  }
}
