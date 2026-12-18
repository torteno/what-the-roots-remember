// Controller support outside the menus: connection notices, button names in on-screen hints, and
// corrections to how sticks and held buttons reach the core input system.
//
// Why the corrections: src/core/input.ts reads the pads one after another and releases an action
// whenever the pad it is looking at isn't pressing it. So with a controller connected, keyboard holds
// (Shift to sprint, hold E) were dropped every frame, and with two pads listed (Steam adds a virtual
// one beside the real one) the idle pad cancelled the one in your hands. Its stick camera also moves a
// fixed step per frame, so it speeds up with the frame rate. installPadPlay() wraps input.poll() and
// input.held() on the instance to correct all three, and adds the one-press sprint and holds. With no
// pad connected and "Press once" off, input behaves exactly as the core wrote it.
import { input, type Action } from '../core/input';
import { save } from '../core/save';
import { toast } from '../ui/overlay';
import { prefs } from './prefs';
import { getStory } from './storyHooks';

type Family = 'xbox' | 'ps';

export function listPads(): Gamepad[] {
  try {
    return (navigator.getGamepads?.() ?? []).filter((p): p is Gamepad => !!p && p.connected !== false);
  } catch {
    return []; // blocked by a permissions policy (e.g. an embedded page)
  }
}

/** "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e …)" -> "Xbox Wireless Controller" */
export function padName(p: Gamepad) {
  return p.id.replace(/\(.*$/, '').replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '').trim().slice(0, 42) || 'Controller';
}

function family(p: Gamepad | undefined): Family {
  return p && /054c|playstation|dualsense|dualshock/i.test(p.id) ? 'ps' : 'xbox';
}

// --------------------------------------------------------------------------- sticks and holds

const PAD_ACTIONS: [number, Action][] = [[0, 'jump'], [2, 'interact'], [10, 'sprint'], [9, 'pause']];

const CORE_DEAD = 0.15; // what src/core/input.ts applies to each axis
const CORE_LOOK = 14; // ...and how many "mouse pixels" it then adds per frame
const DEAD = 0.12;
const YAW_SPEED = 2.7; // radians per second at full tilt
const PITCH_SPEED = 1.75;
const PX = 0.0022; // radians per mouse pixel in PlayerController, before the sensitivity setting

/**
 * The core adds the same camera step every frame, so the stick turns twice as fast at 120 fps as at 60.
 * This returns the step for the time that really passed, with a round dead zone and a soft curve: small
 * tilts aim gently, full tilt turns at a steady speed.
 */
export function stickLook(x: number, y: number, dt: number): [number, number] {
  const m = Math.hypot(x, y);
  if (m <= DEAD) return [0, 0];
  const k = Math.pow((Math.min(1, m) - DEAD) / (1 - DEAD), 1.8);
  const s = (k * dt * prefs.padLook) / (m * PX * (save.settings.mouseSensitivity || 1));
  return [x * s * YAW_SPEED, y * s * PITCH_SPEED];
}

/** Actions kept on by one press (sprint after a stick click; holds when "Press once" is on). */
const latched = new Set<Action>();
let stillFor = 0;
let latchTarget: unknown = null;

function updateLatches(pressedNow: (a: Action) => boolean, byPad: Set<Action>, dt: number) {
  const s = getStory() as any;
  if (!s || s.paused) return latched.clear();
  // sprint: on until you press again or stop moving
  if (pressedNow('sprint') && (prefs.pressOnce || (byPad.has('sprint') && prefs.padSprint === 'click'))) {
    latched.has('sprint') ? latched.delete('sprint') : latched.add('sprint');
    stillFor = 0;
  }
  if (latched.has('sprint')) {
    stillFor = input.move.length() < 0.3 ? stillFor + dt : 0;
    if (stillFor > 0.25) latched.delete('sprint');
  }
  // "Hold — pry the seal": on until it completes, you press again, or you walk away
  const cur = s.interact?.current ?? null;
  if (latched.has('interact') && cur !== latchTarget) latched.delete('interact');
  if (pressedNow('interact') && prefs.pressOnce && cur?.hold) {
    latched.has('interact') ? latched.delete('interact') : latched.add('interact');
    latchTarget = cur;
  }
}

function wrapInput() {
  const core = input as unknown as {
    poll(): void; held(a: Action): boolean; enabled: boolean; down?: Set<Action>; justDown?: Set<Action>; justUp?: Set<Action>;
  };
  const poll = core.poll;
  const held = core.held;
  let padHeld = new Set<Action>();
  let last = performance.now();

  core.held = (a) => held.call(input, a) || (core.enabled && latched.has(a));

  core.poll = () => {
    const t = performance.now();
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    const { down, justDown, justUp } = core;
    const pads = listPads();
    if (!down || !justDown || !justUp) return poll.call(input);
    const before = new Set(down);
    const fresh = new Set(justDown);
    const upBefore = new Set(justUp);
    poll.call(input);

    const now = new Set<Action>();
    const pressed = new Set<Action>(fresh); // went down since the last frame, by key or pad
    if (pads.length || padHeld.size) {
      for (const [i, a] of PAD_ACTIONS) if (pads.some((p) => p.buttons[i]?.pressed)) now.add(a);
      for (const [, a] of PAD_ACTIONS) {
        const keptByOther = before.has(a) && !padHeld.has(a); // a key, the mouse or touch is holding it
        if (now.has(a) && !before.has(a)) pressed.add(a);
        if (now.has(a) || keptByOther) {
          down.add(a);
          if (before.has(a) && !fresh.has(a)) justDown.delete(a); // still held, not pressed again
          if (!upBefore.has(a)) justUp.delete(a);
        } else if (padHeld.has(a) && down.has(a)) {
          down.delete(a); // the pad was unplugged with the button down
          justUp.add(a);
        }
      }
      // an action a key was already holding stays the key's, so letting go of the pad doesn't end it
      padHeld = new Set([...now].filter((a) => padHeld.has(a) || !before.has(a)));

      // swap the core's per-frame camera step for a timed one, from whichever pad is being used
      let best: [number, number] = [0, 0];
      const dz = (v: number) => (Math.abs(v) < CORE_DEAD ? 0 : v);
      for (const p of pads) {
        const x = p.axes[2] ?? 0;
        const y = p.axes[3] ?? 0;
        input.look.x -= dz(x) * CORE_LOOK;
        input.look.y -= dz(y) * CORE_LOOK;
        if (Math.hypot(x, y) > Math.hypot(...best)) best = [x, y];
      }
      const [lx, ly] = stickLook(best[0], best[1], dt);
      input.look.x += lx;
      input.look.y += ly;
    }
    updateLatches((a) => pressed.has(a), now, dt);
  };
}

// -------------------------------------------------------------------------------- button names

const NAMES: Record<string, [xbox: string, ps: string]> = {
  E: ['X', '□'],
  SPACE: ['A', '✕'],
  SHIFT: ['L3', 'L3'],
  H: ['Y', '△'],
  ESC: ['Start', 'Options'],
  WASD: ['Left stick', 'Left stick'],
  MOUSE: ['Right stick', 'Right stick'],
};
const HINT_KEYS = '#prompt .key, .sx-hint .key, .sx-controls .key, .cine-skip .hold .k';
const MOVE_HINT = '<span class="key">Left stick</span> to move · <span class="key">Right stick</span> to look around';

/** Rename the keys in on-screen hints while a controller is in use, and put them back afterwards. */
export function renameHints(on: boolean) {
  const i = family(listPads()[0]) === 'ps' ? 1 : 0;
  // the first movement hint spells out W A S D and the mouse, so the whole line is swapped
  const hint = document.querySelector<HTMLElement>('.sx-hint');
  if (hint && on && /^WASD/.test(hint.textContent ?? '')) {
    hint.dataset.wpKeys = hint.innerHTML;
    hint.innerHTML = MOVE_HINT;
  } else if (hint && !on && hint.dataset.wpKeys && hint.innerHTML === MOVE_HINT) {
    hint.innerHTML = hint.dataset.wpKeys;
    delete hint.dataset.wpKeys;
  }
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(HINT_KEYS))) {
    const text = el.textContent ?? '';
    if (on) {
      const name = NAMES[text.toUpperCase()]?.[i];
      if (!name || el.dataset.wpPad === text) continue;
      el.dataset.wpKey = text;
      el.dataset.wpPad = name;
      el.textContent = name;
    } else if (el.dataset.wpPad) {
      if (text === el.dataset.wpPad) el.textContent = el.dataset.wpKey ?? text;
      delete el.dataset.wpPad;
      delete el.dataset.wpKey;
    }
  }
  // objectives name the key inside a sentence: "Pry open the seal (hold E — ...)", "hold W"
  const obj = document.querySelector<HTMLElement>('#objective .text');
  if (obj) {
    const t = obj.textContent ?? '';
    if (on && /\bhold [EW]\b/.test(t)) {
      obj.dataset.wpKeys = t;
      obj.textContent = obj.dataset.wpPad = t.replace(/\bhold E\b/, `hold ${i ? '□' : 'X'}`).replace(/\bhold W\b/, 'push the left stick up');
    } else if (!on && obj.dataset.wpPad === t) obj.textContent = obj.dataset.wpKeys ?? t;
  }
  const skip = document.querySelector<HTMLElement>('.sx-skip > span');
  if (skip) {
    const t = skip.textContent ?? '';
    if (on) skip.textContent = t.replace('SPACE', i ? '✕' : 'A');
    else if (/^Hold [A✕] to skip$/.test(t)) skip.textContent = 'Hold SPACE to skip';
  }
}

// ------------------------------------------------------------------------------------- install

export function installPadPlay() {
  wrapInput();
  window.addEventListener('gamepadconnected', (e) => toast(`${padName(e.gamepad)} connected`, 'good', '◎'));
  window.addEventListener('gamepaddisconnected', (e) => {
    toast(`${padName(e.gamepad)} disconnected`, 'warn', '◎');
    // don't leave the player walking on their own: pause, the same way Esc does
    const s = getStory() as any;
    if (document.documentElement.classList.contains('wtr-pad') && s?.gameplay && !s.paused) s.setPaused(true);
  });
  let last = false;
  setInterval(() => {
    const on = document.documentElement.classList.contains('wtr-pad') && listPads().length > 0;
    if (on || last) renameHints(on);
    last = on;
    if (prefs.pressOnce) {
      const label = document.querySelector('#prompt .label');
      if (label && /^Hold — /.test(label.textContent ?? '')) label.textContent = label.textContent!.slice(7);
    }
  }, 150);
}
