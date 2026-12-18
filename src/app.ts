// Screen router. Each screen is lazily imported so phones joining a class game never download
// the 3D world. Screens implement { mount(root, params), unmount() }.
import { bus } from './core/events';
import { uiRoot } from './ui/dom';

export interface Screen {
  mount(root: HTMLElement, params?: Record<string, any>): void | Promise<void>;
  unmount(): void | Promise<void>;
}

export type ScreenId =
  | 'menu'
  | 'story'
  | 'opening'
  | 'host'
  | 'join'
  | 'solo-grove'
  | 'codex'
  | 'leaderboard'
  | 'settings'
  | 'credits';

type Loader = () => Promise<{ default: new () => Screen }>;
const registry = new Map<ScreenId, Loader>();

export function registerScreen(id: ScreenId, loader: Loader) {
  registry.set(id, loader);
}

let current: { id: ScreenId; screen: Screen; root: HTMLElement } | null = null;
let busy = false;

export const app = {
  get current() {
    return current?.id ?? null;
  },
  async go(id: ScreenId, params?: Record<string, any>) {
    if (busy) {
      console.warn('[app] navigation already in progress; ignoring', id);
      return;
    }
    busy = true;
    try {
      const loader = registry.get(id);
      if (!loader) throw new Error(`Unknown screen ${id}`);
      const mod = await loader();
      const from = current?.id ?? null;
      if (current) {
        await current.screen.unmount();
        current.root.remove();
      }
      const root = document.createElement('div');
      root.className = `screen screen-${id}`;
      root.style.cssText = 'position:absolute;inset:0;';
      uiRoot().appendChild(root);
      const screen = new mod.default();
      current = { id, screen, root };
      bus.emit('screen:changed', { from, to: id });
      busy = false;
      await screen.mount(root, params);
    } finally {
      busy = false;
    }
  },
};
(window as any).__app = app;
