// Unified input: keyboard, mouse (pointer lock), touch (virtual stick + look drag), gamepad.
// Gameplay code reads `input.move`, `input.look`, and `input.pressed('interact')` once per frame.
import * as THREE from 'three';

export type Action = 'interact' | 'jump' | 'sprint' | 'pause' | 'skip' | 'codex' | 'confirm' | 'back';

const KEYMAP: Record<string, Action> = {
  KeyE: 'interact',
  KeyF: 'interact',
  Space: 'jump',
  ShiftLeft: 'sprint',
  ShiftRight: 'sprint',
  Escape: 'pause',
  KeyP: 'pause',
  Enter: 'confirm',
  Tab: 'codex',
  KeyC: 'codex',
  Backspace: 'back',
};

/**
 * Touch-first device (iPad, phone). A laptop that merely HAS a touchscreen is not one: it must keep mouse look and
 * keyboard hints. iPadOS can claim to be a Mac, so that case is checked by its touch points.
 */
function touchFirst(): boolean {
  const points = navigator.maxTouchPoints || ('ontouchstart' in window ? 1 : 0);
  if (!points) return false;
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod|Android/.test(ua) || (/Macintosh/.test(ua) && points > 1)) return true;
  return window.matchMedia?.('(pointer: coarse)').matches ?? true;
}

class Input {
  /** -1..1 strafe (x) and forward (y) */
  readonly move = new THREE.Vector2();
  /** accumulated look delta in pixels since last frame (consumed by endFrame) */
  readonly look = new THREE.Vector2();
  readonly keys = new Set<string>();
  private down = new Set<Action>();
  private justDown = new Set<Action>();
  private justUp = new Set<Action>();
  pointerLocked = false;
  isTouch = touchFirst();
  /** set by UI when a modal/dialogue owns input */
  enabled = true;
  mouseSensitivity = 0.0022;
  invertY = false;
  private touchMove = new THREE.Vector2();
  private touchStickId: number | null = null;
  private touchStickOrigin = new THREE.Vector2();
  private touchLookId: number | null = null;
  private touchLookLast = new THREE.Vector2();
  private stickEl: HTMLDivElement | null = null;
  private stickKnob: HTMLDivElement | null = null;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if (e.code === 'Tab') e.preventDefault();
      if (!this.keys.has(e.code)) {
        const a = KEYMAP[e.code];
        if (a) this.press(a);
      }
      this.keys.add(e.code);
      if (e.code === 'Space' && this.enabled) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      const a = KEYMAP[e.code];
      if (a) this.release(a);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      for (const a of [...this.down]) this.release(a);
    });
    window.addEventListener('mousemove', (e) => {
      if (this.pointerLocked) this.look.x += e.movementX, (this.look.y += e.movementY);
    });
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement != null;
    });
    window.addEventListener('mousedown', (e) => {
      if (e.button === 0 && this.pointerLocked) this.press('interact');
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.release('interact');
    });
    this.bindTouch();
  }

  press(a: Action) {
    if (!this.down.has(a)) this.justDown.add(a);
    this.down.add(a);
  }
  release(a: Action) {
    if (this.down.has(a)) this.justUp.add(a);
    this.down.delete(a);
  }
  /** true only on the frame the action went down */
  pressed(a: Action) {
    return this.enabled && this.justDown.has(a);
  }
  held(a: Action) {
    return this.enabled && this.down.has(a);
  }
  released(a: Action) {
    return this.justUp.has(a);
  }

  /** Call once per frame BEFORE gameplay reads input. */
  poll() {
    const k = this.keys;
    let x = 0,
      y = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) y += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    x += this.touchMove.x;
    y += this.touchMove.y;
    // gamepad
    const pads = navigator.getGamepads?.() ?? [];
    for (const p of pads) {
      if (!p) continue;
      const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : v);
      x += dz(p.axes[0] ?? 0);
      y -= dz(p.axes[1] ?? 0);
      this.look.x += dz(p.axes[2] ?? 0) * 14;
      this.look.y += dz(p.axes[3] ?? 0) * 14;
      const btn = (i: number, a: Action) => (p.buttons[i]?.pressed ? this.press(a) : this.down.has(a) && this.release(a));
      btn(0, 'jump');
      btn(2, 'interact');
      btn(10, 'sprint');
      btn(9, 'pause');
    }
    this.move.set(x, y);
    if (this.move.lengthSq() > 1) this.move.normalize();
    if (!this.enabled) this.move.set(0, 0);
  }

  /** Call once per frame AFTER gameplay has read input. */
  endFrame() {
    this.justDown.clear();
    this.justUp.clear();
    this.look.set(0, 0);
  }

  requestPointerLock(el: HTMLElement = document.body) {
    if (this.isTouch) return;
    try {
      const r = el.requestPointerLock() as unknown as Promise<void> | undefined;
      r?.catch?.(() => {});
    } catch {
      /* ignore */
    }
  }
  exitPointerLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Show/hide the on-screen joystick for touch devices. */
  setTouchControls(visible: boolean) {
    if (!this.isTouch) return;
    if (!this.stickEl) {
      this.stickEl = document.createElement('div');
      this.stickEl.className = 'touch-stick';
      this.stickKnob = document.createElement('div');
      this.stickKnob.className = 'touch-stick-knob';
      this.stickEl.appendChild(this.stickKnob);
      document.body.appendChild(this.stickEl);
    }
    this.stickEl.style.display = visible ? 'block' : 'none';
  }

  private bindTouch() {
    const opts = { passive: false } as AddEventListenerOptions;
    window.addEventListener(
      'touchstart',
      (e) => {
        if (!this.stickEl || this.stickEl.style.display === 'none') return;
        for (const t of Array.from(e.changedTouches)) {
          const target = t.target as HTMLElement;
          if (target.closest('button, .ui-interactive')) continue;
          if (t.clientX < window.innerWidth * 0.45 && this.touchStickId === null) {
            this.touchStickId = t.identifier;
            this.touchStickOrigin.set(t.clientX, t.clientY);
            this.stickEl.style.left = `${t.clientX - 60}px`;
            this.stickEl.style.top = `${t.clientY - 60}px`;
            this.stickEl.classList.add('active');
          } else if (this.touchLookId === null) {
            this.touchLookId = t.identifier;
            this.touchLookLast.set(t.clientX, t.clientY);
          }
        }
      },
      opts,
    );
    window.addEventListener(
      'touchmove',
      (e) => {
        for (const t of Array.from(e.changedTouches)) {
          if (t.identifier === this.touchStickId) {
            const dx = t.clientX - this.touchStickOrigin.x;
            const dy = t.clientY - this.touchStickOrigin.y;
            const len = Math.min(50, Math.hypot(dx, dy));
            const ang = Math.atan2(dy, dx);
            this.touchMove.set((Math.cos(ang) * len) / 50, (-Math.sin(ang) * len) / 50);
            if (this.stickKnob) this.stickKnob.style.transform = `translate(${Math.cos(ang) * len}px, ${Math.sin(ang) * len}px)`;
            e.preventDefault();
          } else if (t.identifier === this.touchLookId) {
            this.look.x += (t.clientX - this.touchLookLast.x) * 1.6;
            this.look.y += (t.clientY - this.touchLookLast.y) * 1.6;
            this.touchLookLast.set(t.clientX, t.clientY);
            e.preventDefault();
          }
        }
      },
      opts,
    );
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.touchStickId) {
          this.touchStickId = null;
          this.touchMove.set(0, 0);
          if (this.stickKnob) this.stickKnob.style.transform = '';
          if (this.stickEl) {
            // back to its resting place (the stylesheet's), so it never parks on top of the HUD
            this.stickEl.classList.remove('active');
            this.stickEl.style.left = this.stickEl.style.top = '';
          }
        } else if (t.identifier === this.touchLookId) this.touchLookId = null;
      }
    };
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
  }
}

export const input = new Input();
