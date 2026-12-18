// JOIN A GROVE — phones / laptops (?join=CODE). Tiny bundle: no three.js, no world.
// Flow: (code) + name → connecting → house reveal → GroveGame (PlayerView) → council votes → leap → results.
import type { Screen } from '../app';
import { h } from '../ui/dom';
import { AUTOJOIN, PREFILL_NAME } from './flags';
import { cleanName, isProfane, isValidCode, normalizeCode } from './names';
import { forgetRoom, lastName, PlayerClient, playerId, rememberedRoom } from './PlayerClient';
import { PlayerView } from './PlayerView';
import { createTransport } from './transport';
import './phone.css';

export default class JoinScreen implements Screen {
  private root!: HTMLElement;
  private box!: HTMLElement;
  private client: PlayerClient | null = null;
  private view: PlayerView | null = null;
  private code = '';
  private searchTimer = 0;
  private audioMod: Promise<any> | null = null;

  mount(root: HTMLElement, params: Record<string, any> = {}) {
    this.root = root;
    this.code = normalizeCode(String(params.code ?? ''));
    // load audio in the background so the Join tap can unlock it synchronously (iOS needs the gesture)
    this.audioMod = import('../audio').catch(() => null);
    this.box = h('div.join-box');
    root.appendChild(h('div.join', this.box));
    const remembered = isValidCode(this.code) ? rememberedRoom(this.code) : null;
    if (remembered) this.connect(remembered.name, true);
    else if (AUTOJOIN && PREFILL_NAME && isValidCode(this.code)) this.connect(PREFILL_NAME, false);
    else this.renderForm();
    (window as any).__mpJoin = this.debugApi();
  }

  private renderForm(error = '') {
    const needCode = !isValidCode(this.code);
    const codeInput = h('input.code', { maxlength: 4, placeholder: 'CODE', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', value: this.code }) as HTMLInputElement;
    const nameInput = h('input', { maxlength: 16, placeholder: 'Your name', autocomplete: 'nickname', enterkeyhint: 'go', spellcheck: 'false', value: PREFILL_NAME || lastName() }) as HTMLInputElement;
    const err = h('div.err', error);
    const submit = (e?: Event) => {
      e?.preventDefault();
      this.unlockAudio();
      if (needCode) {
        this.code = normalizeCode(codeInput.value);
        if (!isValidCode(this.code)) return void (err.textContent = 'Room codes are 4 letters — look at the projector.');
      }
      const name = cleanName(nameInput.value);
      if (!name) return void (err.textContent = 'Please enter a name.');
      if (isProfane(name)) return void (err.textContent = 'Please choose another name.');
      this.connect(name, false);
    };
    codeInput.addEventListener('input', () => (codeInput.value = normalizeCode(codeInput.value)));
    const form = h(
      'form',
      { onsubmit: submit },
      needCode ? [h('label', 'Room code'), codeInput, h('div', { style: 'height:16px' })] : h('div.join-code', [...this.code].map((c) => h('b', c))),
      h('label', 'Your name'),
      nameInput,
      err,
      h('button.btn.primary', { type: 'submit' }, 'Join the grove'),
    );
    this.box.innerHTML = '';
    this.box.append(
      h('div.join-seed'),
      h('h1', 'The Grove'),
      h('div.by', 'What the Roots Remember · Class Mode'),
      form,
      h('div.hint', 'Everyone shares one Mother Tree on the big screen.', h('br'), 'Keep this page open — your phone is your grove.'),
    );
    setTimeout(() => (needCode ? codeInput : nameInput).focus(), 50);
  }

  private unlockAudio() {
    this.audioMod?.then((m) => m?.audio?.unlock?.().catch?.(() => {})).catch(() => {});
  }

  private renderConnecting(text: string, sub = '') {
    this.box.innerHTML = '';
    this.box.append(
      h('div.join-spin'),
      h('div.status', text),
      h('div.hint', sub),
      h('button.link', { onclick: () => this.reset() }, 'Change name or code'),
    );
  }

  private async connect(name: string, rejoin: boolean) {
    this.renderConnecting(rejoin ? `Welcome back, ${name}…` : `Finding grove ${this.code}…`);
    const id = playerId();
    try {
      const transport = await createTransport(this.code, 'player', id);
      const client = new PlayerClient(transport, this.code, id, name);
      this.client = client;
      client.events.on((e) => {
        if (e.k === 'status' && e.status === 'joined' && !this.view) this.enterGame();
        if (e.k === 'status' && e.status === 'kicked' && !this.view) this.renderConnecting('The host removed you from this grove.');
      });
      await client.start();
      clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => {
        if (!this.view && this.client === client)
          this.renderConnecting(`Still looking for grove ${this.code}…`, 'Check the code on the projector, and that the host has the lobby open. We keep trying.');
      }, 7000);
    } catch (err) {
      console.warn('[join] connect failed', err);
      this.renderForm('Could not reach the grove. Check your connection and try again.');
    }
  }

  private enterGame() {
    clearTimeout(this.searchTimer);
    this.root.innerHTML = '';
    this.view = new PlayerView(this.root, this.client!, {
      endActions: [{ label: 'Leave', onClick: () => this.reset(true) }],
    });
  }

  private reset(leave = false) {
    clearTimeout(this.searchTimer);
    this.view?.destroy();
    this.view = null;
    this.client?.stop();
    this.client = null;
    if (leave) {
      forgetRoom(this.code);
    }
    this.root.innerHTML = '';
    this.box = h('div.join-box');
    this.root.appendChild(h('div.join', this.box));
    this.renderForm();
  }

  /** test hooks for the sandbox / e2e (drive the networked side without touching the 2D game) */
  private debugApi() {
    return {
      state: () => ({ status: this.client?.status, house: this.client?.house, rank: this.client?.rank, phase: this.client?.snap?.phase, day: this.client?.snap?.day, me: this.client?.me }),
      /** pretend the GroveGame scored / infused (the real game reports through the same path) */
      sim: (o: { score?: number; infuse?: boolean }) => {
        const g = this.view?.game as any;
        if (!g || !this.client) return false;
        if (o.score) g.stats.score += o.score;
        if (o.infuse) {
          g.stats.infusions++;
          this.client.infuse(g.stats.infusions, !!this.client.snap?.legal);
        }
        return true;
      },
      vote: (c: 'yes' | 'no') => {
        const v = this.client?.snap?.vote;
        if (v?.open) this.client!.vote(v.id, c);
        return !!v?.open;
      },
      worth: (c: 'yes' | 'no' | 'unsure') => this.client?.worth(c),
    };
  }

  unmount() {
    clearTimeout(this.searchTimer);
    this.view?.destroy();
    this.client?.stop();
    delete (window as any).__mpJoin;
  }
}
