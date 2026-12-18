// Polish-layer preferences: everything the extended Settings screen controls that is NOT in the
// shared SaveData schema (src/core/save.ts). Stored under its own localStorage key so it never
// collides with the core save format. Core settings (volumes, subtitles, reduce motion, sensitivity,
// invert Y, show FPS) still live in save.settings and are edited through setSetting().
import { Emitter } from '../core/events';

export type SubSize = 's' | 'm' | 'l' | 'xl';
export type SubBg = 'none' | 'soft' | 'solid';
export type ColorFilter = 'off' | 'protan' | 'deutan' | 'tritan';
export type GfxKey = 'shadows' | 'bloom' | 'godRays' | 'dof' | 'smaa' | 'chromatic';

export type AutoPace = 'slow' | 'normal' | 'fast';
export type Rumble = 'off' | 'low' | 'full';
export type PadSprint = 'click' | 'hold';

export interface Prefs {
  // ---- graphics (overrides on top of the quality preset; missing key = follow the preset)
  gfx: Partial<Record<GfxKey, boolean>>;
  /** multiplier on the preset's pixel-ratio cap (0.5..1) */
  renderScale: number;
  adaptiveRes: boolean;
  filmGrain: boolean;
  /** 0..10, 5 = neutral (applied as a gamma curve on the 3D view only) */
  brightness: number;

  // ---- accessibility
  subSize: SubSize;
  subBg: SubBg;
  readableFont: boolean;
  /** interface text scale 0.9..1.3 */
  textScale: number;
  colorFilter: ColorFilter;
  /** 0..1 */
  colorStrength: number;
  highContrast: boolean;
  ringToasts: boolean;
  /** "The roots will remember that." after choices that matter */
  choiceNotes: boolean;
  /** dialogue lines move on by themselves (waits for read-aloud) */
  autoAdvance: boolean;
  autoPace: AutoPace;
  /** holds (sprint, "Hold — ..." interactions) become one press on, one press off */
  pressOnce: boolean;

  // ---- controller
  rumble: Rumble;
  /** stick camera speed multiplier (0.4..2) */
  padLook: number;
  padSprint: PadSprint;

  // ---- story
  /** "Previously…" when continuing or jumping to a chapter */
  recaps: boolean;
  /** title and quotes over the forest when the main menu is left alone */
  idleTitle: boolean;

  // ---- read-aloud narration (Web Speech API)
  narrate: boolean;
  narrateDialogue: boolean;
  narrateChoices: boolean;
  voiceURI: string;
  voiceRate: number;
  voiceVolume: number;

  // ---- audio
  muteInBackground: boolean;

  // ---- class mode (Story Together chat and emotes)
  /** show the class chat (off = this device sees no chat lines and can't send any) */
  classChat: boolean;
  /** classmates' lines appear as speech bubbles above their lanterns */
  classBubbles: boolean;
  /** soft sounds when a line or an emote arrives */
  classSounds: boolean;

  // ---- photo mode
  photoWatermark: boolean;
  photoSuperRes: boolean;
}

export const DEFAULT_PREFS: Prefs = {
  gfx: {},
  renderScale: 1,
  adaptiveRes: true,
  filmGrain: true,
  brightness: 5,
  subSize: 'm',
  subBg: 'none',
  readableFont: false,
  textScale: 1,
  colorFilter: 'off',
  colorStrength: 1,
  highContrast: false,
  ringToasts: true,
  choiceNotes: true,
  autoAdvance: false,
  autoPace: 'normal',
  pressOnce: false,
  rumble: 'full',
  padLook: 1,
  padSprint: 'click',
  recaps: true,
  idleTitle: true,
  narrate: false,
  narrateDialogue: true,
  narrateChoices: false,
  voiceURI: '',
  voiceRate: 1,
  voiceVolume: 1,
  muteInBackground: false,
  classChat: true,
  classBubbles: true,
  classSounds: true,
  photoWatermark: true,
  photoSuperRes: false,
};

const KEY = 'wtr_polish_prefs_v1';

function load(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULT_PREFS);
    const d = JSON.parse(raw);
    return { ...structuredClone(DEFAULT_PREFS), ...d, gfx: { ...(d?.gfx ?? {}) } };
  } catch {
    return structuredClone(DEFAULT_PREFS);
  }
}

export const prefs: Prefs = load();

export const prefsBus = new Emitter<{ changed: { key: keyof Prefs | 'all' } }>();

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* private mode / storage full */
  }
}

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  prefs[key] = value;
  persist();
  prefsBus.emit('changed', { key });
}

export function setGfx(key: GfxKey, value: boolean | null) {
  const next = { ...prefs.gfx };
  if (value === null) delete next[key];
  else next[key] = value;
  setPref('gfx', next);
}

/** Restore a subset (or all) of the preferences to their defaults. */
export function resetPrefs(keys?: (keyof Prefs)[]) {
  const ks = keys ?? (Object.keys(DEFAULT_PREFS) as (keyof Prefs)[]);
  for (const k of ks) (prefs as any)[k] = structuredClone(DEFAULT_PREFS[k]);
  persist();
  prefsBus.emit('changed', { key: 'all' });
}
