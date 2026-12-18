// Story HUD: heart widget (bottom-left), Prosperity vs Forest bars, tutorial hints, objective waypoint,
// hold-to-skip ring and control hints. Objective text uses the shared overlay `objective`.
import * as THREE from 'three';
import { input } from '../../core/input';
import { clamp } from '../../core/math';
import { h } from '../../ui/dom';
import { objective } from '../../ui/overlay';
import type { Heart } from '../player/Heart';

const HEART_PATH = 'M12 21s-7.5-4.6-10-9.3C.4 8.4 2.2 4.5 5.9 4.1c2.2-.2 3.6.9 4.6 2.3.3.4.9.4 1.1 0 1-1.4 2.4-2.5 4.6-2.3 3.7.4 5.5 4.3 3.9 7.6C19.5 16.4 12 21 12 21z';

export class Hud {
  readonly root: HTMLElement;
  private heartEl: HTMLElement;
  private heartIcon: HTMLElement;
  private bpmEl: HTMLElement;
  private ecg: HTMLCanvasElement;
  private ecgCtx: CanvasRenderingContext2D;
  private ecgX = 0;
  private ecgLastY = 18;
  private barsEl: HTMLElement;
  private prospFill: HTMLElement;
  private forestFill: HTMLElement;
  private prospVal: HTMLElement;
  private hintEl: HTMLElement;
  private hintTimer = 0;
  private wayEl: HTMLElement;
  private wayDist: HTMLElement;
  private skipEl: HTMLElement;
  private controlsEl: HTMLElement;
  /** touch only: run toggle + pause button */
  private runBtn: HTMLElement | null = null;
  private pauseBtn: HTMLElement | null = null;
  private runOn = false;
  private runIdle = 0;
  private travelTap = false;
  private waypoint: THREE.Vector3 | null = null;
  private waypointLabel = '';
  private readonly v = new THREE.Vector3();
  private shownBars = false;
  private beatScale = 1;
  visible = true;

  constructor(parent: HTMLElement) {
    this.heartIcon = h('div.sx-heart-icon', { html: `<svg viewBox="0 0 24 24"><path d="${HEART_PATH}"/></svg>` });
    this.bpmEl = h('span.sx-bpm-num', '72');
    this.ecg = h('canvas.sx-ecg', { width: 132, height: 36 }) as HTMLCanvasElement;
    this.ecgCtx = this.ecg.getContext('2d')!;
    this.heartEl = h('div.sx-heart', this.heartIcon, h('div.sx-heart-read', h('div', this.bpmEl, h('span.sx-bpm-unit', 'BPM')), this.ecg));

    this.prospFill = h('i');
    this.forestFill = h('i');
    this.prospVal = h('span.sx-bar-val', '');
    this.barsEl = h('div.sx-bars',
      h('div.sx-bar.prosperity', h('div.sx-bar-label', 'Village Prosperity', this.prospVal), h('div.sx-bar-track', this.prospFill)),
      h('div.sx-bar.forest', h('div.sx-bar-label', 'Forest'), h('div.sx-bar-track', this.forestFill)),
    );
    this.hintEl = h('div.sx-hint');
    this.wayDist = h('span.sx-way-dist');
    this.wayEl = h('div.sx-way', h('i'), this.wayDist);
    this.skipEl = h('div.sx-skip', h('div.sx-skip-ring', { html: '<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15"/><circle class="p" cx="18" cy="18" r="15"/></svg>' }), h('span', input.isTouch ? 'Hold to skip' : 'Hold SPACE to skip'));
    this.controlsEl = h('div.sx-controls');
    this.root = h('div.sx-hud', this.heartEl, this.barsEl, this.hintEl, this.wayEl, this.skipEl, this.controlsEl);
    if (input.isTouch) this.buildTouch();
    parent.appendChild(this.root);
  }

  // ---------------------------------------------------------------- touch buttons
  private buildTouch() {
    this.root.classList.add('sx-touch');
    this.runBtn = h('button.sx-run.ui-interactive', { type: 'button', 'aria-label': 'Run', 'aria-pressed': 'false' }, 'Run');
    this.pauseBtn = h('button.sx-pausebtn.ui-interactive', { type: 'button', 'aria-label': 'Pause' }, h('i'), h('i'));
    this.runBtn.addEventListener('pointerdown', (e) => (e.preventDefault(), this.setRun(!this.runOn)));
    this.pauseBtn.addEventListener('click', () => (input.press('pause'), input.release('pause')));
    this.hintEl.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-travel]')) this.travelTap = true;
    });
    this.root.append(this.runBtn, this.pauseBtn);
  }
  private setRun(on: boolean) {
    if (this.runOn === on) return;
    this.runOn = on;
    this.runIdle = 0;
    this.runBtn?.classList.toggle('on', on);
    this.runBtn?.setAttribute('aria-pressed', String(on));
    if (!on) input.release('sprint');
  }
  /** once per frame on touch devices: show the buttons only when they do something; running stops when the thumb rests */
  updateTouch(dt: number, gameplay: boolean, canSprint: boolean) {
    if (!this.runBtn || !this.pauseBtn) return;
    this.pauseBtn.classList.toggle('show', gameplay);
    document.body.classList.toggle('sx-nostick', !gameplay); // the resting joystick must not cover dialogue or cutscenes
    this.runBtn.classList.toggle('show', gameplay && canSprint);
    if (!this.runOn) return;
    this.runIdle = input.move.lengthSq() < 0.02 ? this.runIdle + dt : 0;
    if (!gameplay || !canSprint || this.runIdle > 1.5) this.setRun(false);
    else input.press('sprint');
  }
  /** true once after the player tapped "Take me there" */
  takeTravelTap() {
    const t = this.travelTap;
    this.travelTap = false;
    return t;
  }
  get hintShowing() {
    return this.hintTimer > 0;
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.root.classList.toggle('sx-hidden', !v);
    if (!v) objective.set(null);
    else if (this.objText) objective.set(this.objText);
  }

  // ---------------------------------------------------------------- objective
  private objText: string | null = null;
  setObjective(text: string | null, target?: THREE.Vector3 | null, label = '') {
    this.objText = text;
    if (this.visible) objective.set(text);
    this.waypoint = target ? target.clone() : null;
    this.waypointLabel = label;
  }
  setWaypoint(target: THREE.Vector3 | null, label?: string) {
    this.waypoint = target ? target.clone() : null;
    if (label !== undefined) this.waypointLabel = label;
  }

  // ---------------------------------------------------------------- hints
  hint(html: string, seconds = 6) {
    this.hintEl.innerHTML = html;
    this.hintEl.classList.add('show');
    this.hintTimer = seconds;
  }
  clearHint() {
    this.hintEl.classList.remove('show');
    this.hintTimer = 0;
  }

  /** persistent control legend (bottom-right) */
  setControls(items: [string, string][] | null) {
    if (!items || input.isTouch) {
      this.controlsEl.classList.remove('show');
      return;
    }
    this.controlsEl.replaceChildren(...items.map(([k, l]) => h('div', h('span.key', k), h('span', l))));
    this.controlsEl.classList.add('show');
  }

  // ---------------------------------------------------------------- heart
  setHeartVisible(v: boolean) {
    this.heartEl.classList.toggle('show', v);
  }

  // ---------------------------------------------------------------- bars
  setBars(prosperity: number | null, forest = 100) {
    if (prosperity === null) {
      this.barsEl.classList.remove('show');
      this.shownBars = false;
      return;
    }
    this.barsEl.classList.add('show');
    this.shownBars = true;
    this.prospFill.style.width = `${clamp(prosperity / 100) * 100}%`;
    this.forestFill.style.width = `${clamp(forest / 100) * 100}%`;
    this.prospVal.textContent = `${Math.round(prosperity)}`;
    this.barsEl.classList.toggle('dying', forest < 45);
  }
  pulseBar(which: 'prosperity' | 'forest') {
    const el = this.barsEl.querySelector(`.${which}`);
    el?.classList.remove('pulse');
    void (el as HTMLElement | null)?.offsetWidth;
    el?.classList.add('pulse');
  }

  // ---------------------------------------------------------------- skip
  showSkip(on: boolean) {
    this.skipEl.classList.toggle('show', on);
    if (!on) this.setSkip(0);
  }
  setSkip(k: number) {
    const c = this.skipEl.querySelector('circle.p') as SVGCircleElement | null;
    if (c) c.style.strokeDashoffset = String(94.25 * (1 - clamp(k)));
  }
  get skipElement() {
    return this.skipEl;
  }

  // ---------------------------------------------------------------- frame
  update(dt: number, realDt: number, heart: Heart, camera: THREE.Camera, playerPos: THREE.Vector3) {
    if (this.hintTimer > 0) {
      this.hintTimer -= realDt;
      if (this.hintTimer <= 0) this.hintEl.classList.remove('show');
    }
    // heart widget
    const bpm = Math.round(heart.bpm);
    if (this.bpmEl.textContent !== String(bpm)) this.bpmEl.textContent = String(bpm);
    const state = heart.cured ? 'cured' : heart.bpm >= 165 ? 'critical' : heart.bpm >= 130 ? 'stress' : heart.bpm >= 105 ? 'elevated' : 'calm';
    if (this.heartEl.dataset.state !== state) this.heartEl.dataset.state = state;
    if (heart.beat) this.beatScale = 1.22;
    this.beatScale += (1 - this.beatScale) * Math.min(1, realDt * 9);
    this.heartIcon.style.transform = `scale(${this.beatScale.toFixed(3)})`;
    this.drawEcg(realDt, heart);

    // waypoint
    if (this.waypoint && this.visible) {
      this.v.copy(this.waypoint);
      this.v.y += 1.2;
      const d = Math.round(this.waypoint.distanceTo(playerPos));
      this.v.project(camera);
      const w = window.innerWidth,
        hh = window.innerHeight;
      let x = this.v.x,
        y = this.v.y;
      const behind = this.v.z > 1;
      if (behind) (x = -x), (y = -1);
      const off = behind || Math.abs(x) > 0.92 || Math.abs(y) > 0.88;
      if (off) {
        const m = Math.max(Math.abs(x) / 0.92, Math.abs(y) / 0.88, 1e-3);
        x /= m;
        y /= m;
      }
      this.wayEl.classList.toggle('show', d > 3);
      this.wayEl.classList.toggle('edge', off);
      this.wayEl.style.transform = `translate(${((x + 1) / 2) * w}px, ${((1 - y) / 2) * hh}px)`;
      this.wayDist.textContent = `${this.waypointLabel ? this.waypointLabel + ' · ' : ''}${d} m`;
    } else this.wayEl.classList.remove('show');
  }

  private drawEcg(dt: number, heart: Heart) {
    const c = this.ecgCtx,
      W = this.ecg.width,
      H = this.ecg.height;
    const speed = 60; // px per second
    const steps = Math.max(1, Math.round(dt * speed));
    const color = heart.cured ? '#a5f3fc' : heart.bpm >= 130 ? '#ff6b6b' : '#c9b5ff';
    for (let i = 0; i < steps; i++) {
      this.ecgX = (this.ecgX + 1) % W;
      c.clearRect(this.ecgX, 0, 6, H);
      // waveform from phase
      const p = (heart.phase + (i / steps) * dt * (heart.bpm / 60)) % 1;
      let y = 0;
      if (p < 0.06) y = -Math.sin((p / 0.06) * Math.PI) * 3;
      else if (p < 0.1) y = 0;
      else if (p < 0.13) y = ((p - 0.1) / 0.03) * 4;
      else if (p < 0.17) y = 4 - ((p - 0.13) / 0.04) * 20;
      else if (p < 0.21) y = -16 + ((p - 0.17) / 0.04) * 22;
      else if (p < 0.24) y = 6 - ((p - 0.21) / 0.03) * 6;
      else if (p > 0.38 && p < 0.52) y = -Math.sin(((p - 0.38) / 0.14) * Math.PI) * 4;
      const yy = H / 2 + y * 0.8;
      c.strokeStyle = color;
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(this.ecgX - 1, this.ecgLastY);
      c.lineTo(this.ecgX, yy);
      c.stroke();
      this.ecgLastY = yy;
    }
  }

  dispose() {
    document.body.classList.remove('sx-nostick');
    objective.set(null);
    this.root.remove();
  }
}
