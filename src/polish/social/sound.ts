// Soft sounds for class chat and emotes: quiet, throttled, and off with Settings → Game → Class chat sounds.
import { audio } from '../../audio';
import { prefs } from '../prefs';

const last = new Map<string, number>();

/** play `name` unless the same sound played less than `gap` ms ago */
export function softSfx(name: string, volume: number, gap = 500) {
  if (!prefs.classSounds) return;
  const now = performance.now();
  if (now - (last.get(name) ?? -1e9) < gap) return;
  last.set(name, now);
  try {
    audio.sfx(name as never, { volume });
  } catch {
    /* audio not ready */
  }
}
