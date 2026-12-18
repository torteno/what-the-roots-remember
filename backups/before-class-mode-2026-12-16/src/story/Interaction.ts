// Proximity / look-at interactables with on-screen prompts (keyboard E, click while locked, tap on touch).
// Supports instant and hold-to-use interactions (progress ring), plus 3D markers for signposting.
import * as THREE from 'three';
import { audio } from '../audio';
import { input } from '../core/input';
import { h } from '../ui/dom';
import { prompt } from '../ui/overlay';
import type { PlayerController } from './player/PlayerController';

export interface Interactable {
  id: string;
  label: string;
  /** world position (or getter for moving things like NPCs) */
  pos: THREE.Vector3 | (() => THREE.Vector3);
  radius?: number;
  /** if set, the interaction needs E held for this many seconds */
  hold?: number;
  /** called every frame while holding (dt) — e.g. raise BPM while prying */
  onHoldTick?: (dt: number, progress: number) => void;
  enabled?: () => boolean;
  onInteract: () => void | Promise<void>;
  /** remove after use */
  once?: boolean;
  /** show a floating marker (dot) when within this distance (0 = never) */
  markerRange?: number;
  /** marker style: 'talk' (speech), 'use' (diamond) */
  icon?: 'talk' | 'use' | 'look';
  /** higher wins ties */
  priority?: number;
}

export class Interaction {
  private items = new Map<string, Interactable>();
  current: Interactable | null = null;
  busy = false;
  enabled = true;
  private holdT = 0;
  private holdEl: HTMLElement;
  private tapBtn: HTMLElement;
  private tapPressed = false;
  private tapHeld = false;
  private markerLayer: HTMLElement;
  private markers = new Map<string, HTMLElement>();
  private readonly v = new THREE.Vector3();
  private readonly camFwd = new THREE.Vector3();

  constructor(
    private player: PlayerController,
    hudRoot: HTMLElement,
  ) {
    this.holdEl = h('div.sx-hold', h('div.sx-hold-fill'));
    this.tapBtn = h('button.sx-tap.ui-interactive', { type: 'button' }, h('span.sx-tap-key', 'Tap'), h('span.sx-tap-label', ''));
    const down = (e: Event) => {
      e.preventDefault();
      this.tapPressed = true;
      this.tapHeld = true;
    };
    const up = () => (this.tapHeld = false);
    this.tapBtn.addEventListener('pointerdown', down);
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) this.tapBtn.addEventListener(ev, up);
    this.tapBtn.addEventListener('contextmenu', (e) => e.preventDefault()); // long press = hold, not a menu
    this.markerLayer = h('div.sx-markers');
    hudRoot.append(this.markerLayer, this.holdEl, this.tapBtn);
  }

  add(it: Interactable): () => void {
    this.items.set(it.id, it);
    return () => this.remove(it.id);
  }
  remove(id: string) {
    this.items.delete(id);
    const m = this.markers.get(id);
    if (m) {
      m.remove();
      this.markers.delete(id);
    }
    if (this.current?.id === id) this.setCurrent(null);
  }
  has(id: string) {
    return this.items.has(id);
  }
  clear() {
    for (const id of [...this.items.keys()]) this.remove(id);
  }

  private posOf(it: Interactable) {
    return typeof it.pos === 'function' ? it.pos() : it.pos;
  }

  private setCurrent(it: Interactable | null) {
    if (it === this.current) return;
    this.current = it;
    this.holdT = 0;
    this.holdEl.classList.remove('show');
    if (it) {
      // touch: the round button carries the label, so a second prompt in mid-screen would only be in the way
      if (!input.isTouch) prompt.show('E', it.hold ? `Hold — ${it.label}` : it.label);
      this.tapBtn.querySelector('.sx-tap-key')!.textContent = it.hold ? 'Hold' : 'Tap';
      this.tapBtn.querySelector('.sx-tap-label')!.textContent = it.label;
      this.tapBtn.classList.toggle('show', input.isTouch);
    } else {
      prompt.hide();
      this.tapBtn.classList.remove('show');
      this.tapHeld = false; // a finger still down must not start the next hold
    }
  }

  update(dt: number, camera: THREE.Camera, active: boolean) {
    const canUse = active && this.enabled && !this.busy && this.player.control;
    // pick best candidate
    let best: Interactable | null = null;
    let bestScore = Infinity;
    const pp = this.player.pos;
    camera.getWorldDirection(this.camFwd);
    for (const it of this.items.values()) {
      if (it.enabled && !it.enabled()) continue;
      const p = this.posOf(it);
      const r = it.radius ?? 2.4;
      const dx = p.x - pp.x,
        dz = p.z - pp.z;
      const d = Math.hypot(dx, dz);
      if (d > r || Math.abs(p.y - pp.y) > 3.2) continue;
      // prefer things in front of the camera
      const facing = d > 0.01 ? (dx * this.camFwd.x + dz * this.camFwd.z) / (d * Math.hypot(this.camFwd.x, this.camFwd.z) || 1) : 1;
      const score = d / r - facing * 0.35 - (it.priority ?? 0) * 0.5;
      if (score < bestScore) (bestScore = score), (best = it);
    }
    this.setCurrent(canUse ? best : null);

    const cur = this.current;
    if (cur && canUse) {
      const pressed = input.pressed('interact') || this.tapPressed;
      const held = input.held('interact') || this.tapHeld;
      if (cur.hold) {
        if (held) {
          this.holdT += dt;
          const k = Math.min(1, this.holdT / cur.hold);
          cur.onHoldTick?.(dt, k);
          this.holdEl.classList.add('show');
          (this.holdEl.firstElementChild as HTMLElement).style.width = `${k * 100}%`;
          if (k >= 1) this.fire(cur);
        } else {
          this.holdEl.classList.remove('show');
        }
      } else if (pressed) this.fire(cur);
    }
    this.tapPressed = false;
    this.updateMarkers(camera, active);
  }

  /** run an interactable programmatically (debug / fallbacks) */
  trigger(id: string) {
    const it = this.items.get(id);
    if (it) this.fire(it);
  }

  private fire(it: Interactable) {
    this.busy = true;
    this.holdT = 0;
    this.holdEl.classList.remove('show');
    if (it.once) this.remove(it.id);
    this.setCurrent(null);
    audio.sfx('ui_confirm', { volume: 0.35 });
    Promise.resolve()
      .then(() => it.onInteract())
      .catch((e) => {
        if (!(e instanceof Error && e.message === 'story:cancelled')) console.error('[story] interaction failed', e);
      })
      .finally(() => {
        this.busy = false;
      });
  }

  private updateMarkers(camera: THREE.Camera, active: boolean) {
    const w = window.innerWidth,
      hgt = window.innerHeight;
    const seen = new Set<string>();
    if (active && this.enabled && !this.busy) {
      for (const it of this.items.values()) {
        const range = it.markerRange ?? 26;
        if (range <= 0) continue;
        if (it.enabled && !it.enabled()) continue;
        const p = this.posOf(it);
        const d = p.distanceTo(this.player.pos);
        if (d > range || d < 1.2) continue;
        this.v.copy(p);
        this.v.y += it.icon === 'talk' ? 2.3 : 0.9;
        this.v.project(camera);
        if (this.v.z > 1 || Math.abs(this.v.x) > 1.05 || Math.abs(this.v.y) > 1.05) continue;
        let el = this.markers.get(it.id);
        if (!el) {
          el = h(`div.sx-marker.${it.icon ?? 'use'}`, h('i'));
          this.markerLayer.appendChild(el);
          this.markers.set(it.id, el);
        }
        seen.add(it.id);
        const near = this.current?.id === it.id;
        el.style.transform = `translate(${((this.v.x + 1) / 2) * w}px, ${((1 - this.v.y) / 2) * hgt}px)`;
        el.style.opacity = String(near ? 0 : Math.min(1, (range - d) / 8) * 0.9);
      }
    }
    for (const [id, el] of this.markers) if (!seen.has(id)) el.style.opacity = '0';
  }

  dispose() {
    this.clear();
    prompt.hide();
    this.holdEl.remove();
    this.tapBtn.remove();
    this.markerLayer.remove();
  }
}
