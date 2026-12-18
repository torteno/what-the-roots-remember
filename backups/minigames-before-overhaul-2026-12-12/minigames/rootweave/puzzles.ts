// Root Weave puzzle data + geometry + solver. Pure (no DOM, no imports) so it can be verified in node.
// Design space is 1000×625 (landscape). Nodes sit on the Mother Tree's exposed roots; edges ARE roots.

export type NodeType = 'source' | 'j' | 'knot' | 'heart' | 'cluster';
export interface PNode { id: string; x: number; y: number; type: NodeType; color?: 'violet' | 'red' | 'blue' }
export interface PEdge { a: string; b: string; bend: number }
export interface Puzzle { name: string; nodes: PNode[]; edges: PEdge[]; slack: number }

const N = (id: string, x: number, y: number, type: NodeType = 'j', color?: PNode['color']): PNode => ({ id, x, y, type, color });
const E = (a: string, b: string, bend = 0.1): PEdge => ({ a, b, bend });

export const PUZZLES: Puzzle[] = [
  {
    name: 'The First Roots',
    slack: 2,
    nodes: [
      N('S', 500, 120, 'source'), N('A', 300, 240), N('B', 500, 275), N('C', 700, 240), N('H', 500, 420, 'heart'),
      N('D', 320, 425), N('E', 680, 425), N('V', 130, 525, 'cluster', 'violet'), N('R', 500, 560, 'cluster', 'red'), N('L', 870, 525, 'cluster', 'blue'),
    ],
    edges: [E('S', 'A', 0.12), E('S', 'B', 0.04), E('S', 'C', -0.12), E('A', 'V', 0.14), E('A', 'D', -0.1), E('B', 'H', 0.05), E('H', 'R', -0.05), E('D', 'R', 0.12), E('E', 'R', -0.12), E('C', 'E', 0.1), E('C', 'L', -0.14), E('B', 'D', 0.08), E('B', 'E', -0.08)],
  },
  {
    name: 'The Knotted Heart',
    slack: 1,
    nodes: [
      N('S', 500, 95, 'source'), N('H', 500, 215, 'heart'), N('A', 300, 200), N('B', 700, 200), N('K', 500, 360, 'knot'), N('R', 500, 560, 'cluster', 'red'),
      N('D', 210, 380), N('V', 110, 540, 'cluster', 'violet'), N('E', 790, 380), N('L', 890, 540, 'cluster', 'blue'), N('F', 680, 470),
    ],
    edges: [
      E('S', 'H', 0.03), E('H', 'K', -0.03), E('S', 'A', 0.1), E('S', 'B', -0.1), E('A', 'K', 0.1), E('B', 'K', -0.1), E('K', 'R', 0.04), E('A', 'D', 0.1), E('D', 'V', -0.1),
      E('B', 'E', -0.1), E('E', 'L', 0.1), E('D', 'F', -0.06), E('F', 'L', 0.08), E('K', 'F', 0.08),
    ],
  },
  {
    name: 'Veins Beneath the Bark',
    slack: 1,
    nodes: [
      N('S', 500, 90, 'source'), N('A', 330, 175), N('B', 670, 175), N('H1', 500, 250, 'heart'), N('C', 185, 300), N('K', 410, 375, 'knot'), N('G', 610, 330),
      N('H2', 780, 300, 'heart'), N('D', 250, 470), N('E', 600, 480), N('F', 835, 445), N('V', 95, 560, 'cluster', 'violet'), N('R', 430, 585, 'cluster', 'red'),
      N('L', 905, 585, 'cluster', 'blue'),
    ],
    edges: [
      E('S', 'A', 0.1), E('S', 'B', -0.1), E('S', 'H1', 0.04), E('H1', 'K', 0.05), E('H1', 'G', -0.06), E('A', 'C', 0.1), E('A', 'K', -0.06), E('C', 'K', 0.08),
      E('C', 'V', -0.1), E('C', 'D', 0.06), E('D', 'V', 0.1), E('K', 'R', 0.05), E('D', 'E', -0.05), E('K', 'E', -0.08), E('G', 'E', 0.08), E('B', 'G', 0.1),
      E('B', 'H2', -0.08), E('H2', 'F', 0.08), E('G', 'F', -0.06), E('F', 'L', 0.1), E('E', 'L', 0.06),
    ],
  },
];

// ---------------------------------------------------------------- geometry
export interface Pt { x: number; y: number }
/** quadratic curve control point for an edge */
export function ctrl(a: Pt, b: Pt, bend: number): Pt {
  const dx = b.x - a.x, dy = b.y - a.y;
  return { x: (a.x + b.x) / 2 - dy * bend, y: (a.y + b.y) / 2 + dx * bend };
}
export function curvePts(a: Pt, b: Pt, bend: number, n = 24): Pt[] {
  const c = ctrl(a, b, bend);
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push({ x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y });
  }
  return out;
}
function segX(p: Pt, p2: Pt, q: Pt, q2: Pt): boolean {
  const d = (p2.x - p.x) * (q2.y - q.y) - (p2.y - p.y) * (q2.x - q.x);
  if (Math.abs(d) < 1e-9) return false;
  const t = ((q.x - p.x) * (q2.y - q.y) - (q.y - p.y) * (q2.x - q.x)) / d;
  const u = ((q.x - p.x) * (p2.y - p.y) - (q.y - p.y) * (p2.x - p.x)) / d;
  return t > 0.02 && t < 0.98 && u > 0.02 && u < 0.98;
}
/** crossing pairs (edge indices) between roots that don't share a node */
export function crossings(pz: Puzzle): [number, number][] {
  const pos = new Map(pz.nodes.map((n) => [n.id, n]));
  const curves = pz.edges.map((e) => curvePts(pos.get(e.a)!, pos.get(e.b)!, e.bend, 16));
  const out: [number, number][] = [];
  for (let i = 0; i < pz.edges.length; i++)
    for (let j = i + 1; j < pz.edges.length; j++) {
      const a = pz.edges[i], b = pz.edges[j];
      if (a.a === b.a || a.a === b.b || a.b === b.a || a.b === b.b) continue;
      let hit = false;
      for (let s = 0; s < 16 && !hit; s++) for (let k = 0; k < 16 && !hit; k++) if (segX(curves[i][s], curves[i][s + 1], curves[j][k], curves[j][k + 1])) hit = true;
      if (hit) out.push([i, j]);
    }
  return out;
}

// ---------------------------------------------------------------- power + solver
export function need(n: PNode) {
  return n.type === 'knot' ? 2 : 1;
}
/** which nodes are powered given laid edges (indices). Clusters are terminals; hearts never conduct. */
export function powered(pz: Puzzle, laid: Iterable<number>): Set<string> {
  const on = new Set<string>();
  const src = pz.nodes.find((n) => n.type === 'source')!;
  on.add(src.id);
  const L = [...laid].map((i) => pz.edges[i]);
  const byId = new Map(pz.nodes.map((n) => [n.id, n]));
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of pz.nodes) {
      if (on.has(n.id) || n.type === 'heart' || n.type === 'source') continue;
      let c = 0;
      for (const e of L) {
        const o = e.a === n.id ? e.b : e.b === n.id ? e.a : null;
        if (o && on.has(o) && byId.get(o)!.type !== 'cluster') c++;
      }
      if (c >= need(n)) {
        on.add(n.id);
        changed = true;
      }
    }
  }
  return on;
}
export function solved(pz: Puzzle, laid: Iterable<number>) {
  const on = powered(pz, laid);
  return pz.nodes.filter((n) => n.type === 'cluster').every((n) => on.has(n.id));
}
function heartEdge(pz: Puzzle, i: number) {
  const e = pz.edges[i];
  return pz.nodes.some((n) => n.type === 'heart' && (n.id === e.a || n.id === e.b));
}
/** minimal set of edges to ADD to `laid` to solve (respecting crossings), or null within maxAdd */
export function solve(pz: Puzzle, laid: number[], maxAdd = 12, cross = crossings(pz)): number[] | null {
  const laidSet = new Set(laid);
  const blocked = (i: number, set: Set<number>) => cross.some(([a, b]) => (a === i && set.has(b)) || (b === i && set.has(a)));
  const cand = pz.edges.map((_, i) => i).filter((i) => !laidSet.has(i) && !heartEdge(pz, i) && !blocked(i, laidSet));
  if (solved(pz, laid)) return [];
  for (let k = 1; k <= Math.min(maxAdd, cand.length); k++) {
    const idx: number[] = [];
    const rec = (start: number): number[] | null => {
      if (idx.length === k) {
        const set = new Set([...laid, ...idx.map((i) => cand[i])]);
        for (const i of idx) if (blocked(cand[i], set)) return null;
        return solved(pz, set) ? idx.map((i) => cand[i]) : null;
      }
      for (let i = start; i < cand.length; i++) {
        idx.push(i);
        const r = rec(i + 1);
        if (r) return r;
        idx.pop();
      }
      return null;
    };
    const r = rec(0);
    if (r) return r;
  }
  return null;
}
