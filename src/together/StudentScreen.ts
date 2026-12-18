// STORY TOGETHER — the student's screens on a full boot: name + lantern colour → the class lobby → the story (on this
// device) → the class waiting room after the credits or Quit, where the class reveal plays when the presenter starts it.
import type { Screen } from '../app';
import { app } from '../app';
import { audio } from '../audio';
import { input } from '../core/input';
import { resetStory } from '../core/save';
import { storyState } from '../story/state';
import { AUTOJOIN, PREFILL_NAME } from '../multiplayer/flags';
import { cleanName, isProfane, isValidCode, normalizeCode } from '../multiplayer/names';
import { lastName } from '../multiplayer/PlayerClient';
import { h } from '../ui/dom';
import { villageDrift } from './backdrop';
import { BLOOM_IDS, BLOOM_INFO, isBloom, type Bloom } from './blooms';
import type { PlayGame } from './fest';
import { gameBoard, skyCard } from './panel';
import { playWithClass } from './play/games';
import { CH_DONE, CH_LOBBY, type TSnap } from './protocol';
import { RevealView } from './reveal';
import { currentClient, endTogether, joinTogether } from './session';
import { rememberedTogether, type TogetherClient } from './TogetherClient';
import './together.css';

const CHAPTER_NAMES = ['The Morning Light', 'The Sealed Caves', 'Three Weeks', 'Be Careful What You Ask of It', 'The Fall', 'What the Roots Remember'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'Epilogue'];

export default class StudentScreen implements Screen {
  private root!: HTMLElement;
  private el: HTMLElement | null = null;
  private offs: (() => void)[] = [];
  private gone = false;
  private code = '';
  private reveal: RevealView | null = null;
  private revealAt = 0;
  private view: 'form' | 'connecting' | 'lobby' | 'room' | 'ended' | null = null;
  private starting = false;
  /** the parts of the card that keep themselves up to date */
  private live: (() => void)[] = [];
  /** the same, for the card that's being put together */
  private coming: (() => void)[] = [];
  /** a game is open over this screen: what the class does next waits for it to finish */
  private playing = false;

  async mount(root: HTMLElement, params: Record<string, any> = {}) {
    this.root = root;
    this.code = normalizeCode(String(params.code ?? ''));
    return this.together(params);
  }

  private async together(params: Record<string, any>) {
    input.exitPointerLock();
    input.setTouchControls(false);
    if (!this.el) {
      this.offs.push(villageDrift({ hour: 7.6, speed: 0.011, radius: 105 }));
      this.el = h('div.tg-join');
      this.root.replaceChildren(this.el);
    }
    audio.setAmbience('forest_dawn', 2.5);
    audio.setScore({ mood: 'peaceful', intensity: 0.12, corruption: 0 }, 3);

    const live = currentClient();
    if (live && (live.code === this.code || !isValidCode(this.code))) {
      this.code = live.code;
      this.attach(live);
      if (params.view === 'room' || live.mem.started) this.room(live);
      else this.lobby(live);
      return;
    }
    if (!isValidCode(this.code)) return this.askCode();
    const mem = rememberedTogether(this.code);
    if (mem && isBloom(mem.bloom)) return this.connect(mem.name, mem.bloom, true);
    if (AUTOJOIN && PREFILL_NAME) return this.connect(cleanName(PREFILL_NAME), BLOOM_IDS[Math.floor(Math.random() * 3)], false);
    this.form();
  }

  /** ?together= with no usable code */
  private askCode(error = '') {
    const box = h('input.tg-name.code', { maxlength: 4, placeholder: 'CODE', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' }) as HTMLInputElement;
    box.addEventListener('input', () => (box.value = normalizeCode(box.value)));
    const err = h('div.tg-err', error);
    this.card(
      'form',
      h('div.tg-kicker', 'Story Together'),
      h('h1.tg-jtitle', 'Join your class'),
      h(
        'form.tg-jform',
        {
          onsubmit: (e: Event) => {
            e.preventDefault();
            const c = normalizeCode(box.value);
            if (!isValidCode(c)) return void (err.textContent = 'Class codes are 4 letters — look at the projector.');
            this.code = c;
            void this.together({ code: c, together: true });
          },
        },
        h('label', 'Class code'),
        box,
        err,
        h('button.btn.primary.big', { type: 'submit' }, 'Continue'),
      ),
    );
    setTimeout(() => box.focus(), 60);
  }

  private form(error = '') {
    this.view = 'form';
    let bloom: Bloom = rememberedTogether(this.code)?.bloom ?? BLOOM_IDS[Math.floor(Math.random() * 3)];
    const name = h('input.tg-name', { maxlength: 16, placeholder: 'Your name', autocomplete: 'nickname', enterkeyhint: 'go', spellcheck: 'false', value: PREFILL_NAME || lastName() }) as HTMLInputElement;
    const err = h('div.tg-err', error);
    const swatches = BLOOM_IDS.map((b) => {
      const sw = h(
        `button.tg-bloom${b === bloom ? '.sel' : ''}`,
        { type: 'button', style: `--bc:${BLOOM_INFO[b].css}`, 'aria-label': BLOOM_INFO[b].name },
        h('i'),
        h('b', BLOOM_INFO[b].name),
        h('span', BLOOM_INFO[b].line),
      );
      sw.addEventListener('click', () => {
        bloom = b;
        swatches.forEach((s) => s.classList.toggle('sel', s === sw));
        audio.sfx('ui_click', { volume: 0.5 });
      });
      return sw;
    });
    const submit = (e?: Event) => {
      e?.preventDefault();
      const n = cleanName(name.value);
      if (!n) return void (err.textContent = 'Please enter your name.');
      if (isProfane(n)) return void (err.textContent = 'Please choose another name.');
      audio.sfx('ui_confirm');
      void this.connect(n, bloom, false);
    };
    this.card(
      'form',
      h('div.tg-kicker', `Class ${this.code} · Story Together`),
      h('h1.tg-jtitle', 'What the Roots Remember'),
      h('p.tg-jlede', 'You’ll play the story on this device. Your classmates will be in the village too — as lanterns. Pick yours.'),
      h(
        'form.tg-jform',
        { onsubmit: submit },
        h('label', 'Your name'),
        name,
        h('label', 'Your lantern'),
        h('div.tg-blooms', ...swatches),
        err,
        h('button.btn.primary.big', { type: 'submit' }, 'Join the class'),
      ),
      h('p.tg-jfoot', 'Headphones help. Your progress is saved on this device.'),
    );
    setTimeout(() => name.focus(), 60);
  }

  private async connect(name: string, bloom: Bloom, rejoin: boolean) {
    this.view = 'connecting';
    this.card('connecting', h('div.tg-spin', { style: `--bc:${BLOOM_INFO[bloom].css}` }), h('div.tg-jstatus', rejoin ? `Welcome back, ${name}. Finding your class…` : 'Joining your class…'));
    const slow = window.setTimeout(() => {
      if (this.view !== 'connecting' || !this.el) return;
      this.el.querySelector('.tg-jstatus')?.replaceChildren('Waiting for the projector…', h('br'), h('small', `Is room ${this.code} open? You’ll join as soon as it is.`));
    }, 7000);
    this.offs.push(() => clearTimeout(slow));
    let c: TogetherClient;
    try {
      c = await joinTogether(this.code, name, bloom);
    } catch (e) {
      console.warn('[together] join failed', e);
      clearTimeout(slow);
      return this.form('Couldn’t reach the class. Check your connection and try again.');
    }
    if (this.gone) return;
    this.attach(c);
    const ready = () => {
      if (c.status !== 'joined' || !c.snap) return false;
      clearTimeout(slow);
      if (c.mem.started || c.mem.finished || c.phase === 'reveal') this.room(c);
      else if (c.phase === 'story') this.startStory(c);
      else this.lobby(c);
      return true;
    };
    if (!ready()) {
      const off = c.events.on((e) => {
        if ((e.k === 'status' || e.k === 'snap') && this.view === 'connecting' && ready()) off();
      });
      this.offs.push(off);
    }
  }

  /** follow the class while on this screen */
  private attach(c: TogetherClient) {
    this.offs.push(
      c.events.on((e) => {
        if (this.gone) return;
        if (e.k === 'snap') this.onSnap(c, e.s);
        else if (e.k === 'phase' && e.phase === 'story' && this.view === 'lobby' && !this.playing) this.startStory(c);
        else if (e.k === 'status' && e.status === 'kicked') this.ended('The host removed you from this class.', 'Your story is still saved on this device.');
        else if (e.k === 'bye') this.ended('Your teacher has ended the class.', 'Thank you for walking the story together.');
      }),
    );
  }

  /** the class games and the class sky, for while there's nothing else to do */
  private playCard(c: TogetherClient, title: string) {
    if (!c.opts.moments) return null;
    const board = gameBoard(c, (g) => void this.play(c, g), { compact: true }), sky = skyCard(c);
    this.coming.push(board.stop, sky.stop);
    return h('div.tg-jplay', h('h3', title), board.el, sky.el);
  }

  private async play(c: TogetherClient, g: PlayGame) {
    if (this.playing) return;
    this.playing = true;
    this.el?.classList.add('away');
    try {
      await playWithClass(c, g);
    } finally {
      this.playing = false;
      if (!this.gone) {
        this.el?.classList.remove('away');
        // the story may have begun, or the reveal, while they were playing
        if (this.view === 'lobby' && c.phase === 'story') this.startStory(c);
        else if (c.snap) this.onSnap(c, c.snap);
      }
    }
  }

  private lobby(c: TogetherClient) {
    this.view = 'lobby';
    const me = h('span.tg-chip.me', { style: `--bc:${BLOOM_INFO[c.bloom].css}` }, h('i'), h('span', c.name));
    this.card(
      'lobby',
      h('div.tg-kicker', `Class ${c.code} · Story Together`),
      h('h1.tg-jtitle', 'You’re in.'),
      h('div.tg-jme', 'Your lantern', me),
      h('p.tg-jlede', 'The story begins when your teacher starts it — on every device at once.'),
      h('div.tg-jroster', { 'data-k': 'roster' }),
      this.playCard(c, 'While you wait'),
      h('div.tg-jtip', h('b', 'In the story'), ...(input.isTouch
        ? [' Walk up to a classmate’s lantern and tap to greet them, or tap your class badge at any time for things to do together. All of it is optional.']
        : [' Walk up to a classmate’s lantern and press ', h('kbd', 'E'), ' to greet them, or press ', h('kbd', 'G'), ' at any time for things to do together. All of it is optional.'])),
      h('button.tg-link', { onclick: () => { endTogether(true); this.form(); } }, 'Not you? Change name'),
    );
    if (c.snap) this.onSnap(c, c.snap);
  }

  private startStory(c: TogetherClient) {
    if (this.starting) return;
    this.starting = true;
    audio.sfx('round_start', { volume: 0.6 });
    const opening = c.opts.opening;
    const fresh = !c.mem.started;
    c.markStarted();
    if (!fresh) {
      // answered at the roots before they left: straight back to waiting with the class, not through the question again
      const ch = c.savedChapter(), council = ch === 3 && storyState.step === 'council' && c.opts.outcome === 'class';
      return void app.go('story', council ? { chapter: ch, step: 'council' } : { chapter: ch });
    }
    if (opening) {
      resetStory();
      void app.go('opening', { then: 'story' });
    } else void app.go('story', { chapter: 0, newGame: true });
  }

  // ------------------------------------------------------------------ the class waiting room
  private room(c: TogetherClient) {
    this.view = 'room';
    const fin = c.mem.finished;
    const ending = c.mem.ending;
    const me = h('span.tg-chip.me', { style: `--bc:${BLOOM_INFO[c.bloom].css}` }, h('i'), h('span', c.name));
    const ch = c.savedChapter();
    const status = fin
      ? ending === 'fall'
        ? 'You reached the end. For you, the Mother Tree fell.'
        : ending === 'restraint'
          ? 'You reached the end. For you, the Mother Tree still stands.'
          : 'You reached the end of the story.'
      : c.mem.started
        ? `Your story is paused at Chapter ${ROMAN[ch]} — ${CHAPTER_NAMES[ch]}.`
        : 'Your story hasn’t begun yet.';
    const back = !fin && c.phase !== 'lobby'
      ? h('button.btn.primary.big', { onclick: () => { audio.sfx('ui_confirm'); this.starting = false; this.startStory(c); } }, c.mem.started ? 'Return to the story' : 'Begin the story')
      : null;
    const leave = h('button.btn.ghost', 'Leave the class');
    let armedT = 0;
    leave.addEventListener('click', () => {
      if (!leave.classList.contains('armed')) {
        leave.classList.add('armed');
        leave.textContent = 'Click again to leave';
        armedT = window.setTimeout(() => {
          leave.classList.remove('armed');
          leave.textContent = 'Leave the class';
        }, 3500);
        return;
      }
      clearTimeout(armedT);
      endTogether(true);
      void app.go('menu');
    });
    this.card(
      'room',
      h('div.tg-kicker', `Class ${c.code} · Story Together`),
      h('h1.tg-jtitle', fin ? 'The roots remember.' : 'The class'),
      h('div.tg-jme', me),
      h('p.tg-jstatusline', status),
      back,
      h('div.tg-jprog', { 'data-k': 'prog' }),
      h('div.tg-jfeed', { 'data-k': 'feed' }),
      h('div.tg-jwait', { 'data-k': 'wait' }),
      this.playCard(c, fin ? 'While the others finish' : 'With your class'),
      h('div.tg-jactions', leave),
    );
    if (c.snap) this.onSnap(c, c.snap);
  }

  private onSnap(c: TogetherClient, s: TSnap) {
    if (!this.el) return;
    if (this.view === 'lobby') {
      const others = s.roster.filter((r) => r[0] !== c.id);
      const el = this.el.querySelector<HTMLElement>('[data-k="roster"]');
      const sig = others.map((r) => r[0] + r[1] + r[2] + r[9]).join('|');
      if (el && el.dataset.sig !== sig) {
        el.dataset.sig = sig;
        el.replaceChildren(
          h('div.tg-jcount', others.length ? `${others.length} ${others.length === 1 ? 'classmate' : 'classmates'} here` : 'You’re the first one here.'),
          h('div.tg-chips', ...others.slice(0, 40).map((r) => h(`span.tg-chip${r[9] ? '' : '.off'}`, { style: `--bc:${BLOOM_INFO[r[2]].css}` }, h('i'), h('span', r[1])))),
        );
      }
      return;
    }
    if (this.view !== 'room') return;
    // the reveal takes over the room
    if (s.phase === 'reveal' && s.revealData && !this.playing) {
      if (!this.reveal || this.revealAt !== s.reveal) {
        this.reveal?.dispose();
        this.revealAt = s.reveal;
        this.el.classList.add('revealing');
        this.reveal = new RevealView(this.el, s.revealData, s.reveal, () => c.hostNow(), s.lights, { sky: () => c.sky.values() });
      }
    } else if (this.reveal) {
      this.reveal.dispose();
      this.reveal = null;
      this.el.classList.remove('revealing');
    }
    const prog = this.el.querySelector<HTMLElement>('[data-k="prog"]');
    if (prog) {
      const cols = [...ROMAN.map((r, i) => ({ ch: i, label: r })), { ch: CH_DONE, label: '✦' }];
      prog.replaceChildren(
        ...cols.map((col) => {
          const n = s.roster.filter((r) => (col.ch === CH_DONE ? r[3] >= CH_DONE : r[3] === col.ch)).length;
          const mine = (col.ch === CH_DONE && c.mem.finished) || (!c.mem.finished && c.mem.started && col.ch === c.savedChapter());
          return h(`div.tg-jcol${n ? '.on' : ''}${mine ? '.mine' : ''}`, h('b', String(n)), h('span', col.label));
        }),
      );
    }
    const feed = this.el.querySelector<HTMLElement>('[data-k="feed"]');
    const lines = s.feed.slice(-4);
    if (feed && feed.dataset.sig !== lines.join('\n')) {
      feed.dataset.sig = lines.join('\n');
      feed.replaceChildren(...lines.map((t) => h('div.tg-f', t)));
    }
    const wait = this.el.querySelector<HTMLElement>('[data-k="wait"]');
    if (wait) {
      const still = s.roster.filter((r) => r[3] >= 0 && r[3] < CH_DONE && r[9]).length;
      const ready = s.roster.filter((r) => r[3] === CH_LOBBY).length;
      wait.textContent =
        s.phase === 'reveal'
          ? ''
          : c.mem.finished
            ? still
              ? `${still} still playing. When your teacher is ready, the class reveal will play here.`
              : 'Everyone has finished. The class reveal will play here when your teacher starts it.'
            : ready
              ? `${ready} getting ready.`
              : '';
    }
  }

  private ended(title: string, sub: string) {
    this.view = 'ended';
    this.reveal?.dispose();
    this.reveal = null;
    this.card('ended', h('h1.tg-jtitle', title), h('p.tg-jlede', sub), h('button.btn.primary', { onclick: () => app.go('menu') }, 'Back to the menu'));
  }

  private card(kind: string, ...children: (Node | string | null)[]) {
    if (!this.el) return;
    this.reveal?.dispose();
    this.reveal = null;
    this.el.classList.remove('revealing');
    this.live.splice(0).forEach((f) => f());
    this.live = this.coming.splice(0);
    const card = h(`div.tg-jcard.panel.${kind}`, ...children.filter((x): x is Node | string => x !== null));
    this.el.replaceChildren(card);
    requestAnimationFrame(() => card.classList.add('in'));
  }

  unmount() {
    this.gone = true;
    this.live.splice(0).forEach((f) => f());
    this.offs.forEach((f) => f());
    this.offs = [];
    this.reveal?.dispose();
    this.reveal = null;
  }
}
