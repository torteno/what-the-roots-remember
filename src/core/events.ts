// Tiny typed event bus shared across the whole game.
type Handler<T> = (payload: T) => void;

export class Emitter<Events extends Record<string, unknown>> {
  private map = new Map<keyof Events, Set<Handler<any>>>();

  on<K extends keyof Events>(type: K, fn: Handler<Events[K]>): () => void {
    let set = this.map.get(type);
    if (!set) this.map.set(type, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  }

  once<K extends keyof Events>(type: K, fn: Handler<Events[K]>): () => void {
    const off = this.on(type, (p) => {
      off();
      fn(p);
    });
    return off;
  }

  emit<K extends keyof Events>(type: K, payload: Events[K]): void {
    const set = this.map.get(type);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[events] handler for "${String(type)}" threw`, err);
      }
    }
  }

  clear(): void {
    this.map.clear();
  }
}

/** Global game-wide events. Add new keys here when you need cross-module signals. */
export interface GameEvents extends Record<string, unknown> {
  'quality:changed': { level: string };
  'settings:changed': { key: string; value: unknown };
  'screen:changed': { from: string | null; to: string };
  'codex:unlocked': { id: string; title: string };
  'story:chapter': { index: number; id: string; title: string };
  'story:choice': { id: string; value: string };
  'pause:toggle': { paused: boolean };
  'audio:unlocked': Record<string, never>;
}

export const bus = new Emitter<GameEvents>();
