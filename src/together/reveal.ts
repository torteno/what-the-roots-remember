// THE CLASS REVEAL — what the class did, told back to it a card at a time. The projector and every student device
// play the same sequence from the same host-clock start time, so the room watches it together. Pure DOM; no 3D.
import { esc, h } from '../ui/dom';
import { BELL_TOTAL, type SkyRow } from './commons';
import { drawClassSky } from './skyArt';
import type { RoundGame } from './fest';
import { GAME_INFO, isPlayGame } from './play/info';
import type { RevealData } from './protocol';

interface Card {
  ms: number;
  kicker: string;
  html: string;
  tone?: 'warm' | 'silver' | 'moss' | 'quiet';
}

/** why they answered as they did (the lines students choose from are in story/places.ts) */
const WHY: Record<string, string> = {
  heal: 'So nobody has to go without again.', works: 'It works. We can all see it working.', brave: 'Being afraid isn’t a reason.', late: 'I’d already started.',
  warned: 'We were warned.', ask: 'It isn’t ours to ask that of it.', slow: 'The slow things are the ones that last.', unsure: 'I don’t know what happens next.',
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const num = (n: number) => `<b class="tg-rv-n">${n}</b>`;

function listNames(names: string[], max = 8) {
  if (!names.length) return '';
  const shown = names.slice(0, max).map(esc);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(', ')} and ${more} more`;
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

function split(a: { n: number; label: string; tone: string }, b: { n: number; label: string; tone: string }) {
  const tot = Math.max(1, a.n + b.n);
  const side = (x: typeof a) =>
    `<div class="tg-rv-side" data-tone="${x.tone}"><div class="tg-rv-big">${x.n}</div><div class="tg-rv-lab">${x.label}</div><div class="tg-rv-bar"><i style="--w:${((x.n / tot) * 100).toFixed(1)}%"></i></div></div>`;
  return `<div class="tg-rv-split">${side(a)}${side(b)}</div>`;
}

/** the sequence for this class (cards with nothing to say are left out) */
export function revealCards(d: RevealData, lights: string[] = []): Card[] {
  const cards: Card[] = [];
  cards.push({
    ms: 6000,
    kicker: 'Your class',
    tone: 'warm',
    html: `<div class="tg-rv-big">${d.players}</div><div class="tg-rv-line">${plural(d.players, 'of you walked the story.', 'of you walked the story together.')}</div>${
      d.finished > 0 ? `<div class="tg-rv-sub">${d.finished === d.players ? 'Every one of you reached the end.' : `${d.finished} reached the end.`}</div>` : ''
    }`,
  });
  if (d.ration.took + d.ration.left > 0)
    cards.push({
      ms: 8000,
      kicker: 'Chapter I · The healers’ table',
      html: `<div class="tg-rv-q">The last basket of violet. The weaver’s boy hadn’t had any for a week.</div>${split(
        { n: d.ration.took, label: 'took their ration', tone: 'violet' },
        { n: d.ration.left, label: 'left it for the boy', tone: 'blue' },
      )}`,
    });
  if (d.hands > 0)
    cards.push({
      ms: 7000,
      kicker: 'Chapter I · Many hands',
      tone: 'warm',
      html: `<div class="tg-rv-big">${d.hands}</div><div class="tg-rv-line">${plural(d.hands, 'hand reached', 'hands reached')} for the fallen beam — without a single flower.</div>${
        d.bestHands > 1 ? `<div class="tg-rv-sub">The most at once: ${num(d.bestHands)}.${d.bestHands >= 6 ? ' It rose.' : ''}</div>` : ''
      }`,
    });
  if (d.marks > 0)
    cards.push({
      ms: 6500,
      kicker: 'Chapter II · The sealed caves',
      tone: 'silver',
      html: `<div class="tg-rv-big">${d.marks}</div><div class="tg-rv-line">${plural(d.marks, 'name was', 'names were')} scratched beneath the ancestors’ warning.</div><div class="tg-rv-sub">They read it. They went in anyway.</div>`,
    });
  if (d.shared > 0)
    cards.push({
      ms: 6000,
      kicker: 'Chapter III · Three weeks',
      tone: 'silver',
      html: `<div class="tg-rv-big">${d.shared}</div><div class="tg-rv-line">silver ${plural(d.shared, 'bloom', 'blooms')} passed from hand to hand.</div>`,
    });
  const bells = d.bells ?? 0, stones = d.stones ?? 0, ribbons = d.ribbons ?? 0, sky = d.sky ?? 0;
  if (bells + stones + ribbons + sky > 0) {
    const items: [number | string, string][] = [];
    if (stones) items.push([stones, plural(stones, 'stone on the cairn', 'stones on the cairn')]);
    if (bells) items.push([`${bells}<small>/${BELL_TOTAL}</small>`, 'hidden wind-bells rung']);
    if (ribbons) items.push([ribbons, plural(ribbons, 'ribbon on the Mother Tree', 'ribbons on the Mother Tree')]);
    if (sky) items.push([sky, plural(sky, 'constellation in the sky', 'constellations in the sky')]);
    cards.push({
      ms: 8500,
      kicker: 'Things you made together',
      tone: 'warm',
      html: `<div class="tg-rv-made">${items.map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('')}</div><div class="tg-rv-sub">Nobody asked you to. None of it was in the story.</div>`,
    });
  }
  if (sky > 2)
    cards.push({
      ms: 9500,
      kicker: 'The sky you drew',
      tone: 'silver',
      html: '<canvas class="tg-rv-sky" aria-hidden="true"></canvas><div class="tg-rv-sub">It hung over every one of your villages at night. Did you look up?</div>',
    });
  const best = (d.best ?? []).filter((b) => b[2] > 0).slice(0, 6);
  if ((d.rounds ?? 0) > 0 && best.length)
    cards.push({
      ms: 8000,
      kicker: `${d.rounds} ${plural(d.rounds ?? 0, 'game', 'games')} played together`,
      html: `<div class="tg-rv-best">${best
        .map(([g, n, v]) => {
          const i = GAME_INFO[g as RoundGame];
          return i ? `<div class="${isPlayGame(g as RoundGame) ? '' : 'fest'}"><i>${i.art}</i><span>${i.title}</span><b>${esc(n)}</b><em>${v}${i.suffix ?? ''}</em></div>` : '';
        })
        .join('')}</div>`,
    });
  const why = d.why && WHY[d.why[0]] ? `<div class="tg-rv-sub">The reason most of you gave the tree: <span class="say">“${WHY[d.why[0]]}”</span></div>` : '';
  const dec = d.outcome === 'class' ? d.decision : null;
  if (dec)
    cards.push({
      ms: 11000,
      kicker: 'Chapter IV · The class decided',
      tone: dec.v === 'press' ? 'silver' : 'warm',
      html: `<div class="tg-rv-q">“Be careful what you ask of it.”</div>${split(
        { n: dec.p, label: 'held out the silver flower', tone: 'silver' },
        { n: dec.b, label: 'stepped back', tone: 'moss' },
      )}<div class="tg-rv-line">${
        dec.v === 'press' ? 'So the flower went into the roots, and the Mother Tree fell for all of you.' : dec.tie ? 'An even split. You don’t wake a tree on half an answer, so it still stands.' : 'So the roots were left to sleep, and the Mother Tree still stands for all of you.'
      }</div>${why}`,
    });
  else if (d.press.press + d.press.step_back > 0)
    cards.push({
      ms: 9000,
      kicker: 'Chapter IV · At the Mother Tree’s roots',
      html: `<div class="tg-rv-q">“Be careful what you ask of it.”</div>${split(
        { n: d.press.press, label: 'pressed the silver flower in', tone: 'silver' },
        { n: d.press.step_back, label: 'stepped back', tone: 'moss' },
      )}<div class="tg-rv-sub">${
        d.press.press && d.press.step_back
          ? `For ${num(d.press.press)} of you, the Mother Tree fell. For ${num(d.press.step_back)}, it still stands. Same village, different hands.`
          : d.press.press
            ? 'For every one of you, the Mother Tree fell.'
            : 'For every one of you, the Mother Tree still stands.'
      }</div>${why}`,
    });
  if (d.lights > 0)
    cards.push({
      ms: 7500,
      kicker: 'Epilogue · What remains',
      tone: 'warm',
      html: `<div class="tg-rv-big">${d.lights}</div><div class="tg-rv-line">${plural(d.lights, 'light was', 'lights were')} left for the Mother Tree.</div>${
        lights.length ? `<div class="tg-rv-names">${listNames(lights, 14)}</div>` : ''
      }`,
    });
  const w = d.worth;
  const wt = w.yes + w.no + w.unsure;
  if (wt > 0) {
    const bar = (n: number, label: string, tone: string) =>
      `<div class="tg-rv-wrow" data-tone="${tone}"><span>${label}</span><div class="tg-rv-bar"><i style="--w:${((n / wt) * 100).toFixed(1)}%"></i></div><b>${n}</b></div>`;
    cards.push({
      ms: 9000,
      kicker: 'You were asked',
      html: `<div class="tg-rv-q big">Was it worth it?</div><div class="tg-rv-worth">${bar(w.yes, 'Yes', 'warm')}${bar(w.no, 'No', 'red')}${bar(w.unsure, 'Not sure', 'moss')}</div>`,
    });
  }
  cards.push({
    ms: 0,
    kicker: 'What the Roots Remember',
    tone: 'quiet',
    html: `<div class="tg-rv-quote">“Just because something grows quickly<br>doesn’t mean it can sustain itself.”</div><div class="tg-rv-sub">Talk about it: ${
      dec ? (dec.p && dec.b ? 'if you answered the other way, whose choice was it in the end?' : 'you all agreed. Did that make it right?') : 'what would you have done differently, and would the village have let you?'
    }</div>`,
  });
  return cards;
}

/** Plays the reveal into `parent`, synced to `start` on the clock `now()` returns. */
export class RevealView {
  readonly el: HTMLElement;
  private stage: HTMLElement;
  private dots: HTMLElement;
  private cards: Card[];
  private starts: number[] = [];
  private shown = -2;
  private raf = 0;

  constructor(
    parent: HTMLElement,
    private data: RevealData,
    private start: number,
    private now: () => number,
    lights: string[] = [],
    opts: { big?: boolean; sky?: () => Iterable<SkyRow> } = {},
  ) {
    this.cards = revealCards(data, lights);
    let t = 0;
    for (const c of this.cards) {
      this.starts.push(t);
      t += c.ms;
    }
    this.stage = h('div.tg-rv-stage');
    this.dots = h('div.tg-rv-dots', ...this.cards.map(() => h('i')));
    this.el = h(`div.tg-reveal${opts.big ? '.big' : ''}`, this.stage, this.dots);
    parent.appendChild(this.el);
    const loop = (t = 0) => {
      this.tick();
      const cv = opts.sky && this.stage.querySelector<HTMLCanvasElement>('canvas.tg-rv-sky');
      if (cv) drawClassSky(cv, opts.sky!(), t / 1000);
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }

  /** index of the card on screen now (-1 = waiting for the start) */
  get index() {
    const e = this.now() - this.start;
    if (e < 0) return -1;
    let i = 0;
    while (i + 1 < this.cards.length && e >= this.starts[i + 1]) i++;
    return i;
  }

  get finished() {
    return this.index === this.cards.length - 1;
  }

  private tick() {
    const i = this.index;
    if (i === this.shown) return;
    this.shown = i;
    const old = this.stage.querySelector('.tg-rv-card.in');
    if (old) {
      old.classList.remove('in');
      old.classList.add('out');
      setTimeout(() => old.remove(), 900);
    }
    if (i < 0) {
      const wait = h('div.tg-rv-card.quiet', h('div.tg-rv-kicker', 'The roots remember'), h('div.tg-rv-line', 'Gathering the class…'));
      this.stage.appendChild(wait);
      requestAnimationFrame(() => wait.classList.add('in'));
      return;
    }
    const c = this.cards[i];
    const card = h(`div.tg-rv-card${c.tone ? '.' + c.tone : ''}`, h('div.tg-rv-kicker', c.kicker));
    card.insertAdjacentHTML('beforeend', c.html);
    this.stage.appendChild(card);
    requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('in')));
    [...this.dots.children].forEach((d, k) => d.classList.toggle('on', k <= i));
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.el.remove();
  }
}
