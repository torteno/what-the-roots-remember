// AUTO-ADVANCE: dialogue moves on by itself after a comfortable time to read each line. With
// read-aloud on, each line waits for the voice to finish instead. Choices always wait for the player.
// Useful for players who find pressing through dialogue tiring, and for a presenter who wants the
// story to play while they talk. Settings → Accessibility → Reading.
//
// It works the way a click on the dialogue box does: it sets the Dialogue's own "clicked" flag
// (src/story/dialogue/Dialogue.ts) once the line is fully typed, so the story's flow is unchanged.
import { app } from '../app';
import { h } from '../ui/dom';
import { isSpeaking } from './narrator';
import { prefs, prefsBus, type AutoPace } from './prefs';

const PACE: Record<AutoPace, number> = { slow: 1.45, normal: 1, fast: 0.68 };
/** pause after the voice finishes, before moving on */
const AFTER_VOICE = 0.7;

let timer: number | undefined;
let key: unknown = null; // the line being waited on (the Dialogue's pending resolver)
let typedAt = 0;
let voiced = false;
let voiceEnd = 0;
let pill: HTMLElement | null = null;
let fill: HTMLElement | null = null;

export function readingTime(text: string) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1.5, 0.9 + words * 0.3) * PACE[prefs.autoPace];
}

function ensurePill(d: any) {
  const box: HTMLElement | null = d?.el?.querySelector?.('.sx-dlg-box') ?? null;
  if (!box) return null;
  if (!pill || pill.parentElement !== box) {
    fill = h('i');
    pill = h('div.wp-auto', { 'aria-hidden': 'true' }, h('span', 'Auto'), h('b', fill));
    box.appendChild(pill);
  }
  return pill;
}

function show(on: boolean, k = 0, waiting = false) {
  if (!pill) return;
  pill.classList.toggle('on', on);
  pill.classList.toggle('voice', waiting);
  if (fill) fill.style.transform = `scaleX(${Math.max(0, Math.min(1, k))})`;
}

function reset() {
  key = null;
  typedAt = 0;
  voiced = false;
  voiceEnd = 0;
}

function tick() {
  if (!prefs.autoAdvance || app.current !== 'story') {
    show(false);
    reset();
    return;
  }
  const s = (window as any).__story;
  const d = s?.dlg;
  if (!d) return;
  ensurePill(d);
  // only a typed-out line that is waiting for "next"; never a choice, never while paused
  if (!d.active || s.paused || d.resolveChoice || !d.resolveLine || typeof d.full !== 'string') {
    show(false);
    reset();
    return;
  }
  if (d.resolveLine !== key) {
    reset();
    key = d.resolveLine;
  }
  if (d.typing) {
    show(true, 0);
    return;
  }
  const now = performance.now();
  if (!typedAt) typedAt = now;
  if (prefs.narrate && isSpeaking()) {
    voiced = true;
    voiceEnd = now;
    show(true, 0, true);
    return;
  }
  const need = voiced ? AFTER_VOICE : readingTime(d.full);
  const since = (now - (voiced ? voiceEnd : typedAt)) / 1000;
  show(true, since / need);
  if (since >= need) {
    d.clicked = true; // exactly what a click on the dialogue box does
    key = null;
    typedAt = 0;
  }
}

export function installAutoAdvance() {
  clearInterval(timer);
  timer = window.setInterval(tick, 100);
  prefsBus.on('changed', ({ key: k }) => {
    if (k === 'autoAdvance' || k === 'all') tick();
  });
}
