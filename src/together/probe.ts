// Which kind of class room does a code belong to? Listens on both the Grove's and Story Together's channels (as a
// silent listener: no presence, so no host sees a phantom student) and asks a Story host to answer at once.
// Resolves with whichever host is heard first; keeps listening until then (the host may open the room later).
import { createTransport, type Transport } from '../multiplayer/transport';
import { randomId } from '../multiplayer/names';
import { roomKey } from './protocol';

export type RoomKind = 'story' | 'grove';

export interface Probe {
  result: Promise<RoomKind>;
  cancel(): void;
}

export function probeRoom(code: string): Probe {
  let done = false;
  let timer = 0;
  const ts: Transport[] = [];
  let resolve!: (k: RoomKind) => void;
  const result = new Promise<RoomKind>((r) => (resolve = r));
  const finish = (k: RoomKind | null) => {
    if (done) return;
    done = true;
    clearInterval(timer);
    for (const t of ts) t.close();
    if (k) resolve(k);
  };
  const quiet = `probe-${randomId(6)}`;
  void (async () => {
    try {
      const [grove, story] = await Promise.all([createTransport(code, 'player', quiet), createTransport(roomKey(code), 'player', quiet)]);
      if (done) return grove.close(), story.close();
      ts.push(grove, story);
      grove.onMessage(() => finish('grove'));
      story.onMessage(() => finish('story'));
      await Promise.all([grove.connect(8000).catch(() => {}), story.connect(8000).catch(() => {})]);
      const knock = () => !done && story.send({ t: 'probe' } as never);
      knock();
      timer = window.setInterval(knock, 1500);
    } catch (e) {
      console.warn('[together] probe failed', e);
    }
  })();
  return { result, cancel: () => finish(null) };
}
