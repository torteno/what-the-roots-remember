// CHAPTER II — THE SINGING VEIN (new version).
// A cave wall with a glowing tungsten vein and three seams of crystal, each guarded by an ancestral carving.
//   TUNE   drag ↕ (or ↑↓ / wheel / stick) to match your chisel's note to the vein's. Two real tones beat against
//          each other (audible and visible on the scope and in the vein's throb); the beating stops when they match.
//   SING   hold the note and the crystal charges with light. The strain raises your heart rate; at 150 bpm you
//          must stop and breathe.
//   STRIKE once it sings, a pulse ring closes on the crystal: strike on the pulse to free the fragment. Mistimed
//          strikes crack the seam; three cracks shatter it and a fresh seam glints nearby.
// Each seam behaves differently (a steady note, a wandering note, a note that jumps between two), and every
// fragment freed lights one of the ancestors' carvings: the tree, the taking, the fall.
import type { ResonanceResult } from '../../types';
import { fbm2 } from '../../../core/math';
import { glow, Particles, Shake } from '../../shared/fx';
import { clamp, damp, debugHook, lerp, makeCanvas, seeded, sfx, TAU, vibrate } from '../../shared/util';
import { Stage } from '../kit/Stage';
import { Voice } from '../kit/sound';
import { SWITCH, type Switch } from '../kit/switch';

interface Pt { x: number; y: number }
type SeamKind = 'steady' | 'wander' | 'chord';
interface Seam {
  x: number; y: number;
  cracks: number;
  crackLines: Pt[][];
  state: 'hidden' | 'live' | 'done' | 'shattered';
  flash: number;
  hurt: number;
  seed: number;
  sprite?: HTMLCanvasElement;
  stub?: HTMLCanvasElement;
}
interface Station { i: number; x: number; y: number; kind: SeamKind; seams: Seam[]; cur: number; mural: number; muralOn: boolean; assist: number }
interface Flyer { x0: number; y0: number; t: number; idx: number }

const KIND_NAME: Record<SeamKind, string> = { steady: 'The Steady Note', wander: 'The Wandering Note', chord: 'The Broken Chord' };
const KIND_COACH: Record<SeamKind, string> = {
  steady: '',
  wander: 'This note <b>wanders</b>. Follow it up and down as it drifts.',
  chord: 'This seam <b>jumps between two notes</b>. Chase each one; the light you build fades slowly.',
};
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];
const MURAL_TEXT = [
  'A great tree. People kneel at its roots, and below them the veins shine.',
  'People carry light out of the dark. Beside them, the flowers grow taller than they are.',
  'The tree, falling. Someone leaps.',
];
const STRIKES_TO_SHATTER = 3;
const CR = 88; // crystal size (world units)
const CY = 38; // crystal centre above the vein
const BPM_REST = 78, BPM_LIMIT = 150;
const freqOf = (p: number) => 165 * Math.pow(2, p * 1.25);

export function runSingingVein(opts: { fragmentsNeeded?: number } = {}): Promise<ResonanceResult | Switch> {
  const needed = Math.max(1, Math.min(6, opts.fragmentsNeeded ?? 3));
  const stage = new Stage({
    id: 'resonance',
    chapter: 'Chapter II · The Sealed Caves',
    title: 'The Singing Vein',
    epigraph: 'The deeper we went, the more the walls glowed: veins of silver light, humming like something alive.',
    tone: 'silver',
    how: [
      { icon: '↕', text: 'Drag up or down to <b>tune your chisel</b> to the vein’s note. You can also use ↑ ↓ or the mouse wheel. When the notes match, the waves stop beating.' },
      { icon: '◎', text: 'Hold the note until the crystal sings, then <b>strike on the pulse</b>: click or tap the crystal, or press Space.' },
      { icon: '♥', text: 'The strain makes your heart race. Tune cleanly, and if it pounds, ease off and let it settle.' },
    ],
  });
  const { ctx } = stage;
  const touch = stage.touch;
  const parts = new Particles();
  parts.cap = stage.reduced ? 160 : 420;
  const shake = new Shake();
  shake.enabled = !stage.reduced;

  // ---------------------------------------------------------------- world
  const WW = 700 + (needed - 1) * 1100 + 900;
  const veinY = (x: number) => 820 - 260 * (x / WW) + 60 * Math.sin(x * 0.0019 + 0.7) + 22 * Math.sin(x * 0.0061 + 2.1);
  const kinds: SeamKind[] = ['steady', 'wander', 'chord'];
  const stations: Station[] = Array.from({ length: needed }, (_, i) => {
    const x = 700 + i * 1100;
    const offs = [0, 175, -165];
    const seams: Seam[] = offs.map((dx, k) => ({ x: x + dx, y: veinY(x + dx), cracks: 0, crackLines: [], state: k === 0 ? 'live' : 'hidden', flash: 0, hurt: 0, seed: 100 + i * 7 + k }));
    return { i, x, y: veinY(x), kind: kinds[i % 3], seams, cur: 0, mural: 0, muralOn: false, assist: 0 };
  });

  // ---------------------------------------------------------------- state
  let si = 0; // current station
  let pitch = 0.22, pitchShown = 0.22;
  let charge = 0, ready = false, pulse = 0;
  let stT = 0; // station-local time
  let bpm = 82, beatPh = 0, heartPop = 0;
  let episode = 0, episodes = 0;
  let fragments = 0, shattered = 0, cracks = 0, clean = 0, early = 0;
  let hitstop = 0, flashA = 0;
  let finished = false, finaleT = -1;
  let panning = false;
  let nextAt = -1; // time to pan to the next station
  let firstTune = true, everReady = false, coachLock = 0;
  const flyers: Flyer[] = [];
  const drips: { x: number; y: number; vy: number; ty: number }[] = [];
  let dripT = 1;
  const motes = Array.from({ length: 40 }, () => ({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random() * 1.6, p: Math.random() * TAU }));
  const keys = { up: false, down: false, held: 0 };

  // camera
  let W = 0, H = 0, sc = 1;
  let camX = 0, camY = 0;
  // the camera and the tuning instruments follow the live seam; the carving belongs to the station
  const camTarget = (st: Station) => {
    const m = st.seams[st.cur];
    return stage.portrait ? { x: m.x + 20, y: m.y - 60 } : { x: lerp(st.x, m.x, 0.6) - 90, y: m.y - 10 };
  };
  const lay = (st: Station) => {
    const p = stage.portrait;
    const m = st.seams[st.cur];
    return {
      gx: m.x + (p ? 195 : 215), gy0: m.y - 160, gy1: m.y + 160,
      scx: m.x + (p ? 10 : 0), scy: m.y + (p ? 220 : 205), scw: p ? 370 : 400, sch: 74,
      mx: p ? st.x - 5 : st.x - 470, my: p ? st.y - 380 : st.y - 130, mw: 360, mh: 228,
    };
  };
  const S = (x: number, y: number): Pt => ({ x: (x - camX) * sc + W / 2 + shake.x, y: (y - camY) * sc + H / 2 + shake.y });

  // HUD
  stage.hud.innerHTML =
    `<div class="m2-chip"><span class="l">Fragments</span><span class="m2-pips">${Array.from({ length: needed }, () => '<i></i>').join('')}</span><b class="fc">0 / ${needed}</b></div>` +
    `<div class="m2-chip hc"><i class="heart"></i><b class="bp">82</b><span class="l">bpm</span><span class="bar"><i></i></span></div>`;
  const pips = Array.from(stage.hud.querySelectorAll<HTMLElement>('.m2-pips i'));
  const fcEl = stage.hud.querySelector('.fc') as HTMLElement;
  const hChip = stage.hud.querySelector('.hc') as HTMLElement;
  const hIcon = stage.hud.querySelector('.hc .heart') as HTMLElement;
  const hBpm = stage.hud.querySelector('.hc .bp') as HTMLElement;
  const hBar = stage.hud.querySelector('.hc .bar i') as HTMLElement;

  // ---------------------------------------------------------------- murals (petroglyph polylines, unit space x∈[-1,1] y∈[-0.62,0.62])
  const circ = (cx: number, cy: number, r: number, n = 14, a0 = 0, a1 = TAU): Pt[] => Array.from({ length: n + 1 }, (_, i) => ({ x: cx + Math.cos(a0 + ((a1 - a0) * i) / n) * r, y: cy + Math.sin(a0 + ((a1 - a0) * i) / n) * r }));
  const figure = (x: number, y: number, s: number, pose: 'stand' | 'kneel' | 'carry' | 'leap'): Pt[][] => {
    const hd = circ(x, y - s * 1.55, s * 0.26, 10);
    if (pose === 'kneel') return [hd, [{ x, y: y - s * 1.28 }, { x: x + s * 0.15, y: y - s * 0.6 }, { x: x - s * 0.4, y: y - s * 0.45 }, { x: x - s * 0.35, y }], [{ x: x + s * 0.05, y: y - s * 1.05 }, { x: x + s * 0.55, y: y - s * 0.85 }]];
    if (pose === 'leap') return [hd.map((p) => ({ x: p.x + s * 0.3, y: p.y + s * 0.1 })), [{ x: x + s * 0.25, y: y - s * 1.2 }, { x: x - s * 0.1, y: y - s * 0.55 }, { x: x - s * 0.7, y: y - s * 0.35 }], [{ x: x - s * 0.1, y: y - s * 0.55 }, { x: x + s * 0.35, y: y - s * 0.1 }], [{ x: x + s * 0.15, y: y - s * 1.05 }, { x: x + s * 0.85, y: y - s * 1.45 }], [{ x: x + s * 0.15, y: y - s * 1.05 }, { x: x - s * 0.45, y: y - s * 1.35 }]];
    const body = [{ x, y: y - s * 1.28 }, { x, y: y - s * 0.55 }];
    const legs = [{ x: x - s * 0.3, y }, { x, y: y - s * 0.55 }, { x: x + s * 0.3, y }];
    const arms = pose === 'carry' ? [{ x: x - s * 0.1, y: y - s * 1.05 }, { x: x + s * 0.4, y: y - s * 1.25 }] : [{ x: x - s * 0.35, y: y - s * 0.8 }, { x, y: y - s * 1.08 }, { x: x + s * 0.35, y: y - s * 0.8 }];
    const out = [hd, body, legs, arms];
    if (pose === 'carry') out.push([{ x: x + s * 0.4, y: y - s * 1.55 }, { x: x + s * 0.55, y: y - s * 1.3 }, { x: x + s * 0.4, y: y - s * 1.05 }, { x: x + s * 0.25, y: y - s * 1.3 }, { x: x + s * 0.4, y: y - s * 1.55 }]);
    return out;
  };
  const tree = (x: number, y: number, s: number, tilt = 0, veins = false): Pt[][] => {
    const rot = (p: Pt): Pt => ({ x: x + (p.x - x) * Math.cos(tilt) - (p.y - y) * Math.sin(tilt), y: y + (p.x - x) * Math.sin(tilt) + (p.y - y) * Math.cos(tilt) });
    const L: Pt[][] = [
      [{ x: x - s * 0.12, y }, { x: x - s * 0.08, y: y - s * 1.1 }],
      [{ x: x + s * 0.12, y }, { x: x + s * 0.08, y: y - s * 1.1 }],
      circ(x, y - s * 1.5, s * 0.5, 16),
      circ(x - s * 0.42, y - s * 1.25, s * 0.3, 12, Math.PI * 0.5, Math.PI * 1.75),
      circ(x + s * 0.42, y - s * 1.25, s * 0.3, 12, -Math.PI * 0.75, Math.PI * 0.5),
    ];
    if (veins) L.push([{ x: x - s * 0.02, y: y - s * 0.05 }, { x: x + s * 0.06, y: y - s * 0.35 }, { x: x - s * 0.04, y: y - s * 0.6 }, { x: x + s * 0.05, y: y - s * 0.9 }, { x: x - s * 0.1, y: y - s * 1.3 }]);
    return L.map((pl) => pl.map(rot));
  };
  const roots = (x: number, y: number, s: number): Pt[][] => [
    [{ x, y }, { x: x - s * 0.3, y: y + s * 0.25 }, { x: x - s * 0.7, y: y + s * 0.32 }],
    [{ x, y }, { x: x + s * 0.25, y: y + s * 0.3 }, { x: x + s * 0.65, y: y + s * 0.35 }],
    [{ x, y }, { x: x + s * 0.02, y: y + s * 0.42 }],
  ];
  const zig = (x: number, y: number, w: number): Pt[] => [{ x, y }, { x: x + w * 0.25, y: y - w * 0.12 }, { x: x + w * 0.5, y }, { x: x + w * 0.75, y: y - w * 0.12 }, { x: x + w, y }];
  const flower = (x: number, y: number, s: number): Pt[][] => [[{ x, y }, { x, y: y - s }], circ(x, y - s * 1.2, s * 0.22, 10), ...[0, 1, 2, 3, 4].map((k) => circ(x + Math.cos((k / 5) * TAU) * s * 0.36, y - s * 1.2 + Math.sin((k / 5) * TAU) * s * 0.36, s * 0.16, 8))];
  const MURALS: Pt[][][] = [
    // I · the gift
    [
      [{ x: -0.95, y: 0.12 }, { x: 0.95, y: 0.12 }],
      ...tree(0, 0.12, 0.42),
      ...roots(0, 0.12, 0.9),
      circ(0, 0.52, 0.32, 14, Math.PI, TAU),
      zig(-0.22, 0.47, 0.18), zig(0.06, 0.5, 0.16),
      ...figure(-0.55, 0.12, 0.2, 'kneel'),
      ...figure(0.58, 0.12, 0.2, 'kneel').map((pl) => pl.map((p) => ({ x: 1.16 - p.x, y: p.y }))),
    ],
    // II · the taking
    [
      [{ x: -0.95, y: 0.2 }, { x: 0.95, y: 0.2 }],
      ...tree(-0.62, 0.2, 0.36, 0, true),
      circ(0.72, 0.2, 0.2, 12, Math.PI, TAU),
      ...figure(0.36, 0.2, 0.19, 'carry'),
      ...figure(0.05, 0.2, 0.19, 'carry'),
      ...flower(-0.28, 0.2, 0.42),
      ...flower(-0.12, 0.2, 0.3),
    ],
    // III · the fall
    [
      [{ x: -0.95, y: 0.24 }, { x: -0.05, y: 0.24 }, { x: 0.05, y: 0.3 }, { x: 0.15, y: 0.22 }, { x: 0.95, y: 0.24 }],
      ...tree(-0.25, 0.24, 0.42, 0.62, true),
      [{ x: -0.33, y: 0.24 }, { x: -0.5, y: 0.4 }], [{ x: -0.2, y: 0.24 }, { x: -0.1, y: 0.45 }], [{ x: -0.27, y: 0.24 }, { x: -0.32, y: 0.5 }],
      ...figure(0.62, 0.02, 0.18, 'leap'),
      [{ x: 0.55, y: 0.24 }, { x: 0.62, y: 0.12 }],
      circ(0.25, -0.42, 0.03, 6), circ(0.42, -0.3, 0.025, 6), circ(0.1, -0.5, 0.02, 6),
    ],
  ];
  const muralLens = MURALS.map((m) => m.map((pl) => pl.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pl[i - 1].x, p.y - pl[i - 1].y) : 0), 0)));

  // ---------------------------------------------------------------- bake
  let bg: HTMLCanvasElement | null = null;
  const BX0 = -500, BY0 = -400, BX1 = WW + 500, BY1 = 1800;
  let bakeK = 1;
  let fgTop: Pt[][] = [], fgBot: Pt[] = [];
  let veinPts: Pt[] = [];
  let branches: Pt[][] = [];

  function layout() {
    W = stage.w;
    H = stage.h;
    sc = Math.min(H / 900, W / 640);
    const st = stations[si];
    const ct = camTarget(st);
    if (!camX) {
      camX = ct.x;
      camY = ct.y;
    }
    const r = seeded(42);
    veinPts = [];
    for (let x = -400; x <= WW + 400; x += 25) veinPts.push({ x, y: veinY(x) + (r() - 0.5) * 3 });
    branches = [];
    for (let b = 0; b < 22; b++) {
      const x0 = -200 + r() * (WW + 400);
      let a = (r() < 0.5 ? -1 : 1) * (0.7 + r() * 1.1) + (r() - 0.5) * 0.3;
      let x = x0, y = veinY(x0);
      const pts: Pt[] = [{ x, y }];
      const L = 80 + r() * 240;
      for (let k = 0; k < 8; k++) {
        a += (r() - 0.5) * 0.8;
        x += Math.cos(a) * (L / 8);
        y += Math.sin(a) * (L / 8);
        pts.push({ x, y });
      }
      branches.push(pts);
    }
    for (const s of stations) for (const m of s.seams) {
      m.sprite = bakeCrystal(m.seed, false);
      m.stub = bakeCrystal(m.seed, true);
    }
    bakeBg();
    bakeFg();
  }

  function bakeBg() {
    bakeK = Math.min(sc, 0.8);
    const bw = Math.ceil((BX1 - BX0) * bakeK), bh = Math.ceil((BY1 - BY0) * bakeK);
    const c = bg && bg.width === bw && bg.height === bh ? bg : makeCanvas(bw, bh);
    const g = c.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    // lit rock at low resolution
    const lr = 0.22;
    const lw = Math.ceil(bw * lr), lh = Math.ceil(bh * lr);
    const lo = makeCanvas(lw, lh);
    const lg = lo.getContext('2d')!;
    const img = lg.createImageData(lw, lh);
    const hgt = new Float32Array((lw + 2) * (lh + 2));
    const k = 1 / (bakeK * lr * 230);
    for (let y = 0; y < lh + 2; y++)
      for (let x = 0; x < lw + 2; x++) {
        const u = x * k, v = y * k;
        const n = fbm2(u, v, 5);
        const rid = 1 - Math.abs(fbm2(u * 2.2 + 11, v * 2.2 - 4, 3));
        const big = fbm2(u * 0.28 + 31, v * 0.28 - 17, 3);
        hgt[y * (lw + 2) + x] = n * 0.65 + rid * rid * 0.5 + big * 0.9;
      }
    const L = [-0.42, -0.6, 0.68];
    for (let y = 0; y < lh; y++)
      for (let x = 0; x < lw; x++) {
        const i = (y + 1) * (lw + 2) + (x + 1);
        let nx = -(hgt[i + 1] - hgt[i - 1]) * 3.2, ny = -(hgt[i + lw + 2] - hgt[i - lw - 2]) * 3.2, nz = 1;
        const nl = Math.hypot(nx, ny, nz);
        nx /= nl; ny /= nl; nz /= nl;
        const lam = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
        const wy = BY0 + y / lr / bakeK;
        const strata = Math.sin((wy + hgt[i] * 120) / 26) * 0.5 + 0.5;
        // the ceiling and floor fall away into darkness
        const edge = clamp(1 - Math.max(0, Math.abs(wy - 700) - 420) / 520);
        // big hollows fall into shadow, ledges catch the light
        const hollow = clamp(0.55 + hgt[i] * 0.55, 0.15, 1.25);
        const shade = (0.22 + lam * 0.9) * hollow * (0.25 + 0.75 * edge);
        const warm = clamp(fbm2(x * 0.004 + 7, y * 0.004) * 0.5 + 0.5);
        let rr = (26 + strata * 14 + warm * 10) * shade, gg = (28 + strata * 9 + warm * 4) * shade, bb = (36 + strata * 5 - warm * 4) * shade;
        const sheen = Math.pow(Math.max(0, lam - 0.72), 3) * 150 * edge;
        rr += sheen * 0.6; gg += sheen * 0.85; bb += sheen;
        const o = (y * lw + x) * 4;
        img.data[o] = rr; img.data[o + 1] = gg; img.data[o + 2] = bb; img.data[o + 3] = 255;
      }
    lg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(lo, 0, 0, bw, bh);
    // world-space drawing from here
    g.setTransform(bakeK, 0, 0, bakeK, -BX0 * bakeK, -BY0 * bakeK);
    const r = seeded(9);
    // grain + mineral specks
    const area = (BX1 - BX0) * (BY1 - BY0);
    for (let i = 0; i < area / 1400; i++) {
      const x = BX0 + r() * (BX1 - BX0), y = BY0 + r() * (BY1 - BY0), v = r();
      g.fillStyle = v > 0.986 ? 'rgba(200,235,255,0.5)' : v > 0.6 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.16)';
      const z = v > 0.986 ? 2.2 : 1.6;
      g.fillRect(x, y, z, z);
    }
    // bioluminescent moss clusters
    for (let i = 0; i < (BX1 - BX0) / 160; i++) {
      const x = BX0 + r() * (BX1 - BX0), y = 300 + r() * 900;
      const n = 6 + Math.floor(r() * 14);
      for (let j = 0; j < n; j++) {
        g.fillStyle = `rgba(127,240,220,${0.12 + r() * 0.35})`;
        const a = r() * TAU, d = r() * 28;
        g.beginPath();
        g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.6, 1 + r() * 2.2, 0, TAU);
        g.fill();
      }
    }
    // sulphur pools glow from below
    for (const sx of [WW * 0.12, WW * 0.55, WW * 0.9]) {
      const sy = 1240;
      const sg = g.createRadialGradient(sx, sy, 0, sx, sy, 520);
      sg.addColorStop(0, 'rgba(214,190,60,0.26)');
      sg.addColorStop(0.45, 'rgba(160,140,30,0.08)');
      sg.addColorStop(1, 'rgba(120,100,20,0)');
      g.fillStyle = sg;
      g.fillRect(sx - 520, sy - 520, 1040, 1040);
    }
    // the groove the metal runs in
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const [wd, a] of [[34, 0.22], [18, 0.38], [9, 0.55]] as const) {
      g.strokeStyle = `rgba(0,0,0,${a})`;
      g.lineWidth = wd;
      poly(g, veinPts);
    }
    // carved panels
    for (const st of stations) {
      const m = st.i % 3;
      const l = lay(st);
      // rough chiselled frame
      g.save();
      g.translate(l.mx, l.my);
      const fr = seeded(70 + st.i);
      const edge: Pt[] = [];
      const hw = l.mw / 2 + 18, hh = l.mh / 2 + 16;
      for (let k = 0; k < 28; k++) {
        const t = k / 28;
        const p = t < 0.25 ? { x: lerp(-hw, hw, t * 4), y: -hh } : t < 0.5 ? { x: hw, y: lerp(-hh, hh, (t - 0.25) * 4) } : t < 0.75 ? { x: lerp(hw, -hw, (t - 0.5) * 4), y: hh } : { x: -hw, y: lerp(hh, -hh, (t - 0.75) * 4) };
        edge.push({ x: p.x + (fr() - 0.5) * 10, y: p.y + (fr() - 0.5) * 10 });
      }
      g.fillStyle = 'rgba(0,0,0,0.22)';
      g.beginPath();
      edge.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.05)';
      g.lineWidth = 2;
      g.stroke();
      g.restore();
      carve(g, MURALS[m], l, 1, 1, 'rgba(255,255,255,0.07)', 2.6);
      carve(g, MURALS[m], l, 0, 0, 'rgba(0,0,0,0.55)', 3.2);
    }
    bg = c;
  }
  function carve(g: CanvasRenderingContext2D, m: Pt[][], l: ReturnType<typeof lay>, ox: number, oy: number, col: string, w: number) {
    g.save();
    g.strokeStyle = col;
    g.lineWidth = w;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const sx = l.mw / 2, sy = l.mh / 2 / 0.62;
    for (const pl of m) {
      g.beginPath();
      pl.forEach((p, i) => (i ? g.lineTo(l.mx + p.x * sx + ox, l.my + p.y * sy + oy) : g.moveTo(l.mx + p.x * sx + ox, l.my + p.y * sy + oy)));
      g.stroke();
    }
    g.restore();
  }
  function poly(g: CanvasRenderingContext2D, pts: Pt[]) {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.stroke();
  }

  function bakeCrystal(seed: number, stub: boolean): HTMLCanvasElement {
    const dpr = stage.dpr;
    const R = CR;
    const px = Math.ceil(R * 3.2 * sc * dpr);
    const c = makeCanvas(px, px);
    const g = c.getContext('2d')!;
    const k = px / (R * 3.2);
    g.scale(k, k);
    g.translate(R * 1.6, R * 1.75);
    const r = seeded(seed);
    // socket
    const sg = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.9);
    sg.addColorStop(0, 'rgba(0,0,0,0.85)');
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sg;
    g.beginPath();
    g.ellipse(0, 0, R * 0.95, R * 0.55, 0, 0, TAU);
    g.fill();
    const prisms: { a: number; L: number; w: number; dx: number }[] = [];
    const n = 6 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      prisms.push({ a: -Math.PI / 2 + side * (0.35 + r() * 0.85), L: R * (0.45 + r() * 0.45), w: R * (0.1 + r() * 0.07), dx: (r() - 0.5) * R * 0.5 });
    }
    prisms.sort((a, b) => b.L - a.L);
    prisms.push({ a: -Math.PI / 2 + (r() - 0.5) * 0.2, L: R * 1.12, w: R * 0.2, dx: 0 });
    for (const p of prisms) {
      const main = p === prisms[prisms.length - 1];
      if (stub && main) continue;
      const L = stub ? p.L * 0.35 : p.L;
      g.save();
      g.translate(p.dx, R * 0.08);
      g.rotate(p.a + Math.PI / 2);
      const w = p.w;
      // left (shadow) face
      const gl = g.createLinearGradient(0, 0, 0, -L);
      gl.addColorStop(0, stub ? '#14191c' : '#1c2b33');
      gl.addColorStop(0.6, stub ? '#2a3237' : '#5f8796');
      gl.addColorStop(1, stub ? '#3c464c' : '#cfeef7');
      g.fillStyle = gl;
      g.beginPath();
      g.moveTo(-w, 0);
      g.lineTo(-w * 0.95, -L * 0.8);
      g.lineTo(0, -L);
      g.lineTo(0, 0);
      g.closePath();
      g.fill();
      // right (lit) face
      const gr = g.createLinearGradient(0, 0, 0, -L);
      gr.addColorStop(0, stub ? '#1d2327' : '#2f4a55');
      gr.addColorStop(0.5, stub ? '#3d474d' : '#a9d9e6');
      gr.addColorStop(1, stub ? '#59646a' : '#f6feff');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -L);
      g.lineTo(w * 0.95, -L * 0.8);
      g.lineTo(w, 0);
      g.closePath();
      g.fill();
      // edges + a sharp highlight
      g.strokeStyle = stub ? 'rgba(0,0,0,0.5)' : 'rgba(10,30,40,0.75)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(-w, 0);
      g.lineTo(-w * 0.95, -L * 0.8);
      g.lineTo(0, -L);
      g.lineTo(w * 0.95, -L * 0.8);
      g.lineTo(w, 0);
      g.stroke();
      if (!stub) {
        g.strokeStyle = 'rgba(255,255,255,0.75)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(w * 0.25, -L * 0.1);
        g.lineTo(w * 0.18, -L * 0.82);
        g.stroke();
      }
      g.restore();
    }
    if (stub) {
      g.fillStyle = 'rgba(0,0,0,0.8)';
      g.beginPath();
      g.ellipse(0, -R * 0.05, R * 0.2, R * 0.3, 0, 0, TAU);
      g.fill();
    }
    return c;
  }

  function bakeFg() {
    const r = seeded(5);
    fgTop = [];
    const span = 2400;
    for (let x = 0; x < span; ) {
      const w = 30 + r() * 80, L = 20 + r() * 95;
      const tip = x + w * (0.35 + r() * 0.3);
      fgTop.push([{ x, y: 0 }, { x: x + w * 0.15, y: L * 0.35 }, { x: tip, y: L }, { x: x + w * 0.85, y: L * 0.3 }, { x: x + w, y: 0 }]);
      x += w * (0.7 + r() * 0.6);
    }
    fgBot = [];
    for (let x = 0; x <= span; x += 24) fgBot.push({ x, y: 18 + r() * 26 + Math.sin(x * 0.01) * 10 });
  }

  stage.onResize(layout);
  layout();

  // ---------------------------------------------------------------- audio
  const veinV = new Voice('sine', freqOf(0.68), { cutoff: 2400 });
  const chiselV = new Voice('triangle', freqOf(pitch), { cutoff: 1500 });

  // ---------------------------------------------------------------- note targets
  const station = () => stations[si];
  const seam = () => station().seams[station().cur];
  function target(st: Station, t: number) {
    if (st.kind === 'steady') return 0.68;
    if (st.kind === 'wander') return 0.47 + 0.17 * Math.sin(0.52 * t) + 0.05 * Math.sin(1.31 * t + 1);
    const period = 3.6;
    const ph = (t % (period * 2)) / period;
    const a = 0.27, b = 0.73;
    const k = ph < 1 ? clamp((ph - 0.92) / 0.08) : 1 - clamp((ph - 1.92) / 0.08);
    return lerp(a, b, k * k * (3 - 2 * k)) + 0.012 * Math.sin(t * 2.3);
  }
  const tolerance = () => 0.042 * (1 + 0.25 * station().assist);
  const pulsePeriod = () => (station().kind === 'chord' ? 0.95 : 1.1);
  const pulseWin = () => 0.15 * (1 + 0.18 * station().assist);

  // ---------------------------------------------------------------- input
  let drag: { id: number; lastY: number; abs: boolean } | null = null;
  const onGauge = (p: Pt) => {
    const l = lay(station());
    const a = S(l.gx, l.gy0), b = S(l.gx, l.gy1);
    return Math.abs(p.x - a.x) < Math.max(34, 46 * sc) && p.y > a.y - 30 && p.y < b.y + 30;
  };
  const setAbs = (y: number) => {
    const l = lay(station());
    const a = S(l.gx, l.gy0).y, b = S(l.gx, l.gy1).y;
    pitch = clamp(1 - (y - a) / (b - a));
  };
  stage.canvas.addEventListener('pointerdown', (e) => {
    if (!stage.live) return;
    e.preventDefault();
    const p = stage.pos(e);
    const sm = seam();
    const c = S(sm.x, sm.y - CY);
    if (Math.hypot(p.x - c.x, p.y - c.y) < Math.max(56, (CR + 10) * sc)) {
      strike();
      return;
    }
    stage.capture(e);
    const abs = onGauge(p);
    drag = { id: e.pointerId, lastY: p.y, abs };
    if (abs) setAbs(p.y);
  }, { signal: stage.ac.signal });
  stage.canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id || !stage.live) return;
    const p = stage.pos(e);
    if (drag.abs) setAbs(p.y);
    else {
      const l = lay(station());
      const span = (l.gy1 - l.gy0) * sc;
      pitch = clamp(pitch - (p.y - drag.lastY) / span);
    }
    drag.lastY = p.y;
  }, { signal: stage.ac.signal });
  const endDrag = () => (drag = null);
  stage.canvas.addEventListener('pointerup', endDrag, { signal: stage.ac.signal });
  stage.canvas.addEventListener('pointercancel', endDrag, { signal: stage.ac.signal });
  stage.canvas.addEventListener('wheel', (e) => {
    if (!stage.live) return;
    e.preventDefault();
    pitch = clamp(pitch - e.deltaY * 0.0007);
  }, { signal: stage.ac.signal, passive: false });
  stage.onKey(
    (e) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'KeyE' || e.code === 'KeyF') {
        e.preventDefault();
        if (!e.repeat) strike();
      } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (!keys.up) keys.held = 0;
        keys.up = true;
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        if (!keys.down) keys.held = 0;
        keys.down = true;
      }
    },
    (e) => {
      if (e.code === 'ArrowUp' || e.code === 'KeyW') keys.up = false;
      if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.down = false;
    },
  );

  // ---------------------------------------------------------------- actions
  function strike() {
    if (!stage.live || finished || panning || episode > 0 || nextAt >= 0) return;
    const sm = seam();
    if (sm.state !== 'live') return;
    if (!ready) {
      early++;
      bpm += 5;
      sfx('debris', { volume: 0.35, pitch: 1.4 });
      sfx('metal_ring', { volume: 0.2, pitch: 0.6 });
      parts.burst(sm.x, sm.y - 30, 6, { kind: 'dust', color: '120,110,100', speed: [20, 70], size: 16, size1: 26, drag: 2, maxLife: [0.5, 0.9], alpha: 0.35, add: false });
      shake.add(2);
      stage.call('Not yet', 'info', charge < 0.4 ? 'The rock is silent. Tune your chisel to the vein first.' : 'Hold the note. The crystal isn’t singing yet.');
      return;
    }
    const P = pulsePeriod();
    const off = Math.min(pulse, 1 - pulse) * P;
    if (off <= pulseWin()) free(off);
    else crack(pulse > 0.5 ? 'early' : 'late');
  }

  function free(off: number) {
    const st = station(), sm = seam();
    sm.state = 'done';
    fragments++;
    if (sm.cracks === 0) clean++;
    ready = false;
    charge = 0;
    hitstop = stage.reduced ? 0 : 0.1;
    flashA = 0.55;
    sfx('metal_ring', { volume: 1, pitch: 1.15 });
    sfx('tungsten_chip', { volume: 1 });
    setTimeout(() => sfx('shimmer', { volume: 0.7 }), 120);
    vibrate([20, 30, 40]);
    shake.add(9);
    const cy = sm.y - CY;
    parts.burst(sm.x, cy, 34, { kind: 'spark', color: '225,250,255', speed: [220, 760], size: 11, drag: 3.2, g: 420, maxLife: [0.35, 0.9] });
    parts.burst(sm.x, cy, 22, { kind: 'shard', color: 'rgba(230,248,255,0.95)', speed: [160, 520], size: 9, g: 800, drag: 1.1, maxLife: [0.6, 1.2] });
    parts.burst(sm.x, cy, 12, { kind: 'glow', color: '165,243,252', speed: [30, 160], size: 26, size1: 3, drag: 2, maxLife: [0.6, 1.1] });
    parts.add({ kind: 'ring', x: sm.x, y: cy, size: 40, size1: 300, color: '210,248,255', max: 0.7 });
    flyers.push({ x0: sm.x, y0: cy, t: 0, idx: fragments - 1 });
    stage.call(off < 0.06 ? 'Perfect resonance' : 'Resonant', 'good', `Fragment ${fragments} of ${needed}`);
    // the carving wakes
    setTimeout(() => {
      if (stage.done) return;
      st.muralOn = true;
      sfx('codex_unlock', { volume: 0.45 });
      setTimeout(() => !stage.done && stage.call('A carving', 'silver', MURAL_TEXT[st.i % 3]), 900);
    }, 650);
    if (fragments >= needed) {
      finished = true;
      finaleT = 0;
    } else nextAt = 4.4;
  }

  function crack(kind: 'early' | 'late') {
    const sm = seam(), st = station();
    sm.cracks++;
    cracks++;
    sm.hurt = 1;
    sm.flash = 0;
    const r = seeded(cracks * 13 + sm.seed);
    const a0 = r() * TAU;
    const pts: Pt[] = [{ x: Math.cos(a0) * 10, y: Math.sin(a0) * 10 }];
    let x = pts[0].x, y = pts[0].y, ang = a0;
    for (let i = 0; i < 6; i++) {
      ang += (r() - 0.5) * 1.1;
      const stp = 10 + r() * 12;
      x += Math.cos(ang) * stp;
      y += Math.sin(ang) * stp;
      pts.push({ x, y });
    }
    sm.crackLines.push(pts);
    charge = Math.max(0, charge - 0.32);
    ready = false;
    bpm += 8;
    sfx('debris', { volume: 0.7 });
    sfx('crack_big', { volume: 0.4, pitch: 1.6 });
    vibrate([30, 20, 30]);
    shake.add(10);
    parts.burst(sm.x, sm.y - 20, 18, { kind: 'chunk', color: 'rgba(70,66,70,1)', speed: [80, 320], size: 5, g: 900, drag: 0.8, maxLife: [0.5, 1], add: false });
    parts.burst(sm.x, sm.y - 20, 8, { kind: 'dust', color: '120,110,100', speed: [20, 90], size: 22, size1: 36, drag: 2, maxLife: [0.7, 1.3], alpha: 0.35, add: false });
    if (sm.cracks >= STRIKES_TO_SHATTER) {
      sm.state = 'shattered';
      shattered++;
      charge = 0;
      sfx('crack_big', { volume: 0.9 });
      sfx('rumble', { volume: 0.5 });
      parts.burst(sm.x, sm.y - 30, 40, { kind: 'shard', color: 'rgba(170,200,210,0.9)', speed: [200, 680], size: 9, g: 900, drag: 0.8, maxLife: [0.6, 1.3] });
      parts.burst(sm.x, sm.y - 30, 26, { kind: 'chunk', color: 'rgba(55,52,56,1)', speed: [100, 420], size: 7, g: 1000, drag: 0.6, maxLife: [0.6, 1.2], add: false });
      shake.add(18);
      stage.call('The seam shattered', 'bad', 'Another one glints nearby.');
      st.assist += 1;
      setTimeout(() => {
        if (stage.done) return;
        let nx = st.cur + 1;
        if (nx >= st.seams.length) {
          const base = st.seams[0];
          st.seams.push({ x: base.x + (st.seams.length % 2 ? 120 : -120), y: veinY(base.x + (st.seams.length % 2 ? 120 : -120)), cracks: 0, crackLines: [], state: 'hidden', flash: 0, hurt: 0, seed: base.seed + 50 + st.seams.length, sprite: base.sprite, stub: base.stub });
          nx = st.seams.length - 1;
        }
        st.cur = nx;
        const ns = st.seams[nx];
        ns.state = 'live';
        ns.flash = 1;
        sfx('sparkle', { volume: 0.6 });
        parts.burst(ns.x, ns.y - 30, 14, { kind: 'glow', color: '200,245,255', speed: [20, 120], size: 14, size1: 2, drag: 2, maxLife: [0.5, 1] });
      }, 1100);
    } else {
      stage.call(kind === 'early' ? 'Too soon' : 'Too late', 'warn', `Strike as the ring meets the crystal. ${STRIKES_TO_SHATTER - sm.cracks} more ${STRIKES_TO_SHATTER - sm.cracks === 1 ? 'crack' : 'cracks'} and the seam shatters.`);
    }
  }

  function heartEpisode() {
    episode = 2.8;
    episodes++;
    station().assist += 0.5;
    charge *= 0.5;
    ready = false;
    drag = null;
    sfx('gasp', { volume: 0.8 });
    sfx('heartbeat', { volume: 1 });
    vibrate([80, 60, 80]);
    shake.add(6);
    stage.call('Your heart', 'bad', 'It pounds against your ribs. Breathe. Let it settle.');
  }

  function goNext() {
    si++;
    stT = 0;
    charge = 0;
    ready = false;
    panning = true;
    const st = station();
    stage.banner(`Seam ${ROMAN[si] ?? si + 1}`, KIND_NAME[st.kind], 2400);
    sfx('rumble', { volume: 0.3 });
    sfx('whoosh', { volume: 0.4, pitch: 0.6 });
    coachLock = 0;
  }

  // ---------------------------------------------------------------- result plumbing
  let resolveFn!: (r: ResonanceResult | Switch) => void;
  const promise = new Promise<ResonanceResult | Switch>((r) => (resolveFn = r));
  const stopAudio = () => {
    veinV.stop();
    chiselV.stop();
  };
  const score = () => Math.max(0, fragments * 100 + clean * 40 - cracks * 10 - shattered * 40 - episodes * 25);
  function complete() {
    stopAudio();
    const grade = shattered === 0 && episodes === 0 && cracks <= 1 ? 3 : shattered === 0 && cracks <= 3 ? 2 : 1;
    const result: ResonanceResult = { success: true, score: score(), seconds: Math.round(stage.playTime), fragments, shattered };
    void stage
      .finish({
        title: `${needed === 3 ? 'Three' : needed} fragments of tungsten`,
        story: 'The vein’s song fades behind you. On the wall the carvings keep glowing: the tree, the taking, the fall.',
        stats: [['clean strikes', `${clean}/${needed}`], ['cracks', String(cracks)], ['seams shattered', String(shattered)], ['heart rests', String(episodes)]],
        grade,
        gradeLabel: grade === 3 ? 'Perfect resonance' : grade === 2 ? 'Steady hands' : 'The rock gave way',
        tone: 'silver',
      })
      .then(() => resolveFn(result));
  }
  stage.onSkip(() => {
    if (stage.done) return;
    finished = true;
    stopAudio();
    const seconds = Math.round(stage.playTime);
    void stage.finish(null).then(() => resolveFn({ success: true, score: 0, seconds, skipped: true, fragments: needed, shattered: 0 }));
  });
  stage.onSwitch(() => {
    stopAudio();
    resolveFn(SWITCH);
  });
  stage.onStart(() => {
    stage.banner('Seam I', KIND_NAME[stations[0].kind], 2200);
    sfx('metal_ring', { volume: 0.35, pitch: 0.8 });
  });

  debugHook('__m2', {
    state: () => ({ si, pitch, target: target(station(), stT), charge, ready, pulse, bpm, episode, fragments, shattered, cracks, panning, finished, started: stage.started }),
    tune: () => (pitch = target(station(), stT)),
    strike: () => strike(),
    begin: () => stage.begin(),
    readyToStrike: () => ready && Math.min(pulse, 1 - pulse) * pulsePeriod() < 0.05,
  });

  // ---------------------------------------------------------------- frame
  stage.run((rawDt, t) => {
    let dt = rawDt;
    if (hitstop > 0) {
      hitstop -= dt;
      dt = 0;
    }
    const st = station();
    const sm = seam();
    const l = lay(st);
    const live = stage.live && !finished;

    // --- simulate
    if (stage.started && dt > 0) stT += dt;
    const tgt = target(st, stT);
    if (live && episode <= 0 && !panning) {
      if (keys.up || keys.down) {
        keys.held += dt;
        const v = lerp(0.16, 0.62, clamp(keys.held / 0.7));
        pitch = clamp(pitch + (keys.up ? v : -v) * dt);
      }
      const sy = stage.stick().y;
      if (sy) pitch = clamp(pitch - sy * 0.75 * dt);
    }
    pitchShown = damp(pitchShown, pitch, 24, dt);
    const d = Math.abs(pitch - tgt);
    const tol = tolerance();
    const inTune = live && !panning && episode <= 0 && sm.state === 'live' && d < tol;
    const precision = inTune ? 1 - d / tol : 0;
    if (live && sm.state === 'live' && !panning && nextAt < 0) {
      if (inTune) {
        charge = Math.min(1, charge + dt * lerp(0.2, 0.42, precision) * (st.kind === 'chord' ? 1.15 : 1));
        // the strain of holding a note: sloppier tuning is harder on the heart, and so is dithering once it sings
        if (charge < 1) bpm += dt * (15 - 8 * precision);
        else bpm += dt * 7;
        firstTune = false;
      } else charge = Math.max(0, charge - dt * (st.kind === 'chord' ? 0.11 : 0.22));
      if (charge >= 1 && !ready) {
        ready = true;
        pulse = 0;
        everReady = true;
        sfx('shimmer', { volume: 0.5 });
      }
      if (ready && charge < 0.82) ready = false;
    }
    if (!inTune || charge >= 1) bpm = damp(bpm, BPM_REST, episode > 0 ? 0.9 : 0.3, dt);
    bpm = clamp(bpm, 60, 160);
    if (live && episode <= 0 && bpm >= BPM_LIMIT) heartEpisode();
    if (episode > 0) {
      episode -= dt;
      if (episode <= 0) stage.call('Steady', 'good', 'Your heart settles. The vein still hums.');
    }
    // pulse metronome
    if (ready && dt > 0) {
      const before = pulse;
      pulse += dt / pulsePeriod();
      if (pulse >= 1) {
        pulse -= 1;
        sfx('metal_ring', { volume: 0.13, pitch: 1.5, exact: true });
      }
      void before;
    }
    // heart beat
    beatPh += dt * (bpm / 60);
    if (beatPh >= 1) {
      beatPh -= 1;
      heartPop = 1;
      hIcon.classList.remove('beat');
      void hIcon.offsetWidth;
      hIcon.classList.add('beat');
      if (bpm > 108 && stage.live) sfx('heartbeat', { volume: clamp((bpm - 100) / 55) * 0.75 });
    }
    heartPop = Math.max(0, heartPop - dt * 4);
    hBpm.textContent = String(Math.round(bpm));
    hBar.style.width = `${Math.round(clamp((bpm - 60) / (BPM_LIMIT - 60)) * 100)}%`;
    hBar.style.background = bpm >= 135 ? 'var(--danger)' : bpm >= 118 ? '#ffb38a' : 'var(--ok)';
    hChip.className = `m2-chip hc${bpm >= 135 ? ' bad' : bpm >= 118 ? ' warn' : ''}`;

    // voices: the vein's note and your chisel's note beat against each other
    const fv = freqOf(tgt), fp = freqOf(pitch);
    if (stage.paused || !stage.started || stage.done) {
      veinV.level(0);
      chiselV.level(0);
    } else {
      veinV.freq(fv);
      chiselV.freq(fp);
      const quiet = finished || panning || episode > 0 ? 0.35 : 1;
      veinV.level(0.5 * quiet + charge * 0.25, charge * 0.6 + (ready ? 0.25 : 0));
      chiselV.level(0.42 * quiet * (sm.state === 'live' ? 1 : 0.3));
    }
    const beatHz = Math.min(14, Math.abs(fv - fp));

    // station flow
    for (const s of stations) {
      if (s.muralOn) s.mural = Math.min(1, s.mural + dt / 2.6);
      for (const m of s.seams) {
        m.flash = Math.max(0, m.flash - dt * 1.6);
        m.hurt = Math.max(0, m.hurt - dt * 2.5);
      }
    }
    if (nextAt >= 0 && dt > 0) {
      nextAt -= dt;
      if (nextAt < 0) goNext();
    }
    const ct = camTarget(station());
    camX = damp(camX, ct.x, panning ? 2.6 : 4, dt);
    camY = damp(camY, ct.y, panning ? 2.6 : 4, dt);
    if (panning && Math.abs(camX - ct.x) < 6) panning = false;
    if (finaleT >= 0) {
      finaleT += dt;
      if (finaleT > 1.2 && finaleT - dt <= 1.2) {
        // the whole vein flares, as if the rock had been listening all along
        sfx('rumble', { volume: 0.7 });
        sfx('bloom_burst', { volume: 0.6, pitch: 0.7 });
        shake.add(8);
      }
      if (finaleT > 1.2 && Math.random() < dt * 18) parts.add({ kind: 'dust', x: camX + (Math.random() - 0.5) * 1600, y: camY - 480, vx: 0, vy: 40, g: 160, max: 2.2, size: 6, size1: 12, color: '150,140,125', alpha: 0.4, add: false });
      if (finaleT > 5 && finaleT - dt <= 5) complete();
    }
    coachLock = Math.max(0, coachLock - dt);
    if (stage.started && !stage.done && coachLock <= 0) {
      let c = '';
      if (episode > 0) c = 'Breathe… your heart needs a moment.';
      else if (finished) c = '';
      else if (panning || nextAt >= 0) c = '';
      else if (ready) c = touch ? 'It sings! <b>Tap the crystal</b> just as the ring closes on it.' : 'It sings! <b>Click the crystal</b> or press <span class="key">Space</span> as the ring closes on it.';
      else if (bpm >= 125) c = 'Your heart is racing. <b>Ease off the note</b> and let it settle.';
      else if (inTune) c = 'In tune. <b>Hold the note</b> while the crystal fills with light.';
      else if (firstTune || si === 0) c = touch ? '<b>Drag up or down</b> to tune: match the amber marker to the blue one.' : '<b>Drag up or down</b>, or use <span class="key">↑</span><span class="key">↓</span> or the wheel, to put the amber marker on the blue one.';
      else c = KIND_COACH[st.kind] || 'Tune to the vein: match the amber marker to the blue one.';
      if (d < tol * 2.2 && !inTune && !ready && episode <= 0 && !finished && !panning && nextAt < 0) c = 'Close. The waves are slowing. ' + (pitch < tgt ? 'A little <b>higher</b>…' : 'A little <b>lower</b>…');
      stage.coach(c);
    }
    shake.update(dt);
    parts.update(dt);
    flashA = Math.max(0, flashA - dt * 1.6);

    // ---------------------------------------------------------------- draw
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W / 2 + shake.x, H / 2 + shake.y);
    ctx.scale(sc, sc);
    ctx.translate(-camX, -camY);
    if (bg) ctx.drawImage(bg, BX0, BY0, BX1 - BX0, BY1 - BY0);

    // murals light up
    for (const s of stations) {
      if (s.mural <= 0) continue;
      const m = MURALS[s.i % 3], lens = muralLens[s.i % 3];
      const total = lens.reduce((a, b) => a + b, 0);
      let budget = s.mural * total;
      const ml = lay(s);
      const sx = ml.mw / 2, sy = ml.mh / 2 / 0.62;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const pulseA = 0.75 + 0.25 * Math.sin(t * 1.6 + s.i);
      for (const [w, col] of [[10, `rgba(120,220,240,${0.07 * pulseA})`], [4.5, `rgba(170,240,255,${0.28 * pulseA})`], [1.8, `rgba(235,252,255,${0.85 * pulseA})`]] as const) {
        ctx.strokeStyle = col;
        ctx.lineWidth = w;
        let b2 = budget;
        m.forEach((pl, pi) => {
          if (b2 <= 0) return;
          const L = lens[pi];
          ctx.setLineDash(L <= b2 ? [] : [b2 * sx, 1e5]);
          ctx.beginPath();
          pl.forEach((p, i) => (i ? ctx.lineTo(ml.mx + p.x * sx, ml.my + p.y * sy) : ctx.moveTo(ml.mx + p.x * sx, ml.my + p.y * sy)));
          ctx.stroke();
          b2 -= L;
        });
      }
      ctx.setLineDash([]);
      if (s.mural < 1) {
        // the glint that draws the carving
        let b3 = budget;
        for (let pi = 0; pi < m.length; pi++) {
          const L = lens[pi];
          if (b3 > L) {
            b3 -= L;
            continue;
          }
          const pl = m[pi];
          let acc = 0;
          for (let i = 1; i < pl.length; i++) {
            const sl = Math.hypot(pl[i].x - pl[i - 1].x, pl[i].y - pl[i - 1].y);
            if (acc + sl >= b3) {
              const k = (b3 - acc) / (sl || 1);
              const gx = ml.mx + lerp(pl[i - 1].x, pl[i].x, k) * sx, gy = ml.my + lerp(pl[i - 1].y, pl[i].y, k) * sy;
              ctx.drawImage(glow('220,250,255', 64), gx - 22, gy - 22, 44, 44);
              break;
            }
            acc += sl;
          }
          break;
        }
      }
      ctx.restore();
      budget = 0;
    }

    // the vein: throbs at the beat frequency between the two notes
    const throb = ready || inTune ? 1 : 0.5 + 0.5 * Math.cos(TAU * beatHz * 0.5 * t);
    const fin = finaleT >= 0 ? clamp(finaleT / 1.2) : 0;
    let vg = (0.46 + 0.4 * throb * (0.4 + charge * 0.6) + charge * 0.35 + fin * 0.8) * (stage.started ? 1 : 0.7);
    if (!stage.reduced && Math.sin(t * 1.7) > 0.86) vg += Math.sin(t * 23) * 0.03;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const vx0 = camX - W / sc / 2 - 200, vx1 = camX + W / sc / 2 + 200;
    const vis = veinPts.filter((p) => p.x > vx0 && p.x < vx1);
    const brVis = branches.filter((b) => b.some((p) => p.x > vx0 && p.x < vx1));
    for (const [w, a, col] of [[54, 0.035, '120,220,240'], [30, 0.07, '140,230,250'], [16, 0.12, '165,243,252'], [8, 0.24, '190,248,255'], [3.5, 0.6, '225,250,255'], [1.5, 0.95, '255,255,255']] as const) {
      ctx.strokeStyle = `rgba(${col},${clamp(a * vg)})`;
      ctx.lineWidth = w;
      poly(ctx, vis);
      ctx.lineWidth = w * 0.4;
      for (const b of brVis) poly(ctx, b);
    }
    // light travelling along the vein toward the active seam
    if (stage.started && !finished) {
      const n = 5;
      for (let k = 0; k < n; k++) {
        const u = ((t * 0.35 + k / n) % 1);
        const x = lerp(sm.x - 700, sm.x, u);
        const y = veinY(x);
        ctx.globalAlpha = clamp(Math.sin(u * Math.PI)) * (0.35 + charge * 0.5);
        ctx.drawImage(glow('210,248,255', 64), x - 24, y - 24, 48, 48);
      }
      ctx.globalAlpha = 1;
    }
    if (fin > 0) {
      const sweep = lerp(-400, WW + 400, clamp(finaleT / 2.2));
      const gg = ctx.createRadialGradient(sweep, veinY(clamp(sweep, 0, WW)), 0, sweep, veinY(clamp(sweep, 0, WW)), 520);
      gg.addColorStop(0, 'rgba(210,248,255,0.35)');
      gg.addColorStop(1, 'rgba(210,248,255,0)');
      ctx.fillStyle = gg;
      ctx.fillRect(sweep - 520, 0, 1040, 1400);
    }
    ctx.restore();

    // drips
    dripT -= dt;
    if (dripT < 0 && stage.started) {
      dripT = 0.9 + Math.random() * 1.8;
      drips.push({ x: camX + (Math.random() - 0.5) * (W / sc), y: camY - H / sc / 2 - 20, vy: 0, ty: camY + (Math.random() - 0.2) * (H / sc) * 0.5 });
    }
    ctx.strokeStyle = 'rgba(190,240,255,0.5)';
    ctx.lineWidth = 2;
    for (let i = drips.length - 1; i >= 0; i--) {
      const dr = drips[i];
      dr.vy += 1100 * dt;
      dr.y += dr.vy * dt;
      ctx.beginPath();
      ctx.moveTo(dr.x, dr.y);
      ctx.lineTo(dr.x, dr.y - Math.min(18, dr.vy * 0.02));
      ctx.stroke();
      if (dr.y >= dr.ty) {
        drips.splice(i, 1);
        parts.burst(dr.x, dr.y, 5, { kind: 'glow', color: '170,230,255', speed: [30, 90], dir: -Math.PI / 2, spread: 2.2, g: 380, size: 4, maxLife: [0.25, 0.5], alpha: 0.6 });
        sfx('water_drip', { volume: 0.16, pan: clamp(((dr.x - camX) * sc) / (W / 2), -1, 1) });
      }
    }

    // seams
    for (const s of stations) {
      for (const m of s.seams) {
        if (m.state === 'hidden') continue;
        const isCur = s === st && m === sm && !finished;
        const R = CR;
        if (m.state === 'shattered') {
          const g2 = ctx.createRadialGradient(m.x, m.y - 20, 0, m.x, m.y - 20, R);
          g2.addColorStop(0, 'rgba(0,0,0,0.85)');
          g2.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g2;
          ctx.beginPath();
          ctx.arc(m.x, m.y - 20, R, 0, TAU);
          ctx.fill();
          continue;
        }
        const lit = m.state === 'live';
        const chg = isCur ? charge : 0;
        const pulseK = isCur && ready ? Math.pow(1 - Math.min(pulse, 1 - pulse) * 2, 6) : 0;
        if (lit) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = clamp(0.2 + chg * 0.6 + m.flash * 0.8 + pulseK * 0.5 + (isCur ? 0.1 : 0));
          const gs = R * (2.4 + chg * 1.2 + m.flash);
          ctx.drawImage(glow('165,243,252', 128), m.x - gs, m.y - CY - gs, gs * 2, gs * 2);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
        const sp = lit ? m.sprite : m.stub;
        if (sp) {
          const jig = m.hurt > 0 && !stage.reduced ? (Math.random() - 0.5) * 6 * m.hurt : 0;
          const vib = isCur && inTune && !stage.reduced ? Math.sin(t * 90) * chg * 1.2 : 0;
          ctx.drawImage(sp, m.x - R * 1.6 + jig + vib, m.y - R * 1.75, R * 3.2, R * 3.2);
        }
        if (lit && chg > 0.02) {
          // light fills the crystal from its root
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = `rgba(230,252,255,${0.3 + chg * 0.6})`;
          ctx.lineWidth = 1.6;
          const r = seeded(m.seed * 3);
          for (let k = 0; k < 7; k++) {
            const a = -Math.PI / 2 + (r() - 0.5) * 1.9;
            const L = R * (0.4 + r() * 0.7) * chg;
            ctx.beginPath();
            ctx.moveTo(m.x, m.y);
            ctx.lineTo(m.x + Math.cos(a) * L * 0.5 + (r() - 0.5) * 6, m.y + Math.sin(a) * L * 0.5);
            ctx.lineTo(m.x + Math.cos(a) * L, m.y + Math.sin(a) * L);
            ctx.stroke();
          }
          ctx.globalAlpha = 0.35 + chg * 0.55 + pulseK * 0.4;
          const gs = R * (0.7 + chg * 0.4);
          ctx.drawImage(glow('240,252,255', 64), m.x - gs, m.y - CY - 6 - gs, gs * 2, gs * 2);
          ctx.restore();
        }
        if (m.crackLines.length) {
          ctx.save();
          ctx.translate(m.x, m.y - CY);
          ctx.lineJoin = 'round';
          for (const cl of m.crackLines) {
            ctx.strokeStyle = 'rgba(0,0,0,0.9)';
            ctx.lineWidth = 3.4;
            poly(ctx, cl);
            ctx.strokeStyle = m.hurt > 0 ? `rgba(255,150,120,${m.hurt})` : 'rgba(255,255,255,0.14)';
            ctx.lineWidth = 1.2;
            poly(ctx, cl);
          }
          ctx.restore();
        }
      }
    }

    // lantern darkness
    const lx = lerp(camX, sm.x, 0.6), ly = lerp(camY, sm.y, 0.5);
    const lr = Math.max(W, H) / sc * (0.62 + 0.02 * Math.sin(t * 7.3) * (stage.reduced ? 0 : 1));
    const dg = ctx.createRadialGradient(lx, ly, lr * 0.1, lx, ly, lr);
    dg.addColorStop(0, 'rgba(0,0,0,0)');
    dg.addColorStop(0.55, 'rgba(1,3,4,0.3)');
    dg.addColorStop(1, 'rgba(0,1,2,0.86)');
    ctx.fillStyle = dg;
    ctx.fillRect(camX - W / sc, camY - H / sc, (W / sc) * 2, (H / sc) * 2);
    // your lantern: a warm pool low and to the left of the seam you're working
    const fl = stage.reduced ? 1 : 0.92 + 0.05 * Math.sin(t * 9.1) + 0.03 * Math.sin(t * 23.7);
    const lnx = sm.x - 260, lny = sm.y + 210, lnr = 720 * fl;
    const lg2 = ctx.createRadialGradient(lnx, lny, 0, lnx, lny, lnr);
    lg2.addColorStop(0, 'rgba(255,190,120,0.16)');
    lg2.addColorStop(0.4, 'rgba(243,170,100,0.06)');
    lg2.addColorStop(1, 'rgba(243,160,90,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = lg2;
    ctx.fillRect(lnx - lnr, lny - lnr, lnr * 2, lnr * 2);
    ctx.globalCompositeOperation = 'source-over';

    // motes
    ctx.globalCompositeOperation = 'lighter';
    for (const mo of motes) {
      const vw = W / sc, vh = H / sc;
      const mx = camX - vw / 2 + ((((mo.x * vw + Math.sin(t * 0.3 + mo.p) * 40 + t * 8 * mo.s) % vw) + vw) % vw);
      const my = camY - vh / 2 + ((((mo.y * vh + Math.cos(t * 0.23 + mo.p) * 30 - t * 4) % vh) + vh) % vh);
      const dd = Math.hypot(mx - lx, my - ly) / lr;
      const a = clamp(1 - dd * 1.6) * 0.5;
      if (a <= 0.01) continue;
      ctx.globalAlpha = a;
      const z = 3 + mo.s * 2;
      ctx.drawImage(glow('200,235,240', 32), mx - z, my - z, z * 2, z * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // ---- the tuning instruments
    const instA = stage.started && !finished && sm.state === 'live' ? (panning ? 0.25 : 1) : 0;
    if (instA > 0) {
      ctx.save();
      ctx.globalAlpha = instA * (episode > 0 ? 0.45 : 1);
      // pulse ring
      if (ready) {
        const rr = (CR + 4) * (1 + 1.5 * (1 - pulse));
        const near = Math.min(pulse, 1 - pulse) * pulsePeriod() <= pulseWin();
        ctx.lineWidth = near ? 6 : 3.5;
        ctx.strokeStyle = near ? 'rgba(255,255,255,1)' : `rgba(190,245,255,${0.5 + pulse * 0.5})`;
        if (!stage.reduced) {
          ctx.shadowColor = 'rgba(165,243,252,0.9)';
          ctx.shadowBlur = near ? 24 : 10;
        }
        ctx.beginPath();
        ctx.arc(sm.x, sm.y - CY, rr, 0, TAU);
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.setLineDash([4, 6]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(230,250,255,0.55)';
        ctx.beginPath();
        ctx.arc(sm.x, sm.y - CY, CR + 4, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // charge arc + crack pips
      ctx.lineCap = 'round';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.beginPath();
      ctx.arc(sm.x, sm.y - CY, CR + 26, Math.PI * 0.75, Math.PI * 2.25);
      ctx.stroke();
      if (charge > 0.005) {
        ctx.strokeStyle = ready ? 'rgba(240,252,255,1)' : 'rgba(165,243,252,0.95)';
        ctx.beginPath();
        ctx.arc(sm.x, sm.y - CY, CR + 26, Math.PI * 0.75, Math.PI * 0.75 + Math.PI * 1.5 * charge);
        ctx.stroke();
      }
      for (let j = 0; j < STRIKES_TO_SHATTER; j++) {
        const a = Math.PI / 2 + (j - 1) * 0.22;
        ctx.fillStyle = j < sm.cracks ? 'rgba(255,110,90,0.95)' : 'rgba(255,255,255,0.18)';
        ctx.beginPath();
        ctx.arc(sm.x + Math.cos(a) * (CR + 26), sm.y - CY + Math.sin(a) * (CR + 26), 5, 0, TAU);
        ctx.fill();
      }
      // gauge
      const gy = (p: number) => l.gy1 - p * (l.gy1 - l.gy0);
      ctx.fillStyle = 'rgba(4,8,10,0.55)';
      roundRect(ctx, l.gx - 22, l.gy0 - 26, 44, l.gy1 - l.gy0 + 52, 22);
      ctx.fill();
      ctx.strokeStyle = 'rgba(165,243,252,0.18)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      for (let k = 0; k <= 16; k++) {
        const y = lerp(l.gy0, l.gy1, k / 16);
        ctx.strokeStyle = k % 4 === 0 ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(l.gx - (k % 4 === 0 ? 9 : 5), y);
        ctx.lineTo(l.gx + (k % 4 === 0 ? 9 : 5), y);
        ctx.stroke();
      }
      // tolerance band around the vein's note
      const ty = gy(tgt);
      const bandH = tol * (l.gy1 - l.gy0);
      ctx.fillStyle = inTune ? 'rgba(230,250,255,0.28)' : 'rgba(165,243,252,0.14)';
      ctx.fillRect(l.gx - 15, ty - bandH, 30, bandH * 2);
      // vein marker (cyan diamond, left)
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(glow('165,243,252', 64), l.gx - 30 - 22, ty - 22, 44, 44);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#a5f3fc';
      ctx.beginPath();
      ctx.moveTo(l.gx - 18, ty);
      ctx.lineTo(l.gx - 30, ty - 9);
      ctx.lineTo(l.gx - 42, ty);
      ctx.lineTo(l.gx - 30, ty + 9);
      ctx.closePath();
      ctx.fill();
      // your chisel (amber, right)
      const py = gy(pitchShown);
      ctx.fillStyle = inTune ? '#ffffff' : '#f3c477';
      ctx.beginPath();
      ctx.moveTo(l.gx + 17, py);
      ctx.lineTo(l.gx + 36, py - 10);
      ctx.lineTo(l.gx + 36, py + 10);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(l.gx + 36, py - 3, 16, 6);
      ctx.strokeStyle = inTune ? 'rgba(255,255,255,0.9)' : 'rgba(243,196,119,0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(l.gx - 14, py);
      ctx.lineTo(l.gx + 14, py);
      ctx.stroke();
      // direction hint
      if (!inTune && d > tol * 1.5) {
        const up = pitch < tgt;
        const ay = py + (up ? -30 : 30) + Math.sin(t * 6) * 4 * (up ? -1 : 1);
        ctx.fillStyle = 'rgba(243,196,119,0.75)';
        ctx.beginPath();
        ctx.moveTo(l.gx + 30, ay + (up ? -8 : 8));
        ctx.lineTo(l.gx + 23, ay);
        ctx.lineTo(l.gx + 37, ay);
        ctx.closePath();
        ctx.fill();
      }
      // scope: two waves and their sum
      ctx.fillStyle = 'rgba(4,8,10,0.62)';
      roundRect(ctx, l.scx - l.scw / 2, l.scy - l.sch / 2, l.scw, l.sch, 18);
      ctx.fill();
      ctx.strokeStyle = inTune ? 'rgba(230,250,255,0.45)' : 'rgba(165,243,252,0.16)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.save();
      roundRect(ctx, l.scx - l.scw / 2 + 2, l.scy - l.sch / 2 + 2, l.scw - 4, l.sch - 4, 16);
      ctx.clip();
      const kv = 0.05 + tgt * 0.05, kp = 0.05 + pitchShown * 0.05;
      const om = 5.5;
      const wave = (k: number, amp: number, col: string, wdt: number, ph = 0) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = wdt;
        ctx.beginPath();
        for (let x = -l.scw / 2; x <= l.scw / 2; x += 4) {
          const y = Math.sin(x * k - t * om + ph) * amp;
          x === -l.scw / 2 ? ctx.moveTo(l.scx + x, l.scy + y) : ctx.lineTo(l.scx + x, l.scy + y);
        }
        ctx.stroke();
      };
      wave(kv, 13, 'rgba(165,243,252,0.55)', 1.6);
      wave(kp, 13, 'rgba(243,196,119,0.55)', 1.6, (kv - kp) * 0);
      // sum: the beating envelope
      ctx.strokeStyle = inTune ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.7)';
      ctx.lineWidth = inTune ? 2.6 : 1.8;
      ctx.beginPath();
      for (let x = -l.scw / 2; x <= l.scw / 2; x += 3) {
        const y = (Math.sin(x * kv - t * om) + Math.sin(x * kp - t * om * (1 + (pitchShown - tgt) * 0.6))) * 13;
        x === -l.scw / 2 ? ctx.moveTo(l.scx + x, l.scy + y) : ctx.lineTo(l.scx + x, l.scy + y);
      }
      ctx.stroke();
      ctx.restore();
      ctx.font = '600 13px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = inTune ? 'rgba(240,252,255,0.95)' : 'rgba(239,232,219,0.5)';
      ctx.fillText(inTune ? (ready ? 'SINGING' : 'IN TUNE') : 'BEATING', l.scx, l.scy + l.sch / 2 + 20);
      ctx.restore();
    }
    parts.draw(ctx);
    ctx.restore();

    // ---- screen space: foreground rock, heart vignette, flyers, flash
    ctx.save();
    const off = (((-camX * sc * 1.35) % 2400) + 2400) % 2400;
    ctx.fillStyle = '#020303';
    for (const rep of [-2400, 0, 2400]) {
      for (const sh of fgTop) {
        const x0 = sh[0].x + off + rep;
        if (x0 > W + 100 || x0 + 140 < -100) continue;
        ctx.beginPath();
        sh.forEach((p, i) => (i ? ctx.lineTo(p.x + off + rep, p.y) : ctx.moveTo(p.x + off + rep, p.y)));
        ctx.closePath();
        ctx.fill();
      }
      ctx.beginPath();
      ctx.moveTo(fgBot[0].x + off + rep, H);
      for (const p of fgBot) ctx.lineTo(p.x + off + rep, H - p.y);
      ctx.lineTo(fgBot[fgBot.length - 1].x + off + rep, H);
      ctx.closePath();
      ctx.fill();
    }
    if (bpm > 108 || episode > 0) {
      const k = clamp((bpm - 108) / 42) * 0.5 + (episode > 0 ? 0.35 : 0);
      const beat = Math.pow(Math.max(0, Math.cos(beatPh * TAU)), 6);
      const vg2 = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.72);
      vg2.addColorStop(0, 'rgba(60,0,0,0)');
      vg2.addColorStop(1, `rgba(${episode > 0 ? '30,0,0' : '70,6,6'},${clamp(k * (0.55 + 0.45 * beat))})`);
      ctx.fillStyle = vg2;
      ctx.fillRect(0, 0, W, H);
    }
    if (episode > 0 && !stage.reduced) {
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = `rgba(128,128,128,${clamp(episode / 1.2) * 0.85})`;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
    }
    // fragments fly to the HUD
    const rr = stage.root.getBoundingClientRect();
    for (let i = flyers.length - 1; i >= 0; i--) {
      const f = flyers[i];
      f.t += dt / 0.95;
      const p0 = S(f.x0, f.y0);
      const ic = pips[f.idx]?.getBoundingClientRect();
      const x1 = ic ? ic.left + ic.width / 2 - rr.left : W - 60, y1 = ic ? ic.top + ic.height / 2 - rr.top : 30;
      const e = 1 - Math.pow(1 - clamp(f.t), 3);
      const x = lerp(p0.x, x1, e), y = lerp(p0.y, y1, e) - Math.sin(e * Math.PI) * 120;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(glow('210,248,255', 64), x - 26, y - 26, 52, 52);
      ctx.globalCompositeOperation = 'source-over';
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(f.t * 9);
      ctx.fillStyle = '#f2fdff';
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(6, 0);
      ctx.lineTo(0, 8);
      ctx.lineTo(-5, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      if (f.t >= 1) {
        flyers.splice(i, 1);
        pips[f.idx]?.classList.add('on');
        fcEl.textContent = `${Math.min(fragments, needed)} / ${needed}`;
        sfx('sparkle', { volume: 0.6 });
      }
    }
    if (flashA > 0) {
      ctx.fillStyle = `rgba(220,248,255,${flashA * 0.5})`;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
    void heartPop;
    void everReady;
  });

  return promise;
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
