// The class layer's HUD inside the story: a small room strip (top right), notices from classmates, the
// "roots remember" echo card after key choices, the gathering panel for shared moments, and a beacon that
// points at a shared moment someone has started.
import * as THREE from 'three';
import { audio } from '../../audio';
import { h } from '../../ui/dom';
import { BLOOM_INFO, type Bloom } from '../blooms';

export interface GatherView {
  title: string;
  place: string;
  /** names of hands on it, in order, with their colours */
  hands: { name: string; bloom: Bloom; me: boolean }[];
  /** seconds left before it lifts on its own (null = waiting for the host) */
  secondsLeft: number | null;
  target: number;
}

export interface CouncilView {
  /** voices in, of the students who can still give one */
  n: number;
  of: number;
  /** seconds until the count closes (null = still open) */
  seconds: number | null;
  /** closing because everybody has answered */
  all: boolean;
}

/** a marker on something in the world, or on the edge of the screen nearest to it */
class Beacon {
  readonly el: HTMLElement;
  private pos: THREE.Vector3 | null = null;
  private readonly v = new THREE.Vector3();
  constructor(cls: string) {
    this.el = h(`div.tg-beacon${cls}`, h('i'), h('span'));
  }
  set(pos: THREE.Vector3 | null, label = '') {
    if (!pos) {
      if (this.pos) this.el.classList.remove('show');
      this.pos = null;
      return;
    }
    this.pos = (this.pos ?? new THREE.Vector3()).copy(pos);
    const s = this.el.querySelector('span')!;
    if (label && s.textContent !== label) s.textContent = label;
  }
  update(camera: THREE.Camera, from: THREE.Vector3, visible: boolean) {
    const p = this.pos;
    if (!p || !visible) {
      this.el.classList.remove('show');
      return;
    }
    const d = p.distanceTo(from);
    this.v.copy(p);
    this.v.y += 3;
    this.v.project(camera);
    const behind = this.v.z > 1;
    let x = behind ? -this.v.x : this.v.x;
    let y = behind ? -1 : this.v.y;
    const m = Math.max(Math.abs(x) / 0.9, Math.abs(y) / 0.82, 1);
    x /= m;
    y /= m;
    this.el.classList.toggle('show', d > 6);
    this.el.classList.toggle('edge', m > 1 || behind);
    this.el.style.transform = `translate(${((x + 1) / 2) * window.innerWidth}px, ${((1 - y) / 2) * window.innerHeight}px)`;
    this.el.dataset.d = `${Math.round(d)} m`;
  }
}

export class ClassHud {
  readonly root: HTMLElement;
  private strip: HTMLElement;
  private stripCode: HTMLElement;
  private stripCount: HTMLElement;
  private stripNear: HTMLElement;
  private stripDo: HTMLElement;
  private netDot: HTMLElement;
  private notices: HTMLElement;
  private echoEl: HTMLElement;
  private echoTimer = 0;
  private gatherEl: HTMLElement;
  private councilEl: HTMLElement;
  private councilKey = '';
  /** someone is waiting at a shared moment · the place this student asked to be shown */
  private beacon = new Beacon('');
  private guide = new Beacon('.guide');
  /** the class badge was pressed */
  onStrip: (() => void) | null = null;
  onLift: (() => void) | null = null;
  onStepAway: (() => void) | null = null;

  constructor(parent: HTMLElement) {
    this.stripCode = h('b');
    this.stripCount = h('span');
    this.stripNear = h('span.near');
    this.netDot = h('i.net');
    this.stripDo = h('span.do', h('span.key', 'G'), h('span', 'Together'));
    this.strip = h('button.tg-strip.ui-interactive', { type: 'button', title: 'Things to do with your class', onclick: () => this.onStrip?.() }, this.netDot, h('span.k', 'Class'), this.stripCode, h('span.sep'), this.stripCount, this.stripNear, this.stripDo);
    this.notices = h('div.tg-notices');
    this.echoEl = h('div.tg-echo');
    this.gatherEl = h('div.tg-gather');
    this.councilEl = h('div.tg-council', { role: 'status', 'aria-live': 'polite' });
    this.root = h('div.tg-hud', this.strip, this.notices, this.echoEl, this.gatherEl, this.councilEl, this.beacon.el, this.guide.el);
    parent.appendChild(this.root);
    document.body.classList.add('tg-on');
  }

  setVisible(v: boolean) {
    this.root.classList.toggle('tg-hidden', !v);
  }

  /** Chapter IV, while the class makes up its mind (the split stays secret until it's decided) */
  showCouncil(v: CouncilView) {
    const left = v.seconds === null ? '' : v.all ? 'Every voice is in.' : `Last voices: ${Math.ceil(v.seconds)} s`;
    const key = `${v.n}/${v.of}/${left}`;
    this.councilEl.classList.add('in');
    if (key === this.councilKey) return;
    this.councilKey = key;
    this.councilEl.classList.toggle('closing', v.seconds !== null);
    const dots = Math.min(40, Math.max(v.of, v.n));
    this.councilEl.replaceChildren(
      h('div.k', 'Voices at the roots'),
      h('div.n', h('b', String(v.n)), h('span', ` of ${Math.max(v.of, v.n)}`)),
      h('div.dots', ...Array.from({ length: dots }, (_, i) => h(`i${i < Math.round((v.n / Math.max(1, v.of, v.n)) * dots) ? '.on' : ''}`))),
      h('div.s', left || 'The count stays secret until it closes.'),
    );
  }
  /** the class is about to decide and this student is still on the way: they can go straight there, or carry on */
  showCall(seconds: number, go: string) {
    const key = `call/${Math.ceil(seconds)}`;
    this.councilEl.classList.add('in', 'closing');
    if (key === this.councilKey) return;
    this.councilKey = key;
    this.councilEl.replaceChildren(h('div.k', 'Your class is deciding'), h('div.n', h('b', String(Math.ceil(seconds))), h('span', ' seconds left')), h('div.s', { html: go }));
  }
  hideCouncil() {
    this.councilKey = '';
    this.councilEl.classList.remove('in');
  }

  setStrip(code: string, together: number, near: number, net: string, games = 0) {
    this.strip.classList.toggle('calling', games > 0);
    this.stripDo.lastElementChild!.textContent = games > 0 ? (games === 1 ? '1 game open' : `${games} games open`) : 'Together';
    this.stripCode.textContent = code;
    this.stripCount.textContent = `${together} playing`;
    this.stripNear.textContent = near > 0 ? `· ${near} nearby` : '';
    this.netDot.dataset.s = net;
    this.strip.classList.add('show');
  }

  /** a short line from the class (greetings, invitations) */
  notice(html: string, opts: { bloom?: Bloom; ms?: number; kind?: 'warm' | 'silver' | 'info' } = {}) {
    const el = h(`div.tg-notice.${opts.kind ?? 'info'}`, { style: opts.bloom ? `--bc:${BLOOM_INFO[opts.bloom].css}` : '' }, h('i'), h('span', { html }));
    this.notices.prepend(el);
    while (this.notices.children.length > 3) this.notices.lastElementChild?.remove();
    requestAnimationFrame(() => el.classList.add('in'));
    setTimeout(() => {
      el.classList.remove('in');
      setTimeout(() => el.remove(), 600);
    }, opts.ms ?? 5200);
  }

  /** "The roots remember…" — how the class chose, right after you did */
  echo(kicker: string, lines: string[], ms = 7500) {
    clearTimeout(this.echoTimer);
    this.echoEl.replaceChildren(h('div.k', kicker), ...lines.map((l, i) => h(i === 0 ? 'div.t' : 'div.s', { html: l })));
    this.echoEl.classList.remove('in');
    void this.echoEl.offsetWidth;
    this.echoEl.classList.add('in');
    audio.sfx('sparkle', { volume: 0.25 });
    this.echoTimer = window.setTimeout(() => this.echoEl.classList.remove('in'), ms);
  }

  showGather(v: GatherView) {
    const dots = Array.from({ length: Math.max(v.target, v.hands.length) }, (_, i) => {
      const hnd = v.hands[i];
      return h(`i.dot${hnd ? '.on' : ''}${hnd?.me ? '.me' : ''}`, { style: hnd ? `--bc:${BLOOM_INFO[hnd.bloom].css}` : '' });
    });
    const who = v.hands.length <= 1 ? 'Only your hands so far.' : `With ${v.hands.filter((x) => !x.me).map((x) => x.name).join(', ')}.`;
    const lift = h('button.btn.primary', { onclick: () => this.onLift?.() }, v.hands.length > 1 ? 'Lift together now' : 'Try alone');
    const away = h('button.btn.ghost', { onclick: () => this.onStepAway?.() }, 'Step away');
    this.gatherEl.replaceChildren(
      h('div.k', v.title),
      h('div.place', v.place),
      h('div.dots', ...dots),
      h('div.who', who),
      h('div.timer', v.secondsLeft === null ? 'Waiting for the class…' : `Lifting in ${Math.max(0, Math.ceil(v.secondsLeft))} s — classmates can still join`),
      h('div.row', away, lift),
      h('div.keys', h('span.key', 'Enter'), ' lift now · ', h('span.key', 'Q'), ' step away'),
    );
    this.gatherEl.classList.add('in');
  }
  hideGather() {
    this.gatherEl.classList.remove('in');
  }

  setBeacon(pos: THREE.Vector3 | null, label = '') {
    this.beacon.set(pos, label);
  }
  setGuide(pos: THREE.Vector3 | null, label = '') {
    this.guide.set(pos, label);
  }

  update(camera: THREE.Camera, from: THREE.Vector3, visible: boolean) {
    this.beacon.update(camera, from, visible);
    this.guide.update(camera, from, visible);
  }

  dispose() {
    clearTimeout(this.echoTimer);
    this.root.remove();
    document.body.classList.remove('tg-on');
  }
}
