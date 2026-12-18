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

export class ClassHud {
  readonly root: HTMLElement;
  private strip: HTMLElement;
  private stripCode: HTMLElement;
  private stripCount: HTMLElement;
  private stripNear: HTMLElement;
  private netDot: HTMLElement;
  private notices: HTMLElement;
  private echoEl: HTMLElement;
  private echoTimer = 0;
  private gatherEl: HTMLElement;
  private beacon: HTMLElement;
  private beaconPos: THREE.Vector3 | null = null;
  private readonly v = new THREE.Vector3();
  onLift: (() => void) | null = null;
  onStepAway: (() => void) | null = null;

  constructor(parent: HTMLElement) {
    this.stripCode = h('b');
    this.stripCount = h('span');
    this.stripNear = h('span.near');
    this.netDot = h('i.net');
    this.strip = h('div.tg-strip', this.netDot, h('span.k', 'Class'), this.stripCode, h('span.sep'), this.stripCount, this.stripNear);
    this.notices = h('div.tg-notices');
    this.echoEl = h('div.tg-echo');
    this.gatherEl = h('div.tg-gather');
    this.beacon = h('div.tg-beacon', h('i'), h('span'));
    this.root = h('div.tg-hud', this.strip, this.notices, this.echoEl, this.gatherEl, this.beacon);
    parent.appendChild(this.root);
    document.body.classList.add('tg-on');
  }

  setVisible(v: boolean) {
    this.root.classList.toggle('tg-hidden', !v);
  }

  setStrip(code: string, together: number, near: number, net: string) {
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
    this.beaconPos = pos ? pos.clone() : null;
    if (label) this.beacon.querySelector('span')!.textContent = label;
    if (!pos) this.beacon.classList.remove('show');
  }

  update(camera: THREE.Camera, from: THREE.Vector3, visible: boolean) {
    const p = this.beaconPos;
    if (!p || !visible) {
      this.beacon.classList.remove('show');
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
    this.beacon.classList.toggle('show', d > 6);
    this.beacon.classList.toggle('edge', m > 1 || behind);
    this.beacon.style.transform = `translate(${((x + 1) / 2) * window.innerWidth}px, ${((1 - y) / 2) * window.innerHeight}px)`;
    this.beacon.dataset.d = `${Math.round(d)} m`;
  }

  dispose() {
    clearTimeout(this.echoTimer);
    this.root.remove();
    document.body.classList.remove('tg-on');
  }
}
