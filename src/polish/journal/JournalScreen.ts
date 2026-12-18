// JOURNAL: the story so far, and the choices you made.
//  - "The Story So Far": every line you have read, chapter by chapter, with the choices you were
//    offered and the one you picked. Any line can be read aloud again or turned into a quote card,
//    and a whole chapter can be copied as text (for quoting in an essay).
//  - "Your Choices": each choice point, what you did, the ending you reached, and where your choices
//    put you between holding back and taking more.
// Opens from the story's pause menu, the J key in the story, the main menu, and Settings → Game.
import { audio } from '../../audio';
import { save } from '../../core/save';
import { CHAPTERS, storyState } from '../../story/state';
import { h } from '../../ui/dom';
import { speak, stop as stopSpeech, ttsSupported } from '../narrator';
import { segmented } from '../ui/kit';
import { openLayer } from '../ui/layer';
import { isRealHover, markKeyNav } from '../ui/pointer';
import { CHOICE_POINTS, DISCUSS, balance, type ChoicePoint } from './choices';
import { CARD_STYLES, cardBlob, cardFileName, renderQuoteCard, type CardSize, type CardStyle, type QuoteSpec } from './quoteCard';
import { journal, type JLine } from './store';

export type JournalTab = 'story' | 'choices';

export interface JournalOpts {
  tab?: JournalTab;
  /** chapter id to show; defaults to the chapter being played, else the latest with lines */
  chapter?: string;
  /** opened from inside the story: start at the most recent line */
  fromStory?: boolean;
}

const ENDING_NAME: Record<string, string> = { fall: 'The Tree Fell', restraint: 'Some Things Grow Slowly' };
const SPEAKER_FOR_CARD = (sp?: string) => (!sp ? undefined : sp === 'You' ? 'The narrator' : sp);

let open = false;
let cardStyle: CardStyle = 'dawn';
let cardSize: CardSize = 'wide';

export function isJournalOpen() {
  return open;
}

export async function openJournal(o: JournalOpts = {}) {
  if (open) return;
  open = true;
  try {
    await run(o);
  } finally {
    open = false;
    stopSpeech();
  }
}

const chapterLabel = (i: number) => `${CHAPTERS[i].num} · ${CHAPTERS[i].title}`;

function defaultChapter(o: JournalOpts): number {
  const want = o.chapter ?? journal.current();
  let i = CHAPTERS.findIndex((c) => c.id === want);
  if (i >= 0) return i;
  for (i = CHAPTERS.length - 1; i >= 0; i--) if (journal.has(CHAPTERS[i].id)) return i;
  return 0;
}

async function run(o: JournalOpts) {
  audio.sfx('page_turn', { volume: 0.55 });
  let tab: JournalTab = o.tab ?? 'story';
  let ch = defaultChapter(o);
  let modal: { close(): void } | null = null;

  const layer = openLayer({
    className: 'wp-journal',
    z: 89, // above the pause menu's Settings overlay (85), which can open it
    onKey: (e) => {
      if (modal) {
        if (e.key === 'Escape') return modal.close(), true;
        return false;
      }
      const k = e.key;
      if (k === 'q' || k === 'Q' || k === 'ArrowLeft') return setTab('story'), true;
      if (k === 'e' || k === 'E' || k === 'ArrowRight') return setTab('choices'), true;
      if (k === 'ArrowUp' || k === 'w' || k === 'W') return markKeyNav(), pick(ch - 1, true), true;
      if (k === 'ArrowDown' || k === 's' || k === 'S') return markKeyNav(), pick(ch + 1, true), true;
      if (k === 'PageDown' || k === ' ') return body.scrollBy({ top: body.clientHeight * 0.8, behavior: 'smooth' }), true;
      if (k === 'PageUp') return body.scrollBy({ top: -body.clientHeight * 0.8, behavior: 'smooth' }), true;
      if (k === 'Home') return body.scrollTo({ top: 0, behavior: 'smooth' }), true;
      if (k === 'End') return body.scrollTo({ top: body.scrollHeight, behavior: 'smooth' }), true;
      return false;
    },
  });

  // ---------------------------------------------------------------------------- frame
  const back = h('button.btn.ghost.wp-mini', { type: 'button', onclick: () => layer.close() }, '← Back');
  const tabBtns = (['story', 'choices'] as JournalTab[]).map((t) =>
    h('button.wp-jr-tab', { type: 'button', onclick: () => setTab(t) }, t === 'story' ? 'The Story So Far' : 'Your Choices'),
  );
  const tabInk = h('i.wp-jr-tabink');
  const chList = h('div.wp-jr-chlist');
  const chBtns = CHAPTERS.map((c, i) => {
    const b = h('button.wp-jr-ch', {
      type: 'button',
      onclick: () => pick(i, true),
      onmouseenter: (e: MouseEvent) => isRealHover(e) && audio.sfx('ui_hover', { volume: 0.2 }),
    }, h('span.num', c.id === 'epilogue' ? '✦' : c.num.replace('Chapter ', '')), h('span.t', c.title), h('small'));
    chList.appendChild(b);
    return b;
  });
  const nav = h('nav.wp-jr-nav',
    h('div.wp-jr-navhead', h('div', h('div.wp-kicker', 'Journal'), h('div.wp-title', 'What the Roots Remember')), back),
    h('div.wp-jr-tabs', ...tabBtns, tabInk),
    chList,
    h('div.wp-jr-keys',
      h('span', h('span.key', '↑'), h('span.key', '↓'), ' chapter'),
      h('span', h('span.key', 'Q'), h('span.key', 'E'), ' page'),
      h('span', h('span.key', 'Esc'), ' close')),
  );
  const pageHead = h('header.wp-jr-pghead');
  const body = h('div.wp-jr-body', { tabindex: '-1' });
  const pageFoot = h('footer.wp-jr-pgfoot');
  const page = h('section.wp-jr-page', pageHead, body, pageFoot);
  layer.el.appendChild(h('div.wp-jr-wrap', nav, page));

  // --------------------------------------------------------------------------- state
  function refreshNav() {
    tabBtns.forEach((b, i) => b.classList.toggle('on', (i === 0) === (tab === 'story')));
    tabInk.style.transform = `translateX(${tab === 'story' ? 0 : 100}%)`;
    const now = journal.current();
    chBtns.forEach((b, i) => {
      const id = CHAPTERS[i].id;
      const n = journal.page(id).length;
      b.classList.toggle('on', i === ch);
      b.classList.toggle('empty', tab === 'story' ? n === 0 : !reached(i));
      const small = b.querySelector('small')!;
      if (tab === 'story') small.textContent = n ? `${n} line${n === 1 ? '' : 's'}${id === now ? (o.fromStory ? ' · you are here' : ' · latest') : ''}` : 'Not read yet';
      else small.textContent = reached(i) ? `${pointsMade(i)} moment${pointsMade(i) === 1 ? '' : 's'}` : 'Not reached';
    });
  }

  function setTab(t: JournalTab) {
    if (t === tab) return;
    tab = t;
    audio.sfx('page_turn', { volume: 0.4 });
    stopSpeech();
    render(false);
  }

  function pick(i: number, user: boolean) {
    const next = Math.max(0, Math.min(CHAPTERS.length - 1, i));
    if (next === ch && user && tab === 'story') return;
    ch = next;
    if (user) audio.sfx('ui_hover', { volume: 0.3 });
    if (tab === 'story') {
      stopSpeech();
      render(false);
    } else {
      refreshNav();
      const sec = body.querySelector<HTMLElement>(`[data-ch="${CHAPTERS[ch].id}"]`);
      if (sec) body.scrollTo({ top: sec.offsetTop - 8, behavior: 'smooth' });
    }
    chBtns[ch].scrollIntoView({ block: 'nearest' });
  }

  function render(toEnd: boolean) {
    refreshNav();
    page.classList.toggle('choices', tab === 'choices');
    if (tab === 'story') renderStory(toEnd);
    else renderChoices();
  }

  // ------------------------------------------------------------------ the story so far
  function renderStory(toEnd: boolean) {
    const info = CHAPTERS[ch];
    const lines = journal.page(info.id);
    pageHead.replaceChildren(
      h('div.wp-kicker', info.num),
      h('h2.wp-jr-h', info.title),
      h('p.wp-jr-sub', `“${info.sub}”`),
    );
    if (!lines.length) {
      body.replaceChildren(h('div.wp-jr-empty',
        h('div.wp-jr-empty-mark', { html: '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="6"/><circle cx="20.6" cy="19.6" r="11"/><circle cx="21" cy="19.2" r="16"/><circle cx="20" cy="20" r="1.6" class="seed"/></svg>' }),
        h('p', journal.total() ? 'You haven’t read this chapter yet.' : 'Nothing is written here yet.'),
        h('small', 'Every line you read in the story is kept here, so you can come back to it, hear it again, or quote it.'),
      ));
      pageFoot.replaceChildren();
    } else {
      const frag = document.createDocumentFragment();
      lines.forEach((l) => frag.appendChild(lineEl(l, info.num, info.title)));
      body.replaceChildren(frag);
      const status = h('span.wp-jr-status');
      pageFoot.replaceChildren(
        h('span.wp-jr-count', `${lines.length} line${lines.length === 1 ? '' : 's'}`),
        status,
        h('button.btn.ghost.wp-mini', { type: 'button', onclick: () => void copyChapter(info.num, info.title, lines, status) }, 'Copy chapter text'),
      );
    }
    body.scrollTop = toEnd ? body.scrollHeight : 0;
    body.classList.remove('turn');
    void body.offsetWidth;
    body.classList.add('turn');
  }

  function lineEl(l: JLine, num: string, title: string): HTMLElement {
    if (l.k === 'c') {
      const opts = l.o ?? [];
      return h('div.wp-jl.c',
        h('div.wp-jl-ck', l.p === undefined ? 'You were asked to choose' : 'You chose'),
        h('ul', ...opts.map((t, i) => h(`li${i === l.p ? '.pick' : l.p !== undefined ? '.not' : ''}`, t))),
      );
    }
    const source = `${num} · ${title}`;
    const spec: QuoteSpec = { text: l.t, speaker: l.k === 's' ? SPEAKER_FOR_CARD(l.sp) : undefined, source };
    const acts = h('div.wp-jl-act',
      ttsSupported
        ? h('button.wp-jl-btn', { type: 'button', title: 'Read this line aloud', 'aria-label': 'Read this line aloud', html: ICON_SPEAK, onclick: () => speak(l.t, { speaker: l.sp ?? '', narration: l.k === 'n', force: true }) })
        : null,
      h('button.wp-jl-btn', { type: 'button', title: 'Make a quote card', 'aria-label': 'Make a quote card from this line', html: ICON_QUOTE, onclick: () => openCard(spec) }),
    );
    if (l.k === 'n') return h('div.wp-jl.n', h('p', l.t), acts);
    const you = l.sp === 'You';
    return h(`div.wp-jl.s${you ? '.you' : ''}`, h('span.sp', l.sp || '…'), h('p', l.t), acts);
  }

  // --------------------------------------------------------------------- your choices
  function reached(i: number) {
    return i <= save.chapter || CHOICE_POINTS.some((c) => c.chapter === CHAPTERS[i].id && save.choices[c.id] !== undefined);
  }

  function cardText(c: ChoicePoint): { picked?: number; text?: string } | null {
    const v = save.choices[c.id];
    if (c.result) {
      if (c.id === 'leap_attempts' && v === undefined) {
        // only recorded after a miss: no record + the fall ending reached in this run = first try
        return storyState.ending === 'fall' && save.chapter >= 5 ? { text: 'You made the leap on the first try.' } : null;
      }
      if (v === undefined) return null;
      const t = c.result(v, save.choices);
      return t ? { text: t } : null;
    }
    if (v === undefined) return null;
    const i = c.options?.findIndex((x) => x.value === v) ?? -1;
    return i >= 0 ? { picked: i } : null;
  }

  function pointsMade(i: number) {
    return CHOICE_POINTS.filter((c) => c.chapter === CHAPTERS[i].id && cardText(c)).length;
  }

  function renderChoices() {
    pageHead.replaceChildren(
      h('div.wp-kicker', 'Your story'),
      h('h2.wp-jr-h', 'Your Choices'),
      h('p.wp-jr-sub', 'There is no right answer. Only the one you give.'),
    );
    const parts: HTMLElement[] = [summary()];
    CHAPTERS.forEach((info, i) => {
      const sec = h('section.wp-jr-chs', { 'data-ch': info.id }, h('div.wp-jr-chs-h', h('span', info.num), h('b', info.title)));
      if (!reached(i)) {
        sec.appendChild(h('div.wp-jr-locked', 'Reach this chapter to see the choices made in it.'));
      } else {
        const cards = CHOICE_POINTS.filter((c) => c.chapter === info.id)
          .map((c) => {
            const r = cardText(c);
            if (!r) return null;
            return h(`div.wp-jr-card${c.decisive ? '.decisive' : ''}`,
              h('div.wp-jr-card-h', h('b', c.title), c.decisive ? h('span.wp-jr-badge', 'Decided the ending') : null),
              h('p.wp-jr-ctx', c.context),
              r.text
                ? h('p.wp-jr-res', r.text)
                : h('ul.wp-jr-opts', ...(c.options ?? []).map((o, k) => h(`li${k === r.picked ? '.pick' : ''}`, o.label))),
            );
          })
          .filter((x): x is HTMLElement => !!x);
        if (cards.length) sec.append(...cards);
        else sec.appendChild(h('div.wp-jr-locked', i === 4 ? 'No choices here. This chapter happens to you.' : 'Nothing recorded for this chapter in this playthrough.'));
        const q = DISCUSS[info.id];
        if (q) sec.appendChild(h('div.wp-jr-think', h('span', 'Think about it'), h('p', q)));
      }
      parts.push(sec);
    });
    body.replaceChildren(...parts);
    pageFoot.replaceChildren(h('span.wp-jr-count', 'Choices are kept for this playthrough. Starting the story again begins a new one.'));
    body.scrollTop = 0;
    const sec = body.querySelector<HTMLElement>(`[data-ch="${CHAPTERS[ch].id}"]`);
    if (sec && ch > 0) body.scrollTop = sec.offsetTop - 8;
    body.classList.remove('turn');
    void body.offsetWidth;
    body.classList.add('turn');
  }

  function summary() {
    const ending = storyState.ending;
    const seen = save.endingsSeen ?? [];
    const b = balance(save.choices);
    const st = save.stats;
    const stat = (label: string, v: number) => h('div.wp-jr-stat', h('b', String(v ?? 0)), h('span', label));
    const meter = h('div.wp-jr-bal',
      h('div.wp-jr-bal-l', h('span', 'Held back'), h('span', 'Took more')),
      h('div.wp-jr-bal-track', b === null ? null : h('i', { style: `left:${((b + 1) / 2) * 100}%` })),
      h('p.wp-jr-bal-cap', b === null
        ? 'Make a choice in the story to see where you stand.'
        : b <= -0.45 ? 'Mostly, you held back.' : b >= 0.45 ? 'Mostly, you took what was offered.' : 'You walked between the two.'),
    );
    return h('div.wp-jr-sum',
      h('div.wp-jr-sum-row',
        h('div.wp-jr-end',
          h('span', 'Your ending'),
          h('b', ending ? ENDING_NAME[ending] ?? ending : 'Not reached yet'),
          h('small', `Endings seen: ${seen.length} of 2${seen.length === 1 ? '. There is another.' : ''}`)),
        meter),
      h('div.wp-jr-stats',
        stat('Flowers grown', st.flowersGrown),
        stat('Tungsten used', st.tungstenUsed),
        stat('Villagers helped', st.villagersHelped),
        stat('Heart episodes', st.heartEpisodes),
        stat('Times you held back', st.restraint)),
    );
  }

  // ------------------------------------------------------------------------ quote card
  function openCard(spec: QuoteSpec) {
    audio.sfx('page_turn', { volume: 0.4 });
    const preview = h('canvas.wp-qc-canvas') as HTMLCanvasElement;
    const status = h('span.wp-jr-status');
    const redraw = () => void renderQuoteCard(spec, cardSize, cardStyle, preview).then(() => preview.classList.toggle('square', cardSize === 'square'));
    const styleCtl = segmented(CARD_STYLES.map((s) => ({ value: s.id, label: s.label })), () => cardStyle, (v) => ((cardStyle = v), redraw()));
    const sizeCtl = segmented<CardSize>([{ value: 'wide', label: 'Wide 16:9' }, { value: 'square', label: 'Square' }], () => cardSize, (v) => ((cardSize = v), redraw()));
    const canCopy = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write;
    const saveBtn = h('button.btn.primary', { type: 'button', onclick: async () => {
      const blob = await cardBlob(preview);
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = h('a', { href: url, download: cardFileName(spec) }) as HTMLAnchorElement;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      audio.sfx('sparkle', { volume: 0.45 });
      status.textContent = 'Saved to your downloads.';
    } }, 'Save image');
    const copyBtn = canCopy
      ? h('button.btn.ghost', { type: 'button', onclick: async () => {
          try {
            const blob = await cardBlob(preview);
            if (!blob) throw new Error('no image');
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            status.textContent = 'Copied. Paste it into your slides or document.';
            audio.sfx('ui_confirm', { volume: 0.5 });
          } catch {
            status.textContent = 'This browser would not copy the image. Use Save image instead.';
          }
        } }, 'Copy image')
      : null;
    const box = h('div.wp-qc',
      h('div.wp-qc-head', h('div', h('div.wp-kicker', 'Quote card'), h('div.wp-title', 'Make it yours')), h('button.btn.ghost.wp-mini', { type: 'button', onclick: () => m.close() }, 'Close')),
      h('div.wp-qc-stage', preview),
      h('div.wp-qc-ctl', h('label', 'Style'), styleCtl.el, h('label', 'Shape'), sizeCtl.el),
      h('div.wp-qc-foot', status, copyBtn, saveBtn),
    );
    const shade = h('div.wp-qc-shade', { onclick: (e: Event) => e.target === shade && m.close() }, box);
    layer.el.appendChild(shade);
    requestAnimationFrame(() => shade.classList.add('in'));
    const m = {
      close() {
        if (modal !== m) return;
        modal = null;
        shade.classList.remove('in');
        setTimeout(() => shade.remove(), 260);
      },
    };
    modal = m;
    redraw();
  }

  render(!!o.fromStory && tab === 'story');
  await layer.closed;
}

async function copyChapter(num: string, title: string, lines: JLine[], status: HTMLElement) {
  const out = [`What the Roots Remember — ${num}: ${title}`, ''];
  for (const l of lines) {
    if (l.k === 'n') out.push(l.t);
    else if (l.k === 's') out.push(`${l.sp || '…'}: “${l.t}”`);
    else if (l.o?.length) {
      const picked = l.p !== undefined ? l.o[l.p] : null;
      const others = l.o.filter((_, i) => i !== l.p);
      out.push(picked ? `[You chose: “${picked}”. Other options: ${others.map((t) => `“${t}”`).join(', ')}]` : `[Options: ${l.o.map((t) => `“${t}”`).join(', ')}]`);
    }
  }
  out.push('', '— from “What the Roots Remember”, adapted from the short story by Owen MacDonald');
  try {
    await navigator.clipboard.writeText(out.join('\n'));
    status.textContent = 'Copied the chapter text.';
    audio.sfx('ui_confirm', { volume: 0.5 });
  } catch {
    status.textContent = 'This browser would not copy. Select the text and copy it instead.';
  }
}

const ICON_SPEAK = '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
const ICON_QUOTE = '<svg viewBox="0 0 24 24"><path d="M5 17c0-4 1-7 5-9M13 17c0-4 1-7 5-9"/><circle cx="7" cy="16" r="2.2"/><circle cx="15" cy="16" r="2.2"/></svg>';
