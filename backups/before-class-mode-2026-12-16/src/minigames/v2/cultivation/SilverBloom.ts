// CHAPTER III — SILVER CULTIVATION (new version).
// The desk by the window. A glass jar of soil, a stone mortar, three fragments of tungsten from the caves.
//   CRUSH  tap the fragments in the mortar: each blow splits them smaller.
//   GRIND  circle the pestle around the bowl until the grit is fine, bright dust.
//   POUR   hold to tip the dust into the jar. Every grain stays: silver veins spread through the soil and the worms
//          flee. Stop whenever you like; you can’t take any back. (The dose is recorded by the story.)
//   GROW   twenty-one days at the window, compressed. Steer the growing tip into the motes of light that drift through
//          the window beam; each one you catch becomes a leaf. A bigger dose grows faster and steers wilder.
//   BLOOM  at sunset on the last day the bud opens, a silver thread running up the stem like a vein.
import type { CultivationResult } from '../../types';
import { fbm2 } from '../../../core/math';
import { bloomSprite } from '../../shared/bloom';
import { glow, Particles, Shake } from '../../shared/fx';
import { clamp, damp, debugHook, el, lerp, makeCanvas, seeded, sfx, TAU, vibrate } from '../../shared/util';
import { Stage } from '../kit/Stage';
import { Voice } from '../kit/sound';
import { SWITCH, type Switch } from '../kit/switch';

interface Pt { x: number; y: number }
interface Piece { x: number; y: number; r: number; rot: number; verts: Pt[]; vx: number; vy: number; seed: number }
interface Mote { x: number; y: number; ph: number; caught: number; missed: number; night: boolean; shown: number }
interface Leaf { at: number; side: number; len: number; grow: number; silver: number }
type Phase = 'crush' | 'grind' | 'pour' | 'grow' | 'bloom' | 'end';

// world layout (design units)
const DESK = 640;
const JX = 860, JW = 230, JTOP = 360, SOIL = 510;
const MX = 1290, MRIM = 598, MRX = 118, MRY = 32;
const WIN = { x0: 140, x1: 600, y0: 90, y1: 500 };
const TOP_Y = 150; // where the stem ends up

function doseInfo(d: number) {
  const idx = d < 0.2 ? 0 : d < 0.45 ? 1 : d < 0.7 ? 2 : d < 0.9 ? 3 : 4;
  return {
    name: ['A pinch', 'A measure', 'A heavy measure', 'Most of it', 'All of it'][idx],
    growth: ['a little faster', 'faster', 'much faster', 'too fast', 'wildly fast'][idx],
    strength: ['a few hours', 'half a day', 'nearly a day', 'a full day', 'more than a day?'][idx],
    soil: ['alive', 'tired', 'sickening', 'dying', 'silent'][idx],
    idx,
  };
}

export function runSilverBloom(): Promise<CultivationResult | Switch> {
  const stage = new Stage({
    id: 'tungsten',
    chapter: 'Chapter III · Three Weeks',
    title: 'Silver Cultivation',
    epigraph: 'I ground the fragments into dust and mixed a little into the soil.',
    tone: 'silver',
    how: [
      { icon: '✦', text: '<b>Tap the fragments</b> to crush them, then <b>circle the pestle</b> around the bowl to grind them. With keys, press or hold <span class="key">Space</span>.' },
      { icon: '⇣', text: '<b>Hold</b> to pour the dust into the soil. Stop when you choose, but you can’t take any back.' },
      { icon: '↔', text: 'As it grows, <b>steer the stem</b> into the motes of light (drag, or <span class="key">←</span><span class="key">→</span>). Each one becomes a leaf.' },
    ],
  });
  const { ctx } = stage;
  const touch = stage.touch;
  const parts = new Particles();
  parts.cap = stage.reduced ? 180 : 420;
  const shake = new Shake();
  shake.enabled = !stage.reduced;

  // ---------------------------------------------------------------- state
  let phase: Phase = 'crush';
  let phaseT = 0;
  const pieces: Piece[] = [];
  const mkPiece = (x: number, y: number, r: number, seed: number): Piece => {
    const rr = seeded(seed);
    const n = 5 + Math.floor(rr() * 3);
    const verts = Array.from({ length: n }, (_, k) => {
      const a = (k / n) * TAU + (rr() - 0.5) * 0.6;
      const d = r * (0.7 + rr() * 0.45);
      return { x: Math.cos(a) * d, y: Math.sin(a) * d * 0.72 };
    });
    return { x, y, r, rot: rr() * TAU, verts, vx: 0, vy: 0, seed };
  };
  pieces.push(mkPiece(MX - 46, MRIM - 6, 30, 11), mkPiece(MX + 14, MRIM + 2, 27, 23), mkPiece(MX + 58, MRIM - 8, 24, 37));
  let grit = 0; // crushed pieces in the bowl
  let grind = 0; // 0..1
  let grindAng = 0, lastAng: number | null = null, grindSfx = 0;
  const pestle = { x: MX + 40, y: MRIM - 70, strike: 0, tx: MX, ty: MRIM };
  let dose = 0, pouring = false, pourSfx = 0;
  let mortarLift = 0; // 0 on the desk → 1 above the jar
  let tilt = 0;
  // growth
  const GROW_DAYS = 21;
  let growDur = 20;
  let prog = 0; // 0..1 through the 21 days
  let tip = { x: JX, y: SOIL };
  let steer = JX, steerTarget = JX, steerVel = 0;
  const stem: Pt[] = [{ x: JX, y: SOIL }];
  const leaves: Leaf[] = [];
  const motes: Mote[] = [];
  let motesSpawned = 0, motesCaught = 0;
  const MOTES = 12;
  /** lay out a path of light the stem can actually follow: each mote within a lean's reach of the one below it */
  function planMotes() {
    motes.length = 0;
    const y0 = SOIL - 70, y1 = TOP_Y + 18;
    const gap = (y0 - y1) / (MOTES - 1);
    const reach = gap * 1.8 * 0.72 + 22;
    let x = JX + (Math.random() - 0.5) * 60, side = Math.random() < 0.5 ? -1 : 1;
    for (let k = 0; k < MOTES; k++) {
      const y = lerp(y0, y1, k / (MOTES - 1));
      const lim = y > JTOP + 10 ? JW / 2 - 30 : 270;
      if (k) {
        // runs to one side, then the other: the light wanders, so the stem has to follow it
        if (Math.random() < 0.3) side = -side;
        let nx = x + side * reach * (0.7 + 0.3 * Math.random());
        if (Math.abs(nx - JX) > lim) (side = -side), (nx = x + side * reach * (0.7 + 0.3 * Math.random()));
        x = clamp(nx, JX - lim, JX + lim);
      }
      motes.push({ x, y, ph: Math.random() * TAU, caught: 0, missed: 0, night: false, shown: 0 });
    }
  }
  let bloomT = 0, bloomOpen = 0;
  const keys = { l: false, r: false, space: false };
  let pointerSteer: number | null = null;
  const worms = Array.from({ length: 4 }, (_, k) => ({ x: JX - 80 + k * 52, y: SOIL + 40 + (k % 2) * 40, t: k * 2.1, dir: k % 2 ? -1 : 1, flee: 0 }));
  let dust = 0; // dust visible on the soil surface

  const climb = () => (SOIL - TOP_Y) / growDur; // world px per second, upward
  const maxLean = () => climb() * 1.8 + 8;
  // camera
  let W = 0, H = 0;
  const cam = { x: MX, y: 560, s: 1 };
  const camRect = (): [number, number, number, number] => {
    if (stage.portrait) {
      // a phone held upright: crop the sides, keep what the hands are doing
      if (phase === 'crush' || phase === 'grind') return [MX - 165, 430, MX + 165, 700];
      if (phase === 'pour') return [JX - 150, 250, JX + 320, 700];
      if (phase === 'grow') return [JX - 290, 70, JX + 290, 690];
      return [tip.x - 190, tip.y - 200, tip.x + 190, tip.y + 260];
    }
    if (phase === 'crush' || phase === 'grind') return [MX - 230, 380, MX + 230, 720];
    if (phase === 'pour') return [JX - 220, 200, MX + 120, 720];
    if (phase === 'grow') return [60, 50, 1180, 720];
    return [tip.x - 320, tip.y - 210, tip.x + 320, tip.y + 260];
  };
  const fit = (r: [number, number, number, number]) => {
    const rw = r[2] - r[0], rh = r[3] - r[1];
    return { x: (r[0] + r[2]) / 2, y: (r[1] + r[3]) / 2, s: Math.min(W / rw, H / rh) * 0.94 };
  };
  const toScreen = (x: number, y: number): Pt => ({ x: (x - cam.x) * cam.s + W / 2 + shake.x, y: (y - cam.y) * cam.s + H / 2 + shake.y });
  const toWorld = (x: number, y: number): Pt => ({ x: (x - W / 2) / cam.s + cam.x, y: (y - H / 2) / cam.s + cam.y });

  // ---------------------------------------------------------------- bakes
  let wall: HTMLCanvasElement | null = null;
  let outside: HTMLCanvasElement | null = null;
  let beams: HTMLCanvasElement[] | null = null;
  const BEAM = { x0: 150, y0: WIN.y0, x1: 1260, y1: DESK + 40 };
  let soilC: HTMLCanvasElement | null = null;
  let veins: { pts: Pt[]; len: number; w: number }[] = [];
  let veinTotal = 1;
  function bake() {
    W = stage.w;
    H = stage.h;
    const f = fit(camRect());
    cam.x = f.x;
    cam.y = f.y;
    cam.s = f.s;
    // the room: plaster wall + desk, baked at a modest resolution in world space
    const k = 0.75;
    const c = makeCanvas(Math.ceil(1600 * k), Math.ceil(900 * k));
    const g = c.getContext('2d')!;
    g.scale(k, k);
    const wg = g.createLinearGradient(0, 0, 0, DESK);
    wg.addColorStop(0, '#2a2420');
    wg.addColorStop(1, '#3b322a');
    g.fillStyle = wg;
    g.fillRect(0, 0, 1600, DESK);
    const r = seeded(5);
    for (let i = 0; i < 2600; i++) {
      const x = r() * 1600, y = r() * DESK, v = r();
      g.fillStyle = v < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,235,210,0.035)';
      g.fillRect(x, y, 2 + r() * 3, 2 + r() * 3);
    }
    // plaster cracks
    g.strokeStyle = 'rgba(0,0,0,0.18)';
    g.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      let x = 700 + r() * 900, y = r() * 300, a = Math.PI / 2 + (r() - 0.5);
      g.beginPath();
      g.moveTo(x, y);
      for (let j = 0; j < 10; j++) {
        a += (r() - 0.5) * 0.8;
        x += Math.cos(a) * 12;
        y += Math.sin(a) * 12;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // a shelf with jars and a dried violet bundle
    g.fillStyle = '#4a3626';
    g.fillRect(1060, 230, 420, 16);
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(1060, 246, 420, 10);
    for (let i = 0; i < 4; i++) {
      const x = 1090 + i * 95, h = 40 + r() * 40;
      g.fillStyle = `rgba(${150 + r() * 60},${170 + r() * 50},${160 + r() * 40},0.25)`;
      g.fillRect(x, 230 - h, 46, h);
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(x + 6, 232 - h, 5, h - 6);
      g.fillStyle = '#5a4430';
      g.fillRect(x + 4, 222 - h, 38, 10);
    }
    // desk
    const dg = g.createLinearGradient(0, DESK, 0, 900);
    dg.addColorStop(0, '#5c4230');
    dg.addColorStop(0.08, '#4a3424');
    dg.addColorStop(1, '#22170f');
    g.fillStyle = dg;
    g.fillRect(0, DESK, 1600, 260);
    g.fillStyle = 'rgba(255,220,180,0.16)';
    g.fillRect(0, DESK, 1600, 3);
    g.strokeStyle = 'rgba(0,0,0,0.22)';
    for (let i = 0; i < 16; i++) {
      const y = DESK + 30 + i * 16 + r() * 8;
      g.lineWidth = 1 + r();
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= 1600; x += 40) g.lineTo(x, y + Math.sin(x * 0.01 + i) * 3 + fbm2(x * 0.004, i) * 8);
      g.stroke();
    }
    // the desk top (seen slightly from above)
    g.fillStyle = '#6a4c36';
    g.fillRect(0, DESK - 26, 1600, 26);
    g.fillStyle = 'rgba(255,225,190,0.12)';
    g.fillRect(0, DESK - 26, 1600, 2);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = 'rgba(0,0,0,0.08)';
      g.fillRect(r() * 1600, DESK - 24 + r() * 22, 30 + r() * 120, 1.2);
    }
    wall = c;
    // the view through the window: canyon walls and, far off, the Mother Tree (black silhouettes, tinted by the sky)
    {
      const ow = WIN.x1 - WIN.x0, oh = WIN.y1 - WIN.y0, ks = 1.5;
      const o = makeCanvas(Math.ceil(ow * ks), Math.ceil(oh * ks));
      const og2 = o.getContext('2d')!;
      og2.scale(ks, ks);
      og2.translate(-WIN.x0, -WIN.y0);
      const ro = seeded(71);
      // the Mother Tree, far away: one solid silhouette, laid in with haze
      const tc = makeCanvas(Math.ceil(ow * ks), Math.ceil(oh * ks));
      const tg = tc.getContext('2d')!;
      tg.scale(ks, ks);
      tg.translate(-WIN.x0, -WIN.y0);
      tg.fillStyle = '#000';
      const tx = 400, base = WIN.y1 - 60, crownY = WIN.y0 + 110;
      tg.beginPath();
      tg.moveTo(tx - 34, base);
      tg.bezierCurveTo(tx - 20, base - 90, tx - 12, crownY + 90, tx - 8, crownY + 30);
      tg.lineTo(tx + 8, crownY + 30);
      tg.bezierCurveTo(tx + 12, crownY + 90, tx + 20, base - 90, tx + 34, base);
      tg.closePath();
      tg.fill();
      tg.strokeStyle = '#000';
      tg.lineCap = 'round';
      const branch = (x: number, y: number, a: number, L: number, w: number, d: number) => {
        const x2 = x + Math.cos(a) * L, y2 = y + Math.sin(a) * L;
        tg.lineWidth = w;
        tg.beginPath();
        tg.moveTo(x, y);
        tg.quadraticCurveTo((x + x2) / 2 + (ro() - 0.5) * 10, (y + y2) / 2 - 6, x2, y2);
        tg.stroke();
        if (d > 0) for (let k = 0; k < 2; k++) branch(x2, y2, a + (k ? 1 : -1) * (0.3 + ro() * 0.4), L * 0.68, w * 0.62, d - 1);
      };
      for (const a of [-2.5, -2.05, -1.57, -1.1, -0.65]) branch(tx, crownY + 40, a, 58 + ro() * 16, 9, 3);
      // the crown: many overlapping lobes in a wide dome
      tg.fillStyle = '#000';
      tg.beginPath();
      for (let i = 0; i < 70; i++) {
        const u = ro() * 2 - 1;
        const x = tx + u * 200;
        const y = crownY - 8 - Math.cos(u * 1.35) * 70 + ro() * 40;
        const r = 18 + ro() * 26 * (1 - Math.abs(u) * 0.4);
        tg.moveTo(x + r, y);
        tg.arc(x, y, r, 0, TAU);
      }
      tg.fill();
      // hanging vines under the crown
      tg.lineWidth = 1.4;
      for (let i = 0; i < 26; i++) {
        const x = tx + (ro() * 2 - 1) * 180, y = crownY + 10 + ro() * 20;
        tg.beginPath();
        tg.moveTo(x, y);
        tg.quadraticCurveTo(x + (ro() - 0.5) * 12, y + 40, x + (ro() - 0.5) * 6, y + 40 + ro() * 90);
        tg.stroke();
      }
      og2.globalAlpha = 0.3;
      og2.setTransform(1, 0, 0, 1, 0, 0);
      og2.drawImage(tc, 0, 0);
      og2.globalAlpha = 1;
      og2.scale(ks, ks);
      og2.translate(-WIN.x0, -WIN.y0);
      // canyon: far wall, then the near rim
      for (const [alpha, lift, f, seed] of [[0.42, 70, 0.012, 2], [0.7, 18, 0.02, 9]] as const) {
        og2.fillStyle = `rgba(0,0,0,${alpha})`;
        og2.beginPath();
        og2.moveTo(WIN.x0 - 2, WIN.y1 + 2);
        for (let x = WIN.x0 - 2; x <= WIN.x1 + 2; x += 6) og2.lineTo(x, WIN.y1 - lift - fbm2(x * f, seed) * (lift * 0.9) - Math.abs(x - 380) * 0.1);
        og2.lineTo(WIN.x1 + 2, WIN.y1 + 2);
        og2.closePath();
        og2.fill();
      }
      outside = o;
    }
    // light shafts from the window: baked tiny and drawn large, so the edges come out soft
    {
      const ks = 1 / 6;
      const bw = Math.ceil((BEAM.x1 - BEAM.x0) * ks), bh = Math.ceil((BEAM.y1 - BEAM.y0) * ks);
      beams = ['255,236,200', '255,160,95', '165,195,255'].map((c) => {
        const b = makeCanvas(bw, bh);
        const bg3 = b.getContext('2d')!;
        bg3.scale(ks, ks);
        bg3.translate(-BEAM.x0, -BEAM.y0);
        bg3.globalCompositeOperation = 'lighter';
        // three shafts, one per pane column, fanning down-right
        const shafts: [number, number, number, number][] = [
          [WIN.x0 + 20, (WIN.x0 + WIN.x1) / 2 - 10, 560, 900],
          [(WIN.x0 + WIN.x1) / 2 + 10, WIN.x1 - 10, 930, 1200],
          [WIN.x0 + 60, WIN.x1 - 60, 700, 1060],
        ];
        shafts.forEach(([a, bb, c0, c1], i) => {
          const gr = bg3.createLinearGradient(0, WIN.y0, 0, DESK + 20);
          const k = i === 2 ? 0.22 : 0.4;
          gr.addColorStop(0, `rgba(${c},${k})`);
          gr.addColorStop(0.55, `rgba(${c},${k * 0.55})`);
          gr.addColorStop(1, `rgba(${c},0)`);
          bg3.fillStyle = gr;
          for (const inset of [0, 14, 28]) {
            bg3.beginPath();
            bg3.moveTo(a + inset, WIN.y0);
            bg3.lineTo(bb - inset, WIN.y0);
            bg3.lineTo(c1 - inset * 2, DESK + 20);
            bg3.lineTo(c0 + inset * 2, DESK + 20);
            bg3.closePath();
            bg3.fill();
          }
        });
        return b;
      });
    }
    // soil cutaway inside the jar
    const sw = JW, sh = DESK - SOIL;
    const sc2 = 2;
    const s = makeCanvas(sw * sc2, sh * sc2);
    const sg = s.getContext('2d')!;
    const img = sg.createImageData(sw * sc2, sh * sc2);
    for (let y = 0; y < sh * sc2; y++)
      for (let x = 0; x < sw * sc2; x++) {
        const n = fbm2(x * 0.02, y * 0.03, 3);
        const d = y / (sh * sc2);
        const strat = Math.sin((y + n * 20) * 0.08) * 0.5 + 0.5;
        const kk = 0.7 + strat * 0.15 + n * 0.25 - d * 0.2;
        const o = (y * sw * sc2 + x) * 4;
        img.data[o] = 66 * kk;
        img.data[o + 1] = 46 * kk;
        img.data[o + 2] = 32 * kk;
        img.data[o + 3] = 255;
      }
    sg.putImageData(img, 0, 0);
    sg.scale(sc2, sc2);
    const rs = seeded(9);
    for (let i = 0; i < 60; i++) {
      const v = 70 + rs() * 50;
      sg.fillStyle = `rgb(${v},${v - 6},${v - 12})`;
      sg.beginPath();
      sg.ellipse(rs() * sw, 8 + rs() * (sh - 10), 1.5 + rs() * 3, 1 + rs() * 2.2, rs() * 3, 0, TAU);
      sg.fill();
    }
    soilC = s;
    // silver veins that the dose will spread through the soil (revealed in order)
    const rv = seeded(44);
    veins = [];
    const mk = (x: number, y: number, a: number, L: number, w: number, lvl: number) => {
      const pts: Pt[] = [{ x, y }];
      for (let i = 0; i < 10; i++) {
        a += (rv() - 0.5) * 0.9;
        x = clamp(x + Math.cos(a) * (L / 10), JX - JW / 2 + 6, JX + JW / 2 - 6);
        y = clamp(y + Math.sin(a) * (L / 10), SOIL + 4, DESK - 6);
        pts.push({ x, y });
        if (lvl < 2 && i > 2 && rv() < 0.28) mk(x, y, a + (rv() < 0.5 ? -1 : 1) * (0.6 + rv() * 0.6), L * 0.5, w * 0.6, lvl + 1);
      }
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      veins.push({ pts, len, w });
    };
    for (let i = 0; i < 6; i++) mk(JX - 70 + i * 28 + (rv() - 0.5) * 10, SOIL + 3, Math.PI / 2 + (rv() - 0.5) * 1.2, 90 + rv() * 60, 2.4, 0);
    veinTotal = veins.reduce((s2, v) => s2 + v.len, 0);
  }
  stage.onResize(bake);
  bake();

  // ---------------------------------------------------------------- audio
  const hum = new Voice('sine', 98, { cutoff: 900 });

  // ---------------------------------------------------------------- DOM: the dose panel
  const panel = el('div', 'm2-dose');
  panel.innerHTML =
    `<div class="dk">Dose</div><div class="dn">Nothing yet</div>` +
    `<div class="dm"><i class="df"></i>${[0.2, 0.45, 0.7, 0.9].map((v) => `<b style="left:${v * 100}%"></b>`).join('')}</div>` +
    `<div class="dr"><span>Growth</span><em class="dg">—</em></div>` +
    `<div class="dr"><span>Its strength lasts</span><em class="ds">—</em></div>` +
    `<div class="dr"><span>The soil</span><em class="dso">alive</em></div>` +
    `<button class="btn silver dc" type="button" disabled>That’s enough</button>` +
    `<div class="dnote">You can’t take any back.</div>`;
  stage.root.appendChild(panel);
  const dnEl = panel.querySelector('.dn') as HTMLElement;
  const dfEl = panel.querySelector('.df') as HTMLElement;
  const dgEl = panel.querySelector('.dg') as HTMLElement;
  const dsEl = panel.querySelector('.ds') as HTMLElement;
  const dsoEl = panel.querySelector('.dso') as HTMLElement;
  const dcBtn = panel.querySelector('.dc') as HTMLButtonElement;
  panel.addEventListener('pointerdown', (e) => e.stopPropagation(), { signal: stage.ac.signal });
  dcBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    confirmDose();
  }, { signal: stage.ac.signal });
  const updatePanel = () => {
    const d = doseInfo(dose);
    dnEl.textContent = dose < 0.02 ? 'Nothing yet' : d.name;
    dfEl.style.width = `${Math.round(dose * 100)}%`;
    dgEl.textContent = dose < 0.02 ? '—' : d.growth;
    dsEl.textContent = dose < 0.02 ? '—' : d.strength;
    dsoEl.textContent = d.soil;
    dsoEl.className = `dso t${d.idx}`;
    dcBtn.disabled = dose < 0.08 || pouring;
  };

  // ---------------------------------------------------------------- actions
  function strikeAt(w: Pt) {
    if (phase !== 'crush' || !stage.live) return;
    let best: Piece | null = null, bd = 1e9;
    for (const p of pieces) {
      const d = Math.hypot(p.x - w.x, (p.y - w.y) * 1.4) - p.r;
      if (d < bd) (bd = d), (best = p);
    }
    pestle.tx = best ? best.x : w.x;
    pestle.ty = best ? best.y : w.y;
    pestle.strike = 1;
    if (!best || bd > 34) {
      sfx('debris', { volume: 0.25, pitch: 1.5 });
      return;
    }
    const p = best;
    pieces.splice(pieces.indexOf(p), 1);
    const kids = 2 + (Math.random() < 0.5 ? 1 : 0);
    const nr = p.r * 0.52;
    sfx('tungsten_chip', { volume: 0.9, pitch: 1.3 - p.r / 60 });
    sfx('metal_ring', { volume: 0.25, pitch: 1.6 });
    vibrate(18);
    shake.add(5 + p.r / 6);
    parts.burst(p.x, p.y, 14, { kind: 'spark', color: '230,250,255', speed: [120, 420], size: 6, drag: 3.5, g: 600, maxLife: [0.2, 0.5] });
    parts.burst(p.x, p.y, 8, { kind: 'shard', color: 'rgba(200,225,235,0.95)', speed: [60, 220], size: 4, g: 900, drag: 1.2, maxLife: [0.3, 0.6] });
    if (nr < 10) {
      grit += kids;
      parts.burst(p.x, p.y, 10, { kind: 'dust', color: '190,205,215', speed: [20, 70], size: 10, size1: 20, drag: 2, maxLife: [0.5, 0.9], alpha: 0.4, add: false });
    } else
      for (let i = 0; i < kids; i++) {
        const a = (i / kids) * TAU + Math.random();
        const q = mkPiece(p.x + Math.cos(a) * nr, p.y + Math.sin(a) * nr * 0.4, nr * (0.85 + Math.random() * 0.3), p.seed * 7 + i + 1);
        q.vx = Math.cos(a) * 90;
        q.vy = -60 - Math.random() * 60;
        pieces.push(q);
      }
    if (!pieces.length) {
      phase = 'grind';
      phaseT = 0;
      stage.call('Crushed', 'silver', 'Now grind it fine.');
    }
  }
  function grindBy(dAng: number) {
    if (phase !== 'grind' || !stage.live) return;
    grind = Math.min(1, grind + Math.abs(dAng) / (TAU * 5.5));
    grindAng += dAng;
    grindSfx -= Math.abs(dAng);
    if (grindSfx <= 0) {
      grindSfx = 1.4;
      sfx('grind', { volume: 0.6 });
    }
    if (Math.random() < Math.abs(dAng) * 2) parts.add({ kind: 'glow', x: MX + Math.cos(grindAng) * 50, y: MRIM + Math.sin(grindAng) * 12, vx: (Math.random() - 0.5) * 40, vy: -40 - Math.random() * 30, g: 120, size: 3, size1: 0, max: 0.6, color: '220,245,255' });
    if (grind >= 1) {
      phase = 'pour';
      phaseT = 0;
      sfx('shimmer', { volume: 0.7 });
      stage.call('Fine as ash', 'silver', 'It glitters like frost.');
    }
  }
  function confirmDose() {
    if (phase !== 'pour' || dose < 0.08 || pouring) return;
    phase = 'grow';
    phaseT = 0;
    panel.classList.remove('show');
    growDur = lerp(26, 14, dose);
    planMotes();
    sfx('tungsten_infuse', { volume: 0.8 });
    sfx('shimmer', { volume: 0.6 });
    stage.hideCall();
    stage.banner('Day 1', 'Three weeks at the window', 2400);
  }
  function catchMote(m: Mote) {
    m.caught = 0.0001;
    motesCaught++;
    // the leaf grows from the stem where the tip met the light
    leaves.push({ at: stem.length - 1, side: m.x < tip.x ? -1 : 1, len: 0.85 + Math.random() * 0.35, grow: 0, silver: dose });
    sfx('sparkle', { volume: 0.55, pitch: 0.9 + motesCaught * 0.03 });
    sfx('root_spark', { volume: 0.25 });
    vibrate(8);
    parts.burst(m.x, m.y, 12, { kind: 'glow', color: m.night ? '170,200,255' : '255,230,170', speed: [30, 140], size: 8, size1: 0, drag: 2.5, maxLife: [0.4, 0.8] });
  }

  // ---------------------------------------------------------------- input
  stage.canvas.addEventListener('pointerdown', (e) => {
    if (!stage.live) return;
    e.preventDefault();
    const s = stage.pos(e);
    const w = toWorld(s.x, s.y);
    stage.capture(e);
    if (phase === 'crush') strikeAt(w);
    else if (phase === 'grind') lastAng = Math.atan2((w.y - MRIM) * (MRX / MRY), w.x - MX);
    else if (phase === 'pour') pouring = true;
    else if (phase === 'grow') pointerSteer = w.x;
  }, { signal: stage.ac.signal });
  stage.canvas.addEventListener('pointermove', (e) => {
    if (!stage.live) return;
    const s = stage.pos(e);
    const w = toWorld(s.x, s.y);
    if (phase === 'crush') {
      pestle.tx = w.x;
      pestle.ty = Math.min(w.y, MRIM + 10);
    } else if (phase === 'grind' && lastAng !== null && e.buttons) {
      const a = Math.atan2((w.y - MRIM) * (MRX / MRY), w.x - MX);
      let d = a - lastAng;
      if (d > Math.PI) d -= TAU;
      if (d < -Math.PI) d += TAU;
      lastAng = a;
      grindBy(d);
    } else if (phase === 'grow' && (e.buttons || e.pointerType === 'mouse')) pointerSteer = w.x;
  }, { signal: stage.ac.signal });
  const up = () => {
    lastAng = null;
    if (pouring) pouring = false;
    if (touch) pointerSteer = null;
  };
  stage.canvas.addEventListener('pointerup', up, { signal: stage.ac.signal });
  stage.canvas.addEventListener('pointercancel', up, { signal: stage.ac.signal });
  stage.onKey(
    (e) => {
      const k = e.code;
      if (k === 'ArrowLeft' || k === 'KeyA') (keys.l = true), (pointerSteer = null), e.preventDefault();
      else if (k === 'ArrowRight' || k === 'KeyD') (keys.r = true), (pointerSteer = null), e.preventDefault();
      else if (k === 'Space' || k === 'Enter' || k === 'NumpadEnter') {
        e.preventDefault();
        if (e.repeat) return;
        keys.space = true;
        if (phase === 'crush') {
          const big = pieces.slice().sort((a, b) => b.r - a.r)[0];
          if (big) strikeAt({ x: big.x, y: big.y });
        } else if (phase === 'pour') pouring = true;
      } else if (k === 'KeyE' || k === 'KeyF') {
        e.preventDefault();
        if (phase === 'pour') confirmDose();
      }
    },
    (e) => {
      const k = e.code;
      if (k === 'ArrowLeft' || k === 'KeyA') keys.l = false;
      else if (k === 'ArrowRight' || k === 'KeyD') keys.r = false;
      else if (k === 'Space' || k === 'Enter' || k === 'NumpadEnter') {
        keys.space = false;
        if (phase === 'pour') pouring = false;
      }
    },
  );

  // ---------------------------------------------------------------- result plumbing
  let resolveFn!: (r: CultivationResult | Switch) => void;
  const promise = new Promise<CultivationResult | Switch>((r) => (resolveFn = r));
  const catchRatio = () => (MOTES ? motesCaught / MOTES : 0.6);
  function complete() {
    phase = 'end';
    hum.stop(1);
    const c = catchRatio();
    const d = doseInfo(dose);
    const grade = c >= 0.8 ? 3 : c >= 0.55 ? 2 : 1;
    const result: CultivationResult = {
      success: true,
      score: Math.round(c * 100 + dose * 40),
      seconds: Math.round(stage.playTime),
      tungstenDose: Math.round(dose * 100) / 100,
      bloomQuality: Math.round(clamp(0.4 + 0.45 * c + 0.15 * dose) * 100) / 100,
    };
    void stage
      .finish({
        title: 'The silver bloom',
        story: d.idx >= 3 ? 'The soil in the jar has gone completely still. The flower has never looked stronger.' : d.idx >= 1 ? 'The worms never came back up. The flower stands tall in the last of the light.' : 'Only a pinch, and still it grew like nothing you have ever seen.',
        stats: [['dose', d.name.toLowerCase()], ['leaves of light', `${motesCaught}/${MOTES}`], ['the soil', d.soil]],
        grade,
        gradeLabel: grade === 3 ? 'Every mote' : grade === 2 ? 'A steady hand' : 'It grew wild',
        tone: 'silver',
      })
      .then(() => resolveFn(result));
  }
  stage.onSkip(() => {
    if (stage.done) return;
    phase = 'end';
    hum.stop();
    const seconds = Math.round(stage.playTime);
    void stage.finish(null).then(() => resolveFn({ success: true, score: 0, seconds, skipped: true, tungstenDose: 0.5, bloomQuality: 0.6 }));
  });
  stage.onSwitch(() => {
    hum.stop();
    resolveFn(SWITCH);
  });
  stage.onStart(() => {
    stage.banner('The desk', 'Three fragments', 2000);
  });

  debugHook('__m2', {
    motes: () => motes.filter((m) => !m.caught && !m.missed).map((m) => ({ x: m.x, y: m.y })),
    state: () => ({ phase, phaseT, pouring, mortarLift, live: stage.live, pieces: pieces.length, grit, grind, dose, prog, motesCaught, motesSpawned, tip: { ...tip }, bloomOpen }),
    begin: () => stage.begin(),
    crushAll: () => {
      while (phase === 'crush' && pieces.length) strikeAt({ x: pieces[0].x, y: pieces[0].y });
    },
    grindAll: () => grindBy(TAU * 6),
    pourTo: (d: number) => ((dose = d), (dust = d), updatePanel()),
    confirm: () => confirmDose(),
    skipGrow: (p: number) => (prog = p),
    steer: (x: number) => (pointerSteer = x),
  });

  // ---------------------------------------------------------------- frame
  stage.run((dt, time) => {
    if (stage.started && dt > 0) phaseT += dt;
    // camera
    const f = fit(camRect());
    cam.x = damp(cam.x, f.x, 2.4, dt);
    cam.y = damp(cam.y, f.y, 2.4, dt);
    cam.s = damp(cam.s, f.s, 2.4, dt);

    // crush: falling pieces settle inside the bowl
    for (const p of pieces) {
      p.vy += 900 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.exp(-dt * 4);
      const floor = MRIM + 6 - Math.abs(p.x - MX) * 0.12;
      if (p.y > floor) (p.y = floor), (p.vy *= -0.25);
      p.x = clamp(p.x, MX - MRX + 30, MX + MRX - 30);
    }
    pestle.strike = Math.max(0, pestle.strike - dt * 5);
    if (phase === 'grind') {
      if (keys.space && stage.live) grindBy(dt * TAU * 1.05);
      pestle.tx = MX + Math.cos(grindAng) * 52;
      pestle.ty = MRIM + Math.sin(grindAng) * 12;
    }
    pestle.x = damp(pestle.x, pestle.tx, 18, dt);
    pestle.y = damp(pestle.y, pestle.ty, 18, dt);

    // pour
    mortarLift = damp(mortarLift, phase === 'pour' ? 1 : phase === 'crush' || phase === 'grind' ? 0 : 1.6, 3, dt);
    tilt = damp(tilt, phase === 'pour' ? (pouring ? 0.95 : 0.3) : phase === 'grow' || phase === 'bloom' || phase === 'end' ? 0 : 0, 6, dt);
    if (phase === 'pour') {
      if (pouring && stage.live && mortarLift > 0.85) {
        const before = dose;
        dose = Math.min(1, dose + dt * 0.17);
        dust = dose;
        pourSfx -= dt;
        if (pourSfx <= 0) {
          pourSfx = 0.45;
          sfx('tungsten_infuse', { volume: 0.35 });
        }
        for (const th of [0.2, 0.45, 0.7, 0.9]) if (before < th && dose >= th) {
          sfx('glitch', { volume: 0.15 + th * 0.2 });
          shake.add(2 + th * 4);
        }
        if (dose >= 1) pouring = false;
      }
      updatePanel();
      if (!panel.classList.contains('show') && phaseT > 0.9) panel.classList.add('show');
    }
    // worms flee the silver
    for (const w of worms) {
      w.t += dt;
      const fear = clamp((dose - 0.1) * 1.6);
      w.flee = damp(w.flee, fear, 1.2, dt);
      w.x += w.dir * dt * (5 + w.flee * 22);
      if (w.x < JX - JW / 2 + 14 || w.x > JX + JW / 2 - 14) w.dir *= -1;
      w.y = clamp(w.y + dt * w.flee * 10, SOIL + 20, DESK - 10);
    }

    // grow
    if (phase === 'grow' && stage.live) {
      prog = Math.min(1, prog + dt / growDur);
      const ty = lerp(SOIL, TOP_Y, Math.pow(prog, 0.85));
      // steering
      if (keys.l || keys.r) steerTarget = clamp(steerTarget + (keys.r ? 1 : -1) * dt * (240 + dose * 160), JX - 300, JX + 300);
      const sx = stage.stick().x;
      if (sx) steerTarget = clamp(steerTarget + sx * dt * 320, JX - 300, JX + 300);
      if (pointerSteer !== null) steerTarget = pointerSteer;
      const inJar = tip.y > JTOP + 10;
      const lim = inJar ? JW / 2 - 24 : 300;
      const target = clamp(steerTarget, JX - lim, JX + lim);
      const jitter = (stage.reduced ? 0.4 : 1) * dose * 44 * (Math.sin(time * 2.3) * 0.6 + Math.sin(time * 5.1 + 1) * 0.4);
      // a stem leans, it never lies flat: lateral speed is capped against the speed it climbs
      const maxV = maxLean();
      steerVel = damp(steerVel, clamp((target + jitter - steer) * lerp(3.2, 2.2, dose), -maxV, maxV), 7, dt);
      steer = clamp(steer + steerVel * dt, JX - lim, JX + lim);
      tip = { x: steer, y: ty };
      const last = stem[stem.length - 1];
      if (Math.hypot(tip.x - last.x, tip.y - last.y) > 7) stem.push({ ...tip });
      // the path of light reveals itself a little way ahead of the tip
      for (const m of motes) {
        if (!m.shown && m.y > tip.y - 210) {
          m.shown = 0.0001;
          motesSpawned++;
          const dayPh = (prog * GROW_DAYS) % 1;
          m.night = dayPh > 0.74 || dayPh < 0.06;
          sfx('shimmer', { volume: 0.12, pitch: 1.6 + motesSpawned * 0.04 });
        }
      }
      for (const m of motes) {
        if (!m.shown || m.caught || m.missed) continue;
        if (Math.hypot(m.x - tip.x, m.y - tip.y) < 26) catchMote(m);
        else if (tip.y < m.y - 30) {
          m.missed = 0.0001;
          sfx('ui_back', { volume: 0.15 });
        }
      }
      // the day counter
      const day = Math.min(GROW_DAYS, 1 + Math.floor(prog * GROW_DAYS));
      if (day !== lastDay) {
        lastDay = day;
        dayEl.textContent = `Day ${day}`;
        if (day > 1) sfx('page_turn', { volume: 0.12, pitch: 1.4 });
      }
      if (prog >= 1) {
        phase = 'bloom';
        phaseT = 0;
        stage.banner('Day 21', 'By sunset', 2400);
        sfx('bloom', { volume: 0.4, pitch: 0.7 });
      }
    }
    for (const m of motes) {
      if (m.caught) m.caught += dt;
      if (m.missed) m.missed += dt;
      if (m.shown) m.shown = Math.min(1, m.shown + dt * 2.2);
      m.ph += dt;
    }
    for (const lf of leaves) lf.grow = Math.min(1, lf.grow + dt * 1.6);
    if (phase === 'bloom') {
      bloomT += dt;
      bloomOpen = clamp((bloomT - 1.6) / 2.4);
      if (bloomT > 1.6 && bloomT - dt <= 1.6) {
        parts.add({ kind: 'ring', x: tip.x, y: tip.y - 40, size: 30, size1: 340, color: '225,215,255', max: 1.1 });
        parts.add({ kind: 'ring', x: tip.x, y: tip.y - 40, size: 20, size1: 220, color: '210,248,255', max: 0.8 });
        sfx('bloom_burst', { volume: 0.8 });
        sfx('shimmer', { volume: 0.8 });
        shake.add(5);
        vibrate([20, 40, 60]);
      }
      if (bloomT > 1.6 && Math.random() < dt * 30) parts.add({ kind: 'petal', x: tip.x + (Math.random() - 0.5) * 60, y: tip.y - 20, vx: (Math.random() - 0.5) * 80, vy: -40 - Math.random() * 60, g: 40, size: 5, max: 2.4, color: 'rgba(210,190,255,0.9)', vr: (Math.random() - 0.5) * 6 });
      if (bloomT > 5.4 && bloomT - dt <= 5.4) complete();
    }
    // hum: rises with growth
    if (stage.paused || !stage.started || stage.done) hum.level(0);
    else if (phase === 'grow' || phase === 'bloom') {
      hum.freq(98 + prog * 90 + dose * 30);
      hum.level(0.25 + 0.35 * prog, dose * 0.6);
    } else if (phase === 'pour') {
      hum.freq(80 + dose * 60);
      hum.level(dose * 0.4, dose);
    } else hum.level(0);
    dayEl.classList.toggle('show', phase === 'grow' && phaseT > 2.6);

    // coach
    if (stage.started && !stage.done) {
      let c = '';
      if (phase === 'crush') c = touch ? '<b>Tap the fragments</b> to crush them.' : '<b>Click the fragments</b> to crush them, or press <span class="key">Space</span>.';
      else if (phase === 'grind') c = touch ? '<b>Circle your finger</b> around the bowl to grind.' : '<b>Drag in circles</b> around the bowl, or hold <span class="key">Space</span>.';
      else if (phase === 'pour') c = dose < 0.02 ? (touch ? '<b>Press and hold</b> to pour the dust into the soil.' : '<b>Hold</b> the mouse button or <span class="key">Space</span> to pour.') : pouring ? 'Pouring… let go to stop.' : 'Pour more, or choose <b>That’s enough</b>.';
      else if (phase === 'grow') c = touch ? '<b>Drag</b> to lead the stem into the motes of light.' : '<b>Move the mouse</b> (or <span class="key">←</span><span class="key">→</span>) to lead the stem into the light.';
      stage.coach(c);
    }

    shake.update(dt);
    parts.update(dt);
    draw(time, dt);
  });

  // a day counter (DOM) during growth
  const dayEl = el('div', 'm2-daycount', 'Day 1');
  stage.root.appendChild(dayEl);
  let lastDay = 1;

  // ---------------------------------------------------------------- drawing
  const sunAt = () => {
    // time of day at the window. Before the growth: afternoon. During: days cycle. Bloom: sunset.
    if (phase === 'grow') {
      const d = (prog * GROW_DAYS) % 1; // 0 = morning
      return d;
    }
    if (phase === 'bloom' || phase === 'end') return 0.62 + clamp(bloomT / 4) * 0.08;
    return 0.42;
  };
  const skyCols = (d: number) => {
    // d: 0 morning .. 0.5 midday .. 0.7 sunset .. 0.85 night .. 1 dawn
    const key: [number, number[], number[]][] = [
      [0, [120, 150, 190], [240, 200, 160]],
      [0.3, [80, 140, 205], [190, 220, 240]],
      [0.55, [90, 130, 190], [236, 196, 150]],
      [0.68, [70, 60, 110], [255, 140, 90]],
      [0.8, [12, 16, 34], [30, 34, 60]],
      [0.95, [16, 20, 40], [60, 60, 90]],
      [1, [120, 150, 190], [240, 200, 160]],
    ];
    let a = key[0], b = key[key.length - 1];
    for (let i = 0; i < key.length - 1; i++) if (d >= key[i][0] && d <= key[i + 1][0]) (a = key[i]), (b = key[i + 1]);
    const k = (d - a[0]) / Math.max(0.001, b[0] - a[0]);
    const m = (x: number[], y: number[]) => x.map((v, i) => Math.round(lerp(v, y[i], k)));
    return { top: m(a[1], b[1]), hor: m(a[2], b[2]), light: d < 0.72 ? clamp(Math.sin(clamp(d / 0.72) * Math.PI) * 1.2) : 0 };
  };
  const rgb = (c: number[], a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

  function draw(time: number, dt: number) {
    // beyond the baked room (tall phone screens see above the ceiling line and below the desk): continue its colours
    {
      const t0 = toScreen(0, 0).y, t1 = toScreen(0, 900).y;
      const bgG = ctx.createLinearGradient(0, t0, 0, t1);
      bgG.addColorStop(0, '#2a2420');
      bgG.addColorStop(DESK / 900 - 0.001, '#3b322a');
      bgG.addColorStop(DESK / 900, '#4a3424');
      bgG.addColorStop(1, '#22170f');
      ctx.fillStyle = bgG;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.save();
    ctx.translate(W / 2 + shake.x, H / 2 + shake.y);
    ctx.scale(cam.s, cam.s);
    ctx.translate(-cam.x, -cam.y);
    const d = sunAt();
    const sky = skyCols(d);
    const sunset = phase === 'bloom' || phase === 'end' ? clamp(bloomT / 3) : 0;
    // outside the window
    const og = ctx.createLinearGradient(0, WIN.y0, 0, WIN.y1);
    og.addColorStop(0, rgb(sky.top));
    og.addColorStop(1, rgb(sky.hor));
    const arc = d < 0.75 ? d / 0.75 : (d - 0.75) / 0.25;
    const isSun = d < 0.75;
    const bx = lerp(WIN.x1 + 40, WIN.x0 - 40, arc), by = WIN.y1 - Math.sin(arc * Math.PI) * 330;
    // the room
    if (wall) ctx.drawImage(wall, 0, 0, 1600, 900);
    // cut the window out of the wall (the wall bake covers it; redraw the glass over it)
    ctx.save();
    ctx.beginPath();
    ctx.rect(WIN.x0, WIN.y0, WIN.x1 - WIN.x0, WIN.y1 - WIN.y0);
    ctx.clip();
    ctx.fillStyle = og;
    ctx.fillRect(WIN.x0, WIN.y0, WIN.x1 - WIN.x0, WIN.y1 - WIN.y0);
    if (sky.light < 0.25) {
      const r = seeded(3);
      for (let i = 0; i < 60; i++) {
        const tw = 0.6 + 0.4 * Math.sin(time * (1 + r() * 2) + i);
        ctx.fillStyle = `rgba(235,240,255,${0.75 * (1 - sky.light * 4) * tw})`;
        const z = r() < 0.15 ? 2.4 : 1.4;
        ctx.fillRect(WIN.x0 + r() * (WIN.x1 - WIN.x0), WIN.y0 + r() * 300, z, z);
      }
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = isSun ? 0.8 : 0.4;
    ctx.drawImage(glow(isSun ? (d > 0.55 ? '255,160,100' : '255,236,200') : '190,210,255', 128), bx - 140, by - 140, 280, 280);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = isSun ? (d > 0.58 ? '#ffc38a' : '#fff4dc') : '#e8eeff';
    ctx.beginPath();
    ctx.arc(bx, by, isSun ? 22 : 16, 0, TAU);
    ctx.fill();
    if (outside) ctx.drawImage(outside, WIN.x0, WIN.y0, WIN.x1 - WIN.x0, WIN.y1 - WIN.y0);
    ctx.restore();
    // window frame, mullions, curtains, sill, glowing moss
    ctx.fillStyle = '#4b3524';
    ctx.fillRect(WIN.x0 - 18, WIN.y0 - 18, WIN.x1 - WIN.x0 + 36, 18);
    ctx.fillRect(WIN.x0 - 18, WIN.y0, 18, WIN.y1 - WIN.y0);
    ctx.fillRect(WIN.x1, WIN.y0, 18, WIN.y1 - WIN.y0);
    ctx.fillRect((WIN.x0 + WIN.x1) / 2 - 6, WIN.y0, 12, WIN.y1 - WIN.y0);
    ctx.fillRect(WIN.x0, (WIN.y0 + WIN.y1) / 2 - 5, WIN.x1 - WIN.x0, 10);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.beginPath();
    ctx.moveTo(WIN.x0 + 30, WIN.y0);
    ctx.lineTo(WIN.x0 + 90, WIN.y0);
    ctx.lineTo(WIN.x0 + 10, WIN.y1);
    ctx.lineTo(WIN.x0, WIN.y1 - 40);
    ctx.fill();
    for (const side of [-1, 1]) {
      const cx = side < 0 ? WIN.x0 - 40 : WIN.x1 + 40;
      const cg = ctx.createLinearGradient(cx - 40, 0, cx + 40, 0);
      cg.addColorStop(0, '#5a2f3a');
      cg.addColorStop(0.5, '#7a4252');
      cg.addColorStop(1, '#4a2530');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.moveTo(cx - 42, WIN.y0 - 30);
      ctx.lineTo(cx + 42, WIN.y0 - 30);
      for (let y = WIN.y0; y <= WIN.y1 + 20; y += 20) ctx.lineTo(cx + 42 - side * Math.sin(y * 0.02 + time * 0.6) * 4 - (side > 0 ? 0 : 20), y);
      ctx.lineTo(cx - 42 + (side > 0 ? 20 : 0), WIN.y1 + 20);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#5c4230';
    ctx.fillRect(WIN.x0 - 34, WIN.y1, WIN.x1 - WIN.x0 + 68, 26);
    ctx.fillStyle = 'rgba(255,220,180,0.15)';
    ctx.fillRect(WIN.x0 - 34, WIN.y1, WIN.x1 - WIN.x0 + 68, 2);
    const mossGlow = 0.4 + 0.6 * clamp(1 - sky.light);
    for (let i = 0; i < 18; i++) {
      const x = WIN.x0 + 6 + i * 25 + Math.sin(i * 3.7) * 8;
      ctx.fillStyle = `rgba(110,200,230,${0.45 + 0.3 * mossGlow})`;
      ctx.beginPath();
      ctx.ellipse(x, WIN.y1 + 1, 12 + (i % 3) * 3, 6, 0, Math.PI, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.25 * mossGlow;
    ctx.drawImage(glow('127,220,240', 64), WIN.x0 - 40, WIN.y1 - 60, WIN.x1 - WIN.x0 + 80, 110);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // the window beam: light falling across toward the jar (soft baked shafts, day/dusk/moon crossfaded)
    const warm = Math.max(sunset, d > 0.5 && d < 0.78 ? clamp((d - 0.5) / 0.18) : 0);
    const moon = clamp((0.25 - sky.light) * 4);
    const beamA = Math.max(0.12 * moon, 0.2 + 0.5 * sky.light) * (phase === 'grow' || phase === 'bloom' ? 1.15 : 1);
    const col = moon > 0.5 ? '170,200,255' : warm > 0.4 ? '255,170,110' : '255,236,200';
    if (beams) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const wts = [(1 - warm) * (1 - moon), warm * (1 - moon), moon];
      beams.forEach((b, i) => {
        if (wts[i] < 0.01) return;
        ctx.globalAlpha = clamp(beamA * wts[i]);
        ctx.drawImage(b, BEAM.x0, BEAM.y0, BEAM.x1 - BEAM.x0, BEAM.y1 - BEAM.y0);
      });
      // floating dust in the beam
      for (let i = 0; i < 26; i++) {
        const u2 = ((i * 0.137 + time * 0.012) % 1);
        const v = ((i * 0.611 + Math.sin(time * 0.2 + i) * 0.05) % 1);
        const x = lerp(lerp(WIN.x0 + 20, WIN.x1 - 10, v), lerp(560, 1200, v), u2);
        const y = lerp(WIN.y0, DESK, u2);
        ctx.globalAlpha = beamA * 0.7;
        ctx.drawImage(glow(col, 16), x - 3, y - 3, 6, 6);
      }
      ctx.restore();
    }

    drawCandle(time);
    drawJar(time);
    drawMortar(time, dt);
    drawPlant(time);
    parts.draw(ctx);
    ctx.restore();

    // dusk / night tint over everything
    nightK = phase === 'grow' || phase === 'bloom' || phase === 'end' ? 1 - sky.light : 0;
    if (phase === 'grow' || phase === 'bloom' || phase === 'end') {
      const night = 1 - sky.light;
      if (night > 0.02) {
        ctx.fillStyle = `rgba(8,12,30,${night * 0.45})`;
        ctx.fillRect(0, 0, W, H);
      }
      if (sunset > 0) {
        ctx.globalCompositeOperation = 'soft-light';
        ctx.fillStyle = `rgba(255,130,70,${0.45 * sunset})`;
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    {
      const f = toScreen(CANDLE.x, CANDLE.y - 74);
      const fl = flick(time);
      const r = 340 * cam.s * fl;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.2 + 0.25 * nightK;
      ctx.drawImage(glow('255,170,90', 128), f.x - r, f.y - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }

  // a candle on the desk between the jar and the mortar
  const CANDLE = { x: 1088, y: DESK - 14 };
  let nightK = 0;
  const flick = (t: number) => (stage.reduced ? 1 : 0.92 + 0.05 * Math.sin(t * 13) + 0.04 * Math.sin(t * 7.3 + 1) + 0.02 * Math.sin(t * 23));
  function drawCandle(time: number) {
    const { x, y } = CANDLE;
    const fl = flick(time);
    // warm pool on the wall and desk
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.28 * fl;
    ctx.drawImage(glow('255,160,80', 128), x - 260, y - 330, 520, 520);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // brass dish
    ctx.fillStyle = '#7a5a2c';
    ctx.beginPath();
    ctx.ellipse(x, y + 4, 38, 9, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#b08a48';
    ctx.beginPath();
    ctx.ellipse(x, y + 1, 34, 7, 0, 0, TAU);
    ctx.fill();
    // wax
    const cg = ctx.createLinearGradient(x - 13, 0, x + 13, 0);
    cg.addColorStop(0, '#cdb894');
    cg.addColorStop(0.4, '#f3e6c8');
    cg.addColorStop(1, '#a8916c');
    ctx.fillStyle = cg;
    ctx.fillRect(x - 13, y - 58, 26, 58);
    ctx.fillStyle = '#fff6df';
    ctx.beginPath();
    ctx.ellipse(x, y - 58, 13, 4, 0, 0, TAU);
    ctx.fill();
    // a drip
    ctx.fillStyle = '#efe0bf';
    ctx.beginPath();
    ctx.moveTo(x + 6, y - 58);
    ctx.quadraticCurveTo(x + 12, y - 40, x + 9, y - 30);
    ctx.quadraticCurveTo(x + 5, y - 36, x + 4, y - 58);
    ctx.fill();
    // wick + flame
    ctx.strokeStyle = '#2a2018';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - 58);
    ctx.lineTo(x + 1, y - 64);
    ctx.stroke();
    const sway = stage.reduced ? 0 : Math.sin(time * 3.1) * 1.5 + Math.sin(time * 8.7) * 0.8;
    const fh = 22 * fl;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(glow('255,180,90', 64), x - 30, y - 64 - fh * 0.7 - 30, 60, 60);
    ctx.globalCompositeOperation = 'source-over';
    const fg = ctx.createLinearGradient(0, y - 64 - fh, 0, y - 60);
    fg.addColorStop(0, 'rgba(255,240,200,0.95)');
    fg.addColorStop(0.5, 'rgba(255,200,110,0.95)');
    fg.addColorStop(1, 'rgba(255,120,60,0.6)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(x, y - 60);
    ctx.bezierCurveTo(x - 8, y - 64, x - 5, y - 64 - fh * 0.6, x + sway, y - 64 - fh);
    ctx.bezierCurveTo(x + 5, y - 64 - fh * 0.6, x + 8, y - 64, x, y - 60);
    ctx.fill();
  }

  function drawJar(time: number) {
    const x0 = JX - JW / 2, x1 = JX + JW / 2;
    // back glass
    ctx.fillStyle = 'rgba(180,220,230,0.06)';
    ctx.fillRect(x0, JTOP, JW, DESK - JTOP);
    // soil
    if (soilC) {
      ctx.drawImage(soilC, x0, SOIL, JW, DESK - SOIL);
      // the dose tints the soil cold and still
      if (dust > 0) {
        ctx.fillStyle = `rgba(150,170,190,${dust * 0.28})`;
        ctx.fillRect(x0, SOIL, JW, DESK - SOIL);
      }
    }
    // worms
    for (const w of worms) {
      const a = clamp(1 - w.flee * 0.85);
      ctx.strokeStyle = `rgba(196,120,120,${0.85 * a})`;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let k = 0; k < 7; k++) {
        const xx = w.x - k * 4 * w.dir;
        const yy = w.y + Math.sin(w.t * (3 + w.flee * 6) + k * 0.9) * 2.5;
        k ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
      }
      ctx.stroke();
    }
    // silver veins spreading with the dose
    if (dust > 0) {
      let budget = Math.min(1, dust * 1.1) * veinTotal;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, SOIL, JW, DESK - SOIL);
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const pulse = 0.75 + 0.25 * Math.sin(time * 3);
      for (const v of veins) {
        if (budget <= 0) break;
        for (const [wd, a] of [[v.w * 3.5, 0.12], [v.w, 0.85]] as const) {
          ctx.strokeStyle = `rgba(200,245,255,${a * pulse})`;
          ctx.lineWidth = wd;
          ctx.beginPath();
          let acc = 0;
          ctx.moveTo(v.pts[0].x, v.pts[0].y);
          for (let i = 1; i < v.pts.length; i++) {
            const p0 = v.pts[i - 1], p1 = v.pts[i];
            const sl = Math.hypot(p1.x - p0.x, p1.y - p0.y);
            if (acc + sl > budget) {
              const f = (budget - acc) / sl;
              ctx.lineTo(lerp(p0.x, p1.x, f), lerp(p0.y, p1.y, f));
              break;
            }
            ctx.lineTo(p1.x, p1.y);
            acc += sl;
          }
          ctx.stroke();
        }
        budget -= v.len;
      }
      ctx.restore();
      // glittering dust on the surface
      ctx.fillStyle = `rgba(225,245,255,${0.4 + dust * 0.5})`;
      ctx.fillRect(x0 + 4, SOIL - 2, JW - 8, 3 + dust * 4);
    }
    // front glass: rim, highlights, thickness
    ctx.strokeStyle = 'rgba(200,235,245,0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x0, JTOP - 6);
    ctx.lineTo(x0, DESK - 8);
    ctx.quadraticCurveTo(x0, DESK, x0 + 10, DESK);
    ctx.lineTo(x1 - 10, DESK);
    ctx.quadraticCurveTo(x1, DESK, x1, DESK - 8);
    ctx.lineTo(x1, JTOP - 6);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(JX, JTOP - 6, JW / 2, 10, 0, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(x0 + 12, JTOP + 10, 9, DESK - JTOP - 30);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x1 - 30, JTOP + 20, 5, DESK - JTOP - 50);
    // shadow on the desk
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(JX + 20, DESK + 4, JW / 2 + 20, 8, 0, 0, TAU);
    ctx.fill();
  }

  function drawMortar(time: number, dt: number) {
    // the mortar rises off the desk and tips over the jar for the pour
    const lift = clamp(mortarLift);
    if (mortarLift > 1.5) return;
    const mx = lerp(MX, JX + 170, lift), my = lerp(MRIM, JTOP - 70, lift);
    const fade = clamp(1.6 - mortarLift) / 0.6;
    ctx.save();
    ctx.globalAlpha = clamp(fade);
    ctx.translate(mx, my);
    ctx.rotate(-tilt);
    // bowl body
    const bg = ctx.createLinearGradient(-MRX, 0, MRX, 0);
    bg.addColorStop(0, '#3e3d3b');
    bg.addColorStop(0.45, '#77736c');
    bg.addColorStop(1, '#2e2d2b');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(-MRX, 0);
    ctx.bezierCurveTo(-MRX, 70, -MRX * 0.5, 92, 0, 92);
    ctx.bezierCurveTo(MRX * 0.5, 92, MRX, 70, MRX, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2a2826';
    ctx.fillRect(-46, 86, 92, 14);
    // inner opening
    ctx.fillStyle = '#1b1a19';
    ctx.beginPath();
    ctx.ellipse(0, 0, MRX, MRY, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#8a857c';
    ctx.lineWidth = 3;
    ctx.stroke();
    // contents: grit becoming bright dust
    const fill = phase === 'crush' ? Math.min(1, grit / 8) : phase === 'grind' ? 1 : phase === 'pour' ? 1 - dose : 0;
    if (fill > 0.01) {
      const bright = phase === 'grind' ? grind : phase === 'crush' ? 0 : 1;
      const col = `rgb(${Math.round(lerp(70, 215, bright))},${Math.round(lerp(72, 232, bright))},${Math.round(lerp(78, 242, bright))})`;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(0, 6, MRX * 0.72 * (0.5 + 0.5 * fill), MRY * 0.6 * (0.5 + 0.5 * fill), 0, 0, TAU);
      ctx.fill();
      if (bright < 1 && phase !== 'pour') {
        const r = seeded(4);
        ctx.fillStyle = 'rgba(30,32,36,0.8)';
        for (let i = 0; i < 22 * (1 - bright); i++) ctx.fillRect((r() - 0.5) * MRX * 1.1, (r() - 0.5) * MRY * 0.8 + 4, 3 + r() * 4, 2 + r() * 3);
      }
      if (bright > 0.3) {
        ctx.globalCompositeOperation = 'lighter';
        const r = seeded(Math.floor(time * 8));
        for (let i = 0; i < 6 * bright; i++) {
          ctx.globalAlpha = 0.6 * clamp(fade);
          ctx.drawImage(glow('220,245,255', 16), (r() - 0.5) * MRX, (r() - 0.5) * MRY * 0.6, 8, 8);
        }
        ctx.globalAlpha = clamp(fade);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    ctx.restore();
    // the fragments
    if (phase === 'crush') {
      for (const p of pieces) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = '#5d6a70';
        ctx.beginPath();
        p.verts.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
        ctx.closePath();
        ctx.fill();
        // facets
        ctx.fillStyle = 'rgba(220,245,255,0.55)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(p.verts[0].x, p.verts[0].y);
        ctx.lineTo(p.verts[1].x, p.verts[1].y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        const n = p.verts.length;
        ctx.lineTo(p.verts[Math.floor(n / 2)].x, p.verts[Math.floor(n / 2)].y);
        ctx.lineTo(p.verts[Math.floor(n / 2) + 1].x, p.verts[Math.floor(n / 2) + 1].y);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(165,243,252,0.6)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        p.verts.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.25 + 0.1 * Math.sin(time * 3 + p.seed);
        ctx.drawImage(glow('165,243,252', 64), p.x - p.r * 1.8, p.y - p.r * 1.8, p.r * 3.6, p.r * 3.6);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    // pestle
    if (phase === 'crush' || phase === 'grind') {
      const k = pestle.strike;
      const hx = pestle.x, hy = pestle.y - (phase === 'crush' ? (1 - k) * 34 : 0);
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(phase === 'grind' ? Math.sin(grindAng) * 0.12 - 0.35 : -0.35 + k * 0.2);
      const pg = ctx.createLinearGradient(-14, 0, 14, 0);
      pg.addColorStop(0, '#4c4944');
      pg.addColorStop(0.5, '#8c877e');
      pg.addColorStop(1, '#3a3834');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.moveTo(-15, 0);
      ctx.quadraticCurveTo(-16, 14, 0, 16);
      ctx.quadraticCurveTo(16, 14, 15, 0);
      ctx.lineTo(8, -150);
      ctx.quadraticCurveTo(0, -160, -8, -150);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // the pour stream
    if (phase === 'pour' && pouring && mortarLift > 0.85) {
      const lx = mx - Math.cos(tilt) * MRX * 0.95, ly = my + Math.sin(tilt) * MRX * 0.95 - 4;
      for (let i = 0; i < 4; i++) parts.add({ kind: 'glow', x: lx + (Math.random() - 0.5) * 8, y: ly, vx: -20 + (Math.random() - 0.5) * 30, vy: 40 + Math.random() * 40, g: 900, size: 3.5, size1: 2, max: 0.45, color: '225,245,255', alpha: 0.9 });
      ctx.strokeStyle = 'rgba(225,245,255,0.55)';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.quadraticCurveTo(lx - 20, ly + 60, JX + 40, SOIL);
      ctx.stroke();
      if (Math.random() < 0.6) parts.add({ kind: 'spark', x: JX + 40 + (Math.random() - 0.5) * 40, y: SOIL - 2, vx: (Math.random() - 0.5) * 120, vy: -80 - Math.random() * 80, g: 600, size: 4, max: 0.4, color: '220,250,255' });
    }
    void dt;
  }

  function drawPlant(time: number) {
    if (stem.length < 2 && phase !== 'grow') return;
    const silverA = clamp(0.25 + dose * 0.9);
    // stem
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const sway = (i: number) => (stage.reduced ? 0 : Math.sin(time * 1.2 + i * 0.05) * (i / stem.length) * 3);
    const pts = stem.map((p, i) => ({ x: p.x + sway(i), y: p.y }));
    pts.push({ x: tip.x + sway(stem.length), y: tip.y });
    const n = pts.length;
    // a smooth curve through the midpoints, tapering from base to tip
    const seg = (i: number) => {
      const a = pts[i - 1], b = pts[i], c = pts[Math.min(n - 1, i + 1)];
      const m0 = i === 1 ? a : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const m1 = i === n - 1 ? b : { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
      ctx.moveTo(m0.x, m0.y);
      ctx.quadraticCurveTo(b.x, b.y, m1.x, m1.y);
    };
    for (const [col, wMul, comp] of [['#2f5a2a', 1.35, 'source-over'], ['#5c9a4e', 1, 'source-over']] as const) {
      ctx.strokeStyle = col;
      ctx.globalCompositeOperation = comp;
      for (let i = 1; i < n; i++) {
        ctx.lineWidth = lerp(7.5, 3, i / n) * wMul;
        ctx.beginPath();
        seg(i);
        ctx.stroke();
      }
    }
    // the silver thread inside it, like a vein
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(210,248,255,${silverA})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 1; i < n; i++) seg(i);
    ctx.stroke();
    ctx.restore();
    // leaves
    for (const lf of leaves) {
      const p = stem[Math.min(lf.at, stem.length - 1)];
      if (!p) continue;
      const L = 46 * lf.len * lf.grow;
      const ang = lf.side < 0 ? Math.PI + 0.5 : -0.5;
      drawLeaf(p.x + sway(lf.at), p.y, ang + Math.sin(time * 1.4 + lf.at) * 0.05, L, L * 0.36, lf.silver);
    }
    // small natural leaves every so often along the stem
    for (let i = 14; i < stem.length; i += 16) {
      const p = stem[i];
      drawLeaf(p.x + sway(i), p.y, (i / 16) % 2 ? Math.PI + 0.8 : -0.8, 20, 7, dose * 0.5);
    }
    // the tip
    if (phase === 'grow') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.6;
      ctx.drawImage(glow('210,248,255', 64), tip.x - 26, tip.y - 26, 52, 52);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      // steering guide
      const gx = clamp(steerTarget, JX - 300, JX + 300);
      ctx.strokeStyle = 'rgba(165,243,252,0.25)';
      ctx.setLineDash([4, 8]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.lineTo(gx, tip.y - 70);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // motes
    ctx.globalCompositeOperation = 'lighter';
    for (const m of motes) {
      if (!m.shown) continue;
      let a = m.shown, s = 0.6 + 0.4 * m.shown;
      if (m.caught) (a = clamp(1 - m.caught * 2)), (s = 1 + m.caught * 3);
      if (m.missed) (a = clamp(1 - m.missed * 1.5)), (s = 1 - m.missed * 0.5);
      if (a <= 0) continue;
      const bob = Math.sin(m.ph * 2) * 4;
      const z = (22 + Math.sin(m.ph * 5) * 3) * s;
      ctx.globalAlpha = a;
      ctx.drawImage(glow(m.night ? '170,200,255' : '255,226,160', 64, 0.15), m.x - z, m.y + bob - z, z * 2, z * 2);
      ctx.globalAlpha = a * 0.9;
      ctx.drawImage(glow('255,255,255', 32), m.x - 5, m.y + bob - 5, 10, 10);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // the bloom
    if (phase === 'bloom' || phase === 'end') {
      const bud = clamp(bloomT / 1.6);
      const sz = lerp(28, 150, bloomOpen) * (0.6 + 0.4 * bud);
      if (bloomOpen > 0.05) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.6 * bloomOpen;
        ctx.drawImage(glow('225,215,255', 128), tip.x - sz * 1.6, tip.y - sz * 1.6, sz * 3.2, sz * 3.2);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.globalAlpha = 1 - clamp((bloomOpen - 0.5) * 3);
      ctx.drawImage(bloomSprite('violet', 'bud', true, 128), tip.x - sz / 2, tip.y - sz * 0.8, sz, sz);
      ctx.globalAlpha = clamp((bloomOpen - 0.35) * 2.5);
      ctx.save();
      ctx.translate(tip.x, tip.y - sz * 0.3);
      ctx.rotate(Math.sin(time * 0.8) * 0.04);
      ctx.drawImage(bloomSprite('violet', 'bloom', true, 256), -sz / 2, -sz / 2, sz, sz);
      ctx.restore();
      ctx.globalAlpha = 1;
    }
  }
  function drawLeaf(x: number, y: number, ang: number, L: number, Wd: number, silver: number) {
    if (L < 1) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const c0 = [Math.round(lerp(78, 150, silver)), Math.round(lerp(150, 190, silver)), Math.round(lerp(84, 196, silver))];
    const g = ctx.createLinearGradient(0, 0, L, 0);
    g.addColorStop(0, `rgb(${c0.map((v) => v * 0.7).join(',')})`);
    g.addColorStop(1, `rgb(${c0.join(',')})`);
    ctx.fillStyle = g;
    const st = L * 0.22;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(st, 0);
    ctx.bezierCurveTo(st - Wd * 0.25, -Wd * 1.05, L * 0.62, -Wd * 1.15, L, 0);
    ctx.bezierCurveTo(L * 0.62, Wd * 1.05, st - Wd * 0.25, Wd * 0.95, st, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = `rgba(220,250,255,${0.25 + silver * 0.5})`;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(st, 0);
    ctx.lineTo(L * 0.92, 0);
    ctx.stroke();
    ctx.restore();
  }

  return promise;
}
