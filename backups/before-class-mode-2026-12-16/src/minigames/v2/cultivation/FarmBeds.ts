// CHAPTER I — THE FARM BEDS (new version of the natural cultivation).
// One morning, dawn to noon, at a farm bed below the Mother Tree. Five violet plants, a soil cutaway beneath them.
//   WATER  hold on a plant (or Space) and the can pours; the wet soil creeps down toward the roots. Stop inside the
//          band on its droplet: too little and it wilts, too much and the roots sit in water.
//   WEEDS  sprout between the plants and drink their water. Drag one up (or hold it, or press E) to pull it out,
//          root and all.
//   BEETLES crawl in from the edges and climb the stems. Tap one to flick it away before it reaches the leaves.
// A shower passes mid-morning. At noon you part the leaves looking for blooms, and there is one closed bud.
// Natural growth is slow: the bud's quality reflects your care, but it can never be much (bloomQuality ≤ 0.3).
import type { CultivationResult } from '../../types';
import { fbm2 } from '../../../core/math';
import { bloomSprite } from '../../shared/bloom';
import { glow, Particles, Shake } from '../../shared/fx';
import { clamp, damp, debugHook, lerp, makeCanvas, rand, seeded, sfx, TAU, vibrate } from '../../shared/util';
import { Stage } from '../kit/Stage';
import { SWITCH, type Switch } from '../kit/switch';

interface Pt { x: number; y: number }
interface Plant {
  i: number;
  m: number; mShown: number; // moisture 0..1
  h: number; // health 0..1
  g: number; // growth this morning 0..~0.3
  roots: { pts: Pt[]; len: number; w: number }[];
  rootTotal: number;
  leaves: { at: number; side: number; len: number; tilt: number; holes: number }[];
  sway: number;
  part: number; partTarget: number; // gather phase: leaves parted
  checked: boolean;
  hasBud: boolean;
  flash: number;
  soakedT: number; thirstyT: number;
}
interface Weed { p: number; dx: number; grow: number; pull: number; held: boolean; seed: number; heldT: number }
interface Beetle { p: number; side: number; x: number; y: number; state: 'walk' | 'climb' | 'chew'; t: number; leg: number; hue: number }
interface Flyer { kind: 'weed' | 'beetle'; x: number; y: number; vx: number; vy: number; rot: number; vr: number; life: number; seed: number; hue: number }

const N = 5;
const BAND_LO = 0.4, BAND_HI = 0.8;
const MORNING = 100; // seconds from dawn to noon
const leafHealthy = [82, 160, 88], leafDry = [168, 152, 84], leafDead = [112, 84, 52];

export function runFarmBeds(): Promise<CultivationResult | Switch> {
  const stage = new Stage({
    id: 'natural',
    chapter: 'Chapter I · The Morning Light',
    title: 'The Farm Beds',
    epigraph: 'The violets take months to grow. The healers ration every one.',
    how: [
      { icon: '💧', text: '<b>Hold</b> on a plant to water it. Stop when its droplet is inside the band. Too little and it wilts, too much and the roots drown.' },
      { icon: '⌃', text: '<b>Drag weeds up</b> to pull them out. They drink the plants’ water.' },
      { icon: '✦', text: '<b>Tap beetles</b> to flick them off before they reach the leaves.' },
    ],
  });
  const { ctx } = stage;
  const touch = stage.touch;
  const parts = new Particles();
  parts.cap = stage.reduced ? 160 : 380;
  const shake = new Shake();
  shake.enabled = !stage.reduced;

  // ---------------------------------------------------------------- state
  const rr = seeded(1207);
  const startM = [0.58, 0.2, 0.64, 0.16, 0.52];
  const plants: Plant[] = Array.from({ length: N }, (_, i) => ({
    i, m: startM[i], mShown: startM[i], h: 0.86, g: 0, roots: [], rootTotal: 1,
    leaves: Array.from({ length: 5 + (i % 2) }, (_, k) => ({ at: 0.22 + k * 0.15, side: k % 2 ? 1 : -1, len: 0.8 + rr() * 0.4, tilt: (rr() - 0.5) * 0.3, holes: 0 })),
    sway: rr() * TAU, part: 0, partTarget: 0, checked: false, hasBud: false, flash: 0, soakedT: 0, thirstyT: 0,
  }));
  const weeds: Weed[] = [];
  const beetles: Beetle[] = [];
  const flyers: Flyer[] = [];
  let t = 0; // morning clock (seconds)
  let phase: 'tend' | 'noon' | 'gather' | 'found' | 'end' = 'tend';
  let phaseT = 0;
  let selected = 1;
  let pour: { i: number; id: number | null; kb: boolean } | null = null;
  let held: { w: Weed; id: number; y0: number; x0: number } | null = null;
  let pourSfxT = 0;
  let nextWeed = 14, nextBeetle = 34;
  let rain = 0, rainOn = false, rainDone = false;
  let careAcc = 0, careTime = 0;
  let weedsPulled = 0, beetlesFlicked = 0, chewed = 0;
  let introducedWeed = false, introducedBeetle = false;
  let budPlant = -1;
  let budFly = -1; // >=0 while the gathered bud rises
  const butterfly = { t: rand(0, 10) };
  let bird = { x: -100, y: 0, vx: 0, on: false, next: 22 };
  const mist = Array.from({ length: 7 }, (_, k) => ({ x: rr(), y: rr(), s: 0.6 + rr() * 0.8, k }));
  const clouds = Array.from({ length: 6 }, () => ({ x: rr(), y: 0.08 + rr() * 0.28, s: 0.6 + rr() * 0.9, v: 0.004 + rr() * 0.006 }));
  const worms = Array.from({ length: 3 }, () => ({ x: rr(), d: 0.3 + rr() * 0.6, t: rr() * 10, dir: rr() < 0.5 ? -1 : 1 }));

  // ---------------------------------------------------------------- layout
  let W = 0, H = 0, u = 1, gy = 0, bx0 = 0, bx1 = 0, colW = 0;
  let soil: HTMLCanvasElement | null = null;
  let far: HTMLCanvasElement | null = null;
  const px = (i: number) => bx0 + colW * (i + 0.5);
  const stemH = (p: Plant) => (134 + 30 * p.g + 12 * (p.i % 2)) * u * (0.78 + 0.22 * p.h);
  function layout() {
    W = stage.w;
    H = stage.h;
    const portrait = stage.portrait;
    u = portrait ? W / 590 : Math.min(W / 1450, H / 820);
    gy = Math.round(H * (portrait ? 0.53 : 0.57));
    const bw = portrait ? W * 0.96 : Math.min(W * 0.84, 1360 * u);
    bx0 = (W - bw) / 2;
    bx1 = bx0 + bw;
    colW = bw / N;
    // root systems: a few branching runners per plant, revealed as the plant grows
    for (const p of plants) {
      const r = seeded(300 + p.i * 17);
      p.roots = [];
      const depth = (H - gy) * 0.8;
      const mk = (x0: number, y0: number, ang: number, L: number, w: number, lvl: number) => {
        const pts: Pt[] = [{ x: x0, y: y0 }];
        let x = x0, y = y0, a = ang;
        const n = 9;
        for (let k = 0; k < n; k++) {
          a += (r() - 0.5) * 0.5;
          a = clamp(a, 0.25, Math.PI - 0.25);
          x += Math.cos(a) * (L / n);
          y += Math.sin(a) * (L / n);
          pts.push({ x, y });
          if (lvl < 2 && k > 2 && r() < 0.3) mk(x, y, a + (r() < 0.5 ? -0.8 : 0.8), L * 0.45, w * 0.6, lvl + 1);
        }
        let len = 0;
        for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
        p.roots.push({ pts, len, w });
      };
      const cx = px(p.i);
      mk(cx, gy + 2, Math.PI / 2, depth * 0.62, 3.2 * u + 0.6, 0);
      mk(cx - 4 * u, gy + 4, Math.PI / 2 + 0.55, depth * 0.42, 2.4 * u + 0.5, 1);
      mk(cx + 4 * u, gy + 4, Math.PI / 2 - 0.55, depth * 0.42, 2.4 * u + 0.5, 1);
      p.rootTotal = p.roots.reduce((s, q) => s + q.len, 0);
    }
    bakeSoil();
    bakeFar();
  }

  function bakeSoil() {
    const dpr = stage.dpr;
    const h = H - gy + 40;
    const c = makeCanvas(Math.ceil(W * dpr), Math.ceil(h * dpr));
    const g = c.getContext('2d')!;
    // low-res strata texture
    const lr = 0.25;
    const lw = Math.ceil(W * lr), lh = Math.ceil(h * lr);
    const lo = makeCanvas(lw, lh);
    const lg = lo.getContext('2d')!;
    const img = lg.createImageData(lw, lh);
    for (let y = 0; y < lh; y++)
      for (let x = 0; x < lw; x++) {
        const wx = x / lr, wy = y / lr;
        const d = wy / h;
        const n = fbm2(wx * 0.006, wy * 0.012, 4);
        const strata = Math.sin((wy + n * 60) * 0.055) * 0.5 + 0.5;
        const clay = clamp((d - 0.45) * 2.2);
        let r0 = lerp(54, 92, clay), g0 = lerp(38, 62, clay), b0 = lerp(27, 42, clay);
        const k = 0.78 + strata * 0.16 + n * 0.22 - d * 0.18;
        r0 *= k; g0 *= k; b0 *= k;
        const o = (y * lw + x) * 4;
        img.data[o] = r0; img.data[o + 1] = g0; img.data[o + 2] = b0; img.data[o + 3] = 255;
      }
    lg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(lo, 0, 0, c.width, c.height);
    g.scale(dpr, dpr);
    const r = seeded(77);
    // grain
    for (let i = 0; i < (W * h) / 90; i++) {
      const v = r();
      g.fillStyle = v < 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(255,230,200,0.06)';
      g.fillRect(r() * W, r() * h, 1.4, 1.4);
    }
    // pebbles
    for (let i = 0; i < W / 16; i++) {
      const x = r() * W, y = 18 + r() * (h - 30), s = (2 + r() * 6) * Math.max(0.6, u);
      const sh = 80 + r() * 60;
      g.fillStyle = `rgb(${sh},${sh - 6},${sh - 14})`;
      g.beginPath();
      g.ellipse(x, y, s * 1.3, s, r() * Math.PI, 0, TAU);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.14)';
      g.beginPath();
      g.ellipse(x - s * 0.3, y - s * 0.3, s * 0.5, s * 0.3, 0, 0, TAU);
      g.fill();
    }
    // old fine roots and fungal threads
    g.lineCap = 'round';
    for (let i = 0; i < W / 40; i++) {
      let x = r() * W, y = 10 + r() * (h * 0.7), a = Math.PI / 2 + (r() - 0.5) * 2;
      g.strokeStyle = r() < 0.4 ? 'rgba(235,225,200,0.08)' : 'rgba(150,110,80,0.25)';
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 8; k++) {
        a += (r() - 0.5) * 0.9;
        x += Math.cos(a) * 9;
        y += Math.sin(a) * 9;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // tilled top of the bed: dark furrows; grass beyond it
    g.fillStyle = 'rgba(20,12,8,0.35)';
    g.fillRect(bx0, 0, bx1 - bx0, 10 * Math.max(0.6, u));
    for (let x = 0; x < W; x += 3) {
      const inBed = x > bx0 - 6 && x < bx1 + 6;
      if (inBed) continue;
      const bl = (6 + r() * 16) * Math.max(0.6, u);
      g.strokeStyle = `rgba(${70 + r() * 40},${110 + r() * 50},${50 + r() * 20},0.9)`;
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(x, 4);
      g.quadraticCurveTo(x + (r() - 0.5) * 6, 4 - bl * 0.6, x + (r() - 0.5) * 10, 4 - bl);
      g.stroke();
    }
    // top edge: a soft dark line + highlight
    const eg = g.createLinearGradient(0, 0, 0, 26);
    eg.addColorStop(0, 'rgba(0,0,0,0.45)');
    eg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = eg;
    g.fillRect(0, 0, W, 26);
    // depth darkening
    const dg = g.createLinearGradient(0, 0, 0, h);
    dg.addColorStop(0, 'rgba(0,0,0,0)');
    dg.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = dg;
    g.fillRect(0, 0, W, h);
    soil = c;
  }

  function bakeFar() {
    const dpr = stage.dpr;
    const c = makeCanvas(Math.ceil(W * dpr), Math.ceil(gy * dpr));
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    const r = seeded(31);
    // canyon walls far away
    const ridge = (y0: number, amp: number, col: string, f: number, seed: number) => {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(0, gy);
      for (let x = 0; x <= W + 10; x += 8) {
        const n = fbm2(x * f + seed, seed * 0.37, 4);
        g.lineTo(x, y0 - n * amp - Math.abs(x - W / 2) / W * amp * 0.9);
      }
      g.lineTo(W, gy);
      g.closePath();
      g.fill();
    };
    ridge(gy * 0.62, gy * 0.42, 'rgba(70,82,104,0.55)', 0.0018, 3);
    // the Mother Tree, vast and hazy in the distance
    const tx = W * (stage.portrait ? 0.68 : 0.72), base = gy * 0.98;
    const tw = Math.max(70, W * 0.085);
    g.fillStyle = 'rgba(62,78,92,0.75)';
    g.beginPath();
    g.moveTo(tx - tw * 1.6, base);
    g.bezierCurveTo(tx - tw * 0.7, base - gy * 0.1, tx - tw * 0.55, base - gy * 0.4, tx - tw * 0.45, -10);
    g.lineTo(tx + tw * 0.45, -10);
    g.bezierCurveTo(tx + tw * 0.55, base - gy * 0.4, tx + tw * 0.7, base - gy * 0.1, tx + tw * 1.6, base);
    g.closePath();
    g.fill();
    // canopy masses
    for (let k = 0; k < 26; k++) {
      const a = r() * Math.PI - Math.PI;
      const d = 0.4 + r() * 0.9;
      const cx = tx + Math.cos(a) * tw * 4.2 * d, cy = gy * 0.12 + Math.sin(a) * gy * 0.25 * d;
      g.fillStyle = `rgba(${52 + r() * 12},${78 + r() * 14},${78 + r() * 12},0.8)`;
      g.beginPath();
      g.ellipse(cx, cy, tw * (0.9 + r() * 1.2), tw * (0.55 + r() * 0.6), 0, 0, TAU);
      g.fill();
    }
    // hanging roots / vines
    g.strokeStyle = 'rgba(60,76,88,0.55)';
    for (let k = 0; k < 9; k++) {
      const x = tx + (r() - 0.5) * tw * 6;
      g.lineWidth = 1 + r() * 2;
      g.beginPath();
      g.moveTo(x, gy * 0.18);
      g.quadraticCurveTo(x + (r() - 0.5) * 20, gy * 0.4, x + (r() - 0.5) * 12, gy * (0.45 + r() * 0.3));
      g.stroke();
    }
    // a branch bridge with tiny homes
    g.strokeStyle = 'rgba(58,70,84,0.7)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(tx - tw * 0.4, gy * 0.42);
    g.quadraticCurveTo(tx - tw * 3, gy * 0.52, tx - tw * 6, gy * 0.38);
    g.stroke();
    // near hills
    ridge(gy * 0.94, gy * 0.16, 'rgba(58,82,62,0.85)', 0.004, 11);
    ridge(gy * 1.0, gy * 0.07, 'rgba(48,72,50,1)', 0.007, 19);
    far = c;
  }
  stage.onResize(layout);
  layout();

  // ---------------------------------------------------------------- helpers
  const morning = () => clamp(t / MORNING);
  const clock = () => {
    const mins = 6 * 60 + Math.round(morning() * 360);
    return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`;
  };
  const isOk = (p: Plant) => p.m >= 0.3 && p.m <= 0.9 && !beetles.some((b) => b.p === p.i && b.state === 'chew') && !weeds.some((w) => w.p === p.i && w.grow > 0.6);
  const thirsty = (p: Plant) => p.m < 0.3;
  const soaked = (p: Plant) => p.m > 0.9;
  const plantAt = (x: number) => clamp(Math.floor((x - bx0) / colW), 0, N - 1);
  const weedPos = (w: Weed) => ({ x: px(w.p) + w.dx * colW, y: gy });
  const live = () => stage.live && phase === 'tend';

  // HUD
  stage.hud.innerHTML =
    `<div class="m2-chip"><span class="l">Morning</span><b class="ck">6:00</b><span class="bar"><i class="cb"></i></span></div>` +
    `<div class="m2-chip bc"><span class="l">The bed</span><b class="bh">Good</b><span class="bar"><i class="hb"></i></span></div>`;
  const ckEl = stage.hud.querySelector('.ck') as HTMLElement;
  const cbEl = stage.hud.querySelector('.cb') as HTMLElement;
  const bcEl = stage.hud.querySelector('.bc') as HTMLElement;
  const bhEl = stage.hud.querySelector('.bh') as HTMLElement;
  const hbEl = stage.hud.querySelector('.hb') as HTMLElement;

  // ---------------------------------------------------------------- actions
  function pullWeed(w: Weed) {
    const idx = weeds.indexOf(w);
    if (idx < 0) return;
    weeds.splice(idx, 1);
    weedsPulled++;
    const { x, y } = weedPos(w);
    flyers.push({ kind: 'weed', x, y: y - 6 * u, vx: (Math.random() - 0.5) * 260, vy: -420 - Math.random() * 160, rot: 0, vr: (Math.random() - 0.5) * 9, life: 0, seed: w.seed, hue: 0 });
    parts.burst(x, y, 16, { kind: 'chunk', color: 'rgba(70,48,32,1)', speed: [60, 260], dir: -Math.PI / 2, spread: 1.6, g: 900, size: 3.2, maxLife: [0.4, 0.8], add: false });
    parts.burst(x, y, 6, { kind: 'dust', color: '120,95,70', speed: [20, 60], dir: -Math.PI / 2, spread: 1.2, size: 10, size1: 22, drag: 2, maxLife: [0.5, 0.9], alpha: 0.4, add: false });
    sfx('soil_dig', { volume: 0.75 });
    sfx('leaves_rustle', { volume: 0.4 });
    vibrate(15);
    if (weedsPulled === 1) stage.call('Pulled', 'good', 'Root and all.');
  }
  function flick(b: Beetle) {
    const idx = beetles.indexOf(b);
    if (idx < 0) return;
    beetles.splice(idx, 1);
    beetlesFlicked++;
    const dir = b.x < W / 2 ? -1 : 1;
    flyers.push({ kind: 'beetle', x: b.x, y: b.y, vx: dir * (380 + Math.random() * 200), vy: -380 - Math.random() * 200, rot: 0, vr: dir * 14, life: 0, seed: 0, hue: b.hue });
    sfx('ui_click', { volume: 0.6, pitch: 1.6 });
    sfx('whoosh', { volume: 0.35, pitch: 1.6 });
    vibrate(10);
    parts.burst(b.x, b.y, 6, { kind: 'spark', color: '255,240,200', speed: [80, 200], size: 5, drag: 4, maxLife: [0.15, 0.3] });
    if (beetlesFlicked === 1) stage.call('Off you go', 'good');
  }
  function tendSelected() {
    if (!live()) return;
    const p = plants[selected];
    const b = beetles.find((q) => q.p === p.i && q.state !== 'walk') ?? beetles.filter((q) => q.p === p.i).sort((a, c) => a.t - c.t)[0];
    if (b) return flick(b);
    const w = weeds.filter((q) => q.p === p.i).sort((a, c) => c.grow - a.grow)[0];
    if (w) return pullWeed(w);
    stage.call('Nothing to tend', 'info', 'No weeds or beetles on this plant.');
  }
  function select(i: number) {
    const n = clamp(i, 0, N - 1);
    if (n !== selected) sfx('ui_hover', { volume: 0.4 });
    selected = n;
    if (pour?.kb) pour.i = n;
  }
  function inspect(i: number) {
    if (phase !== 'gather' || !stage.live) return;
    const p = plants[i];
    selected = i;
    if (p.checked) {
      if (p.hasBud) gatherBud();
      return;
    }
    p.checked = true;
    p.partTarget = 1;
    sfx('leaves_rustle', { volume: 0.7 });
    if (p.hasBud) {
      phase = 'found';
      phaseT = 0;
      p.flash = 1;
      setTimeout(() => {
        if (stage.done) return;
        sfx('sparkle', { volume: 0.6 });
        sfx('bloom', { volume: 0.35, pitch: 0.8 });
        stage.call('A bud', 'info', 'Small, and still closed tight.');
      }, 350);
    } else {
      const left = plants.filter((q) => !q.checked).length;
      stage.call('Nothing yet', 'info', left === N - 1 ? 'Only leaves. Violets take months.' : left > 1 ? 'Only leaves.' : 'Only leaves. One plant left.');
    }
  }
  function gatherBud() {
    if (phase !== 'found' || phaseT < 0.6 || budFly >= 0) return;
    budFly = 0;
    sfx('pickup_flower', { volume: 0.8 });
    sfx('harvest', { volume: 0.6 });
    vibrate(20);
  }

  // ---------------------------------------------------------------- input
  stage.canvas.addEventListener('pointerdown', (e) => {
    if (!stage.live) return;
    e.preventDefault();
    const q = stage.pos(e);
    if (phase === 'gather' || phase === 'found') {
      if (q.x > bx0 - colW * 0.3 && q.x < bx1 + colW * 0.3 && q.y > gy - 260 * u && q.y < gy + 80 * u) {
        const i = plantAt(q.x);
        if (phase === 'found' && plants[i].hasBud) gatherBud();
        else inspect(i);
      }
      return;
    }
    if (phase !== 'tend') return;
    // beetles first (small, quick targets)
    const hitR = Math.max(26, 34 * u);
    let best: Beetle | null = null, bd = hitR;
    for (const b of beetles) {
      const d = Math.hypot(b.x - q.x, b.y - q.y);
      if (d < bd) (bd = d), (best = b);
    }
    if (best) return flick(best);
    // weeds
    let bw: Weed | null = null, wd = Math.max(26, 34 * u);
    for (const w of weeds) {
      const p = weedPos(w);
      const d = Math.hypot(p.x - q.x, (p.y - 18 * u * w.grow) - q.y);
      if (d < wd) (wd = d), (bw = w);
    }
    if (bw) {
      bw.held = true;
      bw.heldT = 0;
      held = { w: bw, id: e.pointerId, y0: q.y, x0: q.x };
      stage.capture(e);
      sfx('grab', { volume: 0.4 });
      return;
    }
    // water a plant
    if (q.x > bx0 - colW * 0.2 && q.x < bx1 + colW * 0.2 && q.y > gy - 280 * u && q.y < gy + 70 * u) {
      const i = plantAt(q.x);
      selected = i;
      pour = { i, id: e.pointerId, kb: false };
      stage.capture(e);
    }
  }, { signal: stage.ac.signal });
  stage.canvas.addEventListener('pointermove', (e) => {
    if (!stage.live) return;
    const q = stage.pos(e);
    if (held && e.pointerId === held.id) {
      held.w.pull = clamp((held.y0 - q.y) / (70 * Math.max(0.7, u)));
      if (held.w.pull >= 1) {
        const w = held.w;
        held = null;
        pullWeed(w);
      }
    } else if (pour && pour.id === e.pointerId) {
      if (q.x > bx0 - colW * 0.2 && q.x < bx1 + colW * 0.2) {
        pour.i = plantAt(q.x);
        selected = pour.i;
      }
    }
  }, { signal: stage.ac.signal });
  const up = (e: PointerEvent) => {
    if (held && e.pointerId === held.id) {
      held.w.held = false;
      if (held.w.pull < 1) {
        held.w.pull = 0;
        stage.coach(touch ? 'Pull weeds <b>upward</b>: drag your finger up, or keep holding.' : 'Pull weeds <b>upward</b>: drag up, keep holding, or press <span class="key">E</span>.');
      }
      held = null;
    }
    if (pour && pour.id === e.pointerId) pour = null;
  };
  stage.canvas.addEventListener('pointerup', up, { signal: stage.ac.signal });
  stage.canvas.addEventListener('pointercancel', up, { signal: stage.ac.signal });
  stage.onKey(
    (e) => {
      const k = e.code;
      if (k === 'ArrowLeft' || k === 'KeyA') {
        e.preventDefault();
        select(selected - 1);
      } else if (k === 'ArrowRight' || k === 'KeyD') {
        e.preventDefault();
        select(selected + 1);
      } else if (k >= 'Digit1' && k <= 'Digit5' && k.length === 6) {
        select(Number(k[5]) - 1);
      } else if (k === 'Space' || k === 'Enter' || k === 'NumpadEnter') {
        e.preventDefault();
        if (e.repeat) return;
        if (phase === 'gather') inspect(selected);
        else if (phase === 'found') gatherBud();
        else if (phase === 'tend') pour = { i: selected, id: null, kb: true };
      } else if (k === 'KeyE' || k === 'KeyF') {
        e.preventDefault();
        if (e.repeat) return;
        if (phase === 'tend') tendSelected();
        else if (phase === 'gather') inspect(selected);
        else if (phase === 'found') gatherBud();
      }
    },
    (e) => {
      if ((e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') && pour?.kb) pour = null;
    },
  );

  // ---------------------------------------------------------------- result plumbing
  let resolveFn!: (r: CultivationResult | Switch) => void;
  const promise = new Promise<CultivationResult | Switch>((r) => (resolveFn = r));
  const care = () => (careTime > 0 ? careAcc / careTime : 0.7);
  function complete() {
    phase = 'end';
    const c = care();
    const grade = c >= 0.82 ? 3 : c >= 0.6 ? 2 : 1;
    const result: CultivationResult = {
      success: true,
      score: Math.round(c * 100) + weedsPulled * 5 + beetlesFlicked * 5,
      seconds: Math.round(stage.playTime),
      tungstenDose: 0,
      bloomQuality: Math.round((0.1 + 0.2 * c) * 100) / 100,
    };
    void stage
      .finish({
        title: 'Noon',
        story: 'Five plants tended, and one closed bud between them. The healers say violets take months.',
        stats: [['care', `${Math.round(c * 100)}%`], ['weeds pulled', String(weedsPulled)], ['beetles', String(beetlesFlicked)]],
        grade,
        gradeLabel: grade === 3 ? 'A gentle hand' : grade === 2 ? 'Well tended' : 'A hard morning',
      })
      .then(() => resolveFn(result));
  }
  stage.onSkip(() => {
    if (stage.done) return;
    phase = 'end';
    const seconds = Math.round(stage.playTime);
    void stage.finish(null).then(() => resolveFn({ success: true, score: 0, seconds, skipped: true, tungstenDose: 0, bloomQuality: 0.2 }));
  });
  stage.onSwitch(() => resolveFn(SWITCH));
  stage.onStart(() => {
    stage.banner('Dawn', 'The Farm Beds', 2200);
    sfx('bird_chirp', { volume: 0.5 });
  });

  debugHook('__m2', {
    state: () => ({ t, phase, selected, plants: plants.map((p) => ({ m: +p.m.toFixed(2), h: +p.h.toFixed(2), g: +p.g.toFixed(3), ok: isOk(p) })), weeds: weeds.length, beetles: beetles.length, care: care(), rain }),
    begin: () => stage.begin(),
    skipTo: (s: number) => (t = s),
    water: (i: number, v: number) => (plants[i].m = v),
    clearPests: () => {
      while (weeds.length) pullWeed(weeds[0]);
      while (beetles.length) flick(beetles[0]);
    },
    inspect: (i: number) => inspect(i),
    gather: () => gatherBud(),
    budPlant: () => budPlant,
  });

  // ---------------------------------------------------------------- frame
  stage.run((dt, time) => {
    const p01 = morning();
    // --- simulate
    if (stage.started && dt > 0) {
      phaseT += dt;
      if (phase === 'tend') {
        t += dt;
        const sunK = Math.sin(p01 * Math.PI * 0.5);
        // pour
        if (pour) {
          const p = plants[pour.i];
          p.m = Math.min(1, p.m + dt * 0.46);
          pourSfxT -= dt;
          if (pourSfxT <= 0) {
            pourSfxT = 0.55;
            sfx('water_pour', { volume: 0.45 });
          }
          if (p.m > 0.9 && p.soakedT === 0) sfx('water_drip', { volume: 0.5, pitch: 0.7 });
        }
        for (const p of plants) {
          const wG = weeds.filter((w) => w.p === p.i).reduce((s, w) => s + w.grow, 0);
          const drain = (0.012 + 0.016 * sunK) * (1 + 0.55 * wG) * (rainOn ? -1.6 : 1) * (p.m > 0.9 ? 1.6 : 1);
          if (!(pour && pour.i === p.i)) p.m = clamp(p.m - drain * dt, 0, rainOn ? 0.86 : 1);
          if (rainOn && p.m > 0.86 && !(pour && pour.i === p.i)) p.m = Math.max(0.86, p.m - dt * 0.05);
          const chewing = beetles.filter((b) => b.p === p.i && b.state === 'chew').length;
          // a grace period while you find your feet, then neglect starts to show
          const harm = clamp((t - 12) / 6);
          let dh = 0;
          if (p.m < 0.22) (dh -= 0.022 * harm), (p.thirstyT += dt);
          else p.thirstyT = 0;
          if (p.m > 0.92) (dh -= 0.02 * harm), (p.soakedT += dt);
          else p.soakedT = 0;
          dh -= (chewing * 0.04 + wG * 0.008) * harm;
          if (isOk(p)) dh += 0.04;
          p.h = clamp(p.h + dh * dt, 0.15, 1);
          if (isOk(p) && p.m >= BAND_LO && p.m <= BAND_HI) p.g += dt * 0.0026 * p.h;
          if (chewing && Math.random() < dt * 0.4 * chewing) {
            const lf = p.leaves[Math.floor(Math.random() * p.leaves.length)];
            lf.holes = Math.min(4, lf.holes + 1);
            chewed++;
          }
        }
        const okN = plants.filter(isOk).length;
        careAcc += (okN / N) * dt;
        careTime += dt;
        // weeds
        if (t >= nextWeed && weeds.length < 4) {
          const cand = plants.map((p) => p.i).filter((i) => weeds.filter((w) => w.p === i).length < 2);
          const i = cand[Math.floor(Math.random() * cand.length)] ?? 0;
          weeds.push({ p: i, dx: (Math.random() < 0.5 ? -1 : 1) * (0.2 + Math.random() * 0.17), grow: 0, pull: 0, held: false, seed: Math.floor(Math.random() * 1e6), heldT: 0 });
          nextWeed = t + lerp(10, 6.5, p01) + Math.random() * 3;
          if (!introducedWeed) {
            introducedWeed = true;
            stage.call('A weed', 'warn', 'It will drink the plants’ water.');
          }
          sfx('soil_dig', { volume: 0.25, pitch: 1.4 });
        }
        for (const w of weeds) {
          if (!w.held) w.grow = Math.min(1, w.grow + dt / 7);
          else {
            w.heldT += dt;
            if (w.heldT > 0.55 && w.pull < 1) w.pull = Math.min(1, w.pull + dt * 2.6);
            if (w.pull >= 1 && held?.w === w) {
              held = null;
              pullWeed(w);
              break;
            }
          }
        }
        // beetles
        const maxB = t > 70 ? 3 : 2;
        if (t >= nextBeetle && beetles.length < maxB) {
          const i = Math.floor(Math.random() * N);
          const side = i < N / 2 ? -1 : 1;
          beetles.push({ p: i, side, x: side < 0 ? bx0 - 40 * u : bx1 + 40 * u, y: gy - 3 * u, state: 'walk', t: 0, leg: 0, hue: Math.random() });
          nextBeetle = t + lerp(12, 7.5, p01) + Math.random() * 3;
          if (!introducedBeetle) {
            introducedBeetle = true;
            stage.call('A beetle', 'warn', 'It’s heading for the leaves.');
          }
        }
        for (const b of beetles) {
          b.t += dt;
          b.leg += dt * 14;
          const tx = px(b.p) + b.side * 3 * u;
          if (b.state === 'walk') {
            const dir = Math.sign(tx - b.x);
            b.x += dir * 52 * u * dt;
            if (Math.abs(tx - b.x) < 4) (b.state = 'climb'), (b.t = 0);
          } else if (b.state === 'climb') {
            const top = gy - stemH(plants[b.p]) * 0.62;
            b.y = Math.max(top, b.y - 30 * u * dt);
            b.x = tx + Math.sin(b.t * 3) * 1.5 * u;
            if (b.y <= top) {
              b.state = 'chew';
              b.t = 0;
              sfx('leaves_rustle', { volume: 0.35, pitch: 1.5 });
            }
          } else b.leg = 0.2 * Math.sin(b.t * 20);
        }
        // a passing shower
        if (!rainDone && t > 60) {
          rainOn = true;
          if (t > 69) (rainOn = false), (rainDone = true);
        }
        if (t >= MORNING) {
          phase = 'noon';
          phaseT = 0;
          pour = null;
          if (held) held.w.held = false;
          held = null;
          // the single bud grows on the plant you cared for best
          let best = 0;
          for (const p of plants) if (p.h * (0.5 + p.g) > plants[best].h * (0.5 + plants[best].g)) best = p.i;
          budPlant = best;
          plants[best].hasBud = true;
          for (const b of beetles.splice(0)) flyers.push({ kind: 'beetle', x: b.x, y: b.y, vx: (b.x < W / 2 ? -1 : 1) * 200, vy: -160, rot: 0, vr: 6, life: 0, seed: 0, hue: b.hue });
          stage.banner('Noon', 'Look for blooms', 2400);
          sfx('bird_chirp', { volume: 0.5 });
        }
      } else if (phase === 'noon') {
        if (phaseT > 1.6) (phase = 'gather'), (phaseT = 0);
      } else if (phase === 'found') {
        if (budFly >= 0) {
          budFly += dt / 1.6;
          if (budFly >= 1 && phase === 'found') {
            budFly = 1;
            phase = 'end';
            complete();
          }
        }
      }
      rain = damp(rain, rainOn ? 1 : 0, 1.4, dt);
      for (const p of plants) {
        p.mShown = damp(p.mShown, p.m, 6, dt);
        p.part = damp(p.part, p.partTarget, 6, dt);
        p.flash = Math.max(0, p.flash - dt * 0.8);
      }
    }
    // ambient: bird, butterfly, worms
    if (stage.started) {
      bird.next -= dt;
      if (!bird.on && bird.next < 0) {
        bird = { x: -60, y: gy * (0.2 + Math.random() * 0.3), vx: 150 + Math.random() * 80, on: true, next: 0 };
        sfx('bird_chirp', { volume: 0.4, pan: -0.6 });
      }
      if (bird.on) {
        bird.x += bird.vx * dt;
        if (bird.x > W + 80) (bird.on = false), (bird.next = 18 + Math.random() * 16);
      }
      butterfly.t += dt;
      for (const w of worms) w.t += dt;
    }

    // HUD
    ckEl.textContent = clock();
    cbEl.style.width = `${Math.round(p01 * 100)}%`;
    const bedH = plants.reduce((s, p) => s + p.h, 0) / N;
    hbEl.style.width = `${Math.round(bedH * 100)}%`;
    hbEl.style.background = bedH > 0.66 ? 'var(--ok)' : bedH > 0.42 ? '#ffb38a' : 'var(--danger)';
    bhEl.textContent = bedH > 0.8 ? 'Thriving' : bedH > 0.66 ? 'Good' : bedH > 0.42 ? 'Struggling' : 'Wilting';
    bcEl.className = `m2-chip bc${bedH <= 0.42 ? ' bad' : bedH <= 0.66 ? ' warn' : ''}`;

    // coach
    if (stage.started && !stage.done) {
      const kb = !touch;
      let c = '';
      if (phase === 'tend') {
        const chew = beetles.find((b) => b.state === 'chew');
        const climbing = beetles.find((b) => b.state !== 'walk');
        const bigWeed = weeds.find((w) => w.grow > 0.5);
        const dry = plants.filter(thirsty).sort((a, b) => a.m - b.m)[0];
        const wet = plants.find(soaked);
        if (pour) {
          const p = plants[pour.i];
          c = p.m > BAND_HI ? 'That’s enough. <b>Let go</b>, or the roots will drown.' : p.m >= BAND_LO ? 'In the band. <b>Let go</b> now, or give it a touch more.' : 'Watering… watch the droplet fill toward the band.';
        } else if (chew) c = kb ? 'A beetle is eating the leaves! <b>Click it</b>, or select the plant and press <span class="key">E</span>.' : 'A beetle is eating the leaves! <b>Tap it</b> to flick it off.';
        else if (climbing && !introducedBeetle) c = '';
        else if (climbing) c = kb ? 'A beetle is climbing. <b>Click it</b> to flick it off.' : 'A beetle is climbing. <b>Tap it</b> to flick it off.';
        else if (bigWeed) c = kb ? 'Weeds drink the water. <b>Drag a weed up</b> to pull it out, or press <span class="key">E</span>.' : 'Weeds drink the water. <b>Drag a weed up</b> to pull it out.';
        else if (wet) c = 'Too much water: the roots are sitting in it. Let that plant drain.';
        else if (dry) c = kb ? `A plant is thirsty. <b>Hold</b> the mouse on it, or select it with <span class="key">←</span><span class="key">→</span> and hold <span class="key">Space</span>.` : 'A plant is thirsty. <b>Press and hold</b> on it to water.';
        else if (rainOn) c = 'Rain. The whole bed drinks.';
        else c = 'The bed is content. Keep an eye on it.';
      } else if (phase === 'gather') c = touch ? 'Noon. <b>Tap a plant</b> to part its leaves and look for a bloom.' : 'Noon. <b>Click a plant</b> to part its leaves (or <span class="key">←</span><span class="key">→</span> and <span class="key">Space</span>).';
      else if (phase === 'found' && budFly < 0) c = touch ? '<b>Tap the bud</b> to gather it.' : '<b>Click the bud</b> (or press <span class="key">Space</span>) to gather it.';
      else c = '';
      stage.coach(c);
    }

    // --------------------------------------------------------------- draw
    shake.update(dt);
    parts.update(dt);
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(shake.x, shake.y);
    drawSky(p01, time);
    if (far) ctx.drawImage(far, 0, 0, W, gy);
    drawMist(p01, time);
    // soil
    if (soil) ctx.drawImage(soil, 0, gy - 2, W, H - gy + 40);
    drawSoilLife(time);
    drawStakes();
    // plants, weeds, beetles
    for (const w of weeds) drawWeed(w, time);
    for (const p of plants) drawPlant(p, time);
    for (const b of beetles) drawBeetle(b);
    drawMeters(time);
    if (pour) drawCan(plants[pour.i], time, dt);
    drawRain(time, dt);
    drawFlyers(dt);
    parts.draw(ctx);
    if (bird.on) drawBird(time);
    drawButterfly(time);
    drawBud(time);
    // morning light grade
    const warm = 1 - p01;
    if (warm > 0.02) {
      ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = `rgba(255,170,110,${0.35 * warm})`;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (rain > 0.02) {
      ctx.fillStyle = `rgba(40,50,64,${0.22 * rain})`;
      ctx.fillRect(0, 0, W, H);
    }
    const vg = ctx.createRadialGradient(W / 2, H * 0.55, Math.min(W, H) * 0.35, W / 2, H * 0.55, Math.max(W, H) * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  });

  // ---------------------------------------------------------------- drawing
  const mix = (a: number[], b: number[], k: number) => a.map((v, i) => Math.round(lerp(v, b[i], k)));
  const rgb = (c: number[], a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const SKY: [number, number[], number[], number[]][] = [
    [0, [34, 38, 70], [176, 108, 96], [246, 182, 126]],
    [0.25, [62, 92, 140], [214, 156, 124], [248, 214, 164]],
    [0.6, [76, 128, 186], [150, 190, 222], [232, 232, 214]],
    [1, [62, 122, 192], [140, 190, 230], [222, 236, 240]],
  ];
  function skyAt(p: number) {
    let a = SKY[0], b = SKY[SKY.length - 1];
    for (let i = 0; i < SKY.length - 1; i++) if (p >= SKY[i][0] && p <= SKY[i + 1][0]) (a = SKY[i]), (b = SKY[i + 1]);
    const k = (p - a[0]) / Math.max(0.001, b[0] - a[0]);
    const gray = [120, 130, 140];
    return [1, 2, 3].map((j) => mix(mix(a[j] as number[], b[j] as number[], k), gray, rain * 0.55));
  }
  function drawSky(p: number, time: number) {
    const [top, mid, hor] = skyAt(p);
    const g = ctx.createLinearGradient(0, 0, 0, gy);
    g.addColorStop(0, rgb(top));
    g.addColorStop(0.62, rgb(mid));
    g.addColorStop(1, rgb(hor));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, gy + 4);
    // sun
    const sx = lerp(W * 0.1, W * 0.42, p), sy = gy * (0.92 - 0.72 * Math.sin(Math.min(1, p * 1.15) * Math.PI * 0.5));
    const sunA = 1 - rain * 0.85;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.55 * sunA;
    const gs = Math.max(W, H) * 0.5;
    ctx.drawImage(glow(p < 0.3 ? '255,190,120' : '255,236,200', 128), sx - gs / 2, sy - gs / 2, gs, gs);
    ctx.globalAlpha = sunA;
    const sr = Math.max(14, 26 * u);
    ctx.fillStyle = p < 0.25 ? '#ffd9a0' : '#fff6de';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // clouds
    for (const c of clouds) {
      const cx = ((c.x + time * c.v) % 1.3) * W * 1.1 - W * 0.15;
      const cy = c.y * gy;
      const s = c.s * 70 * Math.max(0.7, u);
      const cl = mix(mix([255, 236, 220], [250, 252, 255], p), [150, 158, 170], rain);
      ctx.fillStyle = rgb(cl, 0.5 + rain * 0.35);
      for (let k = 0; k < 5; k++) {
        ctx.beginPath();
        ctx.ellipse(cx + (k - 2) * s * 0.55, cy + Math.abs(k - 2) * s * 0.12, s * (0.55 - Math.abs(k - 2) * 0.08), s * 0.32, 0, 0, TAU);
        ctx.fill();
      }
    }
  }
  function drawMist(p: number, time: number) {
    const a = (1 - clamp(p * 2.4)) * 0.55;
    if (a <= 0.01) return;
    const [, , hor] = skyAt(p);
    for (const m of mist) {
      const mx = ((m.x * W + time * 6 * m.s) % (W * 1.4)) - W * 0.2;
      const my = gy - 10 - m.y * gy * 0.25;
      const g = ctx.createRadialGradient(mx, my, 0, mx, my, 260 * m.s * Math.max(0.7, u));
      g.addColorStop(0, rgb(hor, a));
      g.addColorStop(1, rgb(hor, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(mx, my, 300 * m.s * Math.max(0.7, u), 60 * m.s * Math.max(0.7, u), 0, 0, TAU);
      ctx.fill();
    }
  }
  function drawSoilLife(time: number) {
    const depth = (H - gy) * 0.85;
    for (const p of plants) {
      const x0 = px(p.i) - colW / 2;
      // the wet front creeping down: a soft bulb of dark, damp soil under the plant
      const d = depth * clamp(p.mShown * 1.05);
      if (d > 2) {
        const soak = clamp((p.mShown - 0.85) / 0.15);
        const wob = 1 + 0.04 * Math.sin(time * 0.7 + p.i * 2);
        ctx.save();
        ctx.translate(px(p.i), gy);
        ctx.scale(colW * 0.5 * (0.75 + 0.25 * p.mShown) * wob, d);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        const c0 = `${Math.round(lerp(12, 26, soak))},${Math.round(lerp(18, 34, soak))},${Math.round(lerp(30, 62, soak))}`;
        g.addColorStop(0, `rgba(${c0},0.62)`);
        g.addColorStop(0.7, `rgba(${c0},0.4)`);
        g.addColorStop(0.92, `rgba(${c0},0.12)`);
        g.addColorStop(1, `rgba(${c0},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 1, 0, Math.PI);
        ctx.fill();
        ctx.restore();
      }
      void x0;
      // dry cracks on the surface
      if (p.mShown < 0.25) {
        ctx.strokeStyle = `rgba(20,12,6,${(0.25 - p.mShown) * 3})`;
        ctx.lineWidth = 1.2;
        const r = seeded(p.i * 9 + 1);
        for (let k = 0; k < 5; k++) {
          const cx = px(p.i) + (r() - 0.5) * colW * 0.7;
          ctx.beginPath();
          ctx.moveTo(cx, gy + 1);
          ctx.lineTo(cx + (r() - 0.5) * 8 * u, gy + 6 * u + r() * 8 * u);
          ctx.lineTo(cx + (r() - 0.5) * 14 * u, gy + 12 * u + r() * 12 * u);
          ctx.stroke();
        }
      }
      // puddle sheen when soaked
      if (p.mShown > 0.88 || rain > 0.3) {
        const a = Math.max(clamp((p.mShown - 0.88) / 0.1), rain * 0.5) * 0.7;
        ctx.fillStyle = `rgba(190,215,235,${a * 0.45})`;
        ctx.beginPath();
        ctx.ellipse(px(p.i), gy + 2, colW * 0.36, 3.5 * Math.max(0.7, u), 0, 0, TAU);
        ctx.fill();
      }
      // roots: revealed as the plant grows
      const shown = (0.42 + 0.58 * clamp(p.g / 0.26)) * p.rootTotal;
      let budget = shown;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const rc = p.h > 0.5 ? '232,214,180' : '170,140,100';
      for (const r of p.roots) {
        if (budget <= 0) break;
        ctx.strokeStyle = `rgba(${rc},0.85)`;
        ctx.lineWidth = r.w;
        ctx.beginPath();
        let acc = 0;
        ctx.moveTo(r.pts[0].x, r.pts[0].y);
        for (let k = 1; k < r.pts.length; k++) {
          const a = r.pts[k - 1], b = r.pts[k];
          const sl = Math.hypot(b.x - a.x, b.y - a.y);
          if (acc + sl > budget) {
            const f = (budget - acc) / sl;
            ctx.lineTo(lerp(a.x, b.x, f), lerp(a.y, b.y, f));
            break;
          }
          ctx.lineTo(b.x, b.y);
          acc += sl;
        }
        ctx.stroke();
        budget -= r.len;
        // drinking: tiny glints along the roots when watered
        if (pour && pour.i === p.i && Math.random() < 0.2) {
          const k = Math.floor(Math.random() * r.pts.length);
          parts.add({ kind: 'glow', x: r.pts[k].x, y: r.pts[k].y, color: '150,200,255', size: 6, size1: 0, max: 0.5, vy: -14 });
        }
      }
    }
    // worms (they leave when the soil dries)
    for (const w of worms) {
      const wx = ((w.x * W + w.t * 6 * w.dir) % W + W) % W;
      const wy = gy + (H - gy) * w.d * 0.8;
      const pi = plantAt(wx);
      const dryness = plants[pi] ? clamp(1 - plants[pi].mShown * 2.2) : 0;
      ctx.strokeStyle = `rgba(196,120,120,${0.75 * (1 - dryness)})`;
      ctx.lineWidth = 3.4 * Math.max(0.6, u);
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const xx = wx - k * 4 * u * w.dir;
        const yy = wy + Math.sin(w.t * 3 + k * 0.9) * 3 * u;
        k ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
      }
      ctx.stroke();
    }
  }
  function drawStakes() {
    for (const x of [bx0 - 8 * u, bx1 + 8 * u]) {
      const h = 54 * u;
      ctx.fillStyle = '#5b4330';
      ctx.fillRect(x - 5 * u, gy - h, 10 * u, h + 30 * u);
      ctx.fillStyle = 'rgba(255,230,190,0.18)';
      ctx.fillRect(x - 5 * u, gy - h, 3 * u, h + 30 * u);
      ctx.fillStyle = '#3e2c1f';
      ctx.beginPath();
      ctx.moveTo(x - 6 * u, gy - h);
      ctx.lineTo(x, gy - h - 7 * u);
      ctx.lineTo(x + 6 * u, gy - h);
      ctx.closePath();
      ctx.fill();
    }
    // twine between the stakes
    ctx.strokeStyle = 'rgba(214,190,140,0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(bx0 - 8 * u, gy - 46 * u);
    ctx.quadraticCurveTo(W / 2, gy - 32 * u, bx1 + 8 * u, gy - 46 * u);
    ctx.stroke();
  }
  function leafColor(p: Plant) {
    const dry = clamp(1 - p.h);
    const c = dry < 0.5 ? mix(leafHealthy, leafDry, dry * 2) : mix(leafDry, leafDead, (dry - 0.5) * 2);
    return c;
  }
  function drawLeaf(x: number, y: number, ang: number, L: number, Wd: number, col: number[], holes: number, seed: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const g = ctx.createLinearGradient(0, 0, L, 0);
    g.addColorStop(0, rgb(mix(col, [0, 0, 0], 0.25)));
    g.addColorStop(0.6, rgb(col));
    g.addColorStop(1, rgb(mix(col, [255, 255, 220], 0.15)));
    ctx.fillStyle = g;
    // a violet leaf: short stalk, then a broad heart-shaped blade
    const st = L * 0.22;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(st, 0);
    ctx.bezierCurveTo(st - Wd * 0.25, -Wd * 1.05, L * 0.62, -Wd * 1.15, L, 0);
    ctx.bezierCurveTo(L * 0.62, Wd * 1.05, st - Wd * 0.25, Wd * 0.95, st, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rgb(mix(col, [0, 0, 0], 0.35), 0.5);
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.strokeStyle = rgb(mix(col, [255, 255, 230], 0.35), 0.6);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(L * 0.05, 0);
    ctx.lineTo(L * 0.92, 0);
    ctx.stroke();
    if (holes) {
      const r = seeded(seed);
      ctx.fillStyle = 'rgba(60,40,22,0.85)';
      for (let k = 0; k < holes; k++) {
        ctx.beginPath();
        ctx.arc(L * (0.35 + r() * 0.5), (r() - 0.5) * Wd * 0.8, Wd * (0.18 + r() * 0.12), 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }
  function drawPlant(p: Plant, time: number) {
    const x = px(p.i);
    const hgt = stemH(p);
    const thirst = clamp((0.35 - p.mShown) / 0.3);
    const droop = thirst * 0.9 + (1 - p.h) * 0.5;
    const wind = (stage.reduced ? 0 : Math.sin(time * 1.3 + p.sway) * 0.05 + Math.sin(time * 3.1 + p.sway * 2) * 0.015) * (1 + rain * 2);
    const col = leafColor(p);
    const sel = selected === p.i && (phase === 'tend' || phase === 'gather' || phase === 'found');
    if (sel && !touch) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.28;
      const gs = colW * 0.8;
      ctx.drawImage(glow('255,200,130', 64), x - gs / 2, gy - gs * 0.35, gs, gs * 0.7);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      const cy = gy + 16 * Math.max(0.8, u) + (stage.reduced ? 0 : Math.sin(time * 4) * 2);
      const cs = 7 * Math.max(0.8, u);
      ctx.fillStyle = 'rgba(255,223,158,0.95)';
      ctx.beginPath();
      ctx.moveTo(x, cy - cs * 0.6);
      ctx.lineTo(x + cs, cy + cs * 0.5);
      ctx.lineTo(x - cs, cy + cs * 0.5);
      ctx.closePath();
      ctx.fill();
    }
    // stem
    const tipX = x + Math.sin(wind) * hgt * 0.5 + droop * 14 * u;
    const tipY = gy - hgt * (1 - droop * 0.22);
    const stemPt = (f: number) => {
      const cx = x + (tipX - x) * 0.25, cy = gy - hgt * 0.55;
      const a = (1 - f) * (1 - f), b = 2 * (1 - f) * f, c = f * f;
      return { x: a * x + b * cx + c * tipX, y: a * gy + b * cy + c * tipY };
    };
    // basal rosette
    for (let k = -1; k <= 1; k += 2) drawLeaf(x, gy - 2, (k < 0 ? Math.PI + 0.3 : -0.3) - k * droop * 0.25 + p.part * k * -0.3, 46 * u, 15 * u, mix(col, [0, 0, 0], 0.12), 0, p.i * 11 + k);
    ctx.strokeStyle = rgb(mix(col, [40, 50, 20], 0.35));
    ctx.lineWidth = Math.max(1.6, 4 * u);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.quadraticCurveTo(x + (tipX - x) * 0.25, gy - hgt * 0.55, tipX, tipY);
    ctx.stroke();
    // leaves
    for (let k = 0; k < p.leaves.length; k++) {
      const lf = p.leaves[k];
      const s = stemPt(lf.at);
      const base = lf.side < 0 ? Math.PI : 0;
      const lift = (0.55 - lf.at * 0.25) * (1 - droop) - droop * 0.55;
      const ang = base + lf.side * -lift + lf.tilt + wind * 2 + lf.side * p.part * 1.1;
      const L = (50 + 10 * p.g * 4) * u * lf.len * (1 - lf.at * 0.4);
      drawLeaf(s.x, s.y, ang, L, L * 0.36, col, lf.holes, p.i * 100 + k);
    }
    // the bud, hidden in the top leaves until you look
    if (p.hasBud) {
      const reveal = clamp(p.part);
      const s = stemPt(1);
      const sz = 56 * Math.max(0.8, u) * (0.6 + 0.4 * reveal);
      if (budFly < 0 && reveal > 0.02) {
        // a soft, breathing light marks it as something to gather
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = clamp(reveal) * (0.35 + 0.15 * Math.sin(time * 3));
        const gs = sz * 2.6;
        ctx.drawImage(glow('255,226,180', 64), s.x - gs / 2, s.y - sz * 0.4 - gs / 2, gs, gs);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = clamp(reveal * 1.4);
        const bob = stage.reduced ? 0 : Math.sin(time * 2.2) * 2 * u;
        ctx.drawImage(bloomSprite('violet', 'bud', false, 128), s.x - sz / 2, s.y - sz * 0.9 + bob, sz, sz);
        ctx.globalAlpha = 1;
      }
      if (p.flash > 0) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = p.flash;
        const gs = 160 * u;
        ctx.drawImage(glow('255,236,190', 64), s.x - gs / 2, s.y - gs / 2 - 10 * u, gs, gs);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    // gather-phase hint
    if (phase === 'gather' && !p.checked) {
      const a = 0.35 + 0.25 * Math.sin(time * 4 + p.i);
      ctx.fillStyle = `rgba(255,223,158,${a})`;
      ctx.beginPath();
      ctx.arc(x, gy - hgt - 22 * u, 4 * Math.max(0.8, u), 0, TAU);
      ctx.fill();
    }
  }
  function drawWeed(w: Weed, time: number) {
    const { x, y } = weedPos(w);
    const r = seeded(w.seed);
    const s = (0.3 + 0.7 * w.grow) * u * 1.25;
    const lift = w.pull * 26 * u;
    const stretch = 1 + w.pull * 0.35;
    // the soil bulges as you pull
    if (w.pull > 0.05) {
      ctx.fillStyle = 'rgba(60,40,26,0.9)';
      ctx.beginPath();
      ctx.ellipse(x, y, 14 * u * (0.6 + w.pull), 5 * u * w.pull, 0, Math.PI, TAU);
      ctx.fill();
      // root showing beneath
      ctx.strokeStyle = 'rgba(230,214,170,0.8)';
      ctx.lineWidth = 1.5;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.moveTo(x, y - lift * 0.3);
        ctx.quadraticCurveTo(x + (k - 1) * 6 * u, y + 10 * u, x + (k - 1) * 10 * u, y + 22 * u * (1 - w.pull * 0.5));
        ctx.stroke();
      }
    }
    const blades = 4 + Math.floor(r() * 3);
    for (let k = 0; k < blades; k++) {
      const a = -Math.PI / 2 + (k - (blades - 1) / 2) * 0.32 + (r() - 0.5) * 0.2 + Math.sin(time * 2 + k + w.seed) * 0.05;
      const L = (26 + r() * 26) * s * stretch;
      const bx = x + (k - (blades - 1) / 2) * 1.5 * u;
      const ex = bx + Math.cos(a) * L, ey = y - lift + Math.sin(a) * L;
      ctx.fillStyle = k % 2 ? '#6d7b2c' : '#5a6a24';
      ctx.beginPath();
      ctx.moveTo(bx - 2.4 * s, y - lift);
      ctx.quadraticCurveTo(bx + Math.cos(a) * L * 0.5 - 3 * s, y - lift + Math.sin(a) * L * 0.5, ex, ey);
      ctx.quadraticCurveTo(bx + Math.cos(a) * L * 0.5 + 3 * s, y - lift + Math.sin(a) * L * 0.5, bx + 2.4 * s, y - lift);
      ctx.fill();
    }
    if (w.grow > 0.7) {
      // seed head
      ctx.fillStyle = '#b9a35a';
      ctx.beginPath();
      ctx.ellipse(x + 2 * u, y - lift - 46 * s * stretch, 3.5 * s, 8 * s, 0.2, 0, TAU);
      ctx.fill();
    }
    if (w.held) {
      ctx.strokeStyle = `rgba(255,223,158,${0.5 + 0.5 * w.pull})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y - lift - 16 * u, 18 * Math.max(0.8, u), -Math.PI / 2, -Math.PI / 2 + TAU * w.pull);
      ctx.stroke();
    }
  }
  function drawBeetleAt(x: number, y: number, rot: number, leg: number, hue: number, sc = 1) {
    const s = Math.max(0.75, u) * sc * 1.6;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    // a faint warm halo so the beetle reads against the leaves
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.22;
    ctx.drawImage(glow('255,210,150', 32), -16 * s, -16 * s, 32 * s, 32 * s);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = '#1a1712';
    ctx.lineWidth = 1.3;
    for (let k = -1; k <= 1; k++) {
      const sw = Math.sin(leg + k * 2) * 2.5 * s;
      ctx.beginPath();
      ctx.moveTo(k * 3 * s, 0);
      ctx.lineTo(k * 4 * s + sw, 7 * s);
      ctx.moveTo(k * 3 * s, 0);
      ctx.lineTo(k * 4 * s - sw, -7 * s);
      ctx.stroke();
    }
    const body = ctx.createLinearGradient(-8 * s, -6 * s, 8 * s, 6 * s);
    body.addColorStop(0, hue < 0.5 ? '#3d6b5a' : '#4b4f7a');
    body.addColorStop(1, '#141a16');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(0, 0, 8 * s, 5.5 * s, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#1b1d18';
    ctx.beginPath();
    ctx.arc(8 * s, 0, 3 * s, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.moveTo(-8 * s, 0);
    ctx.lineTo(6 * s, 0);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(-1 * s, -2.5 * s, 3 * s, 1.2 * s, -0.2, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  function drawBeetle(b: Beetle) {
    const rot = b.state === 'walk' ? (b.x < px(b.p) ? 0 : Math.PI) : -Math.PI / 2;
    drawBeetleAt(b.x, b.y, rot, b.leg, b.hue);
    if (b.state === 'chew') {
      // alarm pip
      ctx.fillStyle = 'rgba(255,122,107,0.9)';
      ctx.font = `700 ${Math.round(14 * Math.max(0.8, u))}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('!', b.x + 12 * u, b.y - 12 * u);
    }
  }
  function drawMeters(time: number) {
    if (phase !== 'tend') return;
    for (const p of plants) {
      const x = px(p.i), y = gy - stemH(p) - 44 * u;
      const need = thirsty(p) || soaked(p);
      const active = need || (pour?.i === p.i) || (selected === p.i && !touch);
      const s = Math.max(0.85, u) * (active ? 1.15 : 0.9) * (thirsty(p) && !stage.reduced ? 1 + 0.08 * Math.sin(time * 8) : 1);
      const R = 13 * s;
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = active ? 1 : 0.8;
      const drop = () => {
        ctx.beginPath();
        ctx.moveTo(0, -R * 1.7);
        ctx.bezierCurveTo(R * 0.6, -R * 0.9, R, -R * 0.2, R, R * 0.25);
        ctx.arc(0, R * 0.25, R, 0, Math.PI);
        ctx.bezierCurveTo(-R, -R * 0.2, -R * 0.6, -R * 0.9, 0, -R * 1.7);
        ctx.closePath();
      };
      drop();
      ctx.fillStyle = 'rgba(6,10,14,0.6)';
      ctx.fill();
      ctx.save();
      drop();
      ctx.clip();
      const top = R * 1.25, bot = -R * 1.7;
      const lv = top + (bot - top) * clamp(p.mShown);
      ctx.fillStyle = soaked(p) ? '#b79cff' : thirsty(p) ? '#ff9a6b' : '#6fb6ff';
      ctx.fillRect(-R, lv, R * 2, top - lv + 2);
      // band
      const b0 = top + (bot - top) * BAND_LO, b1 = top + (bot - top) * BAND_HI;
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(-R, b1, R * 2, b0 - b1);
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.3;
      drop();
      ctx.stroke();
      for (const bv of [BAND_LO, BAND_HI]) {
        const yy = top + (bot - top) * bv;
        ctx.beginPath();
        ctx.moveTo(-R - 4, yy);
        ctx.lineTo(-R + 1, yy);
        ctx.moveTo(R - 1, yy);
        ctx.lineTo(R + 4, yy);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  function drawCan(p: Plant, time: number, dt: number) {
    const x = px(p.i) - 70 * u, y = gy - stemH(p) * 0.8;
    const tilt = 0.55 + (stage.reduced ? 0 : Math.sin(time * 5) * 0.03);
    const s = Math.max(0.8, u) * 1.45;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    // body
    const g = ctx.createLinearGradient(-20 * s, -18 * s, 20 * s, 18 * s);
    g.addColorStop(0, '#9fb3b8');
    g.addColorStop(0.5, '#6e848b');
    g.addColorStop(1, '#3e4c52');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-18 * s, -14 * s);
    ctx.lineTo(16 * s, -14 * s);
    ctx.lineTo(18 * s, 16 * s);
    ctx.lineTo(-20 * s, 16 * s);
    ctx.closePath();
    ctx.fill();
    // spout
    ctx.strokeStyle = '#6e848b';
    ctx.lineWidth = 5 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(16 * s, 6 * s);
    ctx.lineTo(42 * s, -10 * s);
    ctx.stroke();
    ctx.fillStyle = '#56686e';
    ctx.beginPath();
    ctx.ellipse(44 * s, -11 * s, 6 * s, 3.5 * s, -0.5, 0, TAU);
    ctx.fill();
    // handle
    ctx.strokeStyle = '#4f6066';
    ctx.lineWidth = 3.5 * s;
    ctx.beginPath();
    ctx.arc(-4 * s, -14 * s, 13 * s, Math.PI, TAU);
    ctx.stroke();
    ctx.restore();
    // stream from the rose
    const sx = x + Math.cos(tilt) * 44 * s - Math.sin(tilt) * -11 * s;
    const sy = y + Math.sin(tilt) * 44 * s + Math.cos(tilt) * -11 * s;
    // the stream itself: a falling arc from the rose to the soil
    const ex = px(p.i) - 8 * u, ey = gy - 4;
    const sg = ctx.createLinearGradient(sx, sy, ex, ey);
    sg.addColorStop(0, 'rgba(190,225,255,0.85)');
    sg.addColorStop(1, 'rgba(150,200,255,0.35)');
    ctx.strokeStyle = sg;
    ctx.lineCap = 'round';
    for (const [w, o] of [[5 * s, 0], [2 * s, 3 * s], [2 * s, -3 * s]] as const) {
      ctx.lineWidth = w;
      ctx.globalAlpha = o ? 0.5 : 0.8;
      ctx.beginPath();
      ctx.moveTo(sx + o, sy);
      ctx.quadraticCurveTo(sx + 24 * s + o, sy + 6 * s, ex + o * 2, ey);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (dt > 0)
      for (let k = 0; k < 3; k++)
        parts.add({ kind: 'glow', x: sx + (Math.random() - 0.5) * 6 * s, y: sy, vx: 30 + Math.random() * 40, vy: 40 + Math.random() * 40, g: 900, size: 3.2 * s, size1: 2 * s, max: 0.42, color: '170,210,255', alpha: 0.85 });
    if (Math.random() < 0.5) parts.add({ kind: 'glow', x: px(p.i) + (Math.random() - 0.5) * colW * 0.4, y: gy - 2, vx: (Math.random() - 0.5) * 60, vy: -60 - Math.random() * 40, g: 500, size: 2.4 * s, max: 0.3, color: '200,230,255', alpha: 0.7 });
  }
  function drawRain(time: number, dt: number) {
    if (rain < 0.02) return;
    ctx.strokeStyle = `rgba(214,228,244,${0.6 * rain})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    const n = Math.round(220 * rain);
    for (let k = 0; k < n; k++) {
      const x = ((k * 97.31 + (k % 7) * 31 + time * 70) % (W + 100)) - 50;
      const y = ((k * 53.7 + (k % 5) * 97 + time * (850 + (k % 4) * 90)) % (gy + 40)) - 30;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 5, y + 22);
    }
    ctx.stroke();
    if (dt > 0 && Math.random() < rain * 0.8) parts.add({ kind: 'glow', x: Math.random() * W, y: gy, vx: 0, vy: -40, g: 300, size: 2.2, max: 0.2, color: '210,230,255', alpha: 0.6 });
    if (dt > 0 && Math.random() < rain * dt * 5) sfx('water_drip', { volume: 0.12 + Math.random() * 0.1, pan: Math.random() * 2 - 1 });
  }
  function drawFlyers(dt: number) {
    for (let i = flyers.length - 1; i >= 0; i--) {
      const f = flyers[i];
      f.life += dt;
      f.vy += 1100 * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.rot += f.vr * dt;
      if (f.y > H + 80 || f.life > 3) {
        flyers.splice(i, 1);
        continue;
      }
      if (f.kind === 'beetle') drawBeetleAt(f.x, f.y, f.rot, f.life * 30, f.hue, 1);
      else {
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rot);
        const r = seeded(f.seed);
        for (let k = 0; k < 4; k++) {
          const a = -Math.PI / 2 + (k - 1.5) * 0.3;
          const L = (30 + r() * 20) * u;
          ctx.strokeStyle = '#5f6f27';
          ctx.lineWidth = 3 * u;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * L, Math.sin(a) * L);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(230,214,170,0.9)';
        ctx.lineWidth = 1.4;
        for (let k = 0; k < 3; k++) {
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo((k - 1) * 6 * u, 10 * u, (k - 1) * 9 * u, 24 * u);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(70,48,32,0.9)';
        ctx.beginPath();
        ctx.arc(0, 4 * u, 5 * u, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
  }
  function drawBird(time: number) {
    const s = Math.max(0.7, u) * 1.1;
    const flap = Math.sin(time * 14) * 0.6;
    ctx.strokeStyle = 'rgba(30,34,40,0.85)';
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.moveTo(bird.x - 12 * s, bird.y - flap * 8 * s);
    ctx.quadraticCurveTo(bird.x - 5 * s, bird.y - 4 * s, bird.x, bird.y);
    ctx.quadraticCurveTo(bird.x + 5 * s, bird.y - 4 * s, bird.x + 12 * s, bird.y - flap * 8 * s);
    ctx.stroke();
  }
  function drawButterfly(time: number) {
    if (rain > 0.3) return;
    const bt = butterfly.t;
    const x = W / 2 + Math.sin(bt * 0.31) * (bx1 - bx0) * 0.45 + Math.sin(bt * 1.7) * 20 * u;
    const y = gy - 170 * u + Math.sin(bt * 0.83) * 50 * u + Math.cos(bt * 2.3) * 12 * u;
    const f = Math.abs(Math.sin(time * 16));
    const s = Math.max(0.7, u);
    ctx.fillStyle = 'rgba(183,156,255,0.9)';
    for (const d of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(x + d * 5 * s * f, y, 6 * s * f + 1, 8 * s, d * 0.4, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = '#2a2230';
    ctx.fillRect(x - 0.8, y - 5 * s, 1.6, 10 * s);
  }
  function drawBud(time: number) {
    if (budFly < 0 || budPlant < 0) return;
    const p = plants[budPlant];
    const x0 = px(p.i), y0 = gy - stemH(p);
    const e = 1 - Math.pow(1 - clamp(budFly), 3);
    const x = lerp(x0, W / 2, e), y = lerp(y0, H * 0.4, e);
    const sz = lerp(30 * u, Math.min(W, H) * 0.22, e);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5 * e;
    ctx.drawImage(glow('255,226,170', 128), x - sz * 1.4, y - sz * 1.4, sz * 2.8, sz * 2.8);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(time * 1.4) * 0.05);
    ctx.drawImage(bloomSprite('violet', 'bud', false, 192), -sz / 2, -sz / 2, sz, sz);
    ctx.restore();
  }

  return promise;
}
