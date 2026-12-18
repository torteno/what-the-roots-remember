// Controller support for every menu. In gameplay the core input system reads the gamepad itself; this
// only runs when a menu, the pause screen or one of the polish overlays is up.
//
// Two ways of driving a screen:
//  - "keys":  the screen already has full keyboard navigation (Settings, Rings, Chapter Select,
//             Help), so the pad sends it arrow keys, Enter, Escape and Q/E.
//  - "focus": everything else (main menu, pause menu, Codex, Credits, Join). The pad moves a focus
//             ring between buttons by screen position, A clicks, B goes back, the right stick scrolls.
//  - "choices": dialogue choices during the story (otherwise only keys 1-3 or a click). The d-pad
//             picks one and A confirms on release, so the same press never also reaches the story
//             as "next line" (the core input maps A to jump/advance).
//  - "boot":  the start screen. A or Start presses Begin.
//  - "skip":  the opening film. Holding A holds its skip key.
import { app } from '../app';
import { bus } from '../core/events';
import { getStory } from './storyHooks';
import { listPads } from './padPlay';
import { topLayer } from './ui/layer';

type Dir = 'up' | 'down' | 'left' | 'right';
type Mode = 'off' | 'keys' | 'focus' | 'choices' | 'boot' | 'skip';

const KEY_FOR: Record<Dir, string> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const FOCUSABLE =
  'button:not([disabled]), a[href], [role="button"], [role="tab"], input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])';

let running = false;
let prev: boolean[] = [];
let held: { dir: Dir; next: number } | null = null;
let focused: HTMLElement | null = null;
let choiceArmed = false;

function isVisible(el: HTMLElement) {
  return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
}

function mode(): Mode {
  if (document.hidden) return 'off';
  const b = document.body.classList;
  if (b.contains('wtr-photo')) return 'off'; // photo mode reads the pad itself
  const boot = document.getElementById('boot');
  if (boot && !boot.classList.contains('gone')) return boot.querySelector('.gate.show') ? 'boot' : 'off';
  if (topLayer()) return 'keys';
  const set = document.querySelector<HTMLElement>('.wp-set');
  if (set && isVisible(set)) return 'keys';
  const cur = app.current;
  if (cur === 'opening') return 'skip';
  if (!cur || cur === 'join') return 'off';
  if (cur === 'story') {
    const s = getStory();
    if (s?.paused) return 'focus';
    return choiceButtons().length ? 'choices' : 'off';
  }
  if (cur === 'host' || cur === 'solo-grove') return 'off'; // live grove screens: leave them alone
  return 'focus';
}

function choiceButtons(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.sx-dlg.choosing .sx-choice')).filter(isVisible);
}

function stepChoice(dir: Dir) {
  const c = choiceButtons();
  if (!c.length) return;
  const i = focused ? c.indexOf(focused) : -1;
  if (i < 0) return setFocus(c[0]);
  const d = dir === 'up' || dir === 'left' ? -1 : 1;
  setFocus(c[Math.max(0, Math.min(c.length - 1, i + d))]);
}

// ------------------------------------------------------------------------------- key synthesis

function sendKey(key: string, code: string) {
  const init: KeyboardEventInit = { key, code, bubbles: true, cancelable: true, composed: true };
  const down = new KeyboardEvent('keydown', init);
  document.body.dispatchEvent(down);
  document.body.dispatchEvent(new KeyboardEvent('keyup', init));
  return down.defaultPrevented;
}

// ------------------------------------------------------------------------------ spatial focus

function hitTestable(el: HTMLElement, r: DOMRect) {
  const x = Math.min(window.innerWidth - 1, Math.max(0, r.left + r.width / 2));
  const y = Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2));
  const onScreen = r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
  if (onScreen) {
    const hit = document.elementFromPoint(x, y) as HTMLElement | null;
    return !!hit && (hit === el || el.contains(hit) || hit.contains(el));
  }
  // scrolled out of view: allowed if it lives in a scroll box that is itself reachable
  const box = scrollParent(el);
  if (!box) return false;
  const br = box.getBoundingClientRect();
  const hit = document.elementFromPoint(br.left + br.width / 2, br.top + Math.min(br.height / 2, 40));
  return !!hit && box.contains(hit);
}

function candidates(): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE))) {
    if (el.closest('#boot, .fps, [aria-hidden="true"], [inert]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    if (getComputedStyle(el).visibility === 'hidden') continue;
    if (hitTestable(el, r)) out.push(el);
  }
  return out;
}

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (/(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 4) return p;
  }
  return null;
}

function biggestScroller(): HTMLElement | null {
  let best: HTMLElement | null = null;
  let area = 0;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('#ui *, .wp-layer *'))) {
    if (el.scrollHeight <= el.clientHeight + 4) continue;
    const s = getComputedStyle(el);
    if (!/(auto|scroll)/.test(s.overflowY)) continue;
    const r = el.getBoundingClientRect();
    const a = r.width * r.height;
    if (a > area) {
      area = a;
      best = el;
    }
  }
  return best;
}

function setFocus(el: HTMLElement | null) {
  if (focused && focused !== el) focused.classList.remove('wp-gp-focus');
  focused = el;
  if (!el) return;
  el.classList.add('wp-gp-focus');
  document.documentElement.classList.add('wtr-pad');
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  el.dispatchEvent(new MouseEvent('mouseenter')); // menus highlight on hover
}

function initialFocus(c: HTMLElement[]): HTMLElement | null {
  const pref = c.find((el) => el.classList.contains('sel')) ?? c.find((el) => el.classList.contains('primary'));
  if (pref) return pref;
  return [...c].sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    return Math.abs(ra.top - rb.top) > 8 ? ra.top - rb.top : ra.left - rb.left;
  })[0] ?? null;
}

function ensureFocus(c: HTMLElement[]) {
  if (focused && c.includes(focused) && document.contains(focused)) return focused;
  setFocus(initialFocus(c));
  return null; // the first press only places the ring
}

function overlap(a0: number, a1: number, b0: number, b1: number) {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

function move(dir: Dir) {
  const c = candidates();
  if (!c.length) return;
  const cur = ensureFocus(c);
  if (!cur) return;

  // sliders and dropdowns take left/right
  if ((dir === 'left' || dir === 'right') && cur instanceof HTMLInputElement && cur.type === 'range') {
    dir === 'right' ? cur.stepUp() : cur.stepDown();
    cur.dispatchEvent(new Event('input', { bubbles: true }));
    cur.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  if ((dir === 'left' || dir === 'right') && cur instanceof HTMLSelectElement) {
    const n = cur.options.length;
    cur.selectedIndex = Math.max(0, Math.min(n - 1, cur.selectedIndex + (dir === 'right' ? 1 : -1)));
    cur.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }

  const fr = cur.getBoundingClientRect();
  const fx = fr.left + fr.width / 2;
  const fy = fr.top + fr.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of c) {
    if (el === cur || el.contains(cur) || cur.contains(el)) continue;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let main: number;
    let cross: number;
    if (dir === 'down' || dir === 'up') {
      if (dir === 'down' ? cy <= fy + 2 : cy >= fy - 2) continue;
      main = Math.max(0, dir === 'down' ? r.top - fr.bottom : fr.top - r.bottom);
      cross = overlap(fr.left, fr.right, r.left, r.right) > 0 ? 0 : Math.min(Math.abs(r.left - fr.right), Math.abs(fr.left - r.right));
      const score = main + cross * 2.5 + Math.abs(cx - fx) * 0.05 + Math.abs(cy - fy) * 0.1;
      if (score < bestScore) (bestScore = score), (best = el);
    } else {
      if (dir === 'right' ? cx <= fx + 2 : cx >= fx - 2) continue;
      main = Math.max(0, dir === 'right' ? r.left - fr.right : fr.left - r.right);
      cross = overlap(fr.top, fr.bottom, r.top, r.bottom) > 0 ? 0 : Math.min(Math.abs(r.top - fr.bottom), Math.abs(fr.top - r.bottom));
      const score = main + cross * 3 + Math.abs(cy - fy) * 0.1 + Math.abs(cx - fx) * 0.05;
      if (score < bestScore) (bestScore = score), (best = el);
    }
  }
  if (best) {
    setFocus(best);
    return;
  }
  // nothing further that way: scroll the list instead
  if (dir === 'up' || dir === 'down') (scrollParent(cur) ?? biggestScroller())?.scrollBy({ top: dir === 'down' ? 140 : -140, behavior: 'smooth' });
}

function activate() {
  const c = candidates();
  if (!c.length) return void sendKey('Enter', 'Enter');
  const cur = ensureFocus(c);
  if (!cur) return;
  if (cur instanceof HTMLInputElement && /^(text|search|email|number|password)$/.test(cur.type)) return cur.focus();
  cur.click();
}

function snapshot() {
  return [app.current, topLayer(), getStory()?.paused, getStory()?.pause?.overlay, document.querySelectorAll('.join-modal, .wp-modal').length].join('|');
}

function back() {
  const before = snapshot();
  if (sendKey('Escape', 'Escape')) return;
  // If nothing reacted to Escape, press the screen's own Back / Close / Cancel button.
  setTimeout(() => {
    if (snapshot() !== before) return;
    const b = candidates().find((el) => /^\s*(←|back\b|close\b|cancel\b|resume\b)/i.test(el.textContent ?? ''));
    b?.click();
  }, 90);
}

// ---------------------------------------------------------------------------------------- loop

function readPad() {
  const pads = listPads();
  const pressed: boolean[] = [];
  let ax = 0;
  let ay = 0;
  let ry = 0;
  let any = false;
  for (const p of pads) {
    any = true;
    p.buttons.forEach((b, i) => (pressed[i] = pressed[i] || b.pressed));
    const dz = (v: number) => (Math.abs(v) < 0.2 ? 0 : v);
    if (Math.abs(dz(p.axes[0] ?? 0)) > Math.abs(ax)) ax = dz(p.axes[0] ?? 0);
    if (Math.abs(dz(p.axes[1] ?? 0)) > Math.abs(ay)) ay = dz(p.axes[1] ?? 0);
    if (Math.abs(dz(p.axes[3] ?? 0)) > Math.abs(ry)) ry = dz(p.axes[3] ?? 0);
  }
  return { any, pressed, ax, ay, ry };
}

/** Keep a keyboard key down for as long as a pad button is, for things you hold. */
const holding = new Set<string>();
function holdKey(on: boolean, key: string, code: string) {
  if (on === holding.has(code)) return;
  on ? holding.add(code) : holding.delete(code);
  document.body.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { key, code, bubbles: true, cancelable: true, composed: true }));
}

/** The start screen says what to press once a controller is there. */
function bootHint() {
  const hint = document.querySelector<HTMLElement>('#boot .gate .hint');
  if (!hint || hint.dataset.wpPad) return;
  hint.dataset.wpPad = '1';
  hint.textContent = `Press A to begin · ${hint.textContent}`;
}

function frame() {
  const pad = readPad();
  if (!pad.any) {
    running = false;
    prev = [];
    holdKey(false, ' ', 'Space');
    holdKey(false, 'h', 'KeyH');
    return;
  }
  requestAnimationFrame(frame);
  const m = mode();
  const last = prev;
  const edge = (i: number) => !!pad.pressed[i] && !last[i];
  const release = (i: number) => !pad.pressed[i] && !!last[i];
  prev = pad.pressed;
  if (pad.pressed.some(Boolean) || pad.ax || pad.ay || pad.ry) document.documentElement.classList.add('wtr-pad');
  holdKey(m === 'skip' && !!pad.pressed[0], ' ', 'Space'); // "Hold A to skip" in the opening
  const story = getStory();
  holdKey(!!story && !story.paused && !story.minigameActive && m === 'off' && !!pad.pressed[3], 'h', 'KeyH'); // "Lost? Hold Y"
  if (m === 'boot') {
    bootHint();
    if (edge(0) || edge(9)) document.getElementById('begin')?.click();
  }
  if (m === 'off' || m === 'boot' || m === 'skip') {
    held = null;
    choiceArmed = false;
    return;
  }
  if (m === 'choices') {
    const c = choiceButtons();
    if (document.documentElement.classList.contains('wtr-pad') && (!focused || !c.includes(focused))) setFocus(c[0] ?? null);
    if (edge(0)) choiceArmed = true;
    if (release(0) && choiceArmed) {
      choiceArmed = false;
      if (focused && c.includes(focused)) focused.click();
    }
  } else choiceArmed = false;

  // direction: d-pad or left stick, with key-repeat
  let dir: Dir | null = null;
  if (pad.pressed[12] || pad.ay < -0.55) dir = 'up';
  else if (pad.pressed[13] || pad.ay > 0.55) dir = 'down';
  else if (pad.pressed[14] || pad.ax < -0.55) dir = 'left';
  else if (pad.pressed[15] || pad.ax > 0.55) dir = 'right';
  const now = performance.now();
  if (!dir) held = null;
  else if (!held || held.dir !== dir) {
    held = { dir, next: now + 380 };
    step(m, dir);
  } else if (now >= held.next) {
    held.next = now + 110;
    step(m, dir);
  }

  if (m === 'choices') return; // only the d-pad and A (above) while a choice is open

  if (edge(0)) m === 'keys' ? sendKey('Enter', 'Enter') : activate();
  if (edge(1)) back();
  if (edge(4)) sendKey('q', 'KeyQ');
  if (edge(5)) sendKey('e', 'KeyE');
  if (edge(8)) sendKey('F1', 'F1');

  // right stick scrolls long pages (Codex entries, credits, the rings list)
  if (pad.ry) {
    const box = (focused && scrollParent(focused)) || biggestScroller();
    box?.scrollBy({ top: pad.ry * 16 });
  }
}

function step(m: Mode, dir: Dir) {
  if (m === 'keys') sendKey(KEY_FOR[dir], KEY_FOR[dir]);
  else if (m === 'choices') stepChoice(dir);
  else move(dir);
}

function start() {
  if (running) return;
  running = true;
  // Don't treat the button that woke the pad as a press, except on the start screen: browsers only
  // reveal a controller on its first press, and there that press means "begin".
  prev = mode() === 'boot' ? [] : readPad().pressed;
  requestAnimationFrame(frame);
}

export function installGamepadNav() {
  if (!('getGamepads' in navigator)) return;
  window.addEventListener('gamepadconnected', start);
  // Some browsers only report a pad after its first button press, with no event when already connected.
  setInterval(() => {
    if (!running && listPads().length) start();
  }, 1500);
  const clear = () => {
    if (!document.documentElement.classList.contains('wtr-pad')) return;
    document.documentElement.classList.remove('wtr-pad');
    focused?.classList.remove('wp-gp-focus');
    focused = null;
  };
  window.addEventListener('mousemove', clear, { passive: true });
  window.addEventListener('pointerdown', clear, { passive: true });
  bus.on('screen:changed', () => {
    focused?.classList.remove('wp-gp-focus');
    focused = null;
  });
}
