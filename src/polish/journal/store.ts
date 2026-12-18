// The Journal's transcript: every line the player has read, kept per chapter in localStorage.
// A chapter's page starts fresh each time that chapter starts (chapters always play from their
// beginning), so replaying or restarting a chapter replaces its page instead of doubling it.
import { bus, Emitter } from '../../core/events';
import { linesBus } from '../lines';

export interface JLine {
  /** n = narration, s = speech, c = choice */
  k: 'n' | 's' | 'c';
  sp?: string;
  t: string;
  /** choice options, and the picked index */
  o?: string[];
  p?: number;
}

interface JData {
  v: 1;
  current: string | null;
  chapters: Record<string, JLine[]>;
  /** when each chapter's page was last written (ms) */
  at: Record<string, number>;
}

const KEY = 'wtr_polish_journal_v1';
const MAX_PER_CHAPTER = 600;

function fresh(): JData {
  return { v: 1, current: null, chapters: {}, at: {} };
}

function load(): JData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh();
    const d = JSON.parse(raw);
    return d && d.v === 1 && d.chapters ? { ...fresh(), ...d } : fresh();
  } catch {
    return fresh();
  }
}

const data = load();
export const journalBus = new Emitter<{ changed: { chapter: string } }>();

let saveTimer: number | undefined;
function persist(now = false) {
  clearTimeout(saveTimer);
  const write = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      /* storage full or blocked: the journal just won't survive a reload */
    }
  };
  if (now) write();
  else saveTimer = window.setTimeout(write, 700);
}

const norm = (s: string) => s.replace(/[“”"‘’'()….\s]/g, '').toLowerCase();

function push(line: JLine) {
  const id = data.current;
  if (!id) return;
  const page = (data.chapters[id] ??= []);
  const last = page[page.length - 1];
  // the same line arriving twice in a row (a subtitle echoing the dialogue box) is written once
  if (last && last.k === line.k && last.t === line.t && (last.sp ?? '') === (line.sp ?? '')) return;
  // after a choice, the player saying the chosen words aloud is already on the page
  if (line.k === 's' && line.sp === 'You' && last?.k === 'c' && last.p !== undefined && last.o && norm(last.o[last.p]) === norm(line.t)) return;
  page.push(line);
  if (page.length > MAX_PER_CHAPTER) page.splice(0, page.length - MAX_PER_CHAPTER);
  data.at[id] = Date.now();
  persist();
  journalBus.emit('changed', { chapter: id });
}

export const journal = {
  page(id: string): JLine[] {
    return data.chapters[id] ?? [];
  },
  has(id: string) {
    return (data.chapters[id]?.length ?? 0) > 0;
  },
  current() {
    return data.current;
  },
  total() {
    return Object.values(data.chapters).reduce((n, p) => n + p.length, 0);
  },
  clear() {
    Object.assign(data, fresh());
    persist(true);
    journalBus.emit('changed', { chapter: '' });
  },
};

export function installJournal() {
  bus.on('story:chapter', ({ id }) => {
    data.current = id;
    data.chapters[id] = [];
    data.at[id] = Date.now();
    persist();
    journalBus.emit('changed', { chapter: id });
  });
  linesBus.on('line', (l) => push({ k: l.kind === 'narration' ? 'n' : 's', sp: l.speaker || undefined, t: l.text }));
  linesBus.on('choices', ({ options }) => push({ k: 'c', t: '', o: options }));
  linesBus.on('picked', ({ options, index }) => {
    const page = data.current ? data.chapters[data.current] : null;
    if (!page) return;
    // mark the most recent matching choice entry
    for (let i = page.length - 1; i >= Math.max(0, page.length - 8); i--) {
      const e = page[i];
      if (e.k === 'c' && e.p === undefined && e.o?.join('|') === options.join('|')) {
        e.p = index;
        persist();
        journalBus.emit('changed', { chapter: data.current! });
        return;
      }
    }
  });
  window.addEventListener('pagehide', () => persist(true));
}
