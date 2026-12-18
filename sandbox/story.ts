// Story sandbox: boots engine + world, then mounts StoryScreen.
// URL: ?chapter=0..5  &step=<stepId>  &cine=1 (simulate the opening-cinematic hand-off)  &auto=1 (no click gate)
// Keys (in-game): F2 skip current step · F3 free camera · F4 +35 BPM · F8 next chapter · Esc pause
import '../src/ui/styles.css';
import { audio } from '../src/audio';
import { getEngine } from '../src/core/engine';
import { save } from '../src/core/save';
import { h, uiRoot } from '../src/ui/dom';
import { createWorld } from '../src/world/World';
import { CHAPTERS } from '../src/story/state';
import { registerScreen } from '../src/app';

registerScreen('story', () => import('../src/story/StoryScreen'));
registerScreen('credits', () => import('../src/ui/screens/CreditsScreen'));
registerScreen('menu', () => import('../src/ui/screens/MenuScreen'));
registerScreen('settings', () => import('../src/ui/screens/SettingsScreen'));
registerScreen('codex', () => import('../src/ui/screens/CodexScreen'));

const q = new URLSearchParams(location.search);
const engine = getEngine();
engine.start();
const status = h('div', { style: 'position:fixed;inset:0;display:grid;place-items:center;z-index:200;background:#070b09;color:#efe8db;font-family:Inter,sans-serif' }, 'Building world…');
document.body.appendChild(status);

const world = await createWorld((p, l) => (status.textContent = `Building world… ${Math.round(p * 100)}% ${l}`));
world.attach();

async function start() {
  try {
    await audio.unlock();
    audio.setVolumes({ master: save.settings.masterVolume, music: save.settings.musicVolume, sfx: save.settings.sfxVolume });
  } catch {
    /* headless */
  }
  status.remove();
  const { default: StoryScreen } = await import('../src/story/StoryScreen');
  const root = h('div.screen.screen-story', { style: 'position:absolute;inset:0;' });
  uiRoot().appendChild(root);
  const screen = new StoryScreen();
  const params: Record<string, any> = {};
  if (q.has('chapter')) params.chapter = Number(q.get('chapter'));
  else params.chapter = 0;
  if (q.has('step')) params.step = q.get('step');
  if (q.has('cine')) {
    params.fromCinematic = true;
    params.timeOfDay = 6.45;
    const c = world.camera;
    const w = world.anchors.homeWindow;
    c.position.set(w.x + 6, w.y + 1.5, w.z - 3.4);
    c.lookAt(w);
    params.camera = { position: c.position.toArray(), quaternion: c.quaternion.toArray(), fov: 50 };
  }
  await screen.mount(root, params);
  (window as any).__screen = screen;
  // debug: which dialogue option F2 fast-forward picks (e.g. &pick=9 → always the last = Restraint ending)
  if (q.has('pick') && (window as any).__story) (window as any).__story.dlg.debugChoice = Number(q.get('pick'));
}

if (q.has('auto')) void start();
else {
  status.replaceChildren(
    h('div', { style: 'text-align:center' },
      h('h2', { style: 'font-family:Cinzel,serif;letter-spacing:.2em' }, 'Story Sandbox'),
      h('div', { style: 'margin:12px 0 22px;color:#a39b8d' }, `Chapter: ${CHAPTERS[Number(q.get('chapter') ?? 0)]?.title ?? '?'} — add ?chapter=0..5&step=id&cine=1`),
      h('button.btn.primary', { onclick: () => void start() }, 'Start')),
  );
}
