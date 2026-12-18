// Shared cinematic / HUD overlay primitives used by story mode, cinematics and class mode.
import { h, sleep } from './dom';
import { save } from '../core/save';
import { bus } from '../core/events';

let built = false;
function ensure() {
  if (built) return;
  built = true;
  document.body.append(
    h('div#fade'),
    h('div.letterbox.top'),
    h('div.letterbox.bottom'),
    h('div#subtitles'),
    h('div#chapter-card', h('div.inner', h('div.num'), h('div.title'), h('div.rule'), h('div.sub'))),
    h('div#toasts'),
    h('div#objective', { style: 'opacity:0' }, h('div.label', 'Objective'), h('div.text')),
    h('div#prompt', h('span.key'), h('span.label')),
  );
}

/** DOM fade (covers UI too). For 3D-only fades prefer engine.post.fadeTo(). */
export const fade = {
  async to(opacity: number, ms = 800, color = '#000') {
    ensure();
    const el = document.getElementById('fade')!;
    el.style.background = color;
    el.style.transitionDuration = `${ms}ms`;
    el.style.pointerEvents = opacity > 0.5 ? 'auto' : 'none';
    // force reflow so transition applies
    void el.offsetWidth;
    el.style.opacity = String(opacity);
    await sleep(ms);
  },
  set(opacity: number, color = '#000') {
    ensure();
    const el = document.getElementById('fade')!;
    el.style.transitionDuration = '0ms';
    el.style.background = color;
    el.style.opacity = String(opacity);
    el.style.pointerEvents = opacity > 0.5 ? 'auto' : 'none';
  },
};

export const letterbox = {
  show(on: boolean) {
    ensure();
    document.body.classList.toggle('cine', on);
  },
};

export interface SubtitleOptions {
  speaker?: string;
  /** seconds on screen; 0 = until cleared */
  duration?: number;
  style?: 'story' | 'dialogue';
}

let subTimer: number | undefined;
export const subtitles = {
  /** Show one line (replaces the previous). Respects the subtitles setting for dialogue (story narration always shows). */
  show(text: string, opts: SubtitleOptions = {}) {
    ensure();
    const root = document.getElementById('subtitles')!;
    if (opts.style === 'dialogue' && !save.settings.subtitles) return;
    clearTimeout(subTimer);
    const old = root.querySelector('.sub-line');
    if (old) {
      old.classList.remove('show');
      setTimeout(() => old.remove(), 900);
    }
    const line = h(`div.sub-line.${opts.style ?? 'story'}`, opts.speaker ? h('span.speaker', opts.speaker) : null, text);
    root.appendChild(line);
    requestAnimationFrame(() => requestAnimationFrame(() => line.classList.add('show')));
    const dur = opts.duration ?? Math.max(3, text.length * 0.065);
    if (dur > 0) subTimer = window.setTimeout(() => subtitles.clear(), dur * 1000);
  },
  clear() {
    const root = document.getElementById('subtitles');
    root?.querySelectorAll('.sub-line').forEach((l) => {
      l.classList.remove('show');
      setTimeout(() => l.remove(), 900);
    });
  },
};

/** Big chapter title card. Resolves after it has faded out. */
export async function chapterCard(num: string, title: string, sub = '', holdMs = 3200) {
  ensure();
  const el = document.getElementById('chapter-card')!;
  el.querySelector('.num')!.textContent = num;
  el.querySelector('.title')!.textContent = title;
  el.querySelector('.sub')!.textContent = sub;
  el.classList.add('show');
  await sleep(holdMs);
  el.classList.remove('show');
  await sleep(1400);
}

export function toast(text: string, kind: 'info' | 'codex' | 'warn' | 'good' = 'info', icon = '', ms = 4200) {
  ensure();
  const icons = { info: '❖', codex: '✦', warn: '⚠', good: '❀' } as const;
  const el = h(`div.toast.panel.${kind}`, h('span.ico', icon || icons[kind]), h('span', text));
  document.getElementById('toasts')!.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 500);
  }, ms);
}

export const objective = {
  set(text: string | null) {
    ensure();
    const el = document.getElementById('objective')!;
    if (!text) {
      el.style.opacity = '0';
      return;
    }
    el.querySelector('.text')!.textContent = text;
    el.style.opacity = '1';
  },
};

export const prompt = {
  show(key: string, label: string) {
    ensure();
    const el = document.getElementById('prompt')!;
    el.querySelector('.key')!.textContent = key;
    el.querySelector('.label')!.textContent = label;
    el.classList.add('show');
  },
  hide() {
    document.getElementById('prompt')?.classList.remove('show');
  },
};

// Codex unlock toasts are global.
bus.on('codex:unlocked', ({ title }) => toast(`Codex: ${title}`, 'codex'));
