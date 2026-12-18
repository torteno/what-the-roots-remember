// Persistent save + settings (localStorage). Small, versioned, defensive.
import { bus } from './events';

export interface Settings {
  masterVolume: number; // 0..1
  musicVolume: number;
  sfxVolume: number;
  subtitles: boolean;
  reduceMotion: boolean; // less camera shake / flashes
  mouseSensitivity: number; // multiplier, 1 = default
  invertY: boolean;
  showFps: boolean;
}

export interface StoryStats {
  tungstenUsed: number;
  flowersGrown: number;
  flowersGiven: number;
  villagersHelped: number;
  heartEpisodes: number;
  restraint: number; // count of times the player held back
  timePlayed: number; // seconds
}

export interface SaveData {
  version: 1;
  chapter: number; // index of the furthest chapter reached
  codex: string[]; // unlocked codex entry ids
  choices: Record<string, string>; // story choice id -> value
  stats: StoryStats;
  endingsSeen: string[];
  seenIntro: boolean;
  playerName: string;
  settings: Settings;
}

const KEY = 'wtr_save_v1';

export const DEFAULT_SETTINGS: Settings = {
  masterVolume: 0.9,
  musicVolume: 0.8,
  sfxVolume: 0.9,
  subtitles: true,
  reduceMotion: false,
  mouseSensitivity: 1,
  invertY: false,
  showFps: false,
};

function fresh(): SaveData {
  return {
    version: 1,
    chapter: 0,
    codex: [],
    choices: {},
    stats: { tungstenUsed: 0, flowersGrown: 0, flowersGiven: 0, villagersHelped: 0, heartEpisodes: 0, restraint: 0, timePlayed: 0 },
    endingsSeen: [],
    seenIntro: false,
    playerName: '',
    settings: { ...DEFAULT_SETTINGS },
  };
}

function load(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh();
    const d = JSON.parse(raw);
    const base = fresh();
    return { ...base, ...d, stats: { ...base.stats, ...d.stats }, settings: { ...base.settings, ...d.settings } };
  } catch {
    return fresh();
  }
}

export const save: SaveData = load();

export function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    /* storage full / private mode */
  }
}

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  save.settings[key] = value;
  persist();
  bus.emit('settings:changed', { key, value });
}

/** Reset story progress (keeps settings + codex). */
export function resetStory() {
  const s = save.settings;
  const codex = save.codex;
  const endings = save.endingsSeen;
  Object.assign(save, fresh(), { settings: s, codex, endingsSeen: endings });
  persist();
}
