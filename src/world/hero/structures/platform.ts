// Ring platforms wrapped around a trunk: concentric chord planks from fallen-tree wood, radial joists,
// diagonal braces into the bark, a rim log, woven-branch railing and hanging fungus lanterns.
import * as THREE from 'three';
import type { CollisionWorld } from '../../collision';
import { frameMatrix, smoothPath } from '../common/builder';
import type { Sink } from '../common/buckets';

const TAU = Math.PI * 2;
const norm = (a: number) => ((a % TAU) + TAU) % TAU;
/** is angle a inside the CCW arc a0→a1 */
export const inArc = (a: number, a0: number, a1: number) => {
  const s = norm(a0), e = norm(a1), x = norm(a);
  return s <= e ? x >= s && x <= e : x >= s || x <= e;
};

export interface RingPlatformSpec {
  center: THREE.Vector3; // axis (xz); y ignored
  y: number; // deck top height (world)
  r0: number; // inner radius (bark)
  r1: number; // outer radius
  /** inner radius function for braces (trunk radius at height y) */
  trunkR?: (y: number) => number;
  /** optional partial deck [a0,a1] (CCW) */
  arc?: [number, number];
  /** one stairwell hole in the inner band: angles a0→a1, from r0 to rOut */
  hole?: { a0: number; a1: number; rOut: number };
  /** openings in the outer railing */
  railGaps?: [number, number][];
  lanternEvery?: number;
  glow?: 'glowMoss' | 'glowAmber';
  rng: () => number;
  tag?: string;
  /** railing on radial ends of a partial arc */
  endRails?: boolean;
  /** angles where rim + rails are cut into separate pieces (Mother Tree split halves) */
  breaks?: number[];
}

export interface LanternSpot {
  pos: THREE.Vector3;
  kind: 'moss' | 'amber';
}

export function buildRingPlatform(sink: Sink, spec: RingPlatformSpec, col?: CollisionWorld): LanternSpot[] {
  const { center: C, y, r0, r1, rng } = spec;
  const lanterns: LanternSpot[] = [];
  const arcOk = (a: number) => !spec.arc || inArc(a, spec.arc[0], spec.arc[1]);
  const inHole = (a: number, r: number) => !!spec.hole && r < spec.hole.rOut && inArc(a, spec.hole.a0, spec.hole.a1);
  const m = new THREE.Matrix4();
  const P = (a: number, r: number, yy: number) => new THREE.Vector3(C.x + Math.cos(a) * r, yy, C.z + Math.sin(a) * r);

  // ---- planks (concentric chords)
  const pw = 0.36;
  for (let rr = r0 + 0.22; rr < r1 - 0.05; rr += pw + 0.035) {
    const n = Math.max(6, Math.ceil((TAU * rr) / (1.6 + rng() * 0.6)));
    const off = rng() * TAU;
    for (let k = 0; k < n; k++) {
      const a0 = off + (k / n) * TAU, a1 = off + ((k + 1) / n) * TAU;
      const am = (a0 + a1) / 2;
      if (!arcOk(a0) || !arcOk(a1) || inHole(am, rr) || inHole(a0, rr) || inHole(a1, rr)) continue;
      if (rng() < 0.015) continue; // a missing plank here and there
      const pa = P(a0, rr, 0), pb = P(a1, rr, 0);
      const len = pa.distanceTo(pb) + 0.02;
      const mid = pa.add(pb).multiplyScalar(0.5);
      mid.y = y - 0.06 + (rng() - 0.5) * 0.025;
      const tang = new THREE.Vector3(-Math.sin(am), (rng() - 0.5) * 0.02, Math.cos(am));
      frameMatrix(mid, tang, new THREE.Vector3(0, 1, 0), 1, m);
      const b = sink('wood', mid);
      const v = 0.75 + rng() * 0.4;
      b.setColor(v, v * (0.92 + rng() * 0.08), v * (0.85 + rng() * 0.1));
      b.box(m, pw, 0.11, len, 0.5);
    }
  }
  // ---- joists, rim log and braces
  const nJ = Math.max(8, Math.round((TAU * r1) / 3.2));
  for (let k = 0; k < nJ; k++) {
    const a = (k / nJ) * TAU + 0.05;
    if (!arcOk(a)) continue;
    // a joist never crosses the stairwell (or the last steps below it): it starts at the hole's outer edge
    const overStairs = !!spec.hole && inArc(a, spec.hole.a0 - 0.14, spec.hole.a1 + 0.03);
    const pa = P(a, overStairs ? spec.hole!.rOut : r0 - 0.2, y - 0.3), pb = P(a, r1 - 0.05, y - 0.3);
    const b = sink('wood', pb);
    b.setColor(0.6, 0.55, 0.5);
    frameMatrix(pa.clone().add(pb).multiplyScalar(0.5), pb.clone().sub(pa), new THREE.Vector3(0, 1, 0), 1, m);
    b.box(m, 0.3, 0.34, pa.distanceTo(pb), 0.5);
    const drop = Math.min(5, (r1 - r0) * 0.75);
    // nor does a brace cut through the flight that climbs to this deck
    const inFlight = !!spec.hole && inArc(a, spec.hole.a0 - Math.max(0, drop - 0.2) / (0.5 * (spec.hole.rOut - 1)), spec.hole.a0 + 0.1);
    if (k % 2 === 0 && spec.trunkR && !inFlight) {
      const yb = y - drop;
      const pt = P(a, spec.trunkR(yb) - 0.3, yb);
      const pe = P(a, r1 - 0.8, y - 0.4);
      const bb = sink('branch', pe);
      bb.setColor(0.8, 0.75, 0.7);
      bb.log(pt, pe, 0.24, 0.18, 6, false, 1, 0.5);
    }
  }
  const rimPts: THREE.Vector3[] = [];
  const a0 = spec.arc ? spec.arc[0] : 0;
  let span = spec.arc ? norm(spec.arc[1] - spec.arc[0]) : TAU;
  if (span === 0) span = TAU;
  const rimN = Math.ceil(span / 0.08);
  const brk = spec.breaks ?? [];
  const flushRim = () => {
    if (rimPts.length >= 2) {
      const rb = sink('branch', rimPts[Math.floor(rimPts.length / 2)]);
      rb.setColor(0.85, 0.8, 0.75);
      rb.tube(rimPts, () => 0.22, { radial: 7, uScale: 1, vScale: 0.5 });
    }
    rimPts.length = 0;
  };
  for (let i = 0; i <= rimN; i++) {
    const a = a0 + (span * i) / rimN;
    if (i > 0 && brk.some((b) => inArc(b, a - span / rimN, a))) flushRim();
    rimPts.push(P(a, r1 - 0.08, y - 0.22));
  }
  flushRim();

  // ---- railing (posts + twisted top rail + woven diagonals), with gaps
  const gaps = [...(spec.railGaps ?? []), ...brk.map((b) => [b - 0.004, b + 0.004] as [number, number])];
  const railOk = (a: number) => arcOk(a) && !gaps.some(([g0, g1]) => inArc(a, g0, g1));
  const rr = r1 - 0.2;
  const postStep = 2.3 / rr;
  const nPost = Math.ceil(span / postStep);
  let run: THREE.Vector3[] = [];
  let runLow: THREE.Vector3[] = [];
  const flushRun = () => {
    if (run.length >= 2) {
      const b = sink('branch', run[0]);
      b.setColor(0.9, 0.85, 0.8);
      const sp = smoothPath(run, Math.max(2, run.length * 4));
      b.tube(sp, () => 0.075, { radial: 6, vScale: 0.6 });
      // second strand twisting around the top rail (woven look)
      const tw = sp.map((p, i) => p.clone().add(new THREE.Vector3(0, Math.sin(i * 0.9) * 0.08, 0)).add(new THREE.Vector3(Math.cos(i * 0.9) * 0.06, 0, Math.sin(i * 0.9) * 0.06)));
      b.tube(tw, () => 0.04, { radial: 5, vScale: 0.6 });
      const spl = smoothPath(runLow, Math.max(2, runLow.length * 4));
      b.tube(spl, () => 0.05, { radial: 5, vScale: 0.6 });
      if (col)
        for (let i = 0; i < run.length - 1; i++)
          col.addBlocker({ kind: 'segment', ax: run[i].x, az: run[i].z, bx: run[i + 1].x, bz: run[i + 1].z, r: 0.12, y0: y - 0.3, y1: y + 1.1, tag: spec.tag });
    }
    run = [];
    runLow = [];
  };
  let postIdx = 0;
  for (let i = 0; i <= nPost; i++) {
    const a = a0 + Math.min(span, i * postStep);
    if (!railOk(a)) {
      flushRun();
      continue;
    }
    const top = P(a, rr, y + 1.02 + (rng() - 0.5) * 0.04);
    run.push(top);
    runLow.push(P(a, rr, y + 0.5));
    const b = sink('branch', top);
    b.setColor(0.8, 0.76, 0.7);
    b.log(P(a, rr, y - 0.1), P(a, rr, y + 1.12), 0.075, 0.06, 5, true, 1, 0.6);
    // woven diagonals to the next post
    const an = a + postStep;
    if (i < nPost && railOk(an)) {
      b.log(P(a, rr, y + 0.1), P(an, rr, y + 0.95), 0.03, 0.03, 4, false);
      b.log(P(a, rr, y + 0.95), P(an, rr, y + 0.1), 0.03, 0.03, 4, false);
    }
    // hanging fungus lantern
    if (spec.lanternEvery && postIdx % spec.lanternEvery === 0) {
      const kind = spec.glow === 'glowAmber' ? 'amber' : 'moss';
      const hp = P(a, rr + 0.35, y + 0.75);
      buildLantern(sink, hp, kind, rng);
      lanterns.push({ pos: hp, kind });
    }
    postIdx++;
    if (spec.arc && span < TAU - 0.01 && i === nPost) flushRun();
  }
  flushRun();
  // end rails of a partial arc
  if (spec.arc && spec.endRails && col)
    for (const a of [spec.arc[0], spec.arc[1]]) {
      const pa = P(a, r0 + 0.3, 0), pb = P(a, r1 - 0.2, 0);
      const b = sink('branch', pb);
      b.log(new THREE.Vector3(pa.x, y + 1.0, pa.z), new THREE.Vector3(pb.x, y + 1.0, pb.z), 0.07, 0.07, 6, true);
      col.addBlocker({ kind: 'segment', ax: pa.x, az: pa.z, bx: pb.x, bz: pb.z, r: 0.12, y0: y - 0.3, y1: y + 1.1, tag: spec.tag });
    }

  // ---- collision: deck
  if (col) {
    const base = { kind: 'annulus' as const, x: C.x, z: C.z, y, material: 'wood' as const, tag: spec.tag };
    if (spec.hole) {
      col.addWalkable({ ...base, r0: spec.hole.rOut, r1, ...(spec.arc ? { a0: spec.arc[0], a1: spec.arc[1] } : {}) });
      col.addWalkable({ ...base, r0: r0 - 0.4, r1: spec.hole.rOut + 0.01, a0: spec.hole.a1, a1: spec.hole.a0 });
    } else col.addWalkable({ ...base, r0: r0 - 0.4, r1, ...(spec.arc ? { a0: spec.arc[0], a1: spec.arc[1] } : {}) });
  }
  return lanterns;
}

/** Hanging woven-cage fungus lantern. */
export function buildLantern(sink: Sink, p: THREE.Vector3, kind: 'moss' | 'amber', rng: () => number, scale = 1) {
  const b = sink('branch', p);
  b.setColor(0.7, 0.65, 0.6);
  // hook
  b.log(new THREE.Vector3(p.x, p.y + 0.45 * scale, p.z), new THREE.Vector3(p.x, p.y + 0.18 * scale, p.z), 0.015 * scale, 0.015 * scale, 4, false);
  // cage ribs
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + rng();
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const r = Math.sin(t * Math.PI) * 0.16 * scale;
      pts.push(new THREE.Vector3(p.x + Math.cos(a) * r, p.y + (0.18 - t * 0.38) * scale, p.z + Math.sin(a) * r));
    }
    b.tube(pts, () => 0.012 * scale, { radial: 3 });
  }
  const g = sink(kind === 'moss' ? 'glowMoss' : 'glowAmber', p);
  if (kind === 'moss') g.setColor(0.45 * 2.2, 1.0 * 2.2, 0.9 * 2.2);
  else g.setColor(1.0 * 2.4, 0.62 * 2.4, 0.25 * 2.4);
  const s = new THREE.SphereGeometry(0.11 * scale, 8, 6);
  const m = new THREE.Matrix4().compose(p, new THREE.Quaternion(), new THREE.Vector3(1, 1.25, 1));
  g.addGeometry(s, m);
  s.dispose();
}
