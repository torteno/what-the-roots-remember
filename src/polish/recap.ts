// PREVIOUSLY. When you come back to the story part-way through (Continue, or a chapter picked from
// Chapter Select), a few lines in the narrator's voice say what has happened, including what you chose.
// Playing straight from one chapter into the next never shows it. Settings → Game → Story recaps.
//
// It runs over the main menu, before the story screen is created, so no story code is involved. The
// Continue button and its Enter key are caught first, then pressed again once the recap is over.
import { app } from '../app';
import { audio } from '../audio';
import { bus } from '../core/events';
import { save } from '../core/save';
import { CHAPTERS } from '../story/state';
import { h } from '../ui/dom';
import { fade } from '../ui/overlay';
import { readingTime } from './autoAdvance';
import { isSpeaking, speak, stop as stopSpeaking } from './narrator';
import { prefs } from './prefs';
import { anyLayerOpen, openLayer } from './ui/layer';

type Choices = Record<string, string | undefined>;
/** [line, true if it describes something the player chose] */
type Line = [text: string, chosen?: boolean];
/** A line for each value of a choice; nothing when the choice wasn't made (e.g. a presenter's jump). */
const pick = (v: string | undefined, o: Record<string, string>): Line[] => (v !== undefined && o[v] ? [[o[v], true]] : []);

// What happened before each chapter. Only things the chapters themselves show, in the narrator's words.
const BEFORE: Record<string, (c: Choices) => Line[]> = {
  ch2: (c) => [
    ['My heart had never been strong. Violet flowers steadied it, and the healers had so few left that they gave them out by the half petal.'],
    ...pick(c.ration, { took: 'I took my share, though the weaver’s boy had gone a week without.', left: 'I left my share for the weaver’s boy.' }),
    ['“The eastern caves were sealed for a reason,” the Elder told me. “Remember that.”'],
    ...pick(c.ch1_elder, { asked: 'I asked him what reason. He told me to ask the carvings on the old door.', knew: 'I told him I knew. “Knowing is the easy part,” he said.', silent: 'I said nothing, and he went back to his rows.' }),
    ['Then Wren told me a secret: a silver stone in those caves had opened a dead flower overnight. The flower on my own desk was dying.'],
  ],
  ch3: (c) => [
    ['The healers were rationing the violets, and my heart was getting worse.'],
    ['So I broke the seal on the eastern caves. Carved into the stone, again and again, was a great tree, falling.'],
    ...(c.shattered === undefined ? [] : [[Number(c.shattered) > 0 ? 'I chipped the silver from the walls too hard, and some of it shattered in my hands.' : 'I chipped the silver from the walls so carefully that none of it broke.', true] as Line]),
    ['I carried it home. One petal of an ordinary violet steadied me for an hour. I wondered what a silver one would do.'],
  ],
  ch4: (c) => {
    const d = Number(c.dose);
    return [
      [c.dose === undefined || !Number.isFinite(d) ? 'I mixed tungsten dust into the soil.' : d >= 0.6 ? 'I mixed tungsten dust into the soil, and I was not careful with it.' : d <= 0.2 ? 'I mixed tungsten dust into the soil. Only a little.' : 'I mixed tungsten dust into the soil.', c.dose !== undefined],
      ['In three weeks, the flower opened. It should have taken months. I pressed it to my chest, and the pounding eased.'],
      ...pick(c.elder_source, { honest: 'When the Elder asked where I had found the silver, I told him the truth.', defiant: 'When the Elder asked where I had found the silver, I asked him if it mattered.', lie: 'When the Elder asked where I had found the silver, I lied. He knew.' }),
      ['“Just because something grows quickly,” he said, “doesn’t mean it can sustain itself.”'],
      ...pick(c.elder_heart, { spoke: '“Neither can I,” I said.', silent: 'I put a hand to my chest, and said nothing.' }),
      ['I gave silver blooms to the builders, the healers and the children. No more half petals.'],
    ];
  },
  ch5: () => [
    ['The silver flower had steadied my heart. I wondered what it could do for the tree that held up everything.'],
    ['“Be careful what you ask of it,” the Elder said.'],
    ['I wound silver strands around the Mother Tree’s roots, and pressed the flower into them.', true],
    ['Flowers burst from the soil. By evening, the canyon had grown its own stars.'],
    ['Beneath the ground, something groaned. Nobody listened.'],
  ],
  epilogue: (c) => [
    ['I had asked the Mother Tree for more than it offered, and for one evening it gave us everything.'],
    ['For the first time in my life, I ran. I was at the highest platform when the tree began to fall.'],
    [Number(c.leap_attempts) > 1 ? 'I leapt for the branch I had never dared to reach for. It took me more than one try.' : 'I leapt for the branch I had never dared to reach for, and I caught it.', c.leap_attempts !== undefined],
    ['Behind me, the Mother Tree struck the earth.'],
  ],
};

export function recapLines(chapter: number, choices: Choices = save.choices): Line[] {
  return BEFORE[CHAPTERS[chapter]?.id ?? '']?.(choices) ?? [];
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let playing = false;

/** Plays the recap for a chapter and resolves with the screen faded to black. Does nothing for Chapter I. */
export async function playRecap(chapter: number): Promise<void> {
  const lines = recapLines(chapter);
  if (!prefs.recaps || !lines.length || playing) return;
  playing = true;
  const info = CHAPTERS[chapter];
  let skipAll = false;
  let next: (() => void) | null = null;
  const advance = () => next?.();

  const list = h('div.wp-rc-lines', { 'aria-live': 'polite' });
  const ticks = lines.map(() => h('i'));
  const layer = openLayer({
    className: 'wp-recap',
    z: 90,
    onKey: (e) => {
      if (e.repeat) return true;
      if (e.key === 'Escape') {
        skipAll = true;
        advance();
      } else if (!/^(Arrow\w+|Shift|Control|Alt|Meta|Tab|F\d+)$/.test(e.key)) advance();
      return true;
    },
  });
  document.body.classList.add('wtr-recap');
  layer.el.append(
    h('div.wp-rc-col',
      h('div.wp-rc-kick', 'Previously'),
      list,
    ),
    h('div.wp-rc-foot',
      h('div.wp-rc-next', h('span', info.num), h('b', info.title)),
      h('div.wp-rc-ticks', { 'aria-hidden': 'true' }, ...ticks),
      h('div.wp-rc-keys',
        h('span', h('span.key.wp-kb', 'Space'), h('span.key.wp-pad', 'A'), 'next'),
        h('button.wp-rc-skip', { type: 'button', onclick: (e: Event) => { e.stopPropagation(); skipAll = true; advance(); } }, h('span.key.wp-kb', 'Esc'), h('span.key.wp-pad', 'B'), 'skip'),
      ),
    ),
  );
  layer.el.setAttribute('role', 'dialog');
  layer.el.setAttribute('aria-label', 'Story recap');
  layer.el.addEventListener('click', advance);

  try {
    audio.sfx('page_turn', { volume: 0.5 });
    await sleep(650);
    for (let i = 0; i < lines.length && !skipAll; i++) {
      const [text, chosen] = lines[i];
      for (const el of Array.from(list.children)) el.classList.add('past');
      const p = h(`p${chosen ? '.chosen' : ''}`, text);
      list.appendChild(p);
      void p.offsetWidth;
      p.classList.add('in');
      ticks[i].classList.add('on');
      if (chosen) audio.sfx('shimmer', { volume: 0.14 });
      speak(text, { narration: true });
      await waitLine(text, (fn) => (next = fn));
      next = null;
    }
    stopSpeaking();
    layer.el.classList.add('done');
    await fade.to(1, skipAll ? 350 : 700);
  } finally {
    layer.close();
    document.body.classList.remove('wtr-recap');
    playing = false;
  }
}

/** Resolves on a key press, or once the line has had time to be read (or read out). */
function waitLine(text: string, setNext: (fn: () => void) => void) {
  return new Promise<void>((resolve) => {
    const t0 = performance.now();
    const ms = (readingTime(text) + 0.5) * 1000;
    let quietSince = 0;
    const timer = setInterval(() => {
      const t = performance.now();
      if (document.hidden) return;
      if (prefs.narrate && isSpeaking()) return void (quietSince = t);
      if (quietSince ? t - quietSince > 600 : t - t0 > ms) done();
    }, 100);
    const done = () => {
      clearInterval(timer);
      resolve();
    };
    setNext(done);
  });
}

// ------------------------------------------------------------------------------ main menu: Continue

function continueButton(): HTMLElement | null {
  if (app.current !== 'menu') return null;
  const b = Array.from(document.querySelectorAll<HTMLElement>('.menu-item')).find((x) => x.querySelector('.mi-label')?.textContent === 'Continue');
  return b ?? null;
}

let passThrough = false;

async function intercept(btn: HTMLElement) {
  audio.sfx('ui_confirm');
  audio.setScore(null, 2.5);
  try {
    await playRecap(save.chapter);
  } catch (e) {
    console.warn('[polish] recap failed', e);
  }
  // now do what the button does; the menu's own handler fades and opens the story
  passThrough = true; // until the story screen is up, so a second press can't replay the recap
  btn.click();
}

const wanted = () => !passThrough && !playing && prefs.recaps && !anyLayerOpen() && recapLines(save.chapter).length > 0;

export function installRecap() {
  bus.on('screen:changed', () => void (passThrough = false));
  window.addEventListener('click', (e) => {
    const btn = wanted() ? continueButton() : null;
    if (!btn || !btn.contains(e.target as Node)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    void intercept(btn);
  }, true);
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Enter' && e.code !== 'Space') return;
    const btn = wanted() ? continueButton() : null;
    // a focused link elsewhere on the menu (Rings, Journal...) keeps its own Enter
    const t = document.activeElement as HTMLElement | null;
    if (!btn || !btn.classList.contains('sel') || document.querySelector('.join-modal') || (t && t !== btn && t.closest('button, a, input'))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) void intercept(btn);
  }, true);
}
