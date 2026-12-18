// Story progress that doesn't fit the shared SaveData shape (prosperity/forest bars, checkpoints).
// Choices and stats still go to save.choices / save.stats so other screens (credits, leaderboards) see them.
import { bus } from '../core/events';
import { persist, save } from '../core/save';

export interface ChapterInfo {
  id: string;
  num: string;
  title: string;
  sub: string;
  /** in-fiction day number (for the reflection "days in the village" stat) */
  day: number;
}

export const CHAPTERS: ChapterInfo[] = [
  { id: 'ch1', num: 'Chapter I', title: 'The Morning Light', sub: 'The morning light arrived before the sun.', day: 1 },
  { id: 'ch2', num: 'Chapter II', title: 'The Sealed Caves', sub: 'Those tunnels were sealed for a reason.', day: 1 },
  { id: 'ch3', num: 'Chapter III', title: 'Three Weeks', sub: 'Normally, it would take months.', day: 22 },
  { id: 'ch4', num: 'Chapter IV', title: 'Be Careful What You Ask of It', sub: 'Perhaps the tree itself could sustain hundreds.', day: 23 },
  { id: 'ch5', num: 'Chapter V', title: 'The Fall', sub: 'For years, I had stopped halfway.', day: 23 },
  { id: 'epilogue', num: 'Epilogue', title: 'What the Roots Remember', sub: 'My shadow stretched between them and the roots.', day: 24 },
];

export interface StoryState {
  chapter: number;
  step: string | null;
  /** 0..100 village prosperity (Ch. III+) */
  prosperity: number;
  /** 0..100 forest health (Ch. III+) */
  forest: number;
  /** vignettes / villagers met in chapter I */
  met: string[];
  ending: 'fall' | 'restraint' | null;
}

const KEY = 'wtr_story_state_v1';

function fresh(): StoryState {
  return { chapter: 0, step: null, prosperity: 10, forest: 100, met: [], ending: null };
}

function load(): StoryState {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...fresh(), ...JSON.parse(raw) } : fresh();
  } catch {
    return fresh();
  }
}

export const storyState: StoryState = load();

export function saveStoryState() {
  try {
    localStorage.setItem(KEY, JSON.stringify(storyState));
  } catch {
    /* ignore */
  }
  persist();
}

export function resetStoryState() {
  Object.assign(storyState, fresh());
  saveStoryState();
}

/** Record a story choice (save.choices + event). */
export function recordChoice(id: string, value: string) {
  save.choices[id] = value;
  persist();
  bus.emit('story:choice', { id, value });
}

export function addStat(key: keyof typeof save.stats, amount = 1) {
  save.stats[key] = (save.stats[key] ?? 0) + amount;
  persist();
}
