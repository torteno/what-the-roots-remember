// Which version of each story minigame plays: the new (v2) overhaul or the classic original.
// Stored on this device (localStorage). Read every time a minigame starts, so a change made in Settings —
// even from the pause menu in the middle of a chapter — applies to the next minigame.
// Defaults: every new version on.

export type MgId = 'natural' | 'resonance' | 'tungsten' | 'rootweave' | 'leap';
export type MgVersion = 'new' | 'classic';

export interface MgInfo {
  id: MgId;
  /** chapter label, e.g. "Chapter I" */
  chapter: string;
  name: string;
  /** what the new version plays like */
  newBlurb: string;
  /** what the classic version plays like */
  classicBlurb: string;
}

export const MG_LIST: MgInfo[] = [
  {
    id: 'natural',
    chapter: 'Chapter I',
    name: 'The Farm Beds',
    newBlurb: 'A morning at the farm bed, from dawn to noon. Water five violet plants to the line while the wet soil creeps down to their roots, pull weeds up by hand and flick off the beetles. At noon, look for blooms.',
    classicBlurb: 'Hold to water the flower and to let the days pass.',
  },
  {
    id: 'resonance',
    chapter: 'Chapter II',
    name: 'The Singing Vein',
    newBlurb: 'Tune your chisel to the vein’s note until the rock sings, then strike on the pulse. Each seam behaves differently, the strain raises your heart rate, and each fragment lights up a carving the ancestors left behind.',
    classicBlurb: 'Strike when a swelling ring fills the halo.',
  },
  {
    id: 'tungsten',
    chapter: 'Chapter III',
    name: 'Silver Cultivation',
    newBlurb: 'Crush and grind the fragments, pour a dose you can’t take back while the worms flee the soil, then steer the silver stem through the window light until it blooms at sunset.',
    classicBlurb: 'Grind, choose a dose on a slider, and tap timing rings while the flower grows.',
  },
  {
    id: 'rootweave',
    chapter: 'Chapter IV',
    name: 'The Root Weave',
    newBlurb: 'Draw tungsten strands through the Mother Tree’s roots in single strokes, with a spool that runs out, across several chambers. The tree’s pulse strains with every strand.',
    classicBlurb: 'One puzzle. Drag one root at a time to light three blooms.',
  },
  {
    id: 'leap',
    chapter: 'Chapter V',
    name: 'The Leap',
    newBlurb: 'The world slows to your heartbeat. Two beats set the rhythm across the screen. Leap on the third, as its gold reaches the light. Tapping along early is forgiven.',
    classicBlurb: 'Press when the shrinking ring meets the band.',
  },
];

const KEY = 'wtr.minigames';
type Store = { v: 1; versions: Partial<Record<MgId, MgVersion>> };

function read(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as Store;
      if (s && s.v === 1 && s.versions && typeof s.versions === 'object') return s;
    }
  } catch {
    /* storage blocked or corrupt: fall back to defaults */
  }
  return { v: 1, versions: {} };
}
function write(s: Store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

const listeners = new Set<() => void>();
function emit() {
  for (const f of listeners) {
    try {
      f();
    } catch {
      /* ignore */
    }
  }
}

/** URL override for testing / presenting: ?mg=classic or ?mg=new forces every minigame */
function urlOverride(): MgVersion | null {
  try {
    const m = /[?&]mg=(new|classic)\b/.exec(location.search);
    return m ? (m[1] as MgVersion) : null;
  } catch {
    return null;
  }
}

export function mgVersion(id: MgId): MgVersion {
  return urlOverride() ?? read().versions[id] ?? 'new';
}
export function useNewMinigame(id: MgId): boolean {
  return mgVersion(id) === 'new';
}
export function setMgVersion(id: MgId, v: MgVersion) {
  const s = read();
  s.versions[id] = v;
  write(s);
  emit();
}
export function setAllMgVersions(v: MgVersion) {
  const s = read();
  for (const m of MG_LIST) s.versions[m.id] = v;
  write(s);
  emit();
}
/** 'new' | 'classic' when every minigame agrees, otherwise 'mixed' */
export function allMgVersion(): MgVersion | 'mixed' {
  const vs = new Set(MG_LIST.map((m) => mgVersion(m.id)));
  return vs.size === 1 ? [...vs][0] : 'mixed';
}
export function resetMgVersions() {
  write({ v: 1, versions: {} });
  emit();
}
export function onMgPrefs(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
