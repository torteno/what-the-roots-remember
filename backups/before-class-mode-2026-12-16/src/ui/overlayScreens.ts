// Open Settings / Codex as overlays on top of a running screen (e.g. from the in-game pause menu)
// WITHOUT routing away (routing would unmount the story and lose its state).
import { h } from './dom';

async function openOverlay(load: () => Promise<{ default: new () => { mount(root: HTMLElement, params?: any): any; unmount(): any } }>) {
  const mod = await load();
  return new Promise<void>((resolve) => {
    const layer = h('div', { style: 'position:fixed;inset:0;z-index:85;' });
    document.body.appendChild(layer);
    const screen = new mod.default();
    const close = async () => {
      await screen.unmount();
      layer.remove();
      resolve();
    };
    screen.mount(layer, { onBack: close });
  });
}

/** Resolves when the player closes the settings overlay. */
export const openSettings = () => openOverlay(() => import('./screens/SettingsScreen'));
/** Resolves when the player closes the codex overlay. */
export const openCodex = () => openOverlay(() => import('./screens/CodexScreen'));
