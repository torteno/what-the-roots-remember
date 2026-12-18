// STORY TOGETHER — the student's session: one TogetherClient per page, plus the watcher that adds the class layer
// to the story whenever the story screen mounts. Survives screens; ends when the student leaves the class, is
// removed by the host, or the room closes for good.
import type { Bloom } from './blooms';
import { TogetherClient, together } from './TogetherClient';
import { watchStory } from './story/layer';

let unwatch: (() => void) | null = null;

/** the live class session on this page, if any */
export function currentClient(): TogetherClient | null {
  const c = together.client;
  return c && !c.left ? c : null;
}

/** connect (or reconnect) to a Story Together room. Reuses a live client for the same room. */
export async function joinTogether(code: string, name: string, bloom: Bloom): Promise<TogetherClient> {
  const live = currentClient();
  if (live && live.code === code) {
    if (live.name !== name || live.bloom !== bloom) {
      live.mem.name = name;
      live.mem.bloom = bloom;
      live.save();
    }
    return live;
  }
  endTogether(false);
  const c = new TogetherClient(code, name, bloom);
  await c.start();
  unwatch = watchStory(c);
  c.events.on((e) => {
    if (e.k === 'status' && (e.status === 'kicked' || e.status === 'closed')) {
      unwatch?.();
      unwatch = null;
      // removed by the host: forget the room so this device doesn't knock again
      if (e.status === 'kicked') setTimeout(() => c.leave(), 0);
    } else if (e.k === 'bye') {
      // the presenter ended the class: the story carries on as single player, and this device forgets the room
      setTimeout(() => endTogether(true), 0);
    }
  });
  return c;
}

/** leave the class for good (the story on this device is kept) */
export function endTogether(leave = true) {
  unwatch?.();
  unwatch = null;
  const c = together.client;
  if (!c) return;
  if (leave) c.leave();
  else c.stop(false);
}
