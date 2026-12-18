// The Silver Festival (Chapter III, after the deliveries). The chapter calls runFestival() between its
// 'distribute' and 'night' steps; everything else lives in this folder.
import type { Steps } from '../story/chapters/common';
import type { Story } from '../story/runtime';
import { isCancelled } from '../story/util';
import { fade } from '../ui/overlay';

export async function runFestival(s: Story, steps: Steps) {
  const { Festival } = await import('./festival');
  const fest = new Festival(s, steps);
  if (import.meta.env.DEV) (window as unknown as { __fest?: unknown }).__fest = fest;
  try {
    await fest.run();
  } catch (e) {
    if (isCancelled(e)) throw e;
    // never let a broken party stop the story: put the world back and go on to the night
    console.error('[festival] stopped early', e);
    fest.dispose();
    void fade.to(0, 600);
  }
}
