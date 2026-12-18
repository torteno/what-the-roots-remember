// CHAPTER IV — THE ROOT WEAVE (new version).
// Kneeling at the Mother Tree's exposed roots with the apparatus and a spool of tungsten wire. Seen from above.
//   Draw from the apparatus along the roots in one stroke: the wire winds itself around each root as you go, and the
//   stroke carries on through every junction you reach. Drag back to unwind, tap a strand to take it off.
//   Light all three flower clusters. Double knots need two strands feeding them. Strands can't cross.
//   The heartwood is the living core of the tree: push wire into it and the tree flinches.
//   The spool is finite. Two chambers in the story (difficulty 2): the second one lies deeper, under the first.
// When the last bloom lights, current floods the weave, every flower opens… and the soil around the wire darkens.
import type { RootWeaveResult } from '../../types';
import { fbm2 } from '../../../core/math';
import { bloomSprite, KIND_RGB } from '../../shared/bloom';
import { glow, Particles, Shake } from '../../shared/fx';
import { clamp, damp, debugHook, el, lerp, makeCanvas, seeded, sfx, TAU, vibrate } from '../../shared/util';
import { crossings, ctrl, powered, PUZZLES, solve, solved, type PNode, type Pt, type Puzzle } from '../../rootweave/puzzles';
import { Stage } from '../kit/Stage';
import { Voice } from '../kit/sound';
import { SWITCH, type Switch } from '../kit/switch';

const DW = 1000, DH = 625;
const ROOT_W = 24;
const NODE_R = 20;

interface HPt { x: number; y: number; f: boolean }
interface Curve { pts: Pt[]; step: number; len: number; dlen: number; helix: HPt[] }
interface Chamber {
  pz: Puzzle;
  cross: [number, number][];
  byId: Map<string, PNode>;
  budget: number;
  laid: Set<number>;
  laidAt: Map<number, { t: number; from: string }>;
  on: Set<string>;
  depth: Map<string, number>;
  hurt: Map<string, number>;
  cracks: Map<string, Pt[][]>;
  pos: Map<string, Pt>;
  curves: Curve[];
  feeder: Curve | null;
  oy: number;
  bake: HTMLCanvasElement | null;
  solved: boolean;
  surgeT: number;
  bloomAt: Map<string, number>;
}
type Bad = '' | 'heart' | 'cross' | 'spool';

export function runRootWeave2(opts: { difficulty?: 1 | 2 | 3 } = {}): Promise<RootWeaveResult | Switch> {
  const diff = clamp(Math.round(opts.difficulty ?? 2), 1, 3);
  const stage = new Stage({
    id: 'rootweave',
    chapter: 'Chapter IV · Be Careful What You Ask of It',
    title: 'The Root Weave',
    epigraph: 'If the metal could strengthen one flower, perhaps the tree itself could sustain hundreds.',
    tone: 'silver',
    how: [
      { icon: '〰', text: '<b>Drag</b> from the apparatus along the roots. The wire winds round each root and the stroke carries on through every junction. Light all three blooms.' },
      { icon: '✕', text: 'Strands can’t cross. A <b>double knot</b> needs two strands feeding it. <b>Tap a strand</b> to unwind it (<span class="key">Z</span> undoes).' },
      { icon: '♥', text: 'Keep the wire out of the <b>heartwood</b>. The spool won’t last forever.' },
    ],
  });
  const { ctx } = stage;
  const touch = stage.touch;
  const parts = new Particles();
  parts.cap = stage.reduced ? 200 : 520;
  const shake = new Shake();
  shake.enabled = !stage.reduced;

  // ---------------------------------------------------------------- chambers
  const order = diff === 1 ? [0] : diff === 2 ? [0, 1] : [0, 1, 2];
  const chambers: Chamber[] = order.map((i) => {
    const pz = PUZZLES[i];
    const cross = crossings(pz);
    return {
      pz,
      cross,
      byId: new Map(pz.nodes.map((n) => [n.id, n])),
      budget: 0,
      laid: new Set<number>(),
      laidAt: new Map(),
      on: powered(pz, []),
      depth: new Map(),
      hurt: new Map(),
      cracks: new Map(),
      pos: new Map(),
      curves: [],
      feeder: null,
      oy: 0,
      bake: null,
      solved: false,
      surgeT: -1,
      bloomAt: new Map(),
    };
  });
  let ci = 0; // the chamber in play
  const C = () => chambers[ci];
  let moves = 0, hints = 0, heartCracks = 0, totalLaid = 0, wireUsedFrac = 0;
  const history: { ch: number; op: 'add' | 'del'; e: number; from: string }[] = [];
  let transT = -1; // camera pan between chambers
  let finished = false;

  // ---------------------------------------------------------------- layout (affine, so crossings stay valid)
  let kx = 1, ky = 1, CH = DH, GAP = 220;
  const L = (p: Pt, oy: number): Pt => ({ x: p.x * kx, y: p.y * ky + oy });
  function buildCurve(a: Pt, c: Pt, b: Pt, oy: number, ends = true): Curve {
    const raw: Pt[] = [];
    let dlen = 0;
    let prev: Pt | null = null;
    for (let i = 0; i <= 160; i++) {
      const t = i / 160, u = 1 - t;
      const d = { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
      if (prev) dlen += Math.hypot(d.x - prev.x, d.y - prev.y);
      prev = d;
      raw.push(L(d, oy));
    }
    const cum = [0];
    for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y));
    const len = cum[cum.length - 1];
    const n = Math.max(8, Math.round(len / 2.5));
    const step = len / n;
    const pts: Pt[] = [];
    let j = 0;
    for (let i = 0; i <= n; i++) {
      const s = i * step;
      while (j < cum.length - 2 && cum[j + 1] < s) j++;
      const f = clamp((s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]));
      pts.push({ x: lerp(raw[j].x, raw[j + 1].x, f), y: lerp(raw[j].y, raw[j + 1].y, f) });
    }
    // the wire, wound round the root: a helix seen from above (front turns bright, back turns dim)
    const helix: HPt[] = [];
    const wrap = 15;
    for (let i = 0; i <= n; i++) {
      const p = pts[i], q = pts[Math.min(n, i + 1)], o = pts[Math.max(0, i - 1)];
      const tl = Math.hypot(q.x - o.x, q.y - o.y) || 1;
      const nx = -(q.y - o.y) / tl, ny = (q.x - o.x) / tl;
      const s = i * step;
      const taper = ends ? clamp(Math.min(s, len - s) / 16) : clamp(s / 16);
      const ph = (s / wrap) * TAU;
      const off = Math.sin(ph) * ROOT_W * 0.42 * (0.35 + 0.65 * taper);
      helix.push({ x: p.x + nx * off, y: p.y + ny * off, f: Math.cos(ph) > 0 });
    }
    return { pts, step, len, dlen, helix };
  }
  function buildGeometry() {
    const portrait = stage.portrait;
    kx = portrait ? 0.62 : 1;
    ky = portrait ? 1.45 : 1;
    CH = DH * ky;
    GAP = 240 * ky;
    chambers.forEach((ch, k) => {
      ch.oy = k * (CH + GAP);
      ch.pos = new Map(ch.pz.nodes.map((n) => [n.id, L(n, ch.oy)]));
      ch.curves = ch.pz.edges.map((e) => {
        const a = ch.byId.get(e.a)!, b = ch.byId.get(e.b)!;
        return buildCurve(a, ctrl(a, b, e.bend), b, ch.oy);
      });
      const src = ch.pz.nodes.find((n) => n.type === 'source')!;
      if (k > 0) {
        // a tap root carrying the wire down from the chamber above
        const top = { x: src.x + 30, y: -GAP / ky / 2 - 30 };
        ch.feeder = buildCurve(top, { x: src.x - 40, y: (top.y + src.y) / 2 }, src, ch.oy, false);
      } else ch.feeder = null;
      if (!ch.budget) {
        const sol = solve(ch.pz, [], 14, ch.cross) ?? [];
        const minLen = sol.reduce((s, i) => s + ch.curves[i].dlen, 0);
        ch.budget = minLen * (1 + (ch.pz.slack >= 2 ? 0.42 : 0.28));
      }
    });
  }
  const wireUsed = (ch: Chamber) => [...ch.laid].reduce((s, i) => s + ch.curves[i].dlen, 0);
  const wireLeft = (ch: Chamber) => ch.budget - wireUsed(ch);

  // ---------------------------------------------------------------- camera
  let W = 0, H = 0;
  const cam = { x: 0, y: 0, s: 1 };
  const margins = () => (stage.portrait ? { t: 96, b: 128 } : { t: 70, b: 84 });
  const fitFor = (ch: Chamber) => {
    const m = margins();
    const x0 = -24, x1 = DW * kx + 24, y0 = ch.oy - 16, y1 = ch.oy + CH + 8;
    const s = Math.min(W / (x1 - x0), (H - m.t - m.b) / (y1 - y0)) * 0.98;
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, s };
  };
  const toScreen = (x: number, y: number): Pt => {
    const m = margins();
    return { x: (x - cam.x) * cam.s + W / 2 + shake.x, y: (y - cam.y) * cam.s + (H + m.t - m.b) / 2 + shake.y };
  };
  const toWorld = (x: number, y: number): Pt => {
    const m = margins();
    return { x: (x - W / 2) / cam.s + cam.x, y: (y - (H + m.t - m.b) / 2) / cam.s + cam.y };
  };

  // ---------------------------------------------------------------- the bake: soil, litter, roots, burls
  function offsetPts(pts: Pt[], d: number, dx = 0, dy = 0): Pt[] {
    return pts.map((p, i) => {
      const q = pts[Math.min(pts.length - 1, i + 1)], o = pts[Math.max(0, i - 1)];
      const tl = Math.hypot(q.x - o.x, q.y - o.y) || 1;
      return { x: p.x - ((q.y - o.y) / tl) * d + dx, y: p.y + ((q.x - o.x) / tl) * d + dy };
    });
  }
  function polyline(g: CanvasRenderingContext2D, pts: Pt[]) {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  }
  function bakeChamber(ch: Chamber, k: number) {
    const x0 = -300, x1 = DW * kx + 300, y0 = ch.oy - GAP / 2 - 4, y1 = ch.oy + CH + GAP / 2 + 4;
    const bs = Math.min(2, Math.max(0.5, fitFor(ch).s * stage.dpr));
    const c = makeCanvas(Math.ceil((x1 - x0) * bs), Math.ceil((y1 - y0) * bs));
    const g = c.getContext('2d')!;
    // soil: low-res noise, scaled up softly
    {
      const q = 4;
      const sw = Math.ceil((x1 - x0) / q), sh = Math.ceil((y1 - y0) / q);
      const sc = makeCanvas(sw, sh);
      const sg = sc.getContext('2d')!;
      const img = sg.createImageData(sw, sh);
      for (let yy = 0; yy < sh; yy++)
        for (let xx = 0; xx < sw; xx++) {
          const wx = x0 + xx * q, wy = y0 + yy * q;
          const n = fbm2(wx * 0.004 + k * 9, wy * 0.004, 4);
          const m = fbm2(wx * 0.011 + 40, wy * 0.011 + k * 3, 3);
          const fine = fbm2(wx * 0.05, wy * 0.05, 2);
          let r = 44 + n * 22 + fine * 8, gg = 33 + n * 16 + fine * 6, b = 24 + n * 10 + fine * 4;
          const moss = clamp((m - 0.18) * 3.2);
          r = lerp(r, 50 + fine * 10, moss * 0.75);
          gg = lerp(gg, 66 + fine * 14, moss * 0.75);
          b = lerp(b, 30, moss * 0.75);
          const o = (yy * sw + xx) * 4;
          img.data[o] = r;
          img.data[o + 1] = gg;
          img.data[o + 2] = b;
          img.data[o + 3] = 255;
        }
      sg.putImageData(img, 0, 0);
      g.imageSmoothingEnabled = true;
      g.drawImage(sc, 0, 0, c.width, c.height);
    }
    g.scale(bs, bs);
    g.translate(-x0, -y0);
    const r = seeded(17 + k * 101);
    // stones
    for (let i = 0; i < 70; i++) {
      const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0), s = 2 + r() * 6;
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.beginPath();
      g.ellipse(x + 1.5, y + 2, s, s * 0.7, 0, 0, TAU);
      g.fill();
      const v = 90 + r() * 50;
      g.fillStyle = `rgb(${v},${v - 8},${v - 16})`;
      g.beginPath();
      g.ellipse(x, y, s, s * 0.7, r() * 3, 0, TAU);
      g.fill();
    }
    // leaf litter
    const leafCols = ['#6b4a26', '#7d5b2c', '#545d2c', '#8c6a33', '#3f4b27', '#704020'];
    const leaf = (x: number, y: number, s: number, a: number, col: string, alpha: number) => {
      g.save();
      g.translate(x, y);
      g.rotate(a);
      g.globalAlpha = alpha;
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(-s, 0);
      g.quadraticCurveTo(0, -s * 0.55, s, 0);
      g.quadraticCurveTo(0, s * 0.55, -s, 0);
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.25)';
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(-s, 0);
      g.lineTo(s * 0.9, 0);
      g.stroke();
      g.restore();
    };
    for (let i = 0; i < 260; i++) leaf(x0 + r() * (x1 - x0), y0 + r() * (y1 - y0), 5 + r() * 9, r() * TAU, leafCols[Math.floor(r() * leafCols.length)], 0.55 + r() * 0.35);
    // fine rootlets wandering through the soil
    g.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      let x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0), a = r() * TAU;
      const w0 = 2 + r() * 5;
      const pts: Pt[] = [{ x, y }];
      for (let j = 0; j < 30; j++) {
        a += (r() - 0.5) * 0.5;
        x += Math.cos(a) * 9;
        y += Math.sin(a) * 9;
        pts.push({ x, y });
      }
      g.strokeStyle = 'rgba(0,0,0,0.25)';
      g.lineWidth = w0 + 2;
      polyline(g, offsetPts(pts, 0, 2, 3));
      g.stroke();
      g.strokeStyle = 'rgba(88,64,40,0.7)';
      g.lineWidth = w0;
      polyline(g, pts);
      g.stroke();
    }
    // the trunk of the Mother Tree along the top of the first chamber
    if (k === 0) {
      const ty = ch.oy + 46 * ky;
      const tg = g.createLinearGradient(0, ch.oy - GAP / 2, 0, ty + 30);
      tg.addColorStop(0, '#1a110a');
      tg.addColorStop(1, '#4a3320');
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y0);
      for (let x = x1; x >= x0; x -= 12) g.lineTo(x, ty + 22 + fbm2(x * 0.01, 3) * 18 + Math.max(0, 50 - Math.abs(x - DW * kx * 0.5) * 0.2));
      g.closePath();
      g.fill();
      g.fillStyle = tg;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y0);
      for (let x = x1; x >= x0; x -= 12) g.lineTo(x, ty + fbm2(x * 0.01, 3) * 18 + Math.max(0, 44 - Math.abs(x - DW * kx * 0.5) * 0.18));
      g.closePath();
      g.fill();
      // bark furrows
      g.strokeStyle = 'rgba(15,9,5,0.6)';
      for (let i = 0; i < 90; i++) {
        const x = x0 + r() * (x1 - x0);
        g.lineWidth = 1 + r() * 2.5;
        g.beginPath();
        g.moveTo(x, y0);
        g.bezierCurveTo(x + (r() - 0.5) * 20, y0 + 60, x + (r() - 0.5) * 30, ty - 30, x + (r() - 0.5) * 16, ty + 10);
        g.stroke();
      }
      g.strokeStyle = 'rgba(160,120,80,0.12)';
      for (let i = 0; i < 60; i++) {
        const x = x0 + r() * (x1 - x0);
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(x, y0 + r() * 40);
        g.lineTo(x + (r() - 0.5) * 8, ty - r() * 30);
        g.stroke();
      }
    }
    // the roots themselves: the puzzle's edges (and the tap root from above)
    const tube = (pts: Pt[], w: number, seed: number) => {
      const rr = seeded(seed);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = 'rgba(0,0,0,0.38)';
      g.lineWidth = w + 9;
      polyline(g, offsetPts(pts, 0, 5, 7));
      g.stroke();
      g.strokeStyle = '#21150c';
      g.lineWidth = w + 4;
      polyline(g, pts);
      g.stroke();
      g.strokeStyle = '#5b4129';
      g.lineWidth = w;
      polyline(g, pts);
      g.stroke();
      g.strokeStyle = '#7b5b3b';
      g.lineWidth = w * 0.42;
      polyline(g, offsetPts(pts, -w * 0.17));
      g.stroke();
      g.strokeStyle = 'rgba(255,226,184,0.16)';
      g.lineWidth = 1.8;
      polyline(g, offsetPts(pts, -w * 0.3));
      g.stroke();
      // bark furrows run along the root
      g.strokeStyle = 'rgba(28,17,9,0.55)';
      g.lineWidth = 1.2;
      for (const k2 of [-0.34, -0.12, 0.1, 0.3]) {
        g.setLineDash([6 + rr() * 16, 3 + rr() * 6, 3 + rr() * 8, 4 + rr() * 5]);
        g.lineDashOffset = rr() * 30;
        polyline(g, offsetPts(pts, w * k2));
        g.stroke();
      }
      g.setLineDash([]);
      // moss on the shaded side of some roots
      if (rr() < 0.6)
        for (let i = 0; i < pts.length; i += 5) {
          if (rr() < 0.55) continue;
          const p = offsetPts([pts[Math.max(0, i - 1)], pts[i], pts[Math.min(pts.length - 1, i + 1)]], w * (0.2 + rr() * 0.25))[1];
          g.fillStyle = `rgba(${78 + rr() * 30},${110 + rr() * 30},${50 + rr() * 20},${0.45 + rr() * 0.3})`;
          g.beginPath();
          g.arc(p.x, p.y, 2 + rr() * 3.5, 0, TAU);
          g.fill();
        }
    };
    if (ch.feeder) tube(ch.feeder.pts, ROOT_W + 8, 3 + k);
    ch.pz.edges.forEach((e, i) => {
      const cl = ch.byId.get(e.a)!.type === 'cluster' || ch.byId.get(e.b)!.type === 'cluster';
      tube(ch.curves[i].pts, cl ? ROOT_W - 3 : ROOT_W, i * 13 + k * 7 + 1);
    });
    // burls where roots meet
    for (const n of ch.pz.nodes) {
      const p = ch.pos.get(n.id)!;
      if (n.type === 'cluster') {
        // a mossy mound the flowers grow from
        g.fillStyle = 'rgba(0,0,0,0.35)';
        g.beginPath();
        g.ellipse(p.x + 4, p.y + 8, 48, 34, 0, 0, TAU);
        g.fill();
        const mg2 = g.createRadialGradient(p.x - 10, p.y - 10, 4, p.x, p.y, 50);
        mg2.addColorStop(0, '#5f7a36');
        mg2.addColorStop(1, '#2f3f1c');
        g.fillStyle = mg2;
        g.beginPath();
        g.ellipse(p.x, p.y, 46, 32, 0, 0, TAU);
        g.fill();
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * TAU + r();
          leaf(p.x + Math.cos(a) * 34, p.y + Math.sin(a) * 24, 9 + r() * 5, a, r() < 0.5 ? '#4f6b2a' : '#61803a', 0.95);
        }
        continue;
      }
      const R = n.type === 'heart' ? NODE_R + 14 : n.type === 'knot' ? NODE_R + 8 : n.type === 'source' ? NODE_R + 8 : NODE_R + 2;
      g.fillStyle = 'rgba(0,0,0,0.4)';
      g.beginPath();
      g.ellipse(p.x + 4, p.y + 7, R + 4, (R + 4) * 0.86, 0, 0, TAU);
      g.fill();
      const bg = g.createRadialGradient(p.x - R * 0.35, p.y - R * 0.4, 2, p.x, p.y, R + 2);
      bg.addColorStop(0, '#8a6844');
      bg.addColorStop(0.6, '#5b4129');
      bg.addColorStop(1, '#2a1b10');
      g.fillStyle = bg;
      g.beginPath();
      g.ellipse(p.x, p.y, R + 2, (R + 2) * 0.88, 0, 0, TAU);
      g.fill();
      g.strokeStyle = 'rgba(25,15,8,0.6)';
      g.lineWidth = 1.3;
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.ellipse(p.x + (r() - 0.5) * 4, p.y + (r() - 0.5) * 4, R * (0.45 + i * 0.2), R * (0.36 + i * 0.18), r(), 0, TAU);
        g.stroke();
      }
      if (n.type === 'knot') {
        // a twisted double knot
        g.strokeStyle = '#3a2716';
        g.lineWidth = 5;
        for (const s2 of [-1, 1]) {
          g.beginPath();
          g.ellipse(p.x + s2 * 7, p.y, R * 0.75, R * 0.45, s2 * 0.7, 0, TAU);
          g.stroke();
        }
        g.strokeStyle = '#8a6a46';
        g.lineWidth = 1.6;
        for (const s2 of [-1, 1]) {
          g.beginPath();
          g.ellipse(p.x + s2 * 7, p.y - 1, R * 0.75, R * 0.45, s2 * 0.7, 0.2, 2.6);
          g.stroke();
        }
      }
    }
    ch.bake = c;
    (c as HTMLCanvasElement & { _r?: number[] })._r = [x0, y0, x1 - x0, y1 - y0];
  }
  function bakeAll() {
    W = stage.w;
    H = stage.h;
    buildGeometry();
    const f = fitFor(C());
    if (transT < 0 || !cam.s) {
      cam.x = f.x;
      cam.y = f.y;
      cam.s = f.s;
    }
    chambers.forEach((ch, k) => bakeChamber(ch, k));
  }
  stage.onResize(bakeAll);
  bakeAll();

  // ---------------------------------------------------------------- HUD + tools
  const clustersOf = (ch: Chamber) => ch.pz.nodes.filter((n) => n.type === 'cluster');
  stage.hud.innerHTML =
    (chambers.length > 1 ? `<div class="m2-chip"><span class="l">Chamber</span><b class="rw-ch">I</b></div>` : '') +
    `<div class="m2-chip"><span class="l">Blooms</span><span class="rw-dots"></span></div>` +
    `<div class="m2-chip rw-wc"><span class="l">Wire</span><span class="bar"><i class="rw-wb"></i></span></div>`;
  const chEl = stage.hud.querySelector('.rw-ch') as HTMLElement | null;
  const dotsEl = stage.hud.querySelector('.rw-dots') as HTMLElement;
  const wcEl = stage.hud.querySelector('.rw-wc') as HTMLElement;
  const wbEl = stage.hud.querySelector('.rw-wb') as HTMLElement;
  const tools = el('div', 'm2-tools');
  tools.innerHTML =
    `<button type="button" class="rw-undo" title="Undo (Z)" aria-label="Undo"><span class="ic">↶</span><span class="tx">Undo</span></button>` +
    `<button type="button" class="rw-hint" title="Hint (H)" aria-label="Hint"><span class="ic">?</span><span class="tx">Hint</span></button>` +
    `<button type="button" class="rw-reset" title="Unwind every strand in this chamber" aria-label="Start over"><span class="ic">⟲</span><span class="tx">Start over</span></button>`;
  stage.root.appendChild(tools);
  tools.addEventListener('pointerdown', (e) => e.stopPropagation(), { signal: stage.ac.signal });
  (tools.querySelector('.rw-undo') as HTMLButtonElement).addEventListener('click', () => undo(), { signal: stage.ac.signal });
  (tools.querySelector('.rw-hint') as HTMLButtonElement).addEventListener('click', () => showHint(), { signal: stage.ac.signal });
  (tools.querySelector('.rw-reset') as HTMLButtonElement).addEventListener('click', () => startOver(), { signal: stage.ac.signal });
  const roman = ['I', 'II', 'III'];
  function updateHud() {
    const ch = C();
    if (chEl) chEl.textContent = `${roman[ci]} / ${roman[chambers.length - 1]}`;
    dotsEl.innerHTML = clustersOf(ch)
      .map((n) => `<i class="${ch.on.has(n.id) ? 'on' : ''}" style="--c:${KIND_RGB[n.color ?? 'violet']}"></i>`)
      .join('');
    const left = clamp(wireLeft(ch) / ch.budget);
    wbEl.style.width = `${Math.round(left * 100)}%`;
    wbEl.style.background = left < 0.15 ? 'var(--danger)' : left < 0.3 ? '#ffb38a' : '';
    wcEl.className = `m2-chip rw-wc${left < 0.15 ? ' bad' : left < 0.3 ? ' warn' : ''}`;
  }
  updateHud();

  // ---------------------------------------------------------------- audio
  const hum = new Voice('triangle', 55, { cutoff: 420 });

  // ---------------------------------------------------------------- rules
  const isHeartEdge = (ch: Chamber, i: number) => ch.byId.get(ch.pz.edges[i].a)!.type === 'heart' || ch.byId.get(ch.pz.edges[i].b)!.type === 'heart';
  const crossesLaid = (ch: Chamber, i: number): number => {
    for (const [a, b] of ch.cross) {
      if (a === i && ch.laid.has(b)) return b;
      if (b === i && ch.laid.has(a)) return a;
    }
    return -1;
  };
  const other = (ch: Chamber, i: number, id: string) => (ch.pz.edges[i].a === id ? ch.pz.edges[i].b : ch.pz.edges[i].a);
  const edgeBetween = (ch: Chamber, a: string, b: string) => ch.pz.edges.findIndex((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
  function crossPoint(ch: Chamber, i: number, j: number): Pt | null {
    const A = ch.curves[i].pts, B = ch.curves[j].pts;
    for (let s = 0; s < A.length - 1; s += 2)
      for (let t = 0; t < B.length - 1; t += 2) {
        const p = A[s], p2 = A[Math.min(A.length - 1, s + 2)], q = B[t], q2 = B[Math.min(B.length - 1, t + 2)];
        const d = (p2.x - p.x) * (q2.y - q.y) - (p2.y - p.y) * (q2.x - q.x);
        if (Math.abs(d) < 1e-9) continue;
        const u = ((q.x - p.x) * (q2.y - q.y) - (q.y - p.y) * (q2.x - q.x)) / d;
        const v = ((q.x - p.x) * (p2.y - p.y) - (q.y - p.y) * (p2.x - p.x)) / d;
        if (u >= 0 && u <= 1 && v >= 0 && v <= 1) return { x: lerp(p.x, p2.x, u), y: lerp(p.y, p2.y, u) };
      }
    return null;
  }
  function recompute(ch: Chamber, quiet = false) {
    const before = ch.on;
    ch.on = powered(ch.pz, ch.laid);
    // depth from the apparatus, for the direction of the current
    const src = ch.pz.nodes.find((n) => n.type === 'source')!;
    const depth = new Map<string, number>([[src.id, 0]]);
    const q = [src.id];
    while (q.length) {
      const id = q.shift()!;
      const n = ch.byId.get(id)!;
      if (n.type === 'cluster' || n.type === 'heart' || !ch.on.has(id)) continue;
      for (const i of ch.laid) {
        const e = ch.pz.edges[i];
        if (e.a !== id && e.b !== id) continue;
        const o = other(ch, i, id);
        if (!depth.has(o)) {
          depth.set(o, depth.get(id)! + 1);
          q.push(o);
        }
      }
    }
    ch.depth = depth;
    if (quiet) return;
    for (const n of ch.pz.nodes) {
      const was = before.has(n.id), now = ch.on.has(n.id);
      if (now && !was) {
        const p = ch.pos.get(n.id)!;
        if (n.type === 'cluster') {
          ch.bloomAt.set(n.id, stage.playTime);
          const rgb = KIND_RGB[n.color ?? 'violet'];
          sfx('bloom', { volume: 0.7, pitch: 0.9 + clustersOf(ch).filter((c) => ch.on.has(c.id)).length * 0.08 });
          parts.burst(p.x, p.y, 22, { kind: 'petal', color: `rgba(${rgb},0.95)`, speed: [40, 160], size: 5, drag: 2, g: 60, maxLife: [0.8, 1.6] });
          parts.add({ kind: 'ring', x: p.x, y: p.y, size: 20, size1: 120, color: rgb, max: 0.8 });
          stage.call(n.color === 'red' ? 'The red cluster' : n.color === 'blue' ? 'The blue cluster' : 'The violet cluster', 'silver', 'It opens to the current.');
        } else if (n.type === 'knot') {
          sfx('root_spark', { volume: 0.6 });
          sfx('metal_ring', { volume: 0.3, pitch: 1.2 });
          parts.burst(p.x, p.y, 14, { kind: 'spark', color: '220,250,255', speed: [80, 260], size: 5, drag: 3, maxLife: [0.2, 0.5] });
        }
      } else if (was && !now && n.type === 'cluster') sfx('wilt', { volume: 0.35 });
    }
    updateHud();
    if (!ch.solved && solved(ch.pz, ch.laid)) beginSurge();
  }

  // ---------------------------------------------------------------- actions
  function lay(i: number, from: string, record = true): boolean {
    const ch = C();
    if (ch.laid.has(i) || ch.solved) return false;
    if (isHeartEdge(ch, i)) {
      crackHeart(i);
      return false;
    }
    const x = crossesLaid(ch, i);
    if (x >= 0) {
      const p = crossPoint(ch, i, x);
      if (p) {
        crossFx = { x: p.x, y: p.y, t: 0 };
        parts.burst(p.x, p.y, 16, { kind: 'spark', color: '255,150,120', speed: [80, 260], size: 5, drag: 3, maxLife: [0.2, 0.45] });
      }
      sfx('ui_error', { volume: 0.5 });
      sfx('root_spark', { volume: 0.3, pitch: 0.7 });
      stage.call('Strands can’t cross', 'warn');
      return false;
    }
    if (ch.curves[i].dlen > wireLeft(ch) + 0.5) {
      sfx('ui_error', { volume: 0.5 });
      stage.call('The spool is empty', 'warn', 'Tap a strand to unwind it.');
      return false;
    }
    ch.laid.add(i);
    ch.laidAt.set(i, { t: stage.playTime, from });
    moves++;
    if (record) history.push({ ch: ci, op: 'add', e: i, from });
    sfx('root_connect', { volume: 0.6, pitch: 0.95 + Math.random() * 0.1 });
    sfx('tungsten_chip', { volume: 0.25, pitch: 1.6 });
    vibrate(10);
    recompute(ch);
    return true;
  }
  function unlay(i: number, record = true) {
    const ch = C();
    if (!ch.laid.has(i) || ch.solved) return;
    const at = ch.laidAt.get(i);
    ch.laid.delete(i);
    ch.laidAt.delete(i);
    moves++;
    if (record) history.push({ ch: ci, op: 'del', e: i, from: at?.from ?? ch.pz.edges[i].a });
    sfx('whoosh', { volume: 0.3, pitch: 1.4 });
    const pts = ch.curves[i].pts;
    for (let k = 0; k < pts.length; k += 8) parts.add({ kind: 'glow', x: pts[k].x, y: pts[k].y, vx: (Math.random() - 0.5) * 40, vy: -20 - Math.random() * 30, g: 0, size: 4, size1: 0, max: 0.5, color: '210,245,255' });
    recompute(ch);
  }
  function undo() {
    if (!stage.live || C().solved) return;
    const h = history[history.length - 1];
    if (!h || h.ch !== ci) {
      sfx('ui_error', { volume: 0.3 });
      return;
    }
    history.pop();
    if (h.op === 'add') unlay(h.e, false);
    else lay(h.e, h.from, false);
    sfx('ui_back', { volume: 0.4 });
  }
  function crackHeart(i: number) {
    const ch = C();
    const e = ch.pz.edges[i];
    const h = ch.byId.get(e.a)!.type === 'heart' ? e.a : e.b;
    heartCracks++;
    moves++;
    ch.hurt.set(h, 1);
    const p = ch.pos.get(h)!;
    const list = ch.cracks.get(h) ?? [];
    const rr = seeded(heartCracks * 31 + 7);
    for (let k = 0; k < 3; k++) {
      let a = rr() * TAU, x = p.x, y = p.y;
      const line: Pt[] = [{ x, y }];
      for (let j = 0; j < 6; j++) {
        a += (rr() - 0.5) * 1.1;
        x += Math.cos(a) * 6;
        y += Math.sin(a) * 6;
        line.push({ x, y });
      }
      list.push(line);
    }
    ch.cracks.set(h, list);
    sfx('crack_big', { volume: 0.7 });
    sfx('tree_groan', { volume: 0.8 });
    sfx('heartbeat', { volume: 0.6 });
    shake.add(12);
    vibrate([30, 40, 60]);
    parts.burst(p.x, p.y, 26, { kind: 'chunk', color: '#4a3020', speed: [60, 220], size: 5, g: 300, drag: 1.5, maxLife: [0.5, 1] });
    parts.burst(p.x, p.y, 18, { kind: 'glow', color: '255,170,90', speed: [40, 160], size: 8, size1: 0, drag: 2.5, maxLife: [0.4, 0.9] });
    stage.call('The heartwood', 'bad', 'The tree flinches. Find another root.');
  }
  let hint: { e: number; op: 'add' | 'del' | 'reset'; until: number } | null = null;
  function showHint() {
    if (!stage.live || C().solved) return;
    const ch = C();
    hints++;
    const left = wireLeft(ch);
    const fits = (add: number[]) => add.reduce((s, i) => s + ch.curves[i].dlen, 0) <= left + 0.5;
    const add = solve(ch.pz, [...ch.laid], 12, ch.cross);
    if (add && add.length && fits(add)) {
      // prefer a root that starts from something already carrying current
      const pick = add.find((i) => ch.on.has(ch.pz.edges[i].a) || ch.on.has(ch.pz.edges[i].b)) ?? add[0];
      hint = { e: pick, op: 'add', until: stage.playTime + 4.5 };
      sfx('shimmer', { volume: 0.4 });
      return;
    }
    for (const i of ch.laid) {
      const rest = [...ch.laid].filter((j) => j !== i);
      const s = solve(ch.pz, rest, 12, ch.cross);
      const restLeft = ch.budget - rest.reduce((t, j) => t + ch.curves[j].dlen, 0);
      if (s && s.reduce((t, j) => t + ch.curves[j].dlen, 0) <= restLeft + 0.5) {
        hint = { e: i, op: 'del', until: stage.playTime + 4.5 };
        stage.call('Unwind this strand', 'info');
        sfx('shimmer', { volume: 0.4, pitch: 0.8 });
        return;
      }
    }
    hint = { e: -1, op: 'reset', until: stage.playTime + 4 };
    stage.call('Start again', 'info', 'Unwind the strands and try another way.');
  }
  function startOver() {
    const ch = C();
    if (!stage.live || ch.solved || !ch.laid.size) return;
    for (const i of [...ch.laid]) unlay(i);
    hint = null;
    sfx('whoosh', { volume: 0.5, pitch: 0.8 });
  }

  // ---------------------------------------------------------------- the surge (a chamber is complete)
  function beginSurge() {
    const ch = C();
    ch.solved = true;
    ch.surgeT = 0;
    totalLaid += ch.laid.size;
    wireUsedFrac += wireUsed(ch) / ch.budget;
    sfx('electric_hum', { volume: 0.8 });
    sfx('puzzle_complete', { volume: 0.8 });
    vibrate([20, 30, 60]);
    shake.add(6);
    stage.coach('');
  }
  function surgeStep(dt: number) {
    const ch = C();
    if (ch.surgeT < 0) return;
    const before = ch.surgeT;
    ch.surgeT += dt;
    const t = ch.surgeT;
    if (before < 0.15 && t >= 0.15) {
      for (const c of clustersOf(ch)) {
        const p = ch.pos.get(c.id)!;
        parts.add({ kind: 'ring', x: p.x, y: p.y, size: 30, size1: 220, color: KIND_RGB[c.color ?? 'violet'], max: 1 });
      }
      sfx('bloom_burst', { volume: 0.8 });
    }
    // the ominous part: the tree answers
    if (before < 2.2 && t >= 2.2) {
      sfx('tree_groan', { volume: 0.5, pitch: 0.8 });
      sfx('rumble', { volume: 0.35 });
      shake.add(4);
    }
    if (before < 3.8 && t >= 3.8) {
      if (ci < chambers.length - 1) {
        ci++;
        transT = 0;
        history.length = 0;
        stage.banner(ci === 1 ? 'Deeper roots' : 'Deeper still', C().pz.name, 2600);
        sfx('whoosh', { volume: 0.5, pitch: 0.7 });
        updateHud();
      } else complete();
    }
  }

  // ---------------------------------------------------------------- input
  let cur: string | null = null; // the node a stroke is currently at
  let stroke: { e: number; fresh: boolean; from: string }[] = [];
  let follow: { e: number; t: number; from: string; bad: Bad; badT: number; crossAt: Pt | null } | null = null;
  let down: { sx: number; sy: number; node: string | null; edge: number; moved: boolean; at: number } | null = null;
  let sel: string | null = null;
  let focus = 'S';
  let pointerW: Pt | null = null;
  let crossFx: { x: number; y: number; t: number } | null = null;
  let heartWarn = 0;
  let keyboardUsed = false;
  const hitR = () => Math.max(NODE_R + 14, 30 / cam.s);
  function nodeAt(w: Pt): string | null {
    const ch = C();
    let best: string | null = null, bd = hitR();
    for (const n of ch.pz.nodes) {
      const p = ch.pos.get(n.id)!;
      const d = Math.hypot(p.x - w.x, p.y - w.y) - (n.type === 'cluster' ? 16 : n.type === 'heart' ? 10 : 0);
      if (d < bd) (bd = d), (best = n.id);
    }
    return best;
  }
  function laidEdgeAt(w: Pt): number {
    const ch = C();
    let best = -1, bd = Math.max(ROOT_W * 0.8, 20 / cam.s);
    for (const i of ch.laid) {
      for (const p of ch.curves[i].pts) {
        const d = Math.hypot(p.x - w.x, p.y - w.y);
        if (d < bd) (bd = d), (best = i);
      }
    }
    return best;
  }
  /** project the pointer onto edge i, measured from node `from`: returns [t 0..1, distance] */
  function project(i: number, from: string, w: Pt): [number, number] {
    const ch = C();
    const pts = ch.curves[i].pts;
    let bi = 0, bd = 1e9;
    for (let k = 0; k < pts.length; k++) {
      const d = (pts[k].x - w.x) ** 2 + (pts[k].y - w.y) ** 2;
      if (d < bd) (bd = d), (bi = k);
    }
    const t = bi / (pts.length - 1);
    return [ch.pz.edges[i].a === from ? t : 1 - t, Math.sqrt(bd)];
  }
  function dragTo(w: Pt) {
    const ch = C();
    if (!cur || ch.solved) return;
    // several steps per move, so a fast swipe can carry through more than one junction
    for (let guard = 0; guard < 6 && cur; guard++) {
      const here: string = cur;
      const inc = ch.pz.edges.map((_, i) => i).filter((i) => ch.pz.edges[i].a === here || ch.pz.edges[i].b === here);
      let best = -1, bt = 0, bd = Math.max(40, 34 / cam.s);
      for (const i of inc) {
        const [t, d] = project(i, here, w);
        if (t < 0.03) continue;
        if (d < bd) (bd = d), (best = i), (bt = t);
      }
      if (best < 0) {
        follow = null;
        return;
      }
      const last = stroke[stroke.length - 1];
      // dragging back along the strand you just came along: unwind it (or simply step back)
      if (last && best === last.e) {
        if (bt > 0.55) {
          stroke.pop();
          if (last.fresh) unlay(best);
          cur = last.from;
          follow = null;
          continue;
        }
        follow = null;
        return;
      }
      const to = other(ch, best, here);
      if (ch.laid.has(best)) {
        // walking along wire that's already there costs nothing
        follow = { e: best, t: bt, from: here, bad: '', badT: 0, crossAt: null };
        if (bt > 0.9) {
          stroke.push({ e: best, fresh: false, from: here });
          cur = to;
          follow = null;
          continue;
        }
        return;
      }
      let bad: Bad = '';
      let crossAt: Pt | null = null;
      let cap = 1;
      if (isHeartEdge(ch, best)) bad = 'heart';
      else {
        const x = crossesLaid(ch, best);
        if (x >= 0) {
          bad = 'cross';
          crossAt = crossPoint(ch, best, x);
          cap = 0.86;
        } else if (ch.curves[best].dlen > wireLeft(ch) + 0.5) {
          bad = 'spool';
          cap = clamp(wireLeft(ch) / ch.curves[best].dlen, 0, 0.9);
        }
      }
      const prevBad = follow && follow.e === best ? follow.bad : '';
      follow = { e: best, t: Math.min(bt, cap), from: here, bad, badT: follow && follow.e === best ? follow.badT : 0, crossAt };
      if (bad && bad !== prevBad) {
        if (bad === 'heart') {
          sfx('heartbeat', { volume: 0.5 });
          heartWarn = 1;
        } else sfx('ui_error', { volume: 0.25 });
      }
      if (bt >= 0.93) {
        if (bad === 'heart') {
          crackHeart(best);
          endStroke();
          return;
        }
        if (bad) return;
        if (lay(best, here)) {
          stroke.push({ e: best, fresh: true, from: here });
          cur = to;
          follow = null;
          if (ch.solved) {
            endStroke();
            return;
          }
          continue;
        }
        endStroke();
        return;
      }
      return;
    }
  }
  function endStroke() {
    cur = null;
    stroke = [];
    follow = null;
  }
  function tapNode(id: string) {
    const ch = C();
    focus = id;
    if (!sel || sel === id) {
      sel = sel === id ? null : id;
      sfx('ui_click', { volume: 0.3 });
      return;
    }
    const e = edgeBetween(ch, sel, id);
    if (e < 0) {
      sel = id;
      sfx('ui_click', { volume: 0.3 });
      return;
    }
    if (ch.laid.has(e)) {
      unlay(e);
      sel = id;
      return;
    }
    if (lay(e, sel)) sel = ch.solved ? null : id;
  }
  stage.canvas.addEventListener('pointerdown', (e) => {
    if (!stage.live || transT >= 0) return;
    e.preventDefault();
    const s = stage.pos(e);
    const w = toWorld(s.x, s.y);
    pointerW = w;
    stage.capture(e);
    const node = nodeAt(w);
    down = { sx: s.x, sy: s.y, node, edge: node ? -1 : laidEdgeAt(w), moved: false, at: performance.now() };
    if (node && !C().solved) {
      cur = node;
      stroke = [];
      follow = null;
    }
  }, { signal: stage.ac.signal });
  stage.canvas.addEventListener('pointermove', (e) => {
    const s = stage.pos(e);
    const w = toWorld(s.x, s.y);
    pointerW = w;
    if (!stage.live || !down) return;
    if (!down.moved && Math.hypot(s.x - down.sx, s.y - down.sy) > 9) {
      down.moved = true;
      sel = null;
    }
    if (down.moved && cur) dragTo(w);
  }, { signal: stage.ac.signal });
  const up = () => {
    if (down && !down.moved && stage.live && transT < 0 && !C().solved) {
      if (down.node) tapNode(down.node);
      else if (down.edge >= 0) unlay(down.edge);
      else sel = null;
    } else if (follow && follow.bad === 'heart') sfx('breath_relief', { volume: 0.3 });
    down = null;
    endStroke();
  };
  stage.canvas.addEventListener('pointerup', up, { signal: stage.ac.signal });
  stage.canvas.addEventListener('pointercancel', up, { signal: stage.ac.signal });
  stage.canvas.addEventListener('pointerleave', () => (pointerW = null), { signal: stage.ac.signal });
  function moveFocus(dx: number, dy: number) {
    const ch = C();
    const p = ch.pos.get(focus)!;
    let best: string | null = null, bs = 1e9;
    for (const n of ch.pz.nodes) {
      if (n.id === focus) continue;
      const q = ch.pos.get(n.id)!;
      const ax = q.x - p.x, ay = q.y - p.y;
      const along = ax * dx + ay * dy;
      if (along <= 8) continue;
      const lat = Math.abs(ax * dy - ay * dx);
      const score = along + lat * 2.2;
      if (score < bs) (bs = score), (best = n.id);
    }
    if (best) {
      focus = best;
      sfx('ui_hover', { volume: 0.25 });
    }
  }
  stage.onKey((e) => {
    if (transT >= 0) return;
    const k = e.code;
    if (k === 'ArrowLeft' || k === 'KeyA') (e.preventDefault(), moveFocus(-1, 0));
    else if (k === 'ArrowRight' || k === 'KeyD') (e.preventDefault(), moveFocus(1, 0));
    else if (k === 'ArrowUp' || k === 'KeyW') (e.preventDefault(), moveFocus(0, -1));
    else if (k === 'ArrowDown' || k === 'KeyS') (e.preventDefault(), moveFocus(0, 1));
    else if (k === 'Space' || k === 'Enter' || k === 'NumpadEnter') {
      e.preventDefault();
      if (!e.repeat && !C().solved) tapNode(focus);
    } else if (k === 'KeyZ' || k === 'Backspace') (e.preventDefault(), undo());
    else if (k === 'KeyH' || k === 'KeyE') (e.preventDefault(), showHint());
  });

  // ---------------------------------------------------------------- result plumbing
  let resolveFn!: (r: RootWeaveResult | Switch) => void;
  const promise = new Promise<RootWeaveResult | Switch>((r) => (resolveFn = r));
  function complete() {
    if (finished) return;
    finished = true;
    hum.stop(1.2);
    const minStrands = chambers.reduce((s, ch) => s + (solve(ch.pz, [], 14, ch.cross) ?? []).length, 0);
    const score = Math.max(50, Math.round(400 * chambers.length - Math.max(0, moves - minStrands) * 6 - hints * 40 - heartCracks * 40 + (chambers.length - wireUsedFrac) * 60));
    const grade = heartCracks === 0 && hints === 0 ? 3 : heartCracks <= 1 && hints <= 2 ? 2 : 1;
    const result: RootWeaveResult = { success: true, score, seconds: Math.round(stage.playTime), strandsUsed: totalLaid, moves };
    void stage
      .finish({
        title: 'The roots drink the silver',
        story: heartCracks
          ? 'Light runs beneath the bark like veins beneath skin. Deep in the heartwood, something remembers the metal.'
          : 'Light runs beneath the bark like veins beneath skin. Somewhere deep below, something shifts.',
        stats: [['strands', String(totalLaid)], ['wire used', `${Math.round((wireUsedFrac / chambers.length) * 100)}%`], ['heartwood cracked', String(heartCracks)]],
        grade,
        gradeLabel: grade === 3 ? 'A clean weave' : grade === 2 ? 'A careful hand' : 'The tree felt it',
        tone: 'silver',
      })
      .then(() => resolveFn(result));
  }
  stage.onSkip(() => {
    if (stage.done) return;
    finished = true;
    hum.stop();
    const seconds = Math.round(stage.playTime);
    const used = totalLaid + (C().solved ? 0 : C().laid.size);
    void stage.finish(null).then(() => resolveFn({ success: true, score: 0, seconds, skipped: true, strandsUsed: used, moves }));
  });
  stage.onSwitch(() => {
    hum.stop();
    resolveFn(SWITCH);
  });
  stage.onStart(() => {
    stage.banner(chambers.length > 1 ? 'The first chamber' : 'The roots', C().pz.name, 2400);
  });

  debugHook('__m2', {
    state: () => ({ ci, laid: [...C().laid], on: [...C().on], solved: C().solved, moves, hints, heartCracks, wireLeft: wireLeft(C()), budget: C().budget, transT, cur, sel, focus }),
    begin: () => stage.begin(),
    lay: (i: number) => lay(i, C().pz.edges[i].a),
    unlay: (i: number) => unlay(i),
    solveNow: () => {
      const s = solve(C().pz, [...C().laid], 14, C().cross) ?? [];
      for (const i of s) lay(i, C().pz.edges[i].a);
    },
    edges: () => C().pz.edges.map((e, i) => ({ i, a: e.a, b: e.b, heart: isHeartEdge(C(), i) })),
    screenOf: (id: string) => toScreen(C().pos.get(id)!.x, C().pos.get(id)!.y),
    screenAlong: (i: number, t: number) => {
      const pts = C().curves[i].pts;
      const p = pts[Math.round(clamp(t) * (pts.length - 1))];
      return toScreen(p.x, p.y);
    },
    hint: () => showHint(),
  });

  // ---------------------------------------------------------------- frame
  stage.run((dt, time) => {
    W = stage.w;
    H = stage.h;
    // camera: settle on the chamber in play (and pan down between chambers)
    const f = fitFor(C());
    const k = transT >= 0 ? 1.6 : 3;
    cam.x = damp(cam.x, f.x, k, dt);
    cam.y = damp(cam.y, f.y, k, dt);
    cam.s = damp(cam.s, f.s, k, dt);
    if (transT >= 0) {
      transT += dt;
      if (transT > 2.4) transT = -1;
    }
    surgeStep(dt);
    for (const ch of chambers) for (const [id, v] of ch.hurt) ch.hurt.set(id, Math.max(0, v - dt * 0.8));
    heartWarn = Math.max(0, heartWarn - dt * 1.2);
    if (follow?.bad === 'heart') heartWarn = 1;
    if (crossFx) {
      crossFx.t += dt;
      if (crossFx.t > 1.2) crossFx = null;
    }
    if (hint && stage.playTime > hint.until) hint = null;

    // the hum of current in the roots
    const ch = C();
    const live = [...ch.laid].filter((i) => ch.on.has(ch.pz.edges[i].a) || ch.on.has(ch.pz.edges[i].b)).length;
    if (stage.paused || !stage.started || stage.done) hum.level(0);
    else {
      hum.freq(55 + live * 4 + (ch.solved ? 30 : 0));
      hum.level(Math.min(0.22, live * 0.025) + (ch.surgeT >= 0 && ch.surgeT < 2 ? 0.2 : 0), 0.2);
    }

    // coach
    if (stage.started && !stage.done && !ch.solved && transT < 0) {
      let c = '';
      const left = wireLeft(ch) / ch.budget;
      const knotHalf = ch.pz.nodes.some((n) => n.type === 'knot' && !ch.on.has(n.id) && [...ch.laid].some((i) => (ch.pz.edges[i].a === n.id || ch.pz.edges[i].b === n.id) && ch.on.has(other(ch, i, n.id))));
      if (follow?.bad === 'heart') c = 'That root runs into the <b>heartwood</b>. Wire it and the tree will feel it.';
      else if (follow?.bad === 'cross') c = 'That would cross a strand. <b>Strands can’t cross.</b>';
      else if (follow?.bad === 'spool' || left < 0.12) c = touch ? 'The spool is nearly empty. <b>Tap a strand</b> to unwind it.' : 'The spool is nearly empty. <b>Click a strand</b> to unwind it, or press <span class="key">Z</span>.';
      else if (knotHalf) c = 'A <b>double knot</b> needs two strands feeding it.';
      else if (!ch.laid.size && !cur) c = touch ? '<b>Drag</b> from the apparatus along a root. Keep going through each junction.' : '<b>Drag</b> from the apparatus along the roots, or use <span class="key">←</span><span class="key">→</span><span class="key">↑</span><span class="key">↓</span> and <span class="key">Space</span>.';
      else if (hint?.op === 'reset') c = 'Unwind the strands and try another way.';
      else c = touch ? 'Light all three blooms. <b>Tap a strand</b> to unwind it.' : 'Light all three blooms. <b>Click a strand</b> to unwind it, <span class="key">H</span> for a hint.';
      stage.coach(c);
    }

    shake.update(dt);
    parts.update(dt);
    draw(time);
  });

  // ---------------------------------------------------------------- drawing
  const heartbeat = (t: number) => {
    const p = t % 1;
    return Math.exp(-((p - 0.08) ** 2) / 0.002) + 0.6 * Math.exp(-((p - 0.26) ** 2) / 0.002);
  };
  function wire(cv: Curve, fromStart: boolean, p: number, front: string, back: string, wdt: number) {
    const hx = cv.helix;
    const n = hx.length;
    const m = Math.max(1, Math.floor(clamp(p) * (n - 1)));
    const i0 = fromStart ? 0 : n - 1 - m, i1 = fromStart ? m : n - 1;
    for (const pass of [false, true]) {
      ctx.strokeStyle = pass ? front : back;
      ctx.lineWidth = pass ? wdt : wdt * 0.8;
      ctx.beginPath();
      let open = false;
      for (let i = i0; i <= i1; i++) {
        const h = hx[i];
        if (h.f === pass) {
          open ? ctx.lineTo(h.x, h.y) : ctx.moveTo(h.x, h.y);
          open = true;
        } else open = false;
      }
      ctx.stroke();
    }
  }
  function centre(cv: Curve, fromStart: boolean, p: number) {
    const pts = cv.pts;
    const n = pts.length;
    const m = Math.max(1, Math.floor(clamp(p) * (n - 1)));
    ctx.beginPath();
    if (fromStart) for (let i = 0; i <= m; i++) i ? ctx.lineTo(pts[i].x, pts[i].y) : ctx.moveTo(pts[i].x, pts[i].y);
    else for (let i = n - 1; i >= n - 1 - m; i--) i === n - 1 ? ctx.moveTo(pts[i].x, pts[i].y) : ctx.lineTo(pts[i].x, pts[i].y);
  }
  const ptAt = (cv: Curve, u: number) => cv.pts[Math.round(clamp(u) * (cv.pts.length - 1))];

  function draw(time: number) {
    ctx.fillStyle = '#17110c';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    const m = margins();
    ctx.translate(W / 2 + shake.x, (H + m.t - m.b) / 2 + shake.y);
    ctx.scale(cam.s, cam.s);
    ctx.translate(-cam.x, -cam.y);
    const view = { y0: toWorld(0, 0).y, y1: toWorld(0, H).y };
    chambers.forEach((ch, k) => {
      const b = ch.bake as (HTMLCanvasElement & { _r?: number[] }) | null;
      if (!b || !b._r) return;
      const [bx, by, bw, bh] = b._r;
      if (by > view.y1 || by + bh < view.y0) return;
      ctx.drawImage(b, bx, by, bw, bh);
      drawChamber(ch, k, time);
    });
    // dappled light through the canopy
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) {
      const x = DW * kx * (0.1 + 0.16 * i) + Math.sin(time * 0.07 + i * 2) * 60;
      const y = cam.y + Math.cos(time * 0.05 + i * 1.7) * 220 * ky;
      const r = (160 + (i % 3) * 60) * (stage.portrait ? 1.2 : 1);
      ctx.globalAlpha = 0.07 + 0.03 * Math.sin(time * 0.6 + i);
      ctx.drawImage(glow('255,226,170', 128), x - r, y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    parts.draw(ctx);
    ctx.restore();
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.6)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }

  function drawChamber(ch: Chamber, k: number, time: number) {
    const active = k === ci;
    const surge = ch.surgeT;
    // the stain: after the current floods the weave, the soil around the wire darkens
    if (ch.solved) {
      const st = clamp((surge - 2) / 3);
      if (st > 0) {
        ctx.lineCap = 'round';
        ctx.strokeStyle = `rgba(10,8,12,${0.32 * st})`;
        for (const i of ch.laid) {
          ctx.lineWidth = ROOT_W + 50 * st;
          centre(ch.curves[i], true, 1);
          ctx.stroke();
        }
        ctx.strokeStyle = `rgba(60,70,90,${0.14 * st})`;
        for (const i of ch.laid) {
          ctx.lineWidth = ROOT_W + 16 + 20 * st;
          centre(ch.curves[i], true, 1);
          ctx.stroke();
        }
      }
    }
    // a feeder wire from the chamber above
    if (ch.feeder && k > 0 && chambers[k - 1].solved) {
      const p = clamp(chambers[k - 1].surgeT / 3.8);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(165,243,252,0.3)';
      ctx.lineWidth = 10;
      centre(ch.feeder, true, p);
      ctx.stroke();
      ctx.restore();
      wire(ch.feeder, true, p, 'rgba(232,250,255,0.95)', 'rgba(120,150,160,0.6)', 2.4);
    }
    // the hint
    if (active && hint && hint.e >= 0) {
      const cv = ch.curves[hint.e];
      const a = 0.5 + 0.4 * Math.sin(time * 6);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.setLineDash([10, 12]);
      ctx.lineDashOffset = -time * 40;
      ctx.strokeStyle = hint.op === 'add' ? `rgba(165,243,252,${a})` : `rgba(255,150,120,${a})`;
      ctx.lineWidth = 4;
      centre(cv, true, 1);
      ctx.stroke();
      ctx.restore();
    }
    // guides from the node a stroke is at: where can the wire go next?
    if (active && cur && !ch.solved) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.setLineDash([3, 9]);
      ctx.lineDashOffset = -time * 30;
      ch.pz.edges.forEach((e, i) => {
        if ((e.a !== cur && e.b !== cur) || ch.laid.has(i)) return;
        const bad = isHeartEdge(ch, i) || crossesLaid(ch, i) >= 0;
        ctx.strokeStyle = bad ? 'rgba(255,140,100,0.35)' : 'rgba(200,245,255,0.45)';
        ctx.lineWidth = 2.5;
        centre(ch.curves[i], e.a === cur, 0.5);
        ctx.stroke();
      });
      ctx.restore();
    }
    // strands
    for (const i of ch.laid) {
      const cv = ch.curves[i];
      const e = ch.pz.edges[i];
      const at = ch.laidAt.get(i);
      const grow = at ? clamp((stage.playTime - at.t) / 0.35) : 1;
      const fromStart = !at || at.from === e.a;
      const da = ch.depth.get(e.a), db = ch.depth.get(e.b);
      const isLive = da !== undefined || db !== undefined;
      const wave = ch.solved ? clamp((surge - Math.min(da ?? 9, db ?? 9) * 0.22) * 2) * clamp(2.6 - surge) : 0;
      if (isLive) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = `rgba(165,243,252,${0.16 + 0.5 * wave})`;
        ctx.lineWidth = 12 + 18 * wave;
        ctx.lineCap = 'round';
        centre(cv, fromStart, grow);
        ctx.stroke();
        ctx.restore();
      }
      wire(cv, fromStart, grow, isLive ? '#eefcff' : '#b8c6cc', isLive ? 'rgba(110,150,160,0.75)' : 'rgba(70,80,86,0.7)', 2.6);
      // current running from the apparatus outward
      if (isLive && grow >= 1 && !stage.reduced) {
        const dir = (da ?? 99) <= (db ?? 99) ? 1 : -1;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let q = 0; q < 2; q++) {
          let u = ((time * 160) / cv.len + q * 0.5 + i * 0.13) % 1;
          if (dir < 0) u = 1 - u;
          const p = ptAt(cv, u);
          ctx.globalAlpha = 0.85;
          ctx.drawImage(glow('210,248,255', 64), p.x - 12, p.y - 12, 24, 24);
        }
        ctx.restore();
      }
    }
    // the stroke being drawn
    if (active && follow) {
      const cv = ch.curves[follow.e];
      const fromStart = ch.pz.edges[follow.e].a === follow.from;
      const laidAlready = ch.laid.has(follow.e);
      if (!laidAlready) {
        const col = follow.bad === 'heart' ? '#ffb070' : follow.bad ? '#ff9a86' : '#f2fdff';
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = follow.bad ? 'rgba(255,140,100,0.3)' : 'rgba(165,243,252,0.3)';
        ctx.lineWidth = 12;
        ctx.lineCap = 'round';
        centre(cv, fromStart, follow.t);
        ctx.stroke();
        ctx.restore();
        wire(cv, fromStart, follow.t, col, 'rgba(110,150,160,0.7)', 2.6);
        const p = ptAt(cv, fromStart ? follow.t : 1 - follow.t);
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(glow(follow.bad ? '255,150,110' : '210,248,255', 64), p.x - 16, p.y - 16, 32, 32);
        ctx.globalCompositeOperation = 'source-over';
        if (follow.crossAt) drawCrossMark(follow.crossAt, 1);
      }
    }
    if (active && crossFx) drawCrossMark(crossFx, 1 - crossFx.t / 1.2);
    // nodes
    for (const n of ch.pz.nodes) drawNode(ch, n, time, active);
  }
  function drawCrossMark(p: Pt, a: number) {
    ctx.save();
    ctx.globalAlpha = clamp(a);
    ctx.strokeStyle = '#ff8a7a';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x - 9, p.y - 9);
    ctx.lineTo(p.x + 9, p.y + 9);
    ctx.moveTo(p.x + 9, p.y - 9);
    ctx.lineTo(p.x - 9, p.y + 9);
    ctx.stroke();
    ctx.restore();
  }
  function label(text: string, x: number, y: number, col = 'rgba(242,226,200,0.62)') {
    ctx.font = `600 ${11}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillText(text.toUpperCase(), x + 1, y + 1);
    ctx.fillStyle = col;
    ctx.fillText(text.toUpperCase(), x, y);
  }
  function drawNode(ch: Chamber, n: PNode, time: number, active: boolean) {
    const p = ch.pos.get(n.id)!;
    const on = ch.on.has(n.id);
    if (n.type === 'source') {
      // the apparatus: an iron collar clamped round the root, a coil of tungsten glowing in it
      const pulse = 0.6 + 0.4 * Math.sin(time * 4);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.5 * pulse;
      ctx.drawImage(glow('165,243,252', 128), p.x - 60, p.y - 60, 120, 120);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#2e2b28';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, NODE_R + 6, NODE_R + 2, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#a08a5c';
      ctx.lineWidth = 3;
      ctx.stroke();
      for (const a of [0.4, 2.0, 3.6, 5.2]) {
        ctx.fillStyle = '#c9b37a';
        ctx.beginPath();
        ctx.arc(p.x + Math.cos(a) * (NODE_R + 3), p.y + Math.sin(a) * (NODE_R - 1), 2.4, 0, TAU);
        ctx.fill();
      }
      ctx.strokeStyle = `rgba(230,252,255,${0.7 + 0.3 * pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const a = i * 0.62, r = 3 + i * 0.28;
        const x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r * 0.8;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
      if (active && Math.random() < 0.04 && !stage.reduced) parts.add({ kind: 'spark', x: p.x + (Math.random() - 0.5) * 20, y: p.y + (Math.random() - 0.5) * 16, vx: (Math.random() - 0.5) * 120, vy: -60 - Math.random() * 80, g: 400, size: 3, max: 0.35, color: '220,250,255' });
    } else if (n.type === 'heart') {
      const hurt = ch.hurt.get(n.id) ?? 0;
      const threat = active ? heartWarn : 0;
      const hb = heartbeat(time * (1.05 + threat * 1.2 + hurt * 1.5));
      const R = NODE_R + 6;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.25 + 0.35 * hb + 0.4 * hurt + 0.2 * threat;
      ctx.drawImage(glow(hurt > 0.2 ? '255,110,70' : '255,170,90', 128), p.x - 70, p.y - 70, 140, 140);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, R * (1 + 0.06 * hb));
      g.addColorStop(0, '#ffe2a8');
      g.addColorStop(0.4, '#f0a04c');
      g.addColorStop(1, '#8a4a1c');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, R * (1 + 0.06 * hb), R * 0.86 * (1 + 0.06 * hb), 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(110,50,15,0.55)';
      ctx.lineWidth = 1.2;
      for (let i = 1; i <= 3; i++) {
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, R * i * 0.26, R * i * 0.22, 0.2, 0, TAU);
        ctx.stroke();
      }
      for (const line of ch.cracks.get(n.id) ?? []) {
        ctx.strokeStyle = 'rgba(30,8,0,0.9)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        line.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.stroke();
        ctx.strokeStyle = `rgba(255,${hurt > 0.2 ? 120 : 200},90,${0.4 + hurt * 0.6})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      label('heartwood', p.x, p.y + R + 16, 'rgba(255,196,140,0.75)');
    } else if (n.type === 'knot') {
      // two sockets: one per strand it needs
      let fed = 0;
      for (const i of ch.laid) {
        const e = ch.pz.edges[i];
        if (e.a !== n.id && e.b !== n.id) continue;
        const o = other(ch, i, n.id);
        if (ch.on.has(o) && ch.byId.get(o)!.type !== 'cluster') fed++;
      }
      for (let s = 0; s < 2; s++) {
        const x = p.x + (s ? 9 : -9), y = p.y - NODE_R - 12;
        const lit = on || fed > s;
        ctx.fillStyle = lit ? '#e9fdff' : 'rgba(20,24,26,0.85)';
        ctx.strokeStyle = lit ? 'rgba(165,243,252,0.9)' : 'rgba(200,220,225,0.45)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, TAU);
        ctx.fill();
        ctx.stroke();
        if (lit) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.drawImage(glow('165,243,252', 32), x - 10, y - 10, 20, 20);
          ctx.globalCompositeOperation = 'source-over';
        }
      }
      if (on) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.5;
        ctx.drawImage(glow('165,243,252', 64), p.x - 36, p.y - 36, 72, 72);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      label('double knot', p.x, p.y + NODE_R + 18);
    } else if (n.type === 'j') {
      ctx.fillStyle = on ? '#e9fdff' : 'rgba(26,30,32,0.9)';
      ctx.strokeStyle = on ? 'rgba(165,243,252,0.95)' : 'rgba(190,205,210,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6.5, 0, TAU);
      ctx.fill();
      ctx.stroke();
      if (on) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.6;
        ctx.drawImage(glow('165,243,252', 64), p.x - 22, p.y - 22, 44, 44);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    } else if (n.type === 'cluster') {
      const kind = n.color ?? 'violet';
      const rgb = KIND_RGB[kind];
      const since = ch.bloomAt.has(n.id) && on ? stage.playTime - ch.bloomAt.get(n.id)! : -1;
      const open = on ? clamp(since / 0.9) : 0;
      const surgeOpen = ch.solved ? clamp(ch.surgeT / 1.2) : 0;
      const o2 = Math.max(open, surgeOpen * (on ? 1 : 0));
      if (o2 > 0) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.35 + 0.3 * o2 + 0.1 * Math.sin(time * 2 + p.x);
        ctx.drawImage(glow(rgb, 128), p.x - 80, p.y - 80, 160, 160);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      const spots: [number, number, number][] = [[0, -8, 1], [-24, 4, 0.8], [24, 2, 0.84], [-11, 16, 0.7], [13, 17, 0.74]];
      for (const [dx, dy, sz] of spots) {
        const s = 40 * sz * (1 + 0.25 * o2 + (o2 > 0 && o2 < 1 ? Math.sin(o2 * Math.PI) * 0.2 : 0));
        const sway = stage.reduced ? 0 : Math.sin(time * 1.3 + dx) * 0.05;
        ctx.save();
        ctx.translate(p.x + dx, p.y + dy);
        ctx.rotate(sway);
        ctx.globalAlpha = 1 - o2;
        ctx.drawImage(bloomSprite(kind, 'bud', false, 64), -s / 2, -s / 2, s, s);
        if (o2 > 0) {
          ctx.globalAlpha = o2;
          ctx.drawImage(bloomSprite(kind, 'bloom', ch.solved, 96), -s / 2, -s / 2, s, s);
        }
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }
    // keyboard focus / two-tap selection
    if (active && !ch.solved && (n.id === sel || (n.id === focus && !touch && keyboardUsed))) {
      const R = n.type === 'cluster' ? 50 : n.type === 'heart' ? NODE_R + 16 : NODE_R + 10;
      ctx.strokeStyle = n.id === sel ? 'rgba(255,236,190,0.95)' : 'rgba(255,236,190,0.55)';
      ctx.lineWidth = 2;
      ctx.setLineDash(n.id === sel ? [] : [5, 6]);
      ctx.lineDashOffset = -time * 12;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, R, R * 0.9, 0, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // hover
    if (active && !ch.solved && pointerW && !touch && !cur) {
      if (Math.hypot(pointerW.x - p.x, pointerW.y - p.y) < hitR() && n.type !== 'cluster') {
        ctx.strokeStyle = 'rgba(210,248,255,0.5)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, NODE_R + 8, 0, TAU);
        ctx.stroke();
      }
    }
  }
  window.addEventListener('keydown', (e) => {
    if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Enter') keyboardUsed = true;
  }, { signal: stage.ac.signal });
  stage.canvas.addEventListener('pointerdown', () => (keyboardUsed = false), { signal: stage.ac.signal });

  return promise;
}
