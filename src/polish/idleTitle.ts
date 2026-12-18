// IDLE TITLE. Leave the main menu alone for a minute and it steps aside: the camera keeps drifting
// around the Mother Tree while lines from the story come and go. Made for a projector while a class
// comes in. Any key, click, touch or controller button brings the menu back (and does nothing else).
// Settings → Game → Idle title screen.
import { app } from '../app';
import { bus } from '../core/events';
import { h } from '../ui/dom';
import { listPads } from './padPlay';
import { prefs } from './prefs';
import { anyLayerOpen, openLayer, type Layer } from './ui/layer';

const AFTER = 60_000;
const HOLD = 9500;

// Owen MacDonald's lines, as the game's narration uses them. None give away the ending.
const LINES = [
  'The morning light arrived before the sun.',
  'The elders said it remembered every hand that had ever touched it.',
  'My heart had never been particularly strong.',
  'Those tunnels were sealed for a reason.',
  'Just because something grows quickly doesn’t mean it can sustain itself.',
  'For the first time, I wondered what else it could do.',
  'Be careful what you ask of it.',
];

let last = performance.now();
let layer: Layer | null = null;

function busy() {
  return app.current !== 'menu' || document.hidden || anyLayerOpen() || !!document.querySelector('.join-modal, #boot:not(.gone)');
}

function open() {
  const line = h('p.wp-idle-line');
  const opened = performance.now();
  layer = openLayer({
    className: 'wp-idle',
    z: 87,
    onKey: () => (close(), true),
    onClose: () => {
      layer = null;
      last = performance.now();
      document.body.classList.remove('wtr-idle');
    },
  });
  document.body.classList.add('wtr-idle');
  const title = h('div.wp-idle-title', h('small', 'A bio-punk dystopia'), h('h2', 'What the Roots Remember'), h('span', 'from the short story by Owen MacDonald'));
  layer.el.append(title, line, h('div.wp-idle-hint', 'Press any key'));
  layer.el.addEventListener('pointerdown', close);
  let from: [number, number] | null = null;
  layer.el.addEventListener('pointermove', (e) => {
    from ??= [e.clientX, e.clientY];
    if (performance.now() - opened > 600 && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 8) close();
  });

  // title first, then one line at a time, with the title back after every full round
  const mine = layer;
  const wait = (ms: number) => new Promise<boolean>((r) => window.setTimeout(() => r(layer === mine), ms));
  void (async () => {
    if (!(await wait(60))) return;
    for (;;) {
      title.classList.add('in');
      if (!(await wait(HOLD))) return;
      title.classList.remove('in');
      for (const text of LINES) {
        if (!(await wait(1700))) return;
        line.textContent = text;
        line.classList.add('in');
        if (!(await wait(HOLD))) return;
        line.classList.remove('in');
      }
      if (!(await wait(1700))) return;
    }
  })();
}

function close() {
  layer?.close();
}

export function installIdleTitle() {
  const wake = () => void (last = performance.now());
  for (const ev of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const) window.addEventListener(ev, wake, { passive: true, capture: true });
  bus.on('screen:changed', () => {
    wake();
    close();
  });
  setInterval(() => {
    if (layer) return;
    const padUsed = listPads().some((p) => p.buttons.some((b) => b.pressed) || p.axes.some((a) => Math.abs(a) > 0.35));
    if (padUsed || busy() || !prefs.idleTitle) return wake();
    if (performance.now() - last > AFTER) open();
  }, 500);
}
