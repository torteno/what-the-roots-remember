// MINIGAMES — story minigames (full-screen 2D overlays above the 3D view) + the class-mode Grove.
// Each story minigame is code-split and loaded on demand. Every run* resolves exactly once; skipping
// resolves success with score 0 and `skipped: true` so the story can never soft-lock.
//
// Two versions of every story minigame ship side by side: the new overhaul (src/minigames/v2) and the
// classic originals. Which one plays is chosen per minigame in Settings → Game → Mini games (see prefs.ts).
// A new version can also hand over to the classic one mid-game from its pause menu (it resolves SWITCH).
import type { CultivationResult, MinigameApi, ResonanceResult, RootWeaveResult } from './types';
import { runLeapQTE } from './leap/LeapQTE';
import { runLeap2 } from './v2/leap/Leap2';
import { SWITCH } from './v2/kit/switch';
import { useNewMinigame, type MgId, type MgVersion } from './prefs';
export type * from './types';

let busy: Promise<unknown> = Promise.resolve();
/** serialise overlays so two minigames never stack */
function queue<T>(fn: () => Promise<T>, fallback: () => T): Promise<T> {
  const run = busy.then(fn, fn).catch((e) => {
    console.error('[minigames] failed, resolving as skipped', e);
    return fallback();
  });
  busy = run.catch(() => undefined);
  return run;
}

/** run the new version if it is switched on; fall back to the classic one if it is off, asks to switch, or crashes */
async function either<T>(useNew: boolean, v2: () => Promise<T | typeof SWITCH>, classic: () => Promise<T>): Promise<T> {
  if (useNew) {
    try {
      const r = await v2();
      if (r !== SWITCH) return r as T;
    } catch (e) {
      console.error('[minigames] new version failed, playing the classic one', e);
    }
  }
  return classic();
}

/** Settings → "Try it": play one minigame in a chosen version right now (results are discarded). */
export async function playMinigame(id: MgId, version: MgVersion): Promise<void> {
  const v2 = version === 'new';
  if (id === 'leap') {
    // in the story the leap is drawn over the falling world; here a dim backdrop stands in so the menu doesn't compete
    const back = document.createElement('div');
    back.className = 'm2-tryback';
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add('on'));
    try {
      await (v2 ? runLeap2({ windowMs: 1100, label: 'LEAP!' }) : runLeapQTE({ windowMs: 1100, label: 'LEAP!' }));
    } finally {
      back.classList.remove('on');
      setTimeout(() => back.remove(), 400);
    }
    return;
  }
  await queue<unknown>(
    () => {
      if (id === 'resonance') return either(v2, async () => (await import('./v2/resonance/SingingVein')).runSingingVein({ fragmentsNeeded: 3 }), async () => (await import('./resonance/Resonance')).runResonance({ fragmentsNeeded: 3 }));
      if (id === 'natural') return either(v2, async () => (await import('./v2/cultivation/FarmBeds')).runFarmBeds(), async () => (await import('./cultivation/Cultivation')).runCultivation({ mode: 'natural' }));
      if (id === 'tungsten') return either(v2, async () => (await import('./v2/cultivation/SilverBloom')).runSilverBloom(), async () => (await import('./cultivation/Cultivation')).runCultivation({ mode: 'tungsten' }));
      return either(v2, async () => (await import('./v2/rootweave/RootWeave2')).runRootWeave2({ difficulty: 2 }), async () => (await import('./rootweave/RootWeave')).runRootWeave({ difficulty: 2 }));
    },
    () => null,
  );
}

export const minigames: MinigameApi = {
  runResonance(opts = {}) {
    return queue<ResonanceResult>(
      () =>
        either(
          useNewMinigame('resonance'),
          async () => (await import('./v2/resonance/SingingVein')).runSingingVein(opts),
          async () => (await import('./resonance/Resonance')).runResonance(opts),
        ),
      () => ({ success: true, score: 0, seconds: 0, skipped: true, fragments: opts.fragmentsNeeded ?? 3, shattered: 0 }),
    );
  },
  runCultivation(opts) {
    const natural = opts.mode === 'natural';
    return queue<CultivationResult>(
      () =>
        either(
          useNewMinigame(natural ? 'natural' : 'tungsten'),
          async () => (natural ? (await import('./v2/cultivation/FarmBeds')).runFarmBeds() : (await import('./v2/cultivation/SilverBloom')).runSilverBloom()),
          async () => (await import('./cultivation/Cultivation')).runCultivation(opts),
        ),
      () => ({ success: true, score: 0, seconds: 0, skipped: true, tungstenDose: opts.mode === 'tungsten' ? 0.5 : 0, bloomQuality: 0.6 }),
    );
  },
  runRootWeave(opts = {}) {
    return queue<RootWeaveResult>(
      () =>
        either(
          useNewMinigame('rootweave'),
          async () => (await import('./v2/rootweave/RootWeave2')).runRootWeave2(opts),
          async () => (await import('./rootweave/RootWeave')).runRootWeave(opts),
        ),
      () => ({ success: true, score: 0, seconds: 0, skipped: true, strandsUsed: 0, moves: 0 }),
    );
  },
  runLeapPrompt(opts = {}) {
    // not queued: the leap must appear instantly over live gameplay
    try {
      if (useNewMinigame('leap')) {
        return runLeap2({ windowMs: opts.windowMs, label: opts.label }).catch((e) => {
          console.error('[minigames] new leap failed, using the classic one', e);
          return runLeapQTE({ windowMs: opts.windowMs, label: opts.label });
        });
      }
      return runLeapQTE({ windowMs: opts.windowMs, label: opts.label });
    } catch (e) {
      console.error('[minigames] leap failed', e);
      return Promise.resolve(true);
    }
  },
};
