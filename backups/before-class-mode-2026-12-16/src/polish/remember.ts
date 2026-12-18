// "The roots will remember that." A quiet note at the left edge after a choice that matters, so the
// player knows it counted. Which choices count is set in journal/choices.ts (memorable: true).
// Off in Settings → Game → "Choice notes".
import { audio } from '../audio';
import { bus } from '../core/events';
import { h } from '../ui/dom';
import { MEMORABLE } from './journal/choices';
import { prefs } from './prefs';

let el: HTMLElement | null = null;
let hideTimer: number | undefined;
let removeTimer: number | undefined;

function glyph() {
  // three growth rings drawing themselves around a seed
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 40 40');
  svg.setAttribute('class', 'wp-rem-glyph');
  svg.setAttribute('aria-hidden', 'true');
  [6, 11, 16].forEach((r, i) => {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '20');
    c.setAttribute('cy', '20');
    c.setAttribute('r', String(r));
    c.style.setProperty('--i', String(i));
    svg.appendChild(c);
  });
  const dot = document.createElementNS(ns, 'circle');
  dot.setAttribute('cx', '20');
  dot.setAttribute('cy', '20');
  dot.setAttribute('r', '2.2');
  dot.setAttribute('class', 'seed');
  svg.appendChild(dot);
  return svg;
}

export function showRemember(text = 'The roots will remember that.') {
  clearTimeout(hideTimer);
  clearTimeout(removeTimer);
  el?.remove();
  el = h('div.wp-remember', { role: 'status', 'aria-live': 'polite' }, glyph(), h('span', text));
  document.body.appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el?.classList.add('in')));
  audio.sfx('shimmer', { volume: 0.22 });
  const mine = el;
  hideTimer = window.setTimeout(() => {
    mine.classList.remove('in');
    mine.classList.add('out');
    removeTimer = window.setTimeout(() => mine.remove(), 900);
  }, 3600);
}

export function installRemember() {
  bus.on('story:choice', ({ id }) => {
    if (!prefs.choiceNotes || !MEMORABLE.has(id)) return;
    // after the choice buttons have faded, so the note reads as the consequence
    window.setTimeout(() => showRemember(), 420);
  });
  bus.on('screen:changed', () => {
    el?.remove();
    el = null;
  });
}
