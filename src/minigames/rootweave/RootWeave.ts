// CHAPTER IV — ROOT WEAVE. Top-down view of the Mother Tree's exposed roots. Drag tungsten strands along
// roots from the apparatus to light the violet, red and blue clusters — wiring the living world like a
// circuit. Heartwood cracks if wired, double knots need two strands, strands can't cross, strands are limited.
import type { RootWeaveResult } from '../types';
import { bloomSprite, KIND_RGB } from '../shared/bloom';
import { glow, Particles, Shake } from '../shared/fx';
import { Shell } from '../shared/Shell';
import { clamp, debugHook, isCoarse, lerp, makeCanvas, seeded, sfx, TAU, vibrate } from '../shared/util';
import { crossings, curvePts, need, powered, PUZZLES, solve, solved, type PNode, type Pt } from './puzzles';

const DW = 1000, DH = 625;

export function runRootWeave(opts: { difficulty?: 1 | 2 | 3 } = {}): Promise<RootWeaveResult> {
  const diff = clamp(Math.round(opts.difficulty ?? 2), 1, 3);
  const pz = PUZZLES[diff - 1];
  const touch = isCoarse();
  const shell = new Shell({
    chapter: 'Chapter IV · Be Careful What You Ask of It',
    title: 'The Root Weave',
    instruction: touch
      ? '<b>Drag</b> from a glowing node along a root to weave a tungsten strand. Light all three blooms.'
      : '<b>Drag</b> along a root (or click two nodes) to weave a tungsten strand. Light all three blooms.',
    tone: 'silver',
  });
  const { ctx } = shell;
  const parts = new Particles();
  const shake = new Shake();
  shake.enabled = !shell.reduced;
  const cross = crossings(pz);
  const minSol = solve(pz, [], 14, cross) ?? [];
  const budget = minSol.length + pz.slack;
  const byId = new Map(pz.nodes.map((n) => [n.id, n]));
  const nodeIdx = new Map(pz.nodes.map((n, i) => [n.id, i]));
  const clusters = pz.nodes.filter((n) => n.type === 'cluster');

  // ---------------- state ----------------
  const laid = new Set<number>();
  const laidAt = new Map<number, number>();
  const history: { op: 'add' | 'del'; e: number }[] = [];
  let on = powered(pz, laid);
  let moves = 0, hints = 0, heartCracks = 0;
  const heartHurt = new Map<string, number>();
  const heartCrackLines = new Map<string, Pt[][]>();
  let time = 0, lastProgress = 0;
  let hint: { e: number; op: 'add' | 'del'; until: number } | null = null;
  let sel: string | null = null;
  let focus = 'S';
  let finished = false, surge = -1;
  let drag: { from: string; edge: number; t: number; snap: boolean; moved: boolean; x: number; y: number } | null = null;
  const bloomPop = new Map<string, number>();
  const rejectFx: { x: number; y: number; t: number }[] = [];

  // goal pill
  shell.goal.innerHTML = `<span class="lbl">Blooms</span> ${clusters.map((c) => `<i class="mg-dot" data-c="${c.id}" style="border-color:rgba(${KIND_RGB[c.color!]},0.8)"></i>`).join('')} <span class="lbl" style="margin-left:6px">Strands</span> <b class="rw-st">0 / ${budget}</b>`;
  const stEl = shell.goal.querySelector('.rw-st') as HTMLElement;
  const legend = document.createElement('div');
  legend.className = 'rw-legend';
  legend.innerHTML = `<div class="it"><i class="ic heart"></i>Heartwood — cracks if wired</div>${pz.nodes.some((n) => n.type === 'knot') ? '<div class="it"><i class="ic knot"></i>Double knot — needs 2 strands in</div>' : ''}${cross.length ? '<div class="it"><i class="ic cross"></i>Strands can’t cross</div>' : ''}`;
  shell.root.appendChild(legend);
  const hintBtn = shell.addTool('Hint', touch ? '' : 'H', () => showHint());
  shell.addTool('Undo', touch ? '' : 'Z', () => undo());
  shell.addTool('Reset', touch ? '' : 'R', () => reset());

  // ---------------- transform ----------------
  let W = 0, H = 0, sc = 1, ox = 0, oy = 0, rot = false;
  const toS = (p: Pt): Pt => (rot ? { x: ox + (DH - p.y) * sc, y: oy + p.x * sc } : { x: ox + p.x * sc, y: oy + p.y * sc });
  const toD = (p: Pt): Pt => (rot ? { x: (p.y - oy) / sc, y: DH - (p.x - ox) / sc } : { x: (p.x - ox) / sc, y: (p.y - oy) / sc });
  let curves: Pt[][] = []; // screen-space
  let lens: number[] = [];
  let bg: HTMLCanvasElement | null = null;
  let silverLayer: HTMLCanvasElement | null = null;

  function layout() {
    W = shell.w;
    H = shell.h;
    rot = H > W * 1.05;
    const top = rot ? 150 : 128, bottom = 64, side = rot ? 10 : W > 900 ? 40 : 14;
    const aw = W - side * 2, ah = H - top - bottom;
    const dw = rot ? DH : DW, dh = rot ? DW : DH;
    sc = Math.min(aw / dw, ah / dh);
    ox = (W - dw * sc) / 2;
    oy = top + (ah - dh * sc) / 2;
    curves = pz.edges.map((e) => curvePts(byId.get(e.a)!, byId.get(e.b)!, e.bend, 28).map(toS));
    lens = curves.map((c) => c.reduce((s, p, i) => (i ? s + Math.hypot(p.x - c[i - 1].x, p.y - c[i - 1].y) : 0), 0));
    bake();
  }

  function taperedRoot(g: CanvasRenderingContext2D, pts: Pt[], w0: number, w1: number, fill: string | CanvasGradient) {
    const left: Pt[] = [], right: Pt[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
      const w = lerp(w0, w1, i / (pts.length - 1)) / 2 * (1 + 0.12 * Math.sin(i * 1.9));
      left.push({ x: pts[i].x - (dy / l) * w, y: pts[i].y + (dx / l) * w });
      right.push({ x: pts[i].x + (dy / l) * w, y: pts[i].y - (dx / l) * w });
    }
    g.fillStyle = fill;
    g.beginPath();
    left.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    for (let i = right.length - 1; i >= 0; i--) g.lineTo(right[i].x, right[i].y);
    g.closePath();
    g.fill();
  }
  const strokePts = (g: CanvasRenderingContext2D, pts: Pt[]) => {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.stroke();
  };

  function bake() {
    const dpr = shell.dpr;
    const c = makeCanvas(W * dpr, H * dpr);
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    const r = seeded(diff * 17);
    // soil
    const base = g.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.5, Math.max(W, H) * 0.75);
    base.addColorStop(0, '#2a1e15');
    base.addColorStop(0.6, '#17100b');
    base.addColorStop(1, '#090605');
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 220; i++) {
      const x = r() * W, y = r() * H, s = 6 + r() * 40;
      g.fillStyle = r() < 0.5 ? `rgba(90,60,38,${0.05 + r() * 0.08})` : `rgba(0,0,0,${0.08 + r() * 0.1})`;
      g.beginPath();
      g.ellipse(x, y, s, s * (0.4 + r() * 0.6), r() * TAU, 0, TAU);
      g.fill();
    }
    // moss patches + fallen leaves
    for (let i = 0; i < 30; i++) {
      const x = r() * W, y = r() * H, s = 20 + r() * 70;
      const mg = g.createRadialGradient(x, y, 0, x, y, s);
      mg.addColorStop(0, 'rgba(70,130,80,0.25)');
      mg.addColorStop(1, 'rgba(50,100,60,0)');
      g.fillStyle = mg;
      g.fillRect(x - s, y - s, s * 2, s * 2);
    }
    for (let i = 0; i < 40; i++) {
      g.save();
      g.translate(r() * W, r() * H);
      g.rotate(r() * TAU);
      g.fillStyle = `rgba(${110 + r() * 60},${50 + r() * 30},${30},0.45)`;
      g.beginPath();
      g.ellipse(0, 0, 4 + r() * 5, 2 + r() * 2, 0, 0, TAU);
      g.fill();
      g.restore();
    }
    // decorative roots radiating from the trunk
    const trunk = toS({ x: 500, y: -70 });
    const tr = 190 * sc;
    const deco: Pt[][] = [];
    for (let i = 0; i < 14; i++) {
      const a = (rot ? Math.PI : Math.PI / 2) + (r() - 0.5) * 2.6;
      const L = (300 + r() * 600) * sc;
      const pts: Pt[] = [];
      let x = trunk.x, y = trunk.y, ang = a;
      for (let k = 0; k <= 20; k++) {
        pts.push({ x, y });
        ang += (r() - 0.5) * 0.25;
        x += Math.cos(ang) * (L / 20);
        y += Math.sin(ang) * (L / 20);
      }
      deco.push(pts);
      taperedRoot(g, pts, 26 * sc, 3 * sc, 'rgba(0,0,0,0.35)');
      taperedRoot(g, pts, 22 * sc, 2 * sc, '#3b2617');
    }
    // graph roots (shadow, bark, highlight)
    pz.edges.forEach((e, i) => {
      const fromS = byId.get(e.a)!.type === 'source' || byId.get(e.b)!.type === 'source';
      const w = (fromS ? 30 : 22) * sc;
      const pts = curves[i].map((p) => ({ x: p.x + 3, y: p.y + 5 }));
      taperedRoot(g, pts, w * 1.15, w * 0.85, 'rgba(0,0,0,0.45)');
    });
    pz.edges.forEach((e, i) => {
      const fromS = byId.get(e.a)!.type === 'source' || byId.get(e.b)!.type === 'source';
      const w = (fromS ? 30 : 22) * sc;
      const p0 = curves[i][0], p1 = curves[i][curves[i].length - 1];
      const gr = g.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
      gr.addColorStop(0, '#5d3b24');
      gr.addColorStop(0.5, '#4a2e1c');
      gr.addColorStop(1, '#583822');
      taperedRoot(g, curves[i], w, w * 0.8, gr);
      g.strokeStyle = 'rgba(190,140,95,0.28)';
      g.lineWidth = w * 0.22;
      g.lineCap = 'round';
      strokePts(g, curves[i].map((p) => ({ x: p.x - 1.5, y: p.y - w * 0.15 })));
      // bark grooves
      g.strokeStyle = 'rgba(20,10,5,0.45)';
      g.lineWidth = 1;
      for (let k = 2; k < curves[i].length - 2; k += 2) {
        const a = curves[i][k], b = curves[i][k + 1];
        const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
        const o = (r() - 0.5) * w * 0.6;
        g.beginPath();
        g.moveTo(a.x - (dy / l) * o, a.y + (dx / l) * o);
        g.lineTo(b.x - (dy / l) * o + dx * 0.6, b.y + (dx / l) * o + dy * 0.6);
        g.stroke();
      }
      // moss on roots
      for (let k = 0; k < 3; k++) {
        const p = curves[i][Math.floor(r() * curves[i].length)];
        g.fillStyle = `rgba(${80 + r() * 40},${150 + r() * 50},${100 + r() * 30},0.55)`;
        g.beginPath();
        g.arc(p.x + (r() - 0.5) * w * 0.5, p.y + (r() - 0.5) * w * 0.5, w * (0.12 + r() * 0.15), 0, TAU);
        g.fill();
      }
    });
    // trunk base
    const tg = g.createRadialGradient(trunk.x, trunk.y, tr * 0.2, trunk.x, trunk.y, tr);
    tg.addColorStop(0, '#2a1a10');
    tg.addColorStop(0.75, '#6b3a26');
    tg.addColorStop(1, '#3a2014');
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.beginPath();
    g.arc(trunk.x + 6, trunk.y + 10, tr * 1.04, 0, TAU);
    g.fill();
    g.fillStyle = tg;
    g.beginPath();
    g.arc(trunk.x, trunk.y, tr, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.3)';
    for (let k = 1; k < 9; k++) {
      g.lineWidth = 1 + r() * 2;
      g.beginPath();
      g.arc(trunk.x, trunk.y, tr * (k / 9), 0, TAU);
      g.stroke();
    }
    // glowing moss specks + mushrooms
    for (let i = 0; i < (W * H) / 2200; i++) {
      g.fillStyle = `rgba(127,240,220,${0.15 + r() * 0.5})`;
      g.fillRect(r() * W, r() * H, 1.5, 1.5);
    }
    for (let i = 0; i < 10; i++) {
      const x = r() * W, y = r() * H, s = 3 + r() * 4;
      const mg = g.createRadialGradient(x, y, 0, x, y, s * 4);
      mg.addColorStop(0, 'rgba(127,240,220,0.4)');
      mg.addColorStop(1, 'rgba(127,240,220,0)');
      g.fillStyle = mg;
      g.fillRect(x - s * 4, y - s * 4, s * 8, s * 8);
      g.fillStyle = '#9ff5e6';
      g.beginPath();
      g.arc(x, y, s, 0, TAU);
      g.fill();
    }
    bg = c;
    // silver layer for the final surge
    const sl = makeCanvas(W * dpr, H * dpr);
    const s2 = sl.getContext('2d')!;
    s2.scale(dpr, dpr);
    s2.lineCap = 'round';
    s2.lineJoin = 'round';
    for (const [w, col] of [[10, 'rgba(165,243,252,0.18)'], [3.5, 'rgba(210,248,255,0.6)'], [1.2, 'rgba(255,255,255,0.95)']] as const) {
      s2.strokeStyle = col;
      s2.lineWidth = w;
      for (const c of curves) strokePts(s2, c);
      s2.lineWidth = w * 0.6;
      for (const d of deco) strokePts(s2, d);
    }
    silverLayer = sl;
  }
  shell.onResize(layout);
  layout();

  // ---------------- logic ----------------
  const edgesOf = (id: string) => pz.edges.map((e, i) => ({ e, i })).filter(({ e }) => e.a === id || e.b === id);
  const edgeBetween = (a: string, b: string) => pz.edges.findIndex((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
  const isHeartEdge = (i: number) => byId.get(pz.edges[i].a)!.type === 'heart' || byId.get(pz.edges[i].b)!.type === 'heart';
  const crossWith = (i: number) => cross.filter(([a, b]) => a === i || b === i).map(([a, b]) => (a === i ? b : a)).find((j) => laid.has(j));
  const midOf = (i: number) => curves[i][14];

  function updateHud() {
    stEl.textContent = `${laid.size} / ${budget}`;
    stEl.style.color = laid.size >= budget ? '#ffb38a' : '';
    shell.goal.querySelectorAll<HTMLElement>('.mg-dot').forEach((d) => {
      const c = byId.get(d.dataset.c!)!;
      const lit = on.has(c.id);
      d.style.background = lit ? `rgb(${KIND_RGB[c.color!]})` : 'transparent';
      d.style.boxShadow = lit ? `0 0 10px rgb(${KIND_RGB[c.color!]})` : 'none';
    });
  }
  updateHud();

  function toggle(i: number, fromId?: string) {
    if (finished || i < 0) return;
    if (laid.has(i)) {
      laid.delete(i);
      history.push({ op: 'del', e: i });
      moves++;
      sfx('creak', { volume: 0.5 });
      afterChange();
      return;
    }
    const m = midOf(i);
    if (isHeartEdge(i)) {
      const h = byId.get(pz.edges[i].a)!.type === 'heart' ? pz.edges[i].a : pz.edges[i].b;
      heartCracks++;
      heartHurt.set(h, 1);
      const list = heartCrackLines.get(h) ?? [];
      const r = seeded(heartCracks * 31);
      const pts: Pt[] = [{ x: 0, y: 0 }];
      let a = r() * TAU, x = 0, y = 0;
      for (let k = 0; k < 5; k++) {
        a += (r() - 0.5) * 1.2;
        x += Math.cos(a) * 0.3;
        y += Math.sin(a) * 0.3;
        pts.push({ x, y });
      }
      list.push(pts);
      heartCrackLines.set(h, list);
      const hp = toS(byId.get(h)!);
      sfx('crack_big', { volume: 0.8 });
      sfx('tree_groan', { volume: 0.6 });
      vibrate([60, 30, 60]);
      shake.add(12);
      parts.burst(hp.x, hp.y, 24, { kind: 'spark', color: '255,170,90', speed: [120, 380], size: 8, drag: 3, maxLife: [0.3, 0.8] });
      parts.burst(hp.x, hp.y, 12, { kind: 'chunk', color: 'rgba(90,50,28,1)', speed: [80, 240], size: 5, g: 700, drag: 1, maxLife: [0.5, 1], add: false });
      shell.message('Heartwood', 'bad', 'The living core cracks under the metal. Find another root.');
      return;
    }
    if (laid.size >= budget) {
      rejectFx.push({ ...m, t: 0 });
      sfx('ui_error', { volume: 0.7 });
      shell.message('No strands left', 'warn', 'Tap a woven root to unwind it, or Undo.');
      return;
    }
    const cw = crossWith(i);
    if (cw !== undefined) {
      rejectFx.push({ ...m, t: 0 });
      sfx('root_spark', { volume: 0.8 });
      sfx('glitch', { volume: 0.4 });
      parts.burst(m.x, m.y, 18, { kind: 'spark', color: '255,150,120', speed: [100, 300], size: 7, drag: 3, maxLife: [0.2, 0.5] });
      shake.add(4);
      shell.message('Strands can’t cross', 'warn', 'The current would arc between them. Try another root.');
      return;
    }
    laid.add(i);
    laidAt.set(i, time);
    history.push({ op: 'add', e: i });
    moves++;
    hint = null;
    sfx('root_connect', { volume: 0.9 });
    vibrate(12);
    const e = pz.edges[i];
    const to = fromId === e.b ? e.a : fromId === e.a ? e.b : e.b;
    const tp = toS(byId.get(to)!);
    parts.burst(tp.x, tp.y, 10, { kind: 'spark', color: '210,248,255', speed: [60, 220], size: 6, drag: 3, maxLife: [0.2, 0.5] });
    afterChange();
  }
  function afterChange() {
    const before = on;
    on = powered(pz, laid);
    for (const id of on) {
      if (before.has(id)) continue;
      const n = byId.get(id)!;
      const p = toS(n);
      if (n.type === 'cluster') {
        bloomPop.set(id, time);
        sfx('bloom', { volume: 0.9 });
        sfx('shimmer', { volume: 0.6 });
        parts.burst(p.x, p.y, 30, { kind: 'petal', color: `rgb(${KIND_RGB[n.color!]})`, speed: [60, 240], size: 5 * Math.max(0.7, sc * 1.4), g: 120, drag: 1.5, maxLife: [0.6, 1.3], add: false });
        parts.burst(p.x, p.y, 16, { kind: 'glow', color: '210,248,255', speed: [30, 160], size: 14, size1: 2, drag: 2, maxLife: [0.5, 1] });
        lastProgress = time;
      } else {
        sfx('electric_hum', { volume: 0.4 });
        parts.add({ kind: 'ring', x: p.x, y: p.y, size: 8, size1: 46 * Math.max(0.6, sc * 1.6), color: '200,245,255', max: 0.45 });
        lastProgress = time;
      }
    }
    updateHud();
    if (solved(pz, laid)) win();
  }
  function undo() {
    const h = history.pop();
    if (!h || finished) return;
    if (h.op === 'add') laid.delete(h.e);
    else {
      laid.add(h.e);
      laidAt.set(h.e, time);
    }
    moves++;
    sfx('ui_back', { volume: 0.6 });
    on = powered(pz, laid);
    updateHud();
  }
  function reset() {
    if (finished || !laid.size) return;
    laid.clear();
    history.length = 0;
    moves++;
    sfx('creak', { volume: 0.7 });
    on = powered(pz, laid);
    updateHud();
  }
  function showHint() {
    if (finished) return;
    hints++;
    hintBtn.classList.remove('pulse');
    const add = solve(pz, [...laid], budget - laid.size, cross);
    if (add && add.length) {
      const pick = add.find((i) => on.has(pz.edges[i].a) || on.has(pz.edges[i].b)) ?? add[0];
      hint = { e: pick, op: 'add', until: time + 5 };
      shell.message('Hint', 'info', 'Weave the glowing root.');
    } else {
      // something must be unwound
      for (const i of laid) {
        const rest = [...laid].filter((j) => j !== i);
        const s = solve(pz, rest, budget - rest.length, cross);
        if (s) {
          hint = { e: i, op: 'del', until: time + 5 };
          shell.message('Hint', 'info', 'Unwind the flickering strand — tap it.');
          return;
        }
      }
      shell.message('Hint', 'info', 'Try Reset and start from the apparatus.');
    }
    sfx('sparkle', { volume: 0.6 });
  }

  let resolveFn!: (r: RootWeaveResult) => void;
  const promise = new Promise<RootWeaveResult>((r) => (resolveFn = r));
  function win() {
    finished = true;
    surge = 0;
    sel = null;
    drag = null;
    sfx('puzzle_complete', { volume: 1 });
    sfx('rumble', { volume: 0.6 });
    vibrate([30, 40, 80]);
    shake.add(10);
    shell.hideChrome();
    const score = Math.max(50, Math.round(400 - Math.max(0, moves - minSol.length) * 6 - hints * 40 - heartCracks * 30 + (budget - laid.size) * 20));
    const result: RootWeaveResult = { success: true, score, seconds: Math.round(shell.seconds), strandsUsed: laid.size, moves };
    setTimeout(() => {
      shell.finish({ title: 'The roots drink the silver', story: 'Light runs beneath the bark like veins beneath skin. Somewhere deep below, something shifts.', stats: [['strands', String(laid.size)], ['moves', String(moves)], ['heartwood cracked', String(heartCracks)]], tone: 'silver' }, 3600).then(() => resolveFn(result));
    }, 2600);
  }
  shell.onSkip(() => {
    if (finished) return;
    finished = true;
    const seconds = Math.round(shell.seconds);
    shell.finish(null).then(() => resolveFn({ success: true, score: 0, seconds, skipped: true, strandsUsed: laid.size, moves }));
  });

  // ---------------- input ----------------
  const nodeR = () => Math.max(26, 40 * sc);
  const pos = (e: PointerEvent): Pt => {
    const r = shell.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const nodeAt = (p: Pt): PNode | null => {
    let best: PNode | null = null, bd = nodeR() * (touch ? 1.25 : 1);
    for (const n of pz.nodes) {
      const s = toS(n);
      const d = Math.hypot(s.x - p.x, s.y - p.y);
      if (d < bd) (bd = d), (best = n);
    }
    return best;
  };
  const project = (i: number, p: Pt, fromId: string) => {
    const c = curves[i];
    let bi = 0, bd = 1e9;
    for (let k = 0; k < c.length; k++) {
      const d = Math.hypot(c[k].x - p.x, c[k].y - p.y);
      if (d < bd) (bd = d), (bi = k);
    }
    let t = bi / (c.length - 1);
    if (pz.edges[i].b === fromId) t = 1 - t;
    return { t, d: bd };
  };
  shell.canvas.addEventListener('pointerdown', (e) => {
    if (finished) return;
    e.preventDefault();
    const p = pos(e);
    const n = nodeAt(p);
    if (n) {
      shell.canvas.setPointerCapture?.(e.pointerId);
      drag = { from: n.id, edge: -1, t: 0, snap: false, moved: false, x: p.x, y: p.y };
      focus = n.id;
      return;
    }
    // tap on a woven root unwinds it
    let bi = -1, bd = 22;
    laid.forEach((i) => {
      const { d } = project(i, p, pz.edges[i].a);
      if (d < bd) (bd = d), (bi = i);
    });
    if (bi >= 0) toggle(bi);
    else sel = null;
  }, { signal: shell.ac.signal });
  shell.canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const p = pos(e);
    if (Math.hypot(p.x - drag.x, p.y - drag.y) > 10) drag.moved = true;
    drag.x = p.x;
    drag.y = p.y;
    let best = -1, bt = 0, bd = 1e9;
    for (const { i } of edgesOf(drag.from)) {
      const pr = project(i, p, drag.from);
      if (pr.d < bd) (bd = pr.d), (best = i), (bt = pr.t);
    }
    if (best >= 0 && bd < 70 * Math.max(0.6, sc)) {
      drag.edge = best;
      drag.t = bt;
      const other = pz.edges[best].a === drag.from ? pz.edges[best].b : pz.edges[best].a;
      const os = toS(byId.get(other)!);
      drag.snap = bt > 0.82 || Math.hypot(os.x - p.x, os.y - p.y) < nodeR();
    } else {
      drag.edge = -1;
      drag.snap = false;
    }
  }, { signal: shell.ac.signal });
  const up = (e: PointerEvent) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.moved && d.edge >= 0 && d.snap) {
      toggle(d.edge, d.from);
      sel = null;
      return;
    }
    if (!d.moved) {
      // tap-tap selection
      if (sel && sel !== d.from) {
        const i = edgeBetween(sel, d.from);
        if (i >= 0) {
          toggle(i, sel);
          sel = null;
          return;
        }
      }
      sel = sel === d.from ? null : d.from;
      if (sel) sfx('ui_hover', { volume: 0.5 });
    }
    void e;
  };
  shell.canvas.addEventListener('pointerup', up, { signal: shell.ac.signal });
  shell.canvas.addEventListener('pointercancel', () => (drag = null), { signal: shell.ac.signal });
  shell.onKey((e) => {
    if (finished) return;
    const dirs: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0] };
    if (dirs[e.code]) {
      e.preventDefault();
      const [dx, dy] = dirs[e.code];
      const f = toS(byId.get(focus)!);
      let best: string | null = null, bs = 1e9;
      for (const n of pz.nodes) {
        if (n.id === focus) continue;
        const s = toS(n);
        const vx = s.x - f.x, vy = s.y - f.y;
        const along = vx * dx + vy * dy;
        if (along <= 4) continue;
        const perp = Math.abs(vx * dy - vy * dx);
        const score = along + perp * 2.2;
        if (score < bs) (bs = score), (best = n.id);
      }
      if (best) {
        focus = best;
        sfx('ui_hover', { volume: 0.4 });
      }
    } else if (e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      if (sel && sel !== focus) {
        const i = edgeBetween(sel, focus);
        if (i >= 0) {
          toggle(i, sel);
          sel = focus;
        } else {
          sel = focus;
          shell.message('No root joins those', 'warn');
        }
      } else sel = sel === focus ? null : focus;
    } else if (e.code === 'KeyH') showHint();
    else if (e.code === 'KeyZ' || e.code === 'Backspace') undo();
    else if (e.code === 'KeyR') reset();
    else if (e.code === 'Escape') sel = null;
  });

  // ---------------- drawing ----------------
  function partial(pts: Pt[], t0: number, t1: number): Pt[] {
    const n = pts.length - 1;
    const out: Pt[] = [];
    const a = Math.floor(t0 * n), b = Math.ceil(t1 * n);
    for (let k = a; k <= b; k++) out.push(pts[k]);
    return out;
  }
  function drawStrand(i: number, frac: number, fromA: boolean, lit: boolean, t: number, alpha = 1) {
    let pts = curves[i];
    if (!fromA) pts = [...pts].reverse();
    pts = partial(pts, 0, clamp(frac));
    if (pts.length < 2) return;
    const w = 9 * Math.max(0.6, sc * 1.4);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (lit) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(165,243,252,0.16)';
      ctx.lineWidth = w * 2.6;
      strokePts(ctx, pts);
      ctx.globalCompositeOperation = 'source-over';
    }
    for (const ph of [0, Math.PI]) {
      ctx.strokeStyle = lit ? (ph ? 'rgba(170,215,228,0.85)' : 'rgba(240,252,255,1)') : ph ? 'rgba(110,130,140,0.8)' : 'rgba(170,185,195,0.95)';
      ctx.lineWidth = Math.max(1.2, 1.8 * sc * 1.4);
      ctx.beginPath();
      for (let k = 0; k < pts.length; k++) {
        const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)];
        const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
        const o = Math.sin(k * 1.3 + ph + (lit ? t * 3 : 0)) * w * 0.45;
        const x = pts[k].x - (dy / l) * o, y = pts[k].y + (dx / l) * o;
        k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  const pointAt = (pts: Pt[], u: number): Pt => {
    const f = clamp(u) * (pts.length - 1);
    const k = Math.min(pts.length - 2, Math.floor(f));
    const r = f - k;
    return { x: lerp(pts[k].x, pts[k + 1].x, r), y: lerp(pts[k].y, pts[k + 1].y, r) };
  };
  function distances(): Map<string, number> {
    const d = new Map<string, number>([['S', 0]]);
    const q = ['S'];
    while (q.length) {
      const id = q.shift()!;
      for (const i of laid) {
        const e = pz.edges[i];
        const o = e.a === id ? e.b : e.b === id ? e.a : null;
        if (o && on.has(o) && !d.has(o) && byId.get(id)!.type !== 'cluster') {
          d.set(o, d.get(id)! + 1);
          q.push(o);
        }
      }
    }
    return d;
  }

  function drawNode(n: PNode, t: number) {
    const p = toS(n);
    const R = nodeR() * 0.62;
    const lit = on.has(n.id);
    if (n.type === 'source') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.55 + 0.25 * Math.sin(t * 3);
      const gs = R * 3.4;
      ctx.drawImage(glow('165,243,252', 128), p.x - gs, p.y - gs, gs * 2, gs * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#5a3a24';
      ctx.beginPath();
      ctx.arc(p.x, p.y, R * 1.25, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#2a1a10';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(230,250,255,0.95)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let k = 0; k <= 36; k++) {
        const a = (k / 36) * TAU + t * 0.6;
        const rr = R * (0.95 + (k % 2 ? 0.16 : -0.06));
        k ? ctx.lineTo(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr) : ctx.moveTo(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr);
      }
      ctx.stroke();
      const cg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, R * 0.6);
      cg.addColorStop(0, '#ffffff');
      cg.addColorStop(0.5, '#a5f3fc');
      cg.addColorStop(1, 'rgba(60,120,140,0.6)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(p.x, p.y, R * 0.6, 0, TAU);
      ctx.fill();
      return;
    }
    if (n.type === 'heart') {
      const hurt = heartHurt.get(n.id) ?? 0;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.5 + 0.2 * Math.sin(t * 1.6) + hurt * 0.5;
      const gs = R * 3;
      ctx.drawImage(glow('255,150,70', 128), p.x - gs, p.y - gs, gs * 2, gs * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      const jig = hurt > 0 && !shell.reduced ? (Math.random() - 0.5) * 6 * hurt : 0;
      const hg = ctx.createRadialGradient(p.x + jig, p.y, 0, p.x + jig, p.y, R * 1.1);
      hg.addColorStop(0, '#ffe1a8');
      hg.addColorStop(0.4, '#ff8a3d');
      hg.addColorStop(1, '#5a2410');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(p.x + jig, p.y, R * 1.1, 0, TAU);
      ctx.fill();
      for (let k = 1; k <= 3; k++) {
        ctx.strokeStyle = `rgba(90,36,16,${0.5 - k * 0.1})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p.x + jig, p.y, R * 1.1 * (k / 3.4), 0, TAU);
        ctx.stroke();
      }
      const cl = heartCrackLines.get(n.id);
      if (cl) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(R, R);
        ctx.strokeStyle = 'rgba(20,6,2,0.9)';
        ctx.lineWidth = 2.5 / R;
        for (const c of cl) strokePts(ctx, c);
        ctx.restore();
      }
      ctx.font = `italic ${Math.max(11, 13 * sc * 1.4)}px Lora, Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,200,150,0.85)';
      ctx.fillText('heartwood', p.x, p.y + R * 1.9);
      return;
    }
    if (n.type === 'cluster') {
      const kind = n.color!;
      const Rc = nodeR() * 1.05;
      const pop = bloomPop.has(n.id) ? clamp((t - bloomPop.get(n.id)!) / 0.6) : 0;
      // the goal is always visible: a soft pool of its colour, brighter once lit
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = lit ? 0.75 + 0.2 * Math.sin(t * 2.5) : 0.28 + 0.08 * Math.sin(t * 1.5);
      const gs = Rc * (lit ? 3.4 : 2.4);
      ctx.drawImage(glow(KIND_RGB[kind], 128), p.x - gs, p.y - gs, gs * 2, gs * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      if (!lit) {
        ctx.setLineDash([5, 7]);
        ctx.strokeStyle = `rgba(${KIND_RGB[kind]},0.55)`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Rc * 1.45, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const sz = Rc * 1.35;
      const bounce = lit ? 1 + 0.3 * Math.sin(Math.min(1, pop) * Math.PI) : 1;
      for (let k = 0; k < 8; k++) {
        const centre = k === 7;
        const a = (k / 7) * TAU + 0.3;
        const d = centre ? 0 : Rc * (k % 2 ? 0.95 : 0.78);
        const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d * 0.88;
        const s = (centre ? sz * 1.3 : sz * (k % 2 ? 0.9 : 1)) * (lit ? bounce : 0.8);
        const sp = bloomSprite(kind, lit ? 'bloom' : 'bud', lit && silverTint(), 128);
        ctx.globalAlpha = lit ? 1 : 0.85;
        ctx.drawImage(sp, x - s / 2, y - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
      ctx.font = `600 ${Math.max(11, 12 * sc * 1.4)}px Cinzel, Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = `rgba(${KIND_RGB[kind]},${lit ? 1 : 0.8})`;
      ctx.fillText(kind.toUpperCase(), p.x, p.y + Rc * 1.95);
      return;
    }
    // junction / knot
    const knot = n.type === 'knot';
    const rr = R * (knot ? 1.05 : 0.7);
    ctx.fillStyle = '#4b2f1d';
    ctx.beginPath();
    ctx.arc(p.x, p.y, rr, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#2a190e';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(190,140,95,0.35)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, rr * 0.6, 0, TAU);
    ctx.stroke();
    if (knot) {
      let inCount = 0;
      for (const i of laid) {
        const e = pz.edges[i];
        const o = e.a === n.id ? e.b : e.b === n.id ? e.a : null;
        if (o && on.has(o) && byId.get(o)!.type !== 'cluster') inCount++;
      }
      for (let k = 0; k < 2; k++) {
        const a = -Math.PI / 2 + (k ? 0.5 : -0.5);
        const x = p.x + Math.cos(a) * rr * 1.25, y = p.y + Math.sin(a) * rr * 1.25;
        ctx.fillStyle = k < inCount ? '#e9fbff' : 'rgba(0,0,0,0.6)';
        ctx.strokeStyle = 'rgba(165,243,252,0.9)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(3.5, rr * 0.22), 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
      ctx.font = `600 ${Math.max(10, 11 * sc * 1.4)}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(200,245,255,0.85)';
      ctx.fillText(lit ? 'knot lit' : `needs 2 · ${inCount}/2`, p.x, p.y + rr * 2.1);
    }
    if (lit) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.7;
      const gs = rr * 2.6;
      ctx.drawImage(glow('200,245,255', 64), p.x - gs, p.y - gs, gs * 2, gs * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#e9fbff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, rr * 0.35, 0, TAU);
      ctx.fill();
    }
  }
  const silverTint = () => true;

  debugHook('__mgdbg', { next: () => (solve(pz, [...laid], budget - laid.size, cross) ?? [])[0] ?? -1, edge: (i: number) => ({ a: toS(byId.get(pz.edges[i].a)!), b: toS(byId.get(pz.edges[i].b)!), pts: curves[i] }), toggle: (i: number) => toggle(i, pz.edges[i].a), laid: () => [...laid], on: () => [...on] });
  // ---------------- frame ----------------
  shell.run((dt, t) => {
    time = t;
    shake.update(dt);
    parts.update(dt);
    for (const [k, v] of heartHurt) heartHurt.set(k, Math.max(0, v - dt * 1.5));
    if (!finished && time - lastProgress > 28 && !hintBtn.classList.contains('pulse')) hintBtn.classList.add('pulse');

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(shake.x, shake.y);
    if (bg) ctx.drawImage(bg, 0, 0, W, H);

    // hint path
    if (hint && time < hint.until) {
      const a = 0.45 + 0.4 * Math.sin(t * 7);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.setLineDash([10, 12]);
      ctx.lineDashOffset = -t * 40;
      ctx.strokeStyle = hint.op === 'add' ? `rgba(255,223,158,${a})` : `rgba(255,120,100,${a})`;
      ctx.lineWidth = 6;
      strokePts(ctx, curves[hint.e]);
      ctx.restore();
    }
    // selection candidates
    const from = drag?.from ?? sel;
    if (from && !finished) {
      for (const { i } of edgesOf(from)) {
        if (laid.has(i)) continue;
        ctx.save();
        ctx.setLineDash([4, 9]);
        ctx.strokeStyle = isHeartEdge(i) ? 'rgba(255,150,90,0.35)' : 'rgba(200,245,255,0.35)';
        ctx.lineWidth = 3;
        strokePts(ctx, curves[i]);
        ctx.restore();
      }
    }

    // strands + current pulses
    const dist = distances();
    for (const i of laid) {
      const e = pz.edges[i];
      const da = dist.get(e.a), db = dist.get(e.b);
      const fromA = da !== undefined && (db === undefined || da <= db);
      const lit = da !== undefined || db !== undefined;
      const age = time - (laidAt.get(i) ?? -10);
      const flick = hint && hint.op === 'del' && hint.e === i && time < hint.until ? 0.4 + 0.6 * Math.abs(Math.sin(t * 10)) : 1;
      drawStrand(i, age / 0.35, fromA, lit, t, flick);
      if (lit && age > 0.35) {
        const both = da !== undefined && db !== undefined;
        let pts = curves[i];
        if (!fromA) pts = [...pts].reverse();
        const len = lens[i];
        const n = Math.max(1, Math.round(len / 70));
        ctx.globalCompositeOperation = 'lighter';
        for (let k = 0; k < n; k++) {
          let u = ((t * 160) / len + k / n) % 1;
          if (!both) u = u * 0.96;
          const pt = pointAt(pts, u);
          const s = 10 * Math.max(0.7, sc * 1.4);
          ctx.globalAlpha = both ? 0.95 : 0.6;
          ctx.drawImage(glow('225,250,255', 32), pt.x - s, pt.y - s, s * 2, s * 2);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    // drag preview
    if (drag && drag.edge >= 0 && !laid.has(drag.edge)) {
      const e = pz.edges[drag.edge];
      const heart = isHeartEdge(drag.edge);
      ctx.save();
      ctx.globalAlpha = 0.85;
      drawStrand(drag.edge, drag.snap ? 1 : drag.t, e.a === drag.from, drag.snap && !heart, t);
      ctx.restore();
      if (drag.snap) {
        const other = e.a === drag.from ? e.b : e.a;
        const os = toS(byId.get(other)!);
        ctx.strokeStyle = heart ? 'rgba(255,140,90,0.9)' : 'rgba(230,250,255,0.9)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(os.x, os.y, nodeR() * 0.95, 0, TAU);
        ctx.stroke();
      }
    } else if (drag && drag.moved && drag.edge < 0) {
      const f = toS(byId.get(drag.from)!);
      ctx.strokeStyle = 'rgba(200,245,255,0.3)';
      ctx.setLineDash([3, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(f.x, f.y);
      ctx.lineTo(drag.x, drag.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const n of pz.nodes) drawNode(n, t);
    // selection / focus rings
    if (!finished) {
      if (sel) {
        const s = toS(byId.get(sel)!);
        ctx.strokeStyle = 'rgba(255,223,158,0.95)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(s.x, s.y, nodeR() * (1 + 0.08 * Math.sin(t * 6)), 0, TAU);
        ctx.stroke();
      }
      if (!touch) {
        const s = toS(byId.get(focus)!);
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.setLineDash([4, 5]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(s.x, s.y, nodeR() * 1.18, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // first-time pointer at the apparatus
      if (!laid.size && moves === 0) {
        const s = toS(byId.get('S')!);
        ctx.font = 'italic 15px Lora, Georgia, serif';
        const txt = 'the apparatus — drag from here';
        const half = ctx.measureText(txt).width / 2 + 10;
        ctx.textAlign = 'center';
        ctx.fillStyle = `rgba(235,250,255,${0.6 + 0.3 * Math.sin(t * 3)})`;
        ctx.fillText(txt, clamp(s.x, half, shell.w - half), s.y + nodeR() * 1.9);
      }
    }
    for (let k = rejectFx.length - 1; k >= 0; k--) {
      const r = rejectFx[k];
      r.t += dt;
      if (r.t > 0.6) {
        rejectFx.splice(k, 1);
        continue;
      }
      ctx.strokeStyle = `rgba(255,110,90,${1 - r.t / 0.6})`;
      ctx.lineWidth = 3;
      const s = 12 + r.t * 30;
      ctx.beginPath();
      ctx.moveTo(r.x - s, r.y - s);
      ctx.lineTo(r.x + s, r.y + s);
      ctx.moveTo(r.x + s, r.y - s);
      ctx.lineTo(r.x - s, r.y + s);
      ctx.stroke();
    }
    // the surge
    if (surge >= 0) {
      surge += dt;
      const sp = toS(byId.get('S')!);
      const R = surge * Math.max(W, H) * 0.7;
      if (silverLayer) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, R, 0, TAU);
        ctx.clip();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.9;
        ctx.drawImage(silverLayer, 0, 0, W, H);
        ctx.restore();
      }
      if (surge < 1.8) {
        ctx.strokeStyle = `rgba(230,250,255,${0.8 * (1 - surge / 1.8)})`;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, R, 0, TAU);
        ctx.stroke();
      }
      if (surge > 1.2 && surge - dt <= 1.2) {
        for (const c of clusters) {
          const p = toS(c);
          parts.burst(p.x, p.y, 34, { kind: 'spark', color: '230,250,255', speed: [120, 420], size: 8, drag: 2.5, maxLife: [0.5, 1.1] });
        }
        sfx('bloom_burst', { volume: 1 });
        shake.add(8);
      }
    }
    parts.draw(ctx);
    ctx.restore();
  });

  return promise;
}
