// Ring tracker: listens to the game's existing events (story chapters, choices, codex unlocks,
// screen changes) and the saved stats, and awards rings. Nothing else in the game has to call it,
// though anyone may: rings.award('id').
import { bus, Emitter } from '../../core/events';
import { save } from '../../core/save';
import { RINGS, RING_BY_ID, type RingDef } from './data';

const KEY = 'wtr_rings_v1';

function load(): Record<string, number> {
  try {
    const raw = localStorage.getItem(KEY);
    const d = raw ? JSON.parse(raw) : {};
    return d && typeof d === 'object' ? d : {};
  } catch {
    return {};
  }
}

const earned: Record<string, number> = load();
export const ringsBus = new Emitter<{ earned: { ring: RingDef; at: number } }>();

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(earned));
  } catch {
    /* ignore */
  }
}

export const rings = {
  has(id: string) {
    return id in earned;
  },
  when(id: string): number | null {
    return earned[id] ?? null;
  },
  count() {
    return RINGS.filter((r) => r.id in earned).length;
  },
  total() {
    return RINGS.length;
  },
  award(id: string) {
    const ring = RING_BY_ID[id];
    if (!ring || id in earned) return false;
    const at = Date.now();
    earned[id] = at;
    persist();
    ringsBus.emit('earned', { ring, at });
    return true;
  },
  /** wipe (Settings → Data → Erase progress) */
  reset() {
    for (const k of Object.keys(earned)) delete earned[k];
    persist();
  },
};
(window as any).__rings = rings;

// ------------------------------------------------------------------------------------- triggers

const CHAPTER_RING: Record<string, string> = {
  ch1: 'first_light',
  ch2: 'sealed',
  ch3: 'three_weeks',
  ch4: 'careful',
  ch5: 'now_i_ran',
};

let codexTotals: { all: number; traits: string[] } | null = null;
async function codexInfo() {
  if (codexTotals) return codexTotals;
  try {
    const mod: any = await import('../../story/codex');
    const list: { id: string; category: string }[] = mod.CODEX ?? [];
    codexTotals = { all: list.length, traits: list.filter((e) => e.category === 'Dystopian Trait').map((e) => e.id) };
  } catch {
    codexTotals = { all: 16, traits: [] };
  }
  return codexTotals;
}

async function checkCodex() {
  const n = save.codex.length;
  if (n >= 1) rings.award('first_codex');
  if (n < 3) return;
  const info = await codexInfo();
  if (info.traits.length && info.traits.every((id) => save.codex.includes(id))) rings.award('traits');
  if (info.all > 0 && n >= info.all) rings.award('archivist');
}

function checkStats() {
  const s = save.stats;
  if ((s.heartEpisodes ?? 0) >= 1) rings.award('episode');
  if ((s.flowersGiven ?? 0) >= 3) rings.award('many_hands');
  if ((s.restraint ?? 0) >= 3) rings.award('patience');
}

function checkEndings() {
  const e = save.endingsSeen;
  if (e.includes('fall')) rings.award('remember');
  if (e.includes('restraint')) rings.award('slowly');
  if (e.includes('fall') && e.includes('restraint')) rings.award('both_roads');
}

// "first try" leap: Chapter V must be played this session with no failed attempt recorded
let ch5Session = false;
let leapFailed = false;

function onChoice(id: string, value: string) {
  switch (id) {
    case 'ration':
      if (value === 'left') rings.award('half_petal');
      break;
    case 'elder_source':
      if (value === 'honest') rings.award('honest');
      break;
    case 'elder_heart':
      if (value === 'spoke') rings.award('neither');
      break;
    case 'shattered':
      if (Number(value) === 0 && Number(save.choices['fragments'] ?? 3) >= 1) rings.award('steady_hands');
      break;
    case 'dose': {
      const d = Number(value);
      if (d <= 0.2) rings.award('light_hand');
      if (d >= 0.9) rings.award('silver_future');
      break;
    }
    case 'press_flower':
      if (value === 'step_back') rings.award('slowly');
      break;
    case 'leap_attempts':
      leapFailed = true;
      break;
    case 'worth_it':
      rings.award('worth_it');
      break;
  }
  checkStats();
}

export function installRings() {
  bus.on('story:chapter', ({ id }) => {
    const r = CHAPTER_RING[id];
    if (r) rings.award(r);
    if (id === 'ch5') {
      ch5Session = true;
      leapFailed = false;
    }
    if (id === 'epilogue') {
      if (ch5Session && !leapFailed) rings.award('first_leap');
      rings.award('remember');
    }
    checkStats();
    checkEndings();
  });
  bus.on('story:choice', ({ id, value }) => onChoice(id, value));
  bus.on('codex:unlocked', () => void checkCodex());
  bus.on('screen:changed', ({ to }) => {
    if (to === 'host') rings.award('host');
    else if (to === 'join') rings.award('join');
    else if (to === 'solo-grove') rings.award('solo');
    checkStats();
    checkEndings();
  });
  // stats are bumped directly in save.stats (no event); sample them now and then
  window.setInterval(checkStats, 3000);
  // catch up with progress made before rings existed
  setTimeout(() => {
    void checkCodex();
    checkStats();
    checkEndings();
    const c = save.choices;
    if (c.ration === 'left') rings.award('half_petal');
    if (c.elder_source === 'honest') rings.award('honest');
    if (c.elder_heart === 'spoke') rings.award('neither');
    if (c.worth_it) rings.award('worth_it');
  }, 1500);
}
