// Integration with story mode WITHOUT editing story files:
//  - overStory(): run an overlay (photo mode, help) on top of the story. The story is paused and its
//    pause menu hidden exactly the way its own Settings/Codex overlays do it (PauseMenu.overlay).
//  - adds "Journal" and "Photo Mode" buttons to the story's pause menu (observes .sx-pause re-renders),
//    and the J key for the Journal.
import { app } from '../app';
import { audio } from '../audio';
import { bus } from '../core/events';
import { h } from '../ui/dom';
import { anyLayerOpen } from './ui/layer';

/** The parts of the running Story (src/story/runtime.ts) we rely on. All optional-chained. */
export interface StoryLike {
  paused: boolean;
  minigameActive: boolean;
  setPaused(on: boolean): void;
  pause: { open: boolean; overlay: boolean; el: HTMLElement; show(): void };
  world: any;
  space?: { kind?: string; camera?: any };
  dlg?: any;
}

export function getStory(): StoryLike | null {
  if (app.current !== 'story') return null;
  const s = (window as any).__story as StoryLike | null | undefined;
  return s && s.pause && typeof s.setPaused === 'function' ? s : null;
}

/**
 * Pause the story (if any), hide its pause menu, run the overlay, then bring the pause menu back.
 * With resume: true, an overlay opened straight from play (a hotkey) goes back to play instead.
 */
export async function overStory<T>(run: () => Promise<T>, o: { resume?: boolean } = {}): Promise<T> {
  const s = getStory();
  if (!s) return run();
  if (s.minigameActive) return run();
  const wasPaused = s.paused;
  if (!s.paused) s.setPaused(true);
  const pm = s.pause;
  const wasOverlay = pm.overlay;
  pm.overlay = true;
  pm.el.classList.remove('show');
  try {
    return await run();
  } finally {
    pm.overlay = wasOverlay;
    if (o.resume && !wasPaused && !wasOverlay && getStory() === s) s.setPaused(false);
    else if (pm.open && !wasOverlay) pm.show();
  }
}

/** Open the Journal over the story (pause menu button, J key). */
export async function openJournalOverStory(fromPlay: boolean) {
  const { openJournal } = await import('./journal/JournalScreen');
  await overStory(() => openJournal({ fromStory: true }), { resume: fromPlay });
}

// ------------------------------------------------------------------------- pause menu injection

let pauseObserver: MutationObserver | null = null;
let findTimer: number | undefined;

function decorate(pauseEl: HTMLElement) {
  const btns = pauseEl.querySelector('.sx-pause-btns:not(.row)');
  if (!btns || btns.querySelector('.wp-photo-btn')) return;
  const all = Array.from(btns.querySelectorAll('button'));
  const codex = all.find((b) => /codex/i.test(b.textContent ?? ''));
  const jb = h('button.btn.ghost.wp-journal-btn', {
    type: 'button',
    onclick: () => {
      audio.sfx('ui_click', { volume: 0.6 });
      void openJournalOverStory(false);
    },
    onmouseenter: () => audio.sfx('ui_hover', { volume: 0.25 }),
  }, 'Journal');
  const b = h('button.btn.ghost.wp-photo-btn', {
    type: 'button',
    onclick: async () => {
      audio.sfx('ui_click', { volume: 0.6 });
      const { openPhotoMode } = await import('./photo/PhotoMode');
      void openPhotoMode();
    },
    onmouseenter: () => audio.sfx('ui_hover', { volume: 0.25 }),
  }, 'Photo Mode');
  if (codex?.nextSibling) {
    btns.insertBefore(jb, codex.nextSibling);
    btns.insertBefore(b, jb.nextSibling);
  } else btns.append(jb, b);
}

/** J in the story opens the Journal (not during minigames, overlays or other polish layers). */
function journalHotkey() {
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyJ' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const s = getStory();
    if (!s || s.minigameActive || s.pause.overlay || anyLayerOpen()) return;
    e.preventDefault();
    void openJournalOverStory(!s.paused);
  });
}

function watchPause() {
  clearInterval(findTimer);
  pauseObserver?.disconnect();
  let tries = 0;
  findTimer = window.setInterval(() => {
    const el = document.querySelector<HTMLElement>('.sx-pause');
    if (el) {
      clearInterval(findTimer);
      decorate(el);
      pauseObserver = new MutationObserver(() => decorate(el));
      pauseObserver.observe(el, { childList: true });
    } else if (++tries > 200) clearInterval(findTimer);
  }, 150);
}

/**
 * Esc on a pause-menu overlay (Settings, Codex) should only close that overlay. Without this, the same
 * key press also reaches the core input as "pause", and because the overlay has already closed when
 * the story reads it on the next frame, the story unpauses. Here Esc is taken in the capture phase,
 * before the core input sees it, and turned into a click on the overlay's own Back button.
 */
function guardOverlayEscape() {
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code !== 'Escape') return;
      const s = getStory();
      if (!s?.pause?.overlay) return;
      if (anyLayerOpen()) return; // photo mode / help / rings handle their own Esc
      if (document.querySelector('.wp-modal-back')) return; // a confirm dialog inside Settings
      const backs = document.querySelectorAll<HTMLElement>('body > div > .page > .page-card > .page-head > .btn');
      const back = backs[backs.length - 1];
      if (!back) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      back.click();
    },
    true,
  );
}

export function installStoryHooks() {
  guardOverlayEscape();
  journalHotkey();
  bus.on('screen:changed', ({ to }) => {
    if (to === 'story') watchPause();
    else {
      clearInterval(findTimer);
      pauseObserver?.disconnect();
      pauseObserver = null;
    }
  });
}
