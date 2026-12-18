// LINE FEED: every line of text the story puts in front of the player, as events. The read-aloud
// narrator speaks from it and the Journal writes it down, so both always agree on what was said.
//
// Sources (read-only; no story file is edited):
//  - #subtitles (subtitles.show in src/ui/overlay.ts): cutscene narration and spoken lines.
//  - The dialogue box (window.__story.dlg, src/story/dialogue/Dialogue.ts). Its say() and choose()
//    are wrapped on the instance, as pass-throughs: the story behaves exactly as before, and the feed
//    gets each line's full text the moment it starts (not the half-typed DOM), the choices offered,
//    and which one was picked.
import { app } from '../app';
import { bus, Emitter } from '../core/events';

export type LineKind = 'narration' | 'speech';

export interface FeedLine {
  kind: LineKind;
  /** '' for narration */
  speaker: string;
  text: string;
  source: 'subtitle' | 'dialogue';
}

export interface FeedChoice {
  options: string[];
  /** small notes under options, e.g. "restraint" */
  notes: (string | undefined)[];
}

export const linesBus = new Emitter<{
  line: FeedLine;
  choices: FeedChoice;
  picked: FeedChoice & { index: number };
}>();

// ------------------------------------------------------------------------------- subtitles

function watchSubtitles() {
  let observer: MutationObserver | null = null;
  const attach = (root: Element) => {
    observer?.disconnect();
    observer = new MutationObserver((muts) => {
      for (const m of muts) {
        m.addedNodes.forEach((n) => {
          if (!(n instanceof HTMLElement) || !n.classList.contains('sub-line')) return;
          const speaker = n.querySelector('.speaker')?.textContent?.trim() ?? '';
          const raw = n.textContent ?? '';
          const text = (speaker && raw.startsWith(speaker) ? raw.slice(speaker.length) : raw).trim();
          if (!text) return;
          linesBus.emit('line', { kind: n.classList.contains('dialogue') ? 'speech' : 'narration', speaker, text, source: 'subtitle' });
        });
      }
    });
    observer.observe(root, { childList: true });
  };
  const existing = document.getElementById('subtitles');
  if (existing) return attach(existing);
  const bodyObs = new MutationObserver(() => {
    const el = document.getElementById('subtitles');
    if (el) {
      bodyObs.disconnect();
      attach(el);
    }
  });
  bodyObs.observe(document.body, { childList: true });
}

// ---------------------------------------------------------------------------- dialogue box

const HOOKED = Symbol('wpLines');

function hookDialogue(dlg: any) {
  if (!dlg || dlg[HOOKED] || typeof dlg.say !== 'function' || typeof dlg.choose !== 'function') return;
  dlg[HOOKED] = true;
  const say = dlg.say;
  const choose = dlg.choose;
  dlg.say = function (name: string, text: string, opts: any = {}) {
    try {
      const narration = !!opts?.narration;
      if (text) linesBus.emit('line', { kind: narration ? 'narration' : 'speech', speaker: narration ? '' : String(name ?? ''), text: String(text), source: 'dialogue' });
    } catch (e) {
      console.warn('[polish] line feed', e);
    }
    return say.call(this, name, text, opts);
  };
  dlg.choose = function (options: any[], promptName?: string) {
    let info: FeedChoice | null = null;
    try {
      const list = (options ?? []).map((o: any) => (typeof o === 'string' ? { text: o } : o));
      info = { options: list.map((o: any) => String(o.text ?? '')), notes: list.map((o: any) => (o.note ? String(o.note) : undefined)) };
      linesBus.emit('choices', info);
    } catch (e) {
      console.warn('[polish] line feed', e);
    }
    const p: Promise<number> = choose.call(this, options, promptName);
    if (info) {
      const chosen = info;
      p.then((index) => linesBus.emit('picked', { ...chosen, index }), () => {});
    }
    return p;
  };
}

let hookTimer: number | undefined;

function watchStory() {
  clearInterval(hookTimer);
  // The Story (and its Dialogue) is created after the screen mounts, and window.__story may still
  // point at the previous, finished story for a moment. Hooking is idempotent, so keep checking for
  // as long as the story screen is up; it costs one property read every 400 ms.
  hookTimer = window.setInterval(() => {
    if (app.current !== 'story') return clearInterval(hookTimer);
    hookDialogue((window as any).__story?.dlg);
  }, 400);
  hookDialogue((window as any).__story?.dlg);
}

export function installLines() {
  watchSubtitles();
  bus.on('screen:changed', ({ to }) => {
    if (to === 'story') watchStory();
  });
  if (app.current === 'story') watchStory();
}
