// Full-screen overlay layers for the polish screens (rings, chapter select, photo mode, help).
// A layer sits on top of whatever screen is running without routing away from it, and while it is
// the top layer it owns the keyboard: keys are handled in the capture phase and stopped, so the
// screen underneath (menu navigation, story input) never sees them.
import { input } from '../../core/input';
import { h } from '../../ui/dom';

export interface LayerOpts {
  className?: string;
  /** stacking order (default 88: above HUD + pause menu, below boot/fade/toasts) */
  z?: number;
  /** return true if the key was handled. Escape closes the layer unless handled. */
  onKey?: (e: KeyboardEvent) => boolean | void;
  onKeyUp?: (e: KeyboardEvent) => void;
  /** let unhandled keys through to the page (default false = swallow everything) */
  passThrough?: boolean;
  onClose?: () => void;
}

export interface Layer {
  el: HTMLElement;
  close(): void;
  readonly closed: Promise<void>;
}

const stack: Layer[] = [];

export function topLayer() {
  return stack[stack.length - 1] ?? null;
}
export function anyLayerOpen() {
  return stack.length > 0;
}

export function openLayer(o: LayerOpts = {}): Layer {
  const el = h(`div.wp-layer${o.className ? '.' + o.className.split(' ').join('.') : ''}`, { style: `z-index:${o.z ?? 88}` });
  document.body.appendChild(el);
  let resolve!: () => void;
  const closed = new Promise<void>((r) => (resolve = r));
  let done = false;

  const isTyping = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'range' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
  };
  const onDown = (e: KeyboardEvent) => {
    if (topLayer() !== layer) return;
    if (isTyping(e) && e.key !== 'Escape') return;
    const handled = o.onKey?.(e);
    if (!handled && e.key === 'Escape') {
      e.preventDefault();
      layer.close();
    }
    if (!o.passThrough || handled || e.key === 'Escape') {
      e.stopImmediatePropagation();
      if (handled) e.preventDefault();
    }
  };
  const onUp = (e: KeyboardEvent) => {
    if (topLayer() !== layer) return;
    o.onKeyUp?.(e);
    if (!o.passThrough) e.stopImmediatePropagation();
  };
  window.addEventListener('keydown', onDown, true);
  window.addEventListener('keyup', onUp, true);

  const layer: Layer = {
    el,
    closed,
    close() {
      if (done) return;
      done = true;
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
      const i = stack.indexOf(layer);
      if (i >= 0) stack.splice(i, 1);
      // keys released while we swallowed keyup would otherwise stay "held" in the game's input
      input.keys.clear();
      el.classList.add('out');
      setTimeout(() => el.remove(), 380);
      o.onClose?.();
      resolve();
    },
  };
  stack.push(layer);
  requestAnimationFrame(() => el.classList.add('in'));
  return layer;
}
