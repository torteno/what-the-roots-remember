// Leaderboards & votes persistence. Supabase tables (see supabase/migrations/001_wtr_tables.sql) with a graceful
// localStorage fallback: every function resolves (never throws to the UI), and reports whether data is remote.
//
//   saveClassRun(run)            class hall of fame (one row per finished Grove)
//   savePlayerScores(rows)       top cultivators
//   saveVote(vote) / saveVotes() "Was it worth it?" — Story mode's ending calls saveVote({ source: 'story', ... })
//   fetchTopPlayers / fetchClassHallOfFame / fetchVoteTotals
import { getSupabase } from './supa';

export type WorthAnswer = 'yes' | 'no' | 'unsure';
export type VoteSource = 'story' | 'class' | 'solo';

export interface ClassRunRecord {
  room_code: string;
  class_name: string;
  players: number;
  total_score: number;
  tree_survived: boolean;
  tree_integrity: number;
  worth_yes: number;
  worth_no: number;
  worth_unsure: number;
  created_at?: string;
}

export interface PlayerScoreRecord {
  room_code: string;
  player_name: string;
  house: string;
  score: number;
  tungsten_used: number;
  flowers_given: number;
  leapt: boolean | null;
  /** 'stood' | 'fell' (class/solo) */
  ending: string;
  created_at?: string;
}

export interface VoteRecord {
  source: VoteSource;
  choice: WorthAnswer;
  /** story: ending id (e.g. 'restraint' | 'fall'); class: 'stood' | 'fell' */
  ending?: string | null;
  tungsten_used?: number | null;
  created_at?: string;
}

export interface Tally {
  yes: number;
  no: number;
  unsure: number;
}
export interface VoteTotals {
  all: Tally;
  bySource: Record<string, Tally>;
  byEnding: Record<string, Tally>;
}
export interface Fetched<T> {
  rows: T;
  /** true = from Supabase; false = this device's local records */
  remote: boolean;
}

const LS = { runs: 'wtr_lb_runs', players: 'wtr_lb_players', votes: 'wtr_lb_votes' };
const CAP = { runs: 60, players: 400, votes: 800 };
let tablesMissing = false;

// ------------------------------------------------------------------------------------------------ sanitising
const str = (s: unknown, max: number) => String(s ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
const int = (n: unknown, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));
const code = (s: unknown) => (str(s, 4).toUpperCase().replace(/[^A-Z]/g, '') + 'XXXX').slice(0, 4);
const choice = (c: unknown): WorthAnswer => (c === 'yes' || c === 'no' ? c : 'unsure');

function cleanRun(r: ClassRunRecord): ClassRunRecord {
  return {
    room_code: code(r.room_code),
    class_name: str(r.class_name, 40),
    players: int(r.players, 0, 200),
    total_score: int(r.total_score, 0, 100_000_000),
    tree_survived: !!r.tree_survived,
    tree_integrity: int(r.tree_integrity, 0, 100),
    worth_yes: int(r.worth_yes, 0, 200),
    worth_no: int(r.worth_no, 0, 200),
    worth_unsure: int(r.worth_unsure, 0, 200),
  };
}
function cleanPlayer(p: PlayerScoreRecord): PlayerScoreRecord {
  return {
    room_code: code(p.room_code),
    player_name: str(p.player_name, 16) || 'Villager',
    house: ['violet', 'red', 'blue'].includes(p.house) ? p.house : 'violet',
    score: int(p.score, 0, 10_000_000),
    tungsten_used: int(p.tungsten_used, 0, 1000),
    flowers_given: int(p.flowers_given, 0, 10000),
    leapt: p.leapt === null || p.leapt === undefined ? null : !!p.leapt,
    ending: str(p.ending, 24),
  };
}
function cleanVote(v: VoteRecord): VoteRecord {
  return {
    source: v.source === 'story' || v.source === 'solo' ? v.source : 'class',
    choice: choice(v.choice),
    ending: v.ending ? str(v.ending, 24) : null,
    tungsten_used: v.tungsten_used === null || v.tungsten_used === undefined ? null : int(v.tungsten_used, 0, 1000),
  };
}

// ------------------------------------------------------------------------------------------------ local store
function readLocal<T>(key: string): T[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function pushLocal<T>(key: string, rows: T[], cap: number) {
  try {
    const now = new Date().toISOString();
    const all = readLocal<T>(key).concat(rows.map((r) => ({ ...r, created_at: (r as any).created_at ?? now })));
    localStorage.setItem(key, JSON.stringify(all.slice(-cap)));
  } catch {}
}

async function remote() {
  if (tablesMissing) return null;
  return getSupabase();
}

function noteError(where: string, err: any) {
  const msg = String(err?.message ?? err ?? '');
  const c = String(err?.code ?? '');
  // 42P01 = undefined table; PGRST205/PGRST202 = not in PostgREST schema cache → the migration hasn't been run
  if (c === '42P01' || c.startsWith('PGRST2') || /does not exist|schema cache/i.test(msg)) {
    tablesMissing = true;
    console.info('[leaderboard] Supabase tables not found — using this device only. Run supabase/migrations/001_wtr_tables.sql.');
  } else console.warn(`[leaderboard] ${where} failed — saved locally instead`, msg);
}

async function insert(table: string, rows: object[]): Promise<boolean> {
  if (!rows.length) return true;
  try {
    const sb = await remote();
    if (!sb) return false;
    const { error } = await sb.from(table).insert(rows);
    if (error) {
      noteError(`insert ${table}`, error);
      return false;
    }
    return true;
  } catch (e) {
    noteError(`insert ${table}`, e);
    return false;
  }
}

// ------------------------------------------------------------------------------------------------ writes
export async function saveClassRun(run: ClassRunRecord): Promise<{ ok: boolean; remote: boolean }> {
  const r = cleanRun(run);
  const ok = await insert('wtr_class_runs', [r]);
  if (!ok) pushLocal(LS.runs, [r], CAP.runs);
  return { ok: true, remote: ok };
}

export async function savePlayerScores(rows: PlayerScoreRecord[]): Promise<{ ok: boolean; remote: boolean }> {
  const r = rows.map(cleanPlayer).slice(0, 200);
  const ok = await insert('wtr_player_scores', r);
  if (!ok) pushLocal(LS.players, r, CAP.players);
  return { ok: true, remote: ok };
}

export async function saveVotes(votes: VoteRecord[]): Promise<{ ok: boolean; remote: boolean }> {
  const r = votes.map(cleanVote).slice(0, 200);
  const ok = await insert('wtr_votes', r);
  if (!ok) pushLocal(LS.votes, r, CAP.votes);
  return { ok: true, remote: ok };
}

/** single "Was it worth it?" answer (Story mode's reflection screen uses this) */
export function saveVote(vote: VoteRecord) {
  return saveVotes([vote]);
}

// ------------------------------------------------------------------------------------------------ reads
async function select<T>(table: string, build: (q: any) => any): Promise<T[] | null> {
  try {
    const sb = await remote();
    if (!sb) return null;
    const { data, error } = await build(sb.from(table));
    if (error) {
      noteError(`select ${table}`, error);
      return null;
    }
    return (data ?? []) as T[];
  } catch (e) {
    noteError(`select ${table}`, e);
    return null;
  }
}

export async function fetchTopPlayers(limit = 25): Promise<Fetched<PlayerScoreRecord[]>> {
  const rows = await select<PlayerScoreRecord>('wtr_player_scores', (q) =>
    q.select('room_code,player_name,house,score,tungsten_used,flowers_given,leapt,ending,created_at').order('score', { ascending: false }).limit(limit),
  );
  if (rows) return { rows, remote: true };
  const local = readLocal<PlayerScoreRecord>(LS.players).sort((a, b) => b.score - a.score).slice(0, limit);
  return { rows: local, remote: false };
}

export async function fetchClassHallOfFame(limit = 20): Promise<Fetched<ClassRunRecord[]>> {
  const rows = await select<ClassRunRecord>('wtr_class_runs', (q) =>
    q
      .select('room_code,class_name,players,total_score,tree_survived,tree_integrity,worth_yes,worth_no,worth_unsure,created_at')
      .order('tree_survived', { ascending: false })
      .order('total_score', { ascending: false })
      .limit(limit),
  );
  if (rows) return { rows, remote: true };
  const local = readLocal<ClassRunRecord>(LS.runs)
    .sort((a, b) => Number(b.tree_survived) - Number(a.tree_survived) || b.total_score - a.total_score)
    .slice(0, limit);
  return { rows: local, remote: false };
}

const emptyTally = (): Tally => ({ yes: 0, no: 0, unsure: 0 });

export async function fetchVoteTotals(): Promise<Fetched<VoteTotals>> {
  const out: VoteTotals = { all: emptyTally(), bySource: {}, byEnding: {} };
  const add = (source: string, ending: string, c: WorthAnswer, n: number) => {
    out.all[c] += n;
    (out.bySource[source] ??= emptyTally())[c] += n;
    if (ending) (out.byEnding[ending] ??= emptyTally())[c] += n;
  };
  const rows = await select<{ source: string; ending: string; choice: WorthAnswer; votes: number }>('wtr_vote_totals', (q) =>
    q.select('source,ending,choice,votes').limit(500),
  );
  if (rows) {
    for (const r of rows) add(r.source, r.ending, choice(r.choice), Number(r.votes) || 0);
    return { rows: out, remote: true };
  }
  for (const v of readLocal<VoteRecord>(LS.votes)) add(v.source, v.ending ?? '', choice(v.choice), 1);
  return { rows: out, remote: false };
}
