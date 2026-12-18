// "Ring earned" notification: slides in at the top centre, draws its rings outward, then leaves.
// Queued one at a time, and held back during the boot screen, the opening cinematic and photo mode.
// A burst (e.g. catching up an old save) shows the first ring, then one summary for the rest.
import { app } from '../../app';
import { audio } from '../../audio';
import { h } from '../../ui/dom';
import { prefs } from '../prefs';
import { TONE_COLORS, type RingDef } from './data';
import { rings, ringsBus } from './rings';

interface Pending {
  ring: RingDef;
  /** how many rings the player had right after earning this one */
  n: number;
}
const queue: Pending[] = [];
let showing = false;
let shownThisBurst = 0;
let waitTimer = 0;

function blocked() {
  const boot = document.getElementById('boot');
  if (boot && !boot.classList.contains('gone')) return true;
  if (app.current === 'opening') return true;
  if (document.body.classList.contains('wtr-photo')) return true;
  return document.hidden;
}

export function ringIcon(color: string, earned = true, size = 44) {
  const circles = [5, 9.5, 14, 18.5]
    .map((r, i) => `<circle cx="22" cy="22" r="${r}" style="--d:${(i * 0.12 + 0.15).toFixed(2)}s;--len:${(2 * Math.PI * r).toFixed(1)}"/>`)
    .join('');
  return h('div.wp-ring-ico', {
    style: `--c:${color};width:${size}px;height:${size}px`,
    class: earned ? 'earned' : '',
    html: `<svg viewBox="0 0 44 44">${circles}<circle class="pith" cx="22" cy="22" r="2.2"/></svg>`,
  });
}

async function pump() {
  if (showing) return;
  const ring = queue[0];
  if (!ring) return;
  if (blocked()) {
    if (!waitTimer)
      waitTimer = window.setTimeout(() => {
        waitTimer = 0;
        void pump();
      }, 700);
    return;
  }
  showing = true;
  let el: HTMLElement;
  if (queue.length >= 3 && shownThisBurst > 0) {
    // collapse the rest of a burst into one line
    const rest = queue.splice(0, queue.length);
    const last = rest[rest.length - 1];
    const color = TONE_COLORS[last.ring.tone];
    const names = rest.slice(0, 2).map((p) => p.ring.title);
    const more = rest.length - names.length;
    el = h('div.wp-ring-toast', { style: `--c:${color}`, role: 'status', 'aria-live': 'polite' },
      ringIcon(color),
      h('div.wp-rt-txt',
        h('div.wp-rt-k', `${rest.length} more rings · ${last.n} of ${rings.total()}`),
        h('div.wp-rt-t', 'Your tree has grown'),
        h('div.wp-rt-d', `${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}. See them all under Rings.`),
      ),
    );
  } else {
    queue.shift();
    const color = TONE_COLORS[ring.ring.tone];
    el = h('div.wp-ring-toast', { style: `--c:${color}`, role: 'status', 'aria-live': 'polite' },
      ringIcon(color),
      h('div.wp-rt-txt',
        h('div.wp-rt-k', `Ring earned · ${ring.n} of ${rings.total()}`),
        h('div.wp-rt-t', ring.ring.title),
        h('div.wp-rt-d', ring.ring.desc),
      ),
    );
  }
  shownThisBurst++;
  document.body.appendChild(el);
  try {
    audio.sfx('achievement', { volume: 0.8 });
  } catch {
    /* audio optional */
  }
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  await new Promise((r) => setTimeout(r, 5200));
  el.classList.remove('in');
  el.classList.add('out');
  await new Promise((r) => setTimeout(r, 650));
  el.remove();
  showing = false;
  if (queue.length) setTimeout(pump, 350);
  else shownThisBurst = 0;
}

export function installRingToasts() {
  ringsBus.on('earned', ({ ring }) => {
    if (!prefs.ringToasts) return;
    queue.push({ ring, n: rings.count() });
    void pump();
  });
}
