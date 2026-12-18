// JOINING A CLASS — one entry point for both kinds of room.
//   ?join=CODE (phones, the menu's join box): asks the room what it is. A Grove → the original phone screen, unchanged.
//     A Story Together room → reloads as ?together=CODE so this device builds the full 3D world.
//   ?together=CODE (the projector's QR): name + lantern colour → the class lobby → the story, on this device.
//   { together: true, view: 'room' }: the class waiting room (after the credits, or Quit from the story) — progress,
//     "Return to the story", and the class reveal when the presenter starts it.
// This module stays light (no three.js): phones joining a Grove load it too. The Story Together screens live in
// StudentScreen, loaded only on a full boot.
import type { Screen } from '../app';
import { devQuery } from '../multiplayer/flags';
import { isValidCode, normalizeCode } from '../multiplayer/names';
import { rememberedRoom } from '../multiplayer/PlayerClient';
import { h } from '../ui/dom';
import { probeRoom } from './probe';
import { rememberedTogether } from './TogetherClient';

const lightBoot = () => new URLSearchParams(location.search).has('join');

/** carry the dev/test flags (and a test player id) into the full-boot URL */
function carryQuery() {
  const p = new URLSearchParams(location.search);
  const keep = ['pid', 'name', 'autojoin'];
  let q = devQuery();
  for (const k of keep) if (p.has(k)) q += `&${k}=${encodeURIComponent(p.get(k) || '1')}`;
  return q;
}

export default class ClassJoinScreen implements Screen {
  private inner: Screen | null = null;
  private root!: HTMLElement;
  private offs: (() => void)[] = [];
  private gone = false;
  private code = '';

  async mount(root: HTMLElement, params: Record<string, any> = {}) {
    this.root = root;
    this.code = normalizeCode(String(params.code ?? ''));
    if (params.together) return this.student(params);
    if (!isValidCode(this.code)) return this.codeForm();
    if (rememberedTogether(this.code)) return this.toStory();
    if (rememberedRoom(this.code)) return lightBoot() ? this.grove(params) : location.replace(`${location.pathname}?join=${this.code}${carryQuery()}`);
    return this.find();
  }

  // ================================================================== routing (light boot)
  private async grove(params: Record<string, any>) {
    const { default: GroveJoin } = await import('../multiplayer/JoinScreen');
    if (this.gone) return;
    this.root.replaceChildren();
    this.inner = new GroveJoin();
    await this.inner.mount(this.root, { ...params, code: this.code });
  }

  private toStory() {
    if (lightBoot()) {
      location.replace(`${location.pathname}?together=${this.code}${carryQuery()}`);
      return;
    }
    void this.student({ code: this.code, together: true });
  }

  private async student(params: Record<string, any>) {
    const { default: StudentScreen } = await import('./StudentScreen');
    if (this.gone) return;
    this.root.replaceChildren();
    this.inner = new StudentScreen();
    await this.inner.mount(this.root, params);
  }

  /** ask the room what kind of class it is */
  private find() {
    void import('../multiplayer/phone.css');
    const status = h('div.status', 'Finding your class…');
    const box = h('div.join-box', h('div.join-spin'), h('div.join-code', ...[...this.code].map((c) => h('b', c))), status);
    this.root.replaceChildren(h('div.join', box));
    const probe = probeRoom(this.code);
    const slow = window.setTimeout(() => {
      status.replaceChildren('Still looking for this class…', h('br'), h('small', 'Check the code on the projector — your teacher may not have opened the room yet.'));
      box.appendChild(h('button.btn.ghost', { onclick: () => { probe.cancel(); this.code = ''; this.codeForm(); } }, 'Enter a different code'));
    }, 6000);
    this.offs.push(() => {
      clearTimeout(slow);
      probe.cancel();
    });
    void probe.result.then((kind) => {
      clearTimeout(slow);
      if (this.gone) return;
      if (kind === 'grove') {
        // the Grove's phone screen expects the light boot (no 3D world behind it)
        if (lightBoot()) void this.grove({ code: this.code });
        else location.replace(`${location.pathname}?join=${this.code}${carryQuery()}`);
      }
      else this.toStory();
    });
  }

  private codeForm() {
    void import('../multiplayer/phone.css');
    const input = h('input.code', { maxlength: 4, placeholder: 'CODE', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' }) as HTMLInputElement;
    const err = h('div.err');
    input.addEventListener('input', () => (input.value = normalizeCode(input.value)));
    const form = h(
      'form',
      {
        onsubmit: (e: Event) => {
          e.preventDefault();
          const c = normalizeCode(input.value);
          if (!isValidCode(c)) return void (err.textContent = 'Room codes are 4 letters — look at the projector.');
          this.code = c;
          if (rememberedTogether(c)) this.toStory();
          else this.find();
        },
      },
      h('label', 'Class code'),
      input,
      err,
      h('button.btn.primary', { type: 'submit' }, 'Find my class'),
    );
    this.root.replaceChildren(h('div.join', h('div.join-box', h('div.join-seed'), h('h1', 'Join a class'), h('div.by', 'What the Roots Remember · Class Mode'), form)));
    setTimeout(() => input.focus(), 50);
  }

  async unmount() {
    this.gone = true;
    this.offs.forEach((f) => f());
    this.offs = [];
    const inner = this.inner;
    this.inner = null;
    if (inner) await inner.unmount();
  }
}

