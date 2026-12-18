// MINIGAMES — story minigames (full-screen 2D overlays above the 3D view) + the class-mode Grove.
// Each story minigame is code-split and loaded on demand. Every run* resolves exactly once; skipping
// resolves success with score 0 and `skipped: true` so the story can never soft-lock.
import type { CultivationResult, MinigameApi, ResonanceResult, RootWeaveResult } from './types';
import { runLeapQTE } from './leap/LeapQTE';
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

export const minigames: MinigameApi = {
  runResonance(opts = {}) {
    return queue<ResonanceResult>(
      async () => (await import('./resonance/Resonance')).runResonance(opts),
      () => ({ success: true, score: 0, seconds: 0, skipped: true, fragments: opts.fragmentsNeeded ?? 3, shattered: 0 }),
    );
  },
  runCultivation(opts) {
    return queue<CultivationResult>(
      async () => (await import('./cultivation/Cultivation')).runCultivation(opts),
      () => ({ success: true, score: 0, seconds: 0, skipped: true, tungstenDose: opts.mode === 'tungsten' ? 0.5 : 0, bloomQuality: 0.6 }),
    );
  },
  runRootWeave(opts = {}) {
    return queue<RootWeaveResult>(
      async () => (await import('./rootweave/RootWeave')).runRootWeave(opts),
      () => ({ success: true, score: 0, seconds: 0, skipped: true, strandsUsed: 0, moves: 0 }),
    );
  },
  runLeapPrompt(opts = {}) {
    // not queued: the leap must appear instantly over live gameplay
    try {
      return runLeapQTE({ windowMs: opts.windowMs, label: opts.label });
    } catch (e) {
      console.error('[minigames] leap failed', e);
      return Promise.resolve(true);
    }
  },
};
