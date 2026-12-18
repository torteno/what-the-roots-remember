// Boot sequence + route selection.
import './ui/styles.css';
import { app, registerScreen } from './app';
import { audio } from './audio';
import { bus } from './core/events';
import { save } from './core/save';
import { $ } from './ui/dom';
import { input } from './core/input';
import { toggleFps } from './ui/fps';

input.mouseSensitivity = 0.0022 * save.settings.mouseSensitivity;
input.invertY = save.settings.invertY;
toggleFps();
// Polish layer (settings, accessibility, rings, photo mode, chapter select, help, controller menus).
// Loaded on the side so it can never delay or break boot. Everything lives in src/polish/.
void import('./polish')
  .then((m) => m.initPolish({ phone: new URLSearchParams(location.search).has('join') }))
  .catch((e) => console.warn('[polish] init failed', e));

registerScreen('menu', () => import('./ui/screens/MenuScreen'));
registerScreen('settings', () => import('./ui/screens/SettingsScreen'));
registerScreen('codex', () => import('./ui/screens/CodexScreen'));
registerScreen('credits', () => import('./ui/screens/CreditsScreen'));
registerScreen('story', () => import('./story/StoryScreen'));
registerScreen('opening', () => import('./cinematic/OpeningScreen'));
// Class Mode: the presenter chooses Story Together or the Grove; joining finds which kind of room a code is.
// Both route to the original Grove screens unchanged when the room is a Grove (see src/together/).
registerScreen('host', () => import('./together/ClassHostScreen'));
registerScreen('join', () => import('./together/ClassJoinScreen'));
registerScreen('solo-grove', () => import('./multiplayer/SoloGroveScreen'));
registerScreen('leaderboard', () => import('./multiplayer/LeaderboardScreen'));

const params = new URLSearchParams(location.search);
const boot = $('#boot')!;
const bar = $('#boot .bar > i')!;
const label = $('#boot .label')!;
const gate = $('#boot .gate')!;

function progress(p: number, text: string) {
  bar.style.width = `${Math.round(p * 100)}%`;
  label.textContent = text;
}

async function unlockAudio() {
  try {
    await audio.unlock();
    audio.setVolumes({ master: save.settings.masterVolume, music: save.settings.musicVolume, sfx: save.settings.sfxVolume });
    bus.emit('audio:unlocked', {});
  } catch (e) {
    console.warn('audio unlock failed', e);
  }
}

async function main() {
  // Phones joining a class game: skip the heavy 3D world entirely.
  const joinCode = params.get('join');
  if (joinCode !== null) {
    boot.classList.add('gone');
    setTimeout(() => boot.remove(), 1300);
    await app.go('join', { code: joinCode.toUpperCase() });
    return;
  }

  // Everyone else: build the world behind the boot screen, then wait for a click (audio unlock).
  const { getEngine } = await import('./core/engine');
  const engine = getEngine();
  engine.start();
  progress(0.05, 'Waking the forest…');
  const { createWorld } = await import('./world/World');
  const world = await createWorld((p, l) => progress(0.05 + p * 0.9, l));
  world.attach();
  progress(1, 'The morning light arrives before the sun.');
  gate.classList.add('show');

  const begin = async () => {
    window.removeEventListener('keydown', onKey);
    await unlockAudio();
    boot.classList.add('gone');
    setTimeout(() => boot.remove(), 1300);
    const route = params.get('screen') as any;
    if (params.has('host')) await app.go('host');
    else if (params.has('together')) await app.go('join', { code: (params.get('together') || '').toUpperCase(), together: true });
    else if (route) await app.go(route);
    else await app.go('menu');
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'Enter' || e.code === 'Space') begin();
  };
  $('#begin')!.addEventListener('click', begin, { once: true });
  window.addEventListener('keydown', onKey);
}

main().catch((err) => {
  console.error(err);
  label.textContent = 'Something went wrong while loading. Please refresh.';
});
