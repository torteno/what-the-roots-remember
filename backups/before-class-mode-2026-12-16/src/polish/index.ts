// POLISH LAYER entry point. Loaded with one dynamic import from src/main.ts, after the core has
// booted, so nothing here can delay or break loading. Every feature lives under src/polish/ and talks
// to the rest of the game only through public APIs (bus events, app.go, engine/post/world setters,
// save) or by decorating DOM the core already renders. See docs/CONTRACTS.md, "Polish layer".
import './polish.css';
import { audio } from '../audio';
import { bus } from '../core/events';
import { save } from '../core/save';
import { installA11y } from './a11y';
import { installJournal, journal } from './journal/store';
import { installLines } from './lines';
import { prefs, prefsBus } from './prefs';
import { installRemember } from './remember';
import { installRings, rings } from './rings/rings';
import { installRingToasts } from './rings/toast';

let installed = false;

export function initPolish(opts: { phone?: boolean } = {}) {
  if (installed) return;
  installed = true;
  installA11y();
  installRings();
  installRingToasts();
  installReduceMotion();
  if (opts.phone) {
    // Phones joining a class grove get the accessibility options and the "One of Many" ring only.
    rings.award('join');
    return;
  }
  installMuteInBackground();
  // the line feed and the Journal start now, before any story line can be shown
  installLines();
  installJournal();
  installRemember();
  void Promise.all([
    import('./graphics').then((m) => m.installGraphics()),
    import('./narrator').then((m) => m.installNarrator()),
    import('./autoAdvance').then((m) => m.installAutoAdvance()),
    import('./help').then((m) => m.installHelp()),
    import('./storyHooks').then((m) => m.installStoryHooks()),
    import('./menuLinks').then((m) => m.installMenuLinks()),
    import('./padPlay').then((m) => m.installPadPlay()),
    import('./gamepadNav').then((m) => m.installGamepadNav()),
    import('./rumble').then((m) => m.installRumble()),
    import('./recap').then((m) => m.installRecap()),
    import('./idleTitle').then((m) => m.installIdleTitle()),
    import('./social').then((m) => m.installSocial()),
  ]).catch((e) => console.warn('[polish] a feature failed to start', e));
  // dev handle, same convention as window.__engine / window.__story
  (window as any).__polish = { prefs, rings, journal };
}

/** Mirror the core "Reduce motion" setting onto <html> so the polish CSS can follow it. */
function installReduceMotion() {
  const apply = () => document.documentElement.classList.toggle('wtr-reduce-motion', !!save.settings.reduceMotion);
  apply();
  bus.on('settings:changed', ({ key }) => {
    if (key === 'reduceMotion') apply();
  });
}

/** Optional: silence the game while the tab is hidden or the window is not focused. */
function installMuteInBackground() {
  let muted = false;
  const restore = () => {
    if (!muted) return;
    muted = false;
    try {
      audio.setVolumes({ master: save.settings.masterVolume });
    } catch {
      /* audio not started yet */
    }
  };
  const update = () => {
    const away = document.hidden || !document.hasFocus();
    if (prefs.muteInBackground && away && !muted) {
      muted = true;
      try {
        audio.setVolumes({ master: 0 });
      } catch {
        /* audio not started yet */
      }
    } else if (!away || !prefs.muteInBackground) restore();
  };
  document.addEventListener('visibilitychange', update);
  window.addEventListener('blur', update);
  window.addEventListener('focus', update);
  prefsBus.on('changed', ({ key }) => {
    if (key === 'muteInBackground' || key === 'all') update();
  });
  // If the player changes master volume while we hold it at zero, don't fight them.
  bus.on('settings:changed', ({ key }) => {
    if (key === 'masterVolume' && muted) muted = false;
  });
}
