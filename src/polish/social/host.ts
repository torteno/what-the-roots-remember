// CLASS CHAT & EMOTES — the projector. Runs the relay (every line and emote passes through here) and shows the class:
//   lobby   the chat between the QR code and the roster, and emotes rising through the village
//   live    the chat above the presenter's controls; lines and emotes hang above students' lanterns in the overview
//   reveal  only the rising emotes (the reveal owns the screen)
// The teacher sets chat to Open (typed + quick phrases), Phrases (quick phrases only) or Off, turns emotes on or off,
// and hides any line with two clicks. It reads the projector through window.__tgHost and the `.tg-proj` element.
import * as THREE from 'three';
import { getEngine } from '../../core/engine';
import { BLOOM_INFO } from '../../together/blooms';
import { h } from '../../ui/dom';
import { icon } from './icons';
import { SocialRelay, type RosterEntry } from './link';
import { STUCK_PHRASE, type ChatMode, type SMsg } from './protocol';
import { softSfx } from './sound';
import { Bubbles, Stream } from './ui/bubbles';

interface TgHostLike {
  code: string;
  host: { activePlayers(): { id: string; name: string; bloom: RosterEntry['bloom']; online?: boolean }[] };
  projector?: { wisps?: { lightOf?(id: string): THREE.Vector3 | null; pulse?(id: string): void } | null };
}

/** the projector's lanterns are drawn 4.2× life size, their name tags 0.55 × 4.2 m above the light */
const TAG_LIFT = 0.55 * 4.2;

export class HostSocial {
  readonly code: string;
  private relay: SocialRelay;
  private root: HTMLElement;
  private panel: HostPanel;
  private bubbles: Bubbles;
  private stream: Stream;
  private offs: (() => void)[] = [];
  private view = '';
  /** who said each line (so a hidden line also leaves its lantern) */
  private said = new Map<string, { id: string; m: string }>();
  private layoutT = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(private tg: TgHostLike) {
    this.code = tg.code;
    this.relay = new SocialRelay(tg.code, () => tg.host.activePlayers().map((p) => ({ id: p.id, name: p.name, bloom: p.bloom })));
    void this.relay.start().catch((e) => console.warn('[social] relay failed', e));
    this.root = h('div.ws-host-layer');
    document.body.appendChild(this.root);
    this.stream = new Stream(this.root, '.host');
    this.bubbles = new Bubbles(this.root, { lift: 0, liftPx: 34, near: 1, minScale: 1, maxScale: 1, emoteMs: 4200 }, '.host');
    this.panel = new HostPanel(this.root, this.relay);
    this.offs.push(
      this.relay.events.on((e) => {
        if (e.k === 'msg') {
          this.panel.add(e.m, true);
          this.said.set(e.m.mid, { id: e.m.id, m: e.m.m });
          if (this.view === 'story' && this.lantern(e.m.id)) this.bubbles.say(e.m.id, e.m.m, e.m.b, e.m.n);
          softSfx('ui_hover', 0.28, 600);
        } else if (e.k === 'emote') {
          if (this.view === 'story' && this.lantern(e.id)) {
            this.bubbles.emote(e.id, e.e, e.b);
            try {
              this.tg.projector?.wisps?.pulse?.(e.id);
            } catch {
              /* ignore */
            }
          } else this.stream.emote(e.e, e.b, e.n);
          softSfx('sparkle', 0.14, 700);
        } else if (e.k === 'del') {
          this.panel.remove(e.mid);
          const l = this.said.get(e.mid);
          if (l) this.bubbles.unsay(l.id, l.m);
        }
        else if (e.k === 'state') this.panel.setState();
      }),
      getEngine().onUpdate(() => this.update(), 50),
    );
    for (const m of this.relay.hist) this.panel.add(m, false);
    (window as any).__social = { relay: this.relay };
  }

  private lantern(id: string): THREE.Vector3 | null {
    try {
      const p = this.tg.projector?.wisps?.lightOf?.(id);
      return p ? this.tmp.copy(p) : null;
    } catch {
      return null;
    }
  }

  private update() {
    const view = document.querySelector<HTMLElement>('.tg-proj')?.dataset.view ?? 'lobby';
    if (view !== this.view) {
      this.view = view;
      this.root.dataset.view = view;
      this.layoutT = 0;
      if (view !== 'story') this.bubbles.clear();
    }
    if ((this.layoutT -= 1) <= 0) {
      this.layoutT = 20;
      this.layout();
    }
    if (view === 'story') {
      const cam = (getEngine() as unknown as { camera: THREE.Camera }).camera;
      this.bubbles.update(cam, (id) => {
        const p = this.lantern(id);
        return p ? p.add(new THREE.Vector3(0, TAG_LIFT, 0)) : null;
      }, true);
    }
  }

  /** fit around the projector's own panels, wherever they are */
  private layout() {
    const W = window.innerWidth,
      H = window.innerHeight;
    const rect = (sel: string) => {
      const el = document.querySelector<HTMLElement>(sel);
      const r = el?.getBoundingClientRect();
      return r && r.width > 0 ? r : null;
    };
    const p = this.panel.el.style;
    const s = this.stream.root.style;
    if (this.view === 'story') {
      const ctl = rect('.tg-pv-ctl');
      const track = rect('.tg-pv-track');
      const top = Math.max(track ? track.bottom + 18 : 150, 120);
      const bottom = ctl ? H - ctl.top + 14 : 240;
      p.left = '';
      p.right = `${ctl ? W - ctl.right : 26}px`;
      p.width = `${ctl ? Math.max(260, ctl.width) : 300}px`;
      p.bottom = `${bottom}px`;
      p.maxHeight = `${Math.max(140, H - top - bottom)}px`;
      Object.assign(s, { left: '32%', right: '32%', top: '38%', bottom: '150px' });
    } else if (this.view === 'lobby') {
      const join = rect('.tg-pl-join');
      const roster = rect('.tg-pl-roster');
      const title = rect('.tg-pl-title');
      const bar = rect('.tg-pl-bar');
      const left = join ? join.right + 24 : W * 0.3;
      const right = roster ? roster.left - 24 : W * 0.7;
      const width = Math.min(470, right - left);
      const bottom = bar ? H - bar.top + 16 : 110;
      const top = title ? title.bottom + 18 : H * 0.3;
      p.right = '';
      p.left = `${(left + right) / 2 - width / 2}px`;
      p.width = `${width}px`;
      p.bottom = `${bottom}px`;
      p.maxHeight = `${Math.max(150, Math.min(H * 0.42, H - top - bottom))}px`;
      // emotes rise from just above the chat, through the village
      const panelTop = this.panel.el.getBoundingClientRect().top;
      Object.assign(s, { left: `${left}px`, right: `${W - right}px`, top: `${top}px`, bottom: `${Math.max(bottom, H - panelTop + 8)}px` });
    } else {
      Object.assign(s, { left: '12%', right: '12%', top: '30%', bottom: '90px' });
    }
  }

  dispose() {
    this.offs.forEach((f) => f());
    this.offs = [];
    this.relay.stop();
    this.panel.dispose();
    this.bubbles.dispose();
    this.stream.dispose();
    this.root.remove();
    if ((window as any).__social?.relay === this.relay) delete (window as any).__social;
  }
}

// ------------------------------------------------------------------------------------------------ the teacher's panel
class HostPanel {
  readonly el: HTMLElement;
  private log: HTMLElement;
  private empty: HTMLElement;
  private seg: HTMLElement;
  private emo: HTMLButtonElement;

  constructor(
    parent: HTMLElement,
    private relay: SocialRelay,
  ) {
    const modes: [ChatMode, string, string][] = [
      ['open', 'Open', 'Students can type messages and use quick phrases'],
      ['phrases', 'Phrases', 'Quick phrases only — no typing'],
      ['off', 'Off', 'No chat (emotes are set separately)'],
    ];
    this.seg = h(
      'div.ws-seg',
      { role: 'radiogroup', 'aria-label': 'Class chat' },
      ...modes.map(([m, label, title]) =>
        h('button', { type: 'button', role: 'radio', title, 'data-m': m, onclick: () => this.relay.setState({ chat: m }) }, label),
      ),
    );
    this.emo = h('button.ws-emotog', { type: 'button', title: 'Let students send emotes', onclick: () => this.relay.setState({ emotes: !this.relay.state.emotes }) }, h('span', { html: icon('emotes') }), h('span', 'Emotes')) as HTMLButtonElement;
    this.log = h('div.ws-hlog', { role: 'log', 'aria-live': 'polite' });
    this.empty = h('div.ws-hempty');
    this.el = h(
      'section.ws-hpanel',
      h('div.ws-hhead', h('span.ws-title', 'Class chat'), this.seg, this.emo),
      this.log,
      this.empty,
      h('div.ws-hfoot', 'Click a message twice to hide it for everyone.'),
    );
    parent.appendChild(this.el);
    this.setState();
  }

  setState() {
    const s = this.relay.state;
    this.seg.querySelectorAll<HTMLElement>('button').forEach((b) => {
      const on = b.dataset.m === s.chat;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    this.emo.classList.toggle('on', s.emotes);
    this.emo.setAttribute('aria-pressed', s.emotes ? 'true' : 'false');
    this.el.dataset.chat = s.chat;
    this.refreshEmpty();
  }

  private refreshEmpty() {
    const s = this.relay.state;
    const n = this.log.children.length;
    this.empty.textContent = n
      ? ''
      : s.chat === 'off'
        ? 'Chat is off. Students can still send emotes' + (s.emotes ? '.' : ' if you turn them on.')
        : s.chat === 'phrases'
          ? 'Students can send quick phrases like “On my way” or “I’m stuck”.'
          : 'Messages from the class appear here. Rude words, links and phone numbers are filtered.';
    this.el.classList.toggle('has', n > 0);
  }

  add(m: SMsg, fresh: boolean) {
    if (this.log.querySelector(`[data-mid="${CSS.escape(m.mid)}"]`)) return;
    const text = h('span.ws-m', m.m);
    const line = h(
      `div.ws-hline${m.q === STUCK_PHRASE ? '.stuck' : ''}${fresh ? '.fresh' : ''}`,
      { 'data-mid': m.mid, style: `--bc:${BLOOM_INFO[m.b]?.css ?? '#f3c477'}`, title: 'Click twice to hide this message' },
      h('i.ws-dot'),
      h('b.ws-n', m.n),
      text,
    );
    let armed = 0;
    line.addEventListener('click', () => {
      if (line.classList.contains('armed')) {
        clearTimeout(armed);
        this.relay.remove(m.mid);
        return;
      }
      line.classList.add('armed');
      text.textContent = 'Click again to hide this message';
      armed = window.setTimeout(() => {
        line.classList.remove('armed');
        text.textContent = m.m;
      }, 3000);
    });
    this.log.appendChild(line);
    while (this.log.children.length > 40) this.log.firstElementChild?.remove();
    this.log.scrollTop = this.log.scrollHeight;
    this.refreshEmpty();
  }

  remove(mid: string) {
    const el = this.log.querySelector<HTMLElement>(`[data-mid="${CSS.escape(mid)}"]`);
    if (!el) return;
    el.classList.add('out');
    setTimeout(() => {
      el.remove();
      this.refreshEmpty();
    }, 360);
  }

  dispose() {
    this.el.remove();
  }
}
