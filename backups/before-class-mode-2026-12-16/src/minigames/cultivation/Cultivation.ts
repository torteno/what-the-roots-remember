// CULTIVATION — the desk. 'natural' (Ch. I): tend a violet flower; three weeks pass; it barely grows.
// 'tungsten' (Ch. III): grind a fragment, choose a dose (faster/stronger vs. a silvering stem and sickening
// soil), tend through growth stages with timing taps, and watch a silver bloom open by sunset.
import type { CultivationResult } from '../types';
import { glow, Particles, Shake } from '../shared/fx';
import { Shell } from '../shared/Shell';
import { clamp, debugHook, easeOutBack, el, isCoarse, lerp, makeCanvas, seeded, sfx, smooth, TAU, vibrate } from '../shared/util';

type Step = 'water' | 'wait' | 'wilt' | 'grind' | 'dose' | 'tend' | 'bloom' | 'done';
interface Need { kind: 'water' | 'light'; t: number; x: number; y: number; res?: 'ok' | 'perfect' | 'miss' | 'early'; out: number }

const NEED_CLOSE = 1.6, NEED_A = 1.05, NEED_B = 1.75, NEED_END = 2.0;

const mixHex = (a: string, b: string, t: number) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
};

function doseInfo(d: number) {
  const idx = d < 0.2 ? 0 : d < 0.45 ? 1 : d < 0.7 ? 2 : d < 0.9 ? 3 : 4;
  return {
    name: ['A pinch', 'A measure', 'A heavy measure', 'Most of it', 'All of it'][idx],
    grow: ['~ two weeks', '~ four days', '~ a day', '~ hours', '~ minutes'][idx],
    strength: ['a few hours', 'half a day', 'nearly a day', 'a full day', 'more than a day?'][idx],
    soil: ['healthy', 'tired', 'sickening', 'dying', 'dead'][idx],
    idx,
  };
}

export function runCultivation(opts: { mode: 'natural' | 'tungsten' }): Promise<CultivationResult> {
  const natural = opts.mode === 'natural';
  const touch = isCoarse();
  const holdWord = touch ? 'Hold' : 'Hold <span class="key">Space</span> or the button';
  const shell = new Shell(
    natural
      ? { chapter: 'Chapter I · The Morning Light', title: 'Three Weeks', instruction: `${holdWord} to water the violet flower. Let go when the soil reaches the band.` }
      : { chapter: 'Chapter III · Three Weeks', title: 'Silver Cultivation', instruction: touch ? 'Grind the tungsten: <b>circle</b> your finger in the mortar (or tap fast).' : 'Grind the tungsten: drag in <b>circles</b> inside the mortar (or tap <span class="key">Space</span> fast).', tone: 'silver' },
  );
  const { ctx } = shell;
  const parts = new Particles();
  const shake = new Shake();
  shake.enabled = !shell.reduced;

  // ---------------- state ----------------
  let step: Step = natural ? 'water' : 'grind';
  let W = 0, H = 0;
  let moisture = 0.18, holding = false, careScore = 0, waterings = 0;
  let day = 1, dayFrac = 0.3; // natural time-lapse
  let g = natural ? 0.18 : 0, open = 0, droop = natural ? 0.12 : 0;
  let grind = 0, grindAng: number | null = null, grindAcc = 0, pestle = { x: 0, y: 0 };
  let dose = 0.35, doseShown = 0.35;
  let tendT = 0, tendDur = 26, needs: Need[] = [], needTimes: number[] = [], needsHit = 0, needsTotal = 0, droopPulse = 0;
  let bloomT = 0;
  let sceneFade = 1; // tungsten: crossfade mortar → pot
  let finished = false;
  let sunset = 0;
  const rnd = seeded(5);

  // ---------------- DOM ----------------
  const holdBtn = el('button', 'btn primary big cv-holdbtn', '<span class="fill"></span><span class="lb">Hold to water</span>');
  holdBtn.type = 'button';
  const holdFill = holdBtn.querySelector('.fill') as HTMLElement;
  const holdLb = holdBtn.querySelector('.lb') as HTMLElement;
  const dayEl = el('div', 'cv-day', '<div class="big">Day 1</div><div class="tally"></div>');
  const steps = el('div', 'cv-steps', natural ? '' : '<span data-s="0">Grind</span><i></i><span data-s="1">Dose</span><i></i><span data-s="2">Sprout</span><i></i><span data-s="3">Bud</span><i></i><span data-s="4">Bloom</span>');
  const panel = el('div', 'cv-panel panel silver');
  panel.innerHTML = `
    <div class="hd"><span class="t">DOSE OF TUNGSTEN</span><span class="v">A measure</span></div>
    <input class="cv-range" type="range" min="5" max="100" step="1" value="35" aria-label="Tungsten dose" />
    <div class="cv-ends"><span>a pinch</span><span>all of it</span></div>
    <div class="cv-stat s-grow"><span class="n">Growth</span><span class="bar"><i></i></span><span class="val"></span></div>
    <div class="cv-stat s-str"><span class="n">Strength</span><span class="bar"><i></i></span><span class="val"></span></div>
    <div class="cv-stat s-soil"><span class="n">Soil</span><span class="bar"><i></i></span><span class="val"></span></div>
    <button class="btn silver cv-go" type="button">Mix it in</button>`;
  const range = panel.querySelector('.cv-range') as HTMLInputElement;
  const goBtn = panel.querySelector('.cv-go') as HTMLButtonElement;
  shell.root.append(holdBtn, dayEl, panel);
  if (!natural) shell.head.appendChild(steps);
  if (!natural) holdBtn.classList.add('hidden');

  function setStepper(i: number) {
    steps.querySelectorAll('span').forEach((s) => {
      const k = +(s as HTMLElement).dataset.s!;
      s.classList.toggle('on', k === i);
      s.classList.toggle('done', k < i);
    });
  }
  setStepper(0);

  function updateDosePanel() {
    const info = doseInfo(dose);
    (panel.querySelector('.hd .v') as HTMLElement).textContent = info.name;
    const set = (cls: string, w: number, val: string, col: string, tone = '') => {
      const row = panel.querySelector(cls) as HTMLElement;
      (row.querySelector('.bar i') as HTMLElement).style.width = `${Math.round(w * 100)}%`;
      (row.querySelector('.bar i') as HTMLElement).style.background = col;
      (row.querySelector('.val') as HTMLElement).textContent = val;
      row.className = `cv-stat ${cls.slice(1)} ${tone}`;
    };
    set('.s-grow', 0.15 + dose * 0.85, info.grow, 'linear-gradient(90deg,#f3c477,#ffe4b0)');
    set('.s-str', 0.2 + dose * 0.8, info.strength, 'linear-gradient(90deg,#f3c477,#ffe4b0)');
    set('.s-soil', 1 - dose * 0.95, info.soil, dose > 0.7 ? '#ff5d5d' : dose > 0.45 ? '#d9b46a' : '#8ef0a4', dose > 0.7 ? 'bad' : dose > 0.45 ? 'warn' : '');
  }
  range.addEventListener('input', () => {
    const old = doseInfo(dose).idx;
    dose = +range.value / 100;
    updateDosePanel();
    if (doseInfo(dose).idx !== old) sfx(doseInfo(dose).idx > old ? 'shimmer' : 'ui_hover', { volume: 0.4 });
  }, { signal: shell.ac.signal });
  goBtn.addEventListener('click', () => confirmDose(), { signal: shell.ac.signal });
  range.addEventListener('keydown', (e) => {
    if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') {
      e.preventDefault();
      confirmDose();
    }
  }, { signal: shell.ac.signal });

  // ---------------- layout ----------------
  let bg: HTMLCanvasElement | null = null;
  const portrait = () => H > W * 1.1;
  function scene() {
    const m = Math.min(W, H);
    const p = portrait();
    let baseY = H * (p ? 0.66 : 0.74);
    let cx = W / 2;
    if (step === 'dose') {
      if (p) baseY = H * 0.5;
      else cx = W * 0.36;
    }
    const pw = m * (p ? 0.36 : 0.22);
    const ph = Math.max(60, Math.min(H * (p ? 0.34 : 0.44), m * 0.95, baseY - pw * 0.08 - (p ? 250 : 225)));
    return { cx, baseY, pw, ph };
  }
  let sc = { cx: 0, baseY: 0, pw: 0, ph: 0 };
  function layout() {
    W = shell.w;
    H = shell.h;
    const target = scene();
    sc = sc.pw ? sc : target;
    bake();
    placeDom();
  }
  function placeDom() {
    const p = portrait();
    const s = scene();
    holdBtn.style.top = `${Math.min(H - 80, s.baseY + s.pw * 0.75 + 20)}px`;
    dayEl.style.top = `${H * (p ? 0.2 : 0.2) + 20}px`;
    if (p) {
      panel.style.left = '50%';
      panel.style.right = '';
      panel.style.bottom = '64px';
      panel.style.top = '';
      panel.style.marginLeft = `${-Math.min(W * 0.92, 380) / 2}px`;
    } else {
      panel.style.left = `${W * 0.56}px`;
      panel.style.top = `${H * 0.3}px`;
      panel.style.bottom = '';
      panel.style.marginLeft = '0';
    }
  }
  function bake() {
    const dpr = shell.dpr;
    const c = makeCanvas(W * dpr, H * dpr);
    const b = c.getContext('2d')!;
    b.scale(dpr, dpr);
    // warm interior wall
    const wall = b.createLinearGradient(0, 0, 0, H);
    wall.addColorStop(0, '#1c1410');
    wall.addColorStop(0.6, '#2b1d14');
    wall.addColorStop(1, '#120c09');
    b.fillStyle = wall;
    b.fillRect(0, 0, W, H);
    // bokeh lights (moss + lanterns)
    const r = seeded(3);
    b.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 26; i++) {
      const x = r() * W, y = r() * H * 0.62, s = 10 + r() * 46;
      const moss = r() < 0.45;
      const gr = b.createRadialGradient(x, y, 0, x, y, s);
      gr.addColorStop(0, moss ? 'rgba(127,240,220,0.16)' : 'rgba(243,196,119,0.14)');
      gr.addColorStop(0.7, moss ? 'rgba(127,240,220,0.06)' : 'rgba(243,196,119,0.05)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      b.fillStyle = gr;
      b.beginPath();
      b.arc(x, y, s, 0, TAU);
      b.fill();
    }
    b.globalCompositeOperation = 'source-over';
    // desk
    const s = scene();
    const deskY = s.baseY + s.pw * 0.5;
    const desk = b.createLinearGradient(0, deskY, 0, H);
    desk.addColorStop(0, '#5a3620');
    desk.addColorStop(0.08, '#3e2414');
    desk.addColorStop(1, '#1a0f08');
    b.fillStyle = desk;
    b.fillRect(0, deskY, W, H - deskY);
    b.strokeStyle = 'rgba(0,0,0,0.25)';
    for (let i = 0; i < 40; i++) {
      const y = deskY + 6 + r() * (H - deskY);
      b.lineWidth = 0.5 + r() * 1.2;
      b.beginPath();
      b.moveTo(0, y);
      b.bezierCurveTo(W * 0.3, y + (r() - 0.5) * 10, W * 0.7, y + (r() - 0.5) * 10, W, y + (r() - 0.5) * 6);
      b.stroke();
    }
    b.fillStyle = 'rgba(255,210,150,0.12)';
    b.fillRect(0, deskY, W, 2);
    bg = c;
  }
  shell.onResize(layout);
  layout();
  updateDosePanel();

  // ---------------- input ----------------
  const setHold = (v: boolean) => {
    if (holding === v) return;
    holding = v;
    if (!v) release();
  };
  holdBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    holdBtn.setPointerCapture?.(e.pointerId);
    setHold(true);
  }, { signal: shell.ac.signal });
  holdBtn.addEventListener('pointerup', () => setHold(false), { signal: shell.ac.signal });
  holdBtn.addEventListener('pointercancel', () => setHold(false), { signal: shell.ac.signal });
  holdBtn.addEventListener('keydown', (e) => e.code === 'Space' && e.preventDefault(), { signal: shell.ac.signal });

  const pos = (e: PointerEvent) => {
    const r = shell.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  let ptrDown = false;
  shell.canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    ptrDown = true;
    shell.canvas.setPointerCapture?.(e.pointerId);
    const p = pos(e);
    if (step === 'water' || step === 'wait') setHold(true);
    else if (step === 'grind') {
      grindAng = Math.atan2(p.y - mortarY(), p.x - sc.cx);
      pestle = p;
      grindTap();
    } else if (step === 'tend') tap();
  }, { signal: shell.ac.signal });
  shell.canvas.addEventListener('pointermove', (e) => {
    if (!ptrDown || step !== 'grind') return;
    const p = pos(e);
    pestle = p;
    const a = Math.atan2(p.y - mortarY(), p.x - sc.cx);
    if (grindAng !== null) {
      let d = a - grindAng;
      if (d > Math.PI) d -= TAU;
      if (d < -Math.PI) d += TAU;
      addGrind(Math.abs(d) / (TAU * 3.5));
    }
    grindAng = a;
  }, { signal: shell.ac.signal });
  const up = () => {
    ptrDown = false;
    grindAng = null;
    if (step === 'water' || step === 'wait') setHold(false);
  };
  shell.canvas.addEventListener('pointerup', up, { signal: shell.ac.signal });
  shell.canvas.addEventListener('pointercancel', up, { signal: shell.ac.signal });
  shell.onKey((e) => {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      if (e.repeat) return;
      if (step === 'water' || step === 'wait') setHold(true);
      else if (step === 'grind') grindTap();
      else if (step === 'tend') tap();
      else if (step === 'dose' && e.code === 'Enter') confirmDose();
    } else if (step === 'dose' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight') && document.activeElement !== range) {
      range.value = String(clamp(+range.value + (e.code === 'ArrowRight' ? 5 : -5), 5, 100));
      range.dispatchEvent(new Event('input'));
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space' || e.code === 'Enter') setHold(false);
  }, { signal: shell.ac.signal });

  // ---------------- natural: water + wait ----------------
  const BAND = [0.58, 0.8];
  function release() {
    if (step !== 'water') return;
    if (moisture < BAND[0]) {
      shell.message('A little more', 'info', 'The soil is still dry.');
      return;
    }
    waterings++;
    if (moisture <= BAND[1]) {
      careScore += 1;
      shell.message('Just right', 'good');
      sfx('ui_confirm', { volume: 0.6 });
    } else {
      careScore += 0.4;
      shell.message('Too much', 'warn', 'The roots will drown a little.');
    }
    step = 'wait';
    holdLb.textContent = 'Hold to let the days pass';
    shell.setInstruction(`${holdWord} to let the days pass. Watch the soil.`);
    dayEl.classList.add('show');
  }
  function updateNatural(dt: number) {
    if (step === 'water') {
      if (holding) {
        moisture = Math.min(1, moisture + dt * 0.32);
        if (Math.random() < dt * 30) parts.add({ kind: 'glow', x: sc.cx + sc.pw * 0.25 + (Math.random() - 0.5) * 8, y: sc.baseY - sc.pw * 0.9, vx: -30 + Math.random() * 20, vy: 60, g: 600, max: 0.5, size: 3, color: '150,210,255' });
        if (Math.random() < dt * 3) sfx('water_pour', { volume: 0.3 });
        if (moisture >= 1) setHold(false);
      }
    } else if (step === 'wait') {
      if (holding) {
        const dd = dt * 1.45;
        dayFrac += dd;
        moisture = Math.max(0, moisture - dd * 0.05);
        if (dayFrac >= 1) {
          dayFrac -= 1;
          day++;
          sfx('page_turn', { volume: 0.25 });
          (dayEl.querySelector('.big') as HTMLElement).textContent = `Day ${Math.min(21, day)}`;
          (dayEl.querySelector('.tally') as HTMLElement).textContent = '|'.repeat(Math.min(21, day)).replace(/(\|{5})/g, '$1 ');
        }
        g = 0.18 + (Math.min(21, day + dayFrac) / 21) * 0.45;
        if (day >= 21) {
          holding = false;
          step = 'wilt';
          holdBtn.classList.add('hidden');
          shell.setInstruction('Three weeks.');
          wiltT = 0;
        } else if (moisture < 0.28) {
          holding = false;
          step = 'water';
          holdLb.textContent = 'Hold to water';
          shell.message('The soil is dry', 'info', 'Water it again.');
          shell.setInstruction(`${holdWord} to water. Let go when the soil reaches the band.`);
        }
      }
    }
    holdFill.style.transform = `scaleX(${step === 'water' ? moisture : (day - 1 + dayFrac) / 20})`;
  }
  let wiltT = 0;
  function updateWilt(dt: number) {
    wiltT += dt;
    droop = lerp(0.12, 0.75, smooth(0, 2.2, wiltT));
    if (wiltT > 1.2 && wiltT - dt <= 1.2) {
      sfx('wilt', { volume: 0.7 });
      const hp = headPos(g, droop);
      parts.add({ kind: 'petal', x: hp.x, y: hp.y, vx: 18, vy: 10, g: 40, drag: 0.5, max: 3, size: 7, vr: 2, color: '#7d64c8', add: false });
    }
    if (wiltT > 3 && !finished) {
      finished = true;
      const bloomQuality = clamp(0.1 + 0.2 * (careScore / Math.max(1, waterings)), 0, 0.3);
      const result: CultivationResult = { success: true, score: Math.round(careScore * 20), seconds: Math.round(shell.seconds), tungstenDose: 0, bloomQuality };
      shell.finish({ title: 'Three weeks', story: 'One bud, and it still hasn’t opened. The healers’ violet ran out days ago.', stats: [['days', '21'], ['waterings', String(waterings)]] }, 3400).then(() => resolveFn(result));
    }
  }

  // ---------------- tungsten: grind / dose / tend / bloom ----------------
  const mortarY = () => sc.baseY - sc.pw * 0.15;
  let grindSnd = 0;
  function grindTap() {
    addGrind(0.034);
    shake.add(1.5);
  }
  function addGrind(d: number) {
    if (step !== 'grind') return;
    grind = Math.min(1, grind + d);
    grindAcc += d;
    if (grindAcc - grindSnd > 0.05) {
      grindSnd = grindAcc;
      sfx('grind', { volume: 0.55 });
      parts.burst(pestle.x || sc.cx, pestle.y || mortarY(), 3, { kind: 'glow', color: '220,245,255', speed: [20, 90], size: 3, maxLife: [0.3, 0.6], g: 100 });
    }
    if (grind >= 1) {
      step = 'dose';
      sfx('shimmer', { volume: 0.8 });
      shell.message('Fine as moonlight', 'good');
      parts.burst(sc.cx, mortarY(), 30, { kind: 'glow', color: '210,248,255', speed: [40, 200], size: 5, maxLife: [0.5, 1.1] });
      setStepper(1);
      sceneFade = 0;
      shell.setInstruction('Choose a dose. More grows faster and stronger — watch the stem and the soil.');
      setTimeout(() => {
        panel.classList.add('show');
        placeDom();
        range.focus({ preventScroll: true });
      }, 500);
    }
  }
  function confirmDose() {
    if (step !== 'dose') return;
    step = 'tend';
    panel.classList.remove('show');
    range.blur();
    sfx('tungsten_infuse', { volume: 0.9 });
    sfx('soil_dig', { volume: 0.6 });
    shell.message(doseInfo(dose).name, 'good', 'The silver sinks into the soil.');
    tendDur = lerp(30, 17, dose);
    needsTotal = Math.round(lerp(5, 8, dose));
    needTimes = Array.from({ length: needsTotal }, (_, i) => ((i + 0.7) / (needsTotal + 0.4)) * tendDur);
    setStepper(2);
    shell.setInstruction(touch ? 'Tend it: <b>tap</b> when each ring closes on the water or light.' : 'Tend it: press <span class="key">Space</span> or click when each ring closes on the water or light.');
    shell.goal.innerHTML = `<span class="lbl">Care</span> <b class="cv-care">0 / ${needsTotal}</b>`;
    placeDom();
  }
  function tap() {
    const n = needs.find((q) => !q.res);
    if (!n) return;
    if (n.t < NEED_A - 0.35) {
      n.res = 'early';
      needsHit += 0.25;
      shell.message('Too soon', 'warn');
      sfx('ui_error', { volume: 0.5 });
    } else if (n.t <= NEED_B) {
      const perfect = Math.abs(n.t - NEED_CLOSE) < 0.22;
      n.res = perfect ? 'perfect' : 'ok';
      needsHit += perfect ? 1 : 0.8;
      sfx(n.kind === 'water' ? 'water_pour' : 'sparkle', { volume: 0.7 });
      sfx('harvest', { volume: 0.5 });
      vibrate(14);
      parts.burst(n.x, n.y, 14, { kind: 'glow', color: n.kind === 'water' ? '140,200,255' : '255,214,150', speed: [40, 180], size: 6, maxLife: [0.4, 0.8] });
      if (perfect) parts.add({ kind: 'ring', x: n.x, y: n.y, size: 14, size1: 60, color: '255,236,200', max: 0.45 });
    } else {
      n.res = 'miss';
    }
    n.out = 0;
    const careEl = shell.goal.querySelector('.cv-care');
    if (careEl) careEl.textContent = `${Math.round(needsHit)} / ${needsTotal}`;
  }
  function updateTend(dt: number) {
    tendT += dt;
    g = clamp(tendT / tendDur);
    sunset = g;
    if (g > 0.33) setStepper(g > 0.7 ? 4 : 3);
    while (needTimes.length && tendT >= needTimes[0]) {
      needTimes.shift();
      const hp = headPos(g + 0.1, 0);
      const side = needs.length % 2 ? 1 : -1;
      needs.push({ kind: rnd() < 0.5 ? 'water' : 'light', t: 0, x: sc.cx + side * sc.pw * (portrait() ? 0.75 : 0.95), y: lerp(sc.baseY - sc.pw * 0.3, hp.y, 0.55), out: 0 });
      sfx('ui_hover', { volume: 0.5 });
    }
    for (let i = needs.length - 1; i >= 0; i--) {
      const n = needs[i];
      n.t += dt;
      if (!n.res && n.t > NEED_END) {
        n.res = 'miss';
        n.out = 0;
        droopPulse = 1;
        shell.message(n.kind === 'water' ? 'Thirsty…' : 'It leans for the light…', 'warn');
        sfx('wilt', { volume: 0.4 });
      }
      if (n.res) {
        n.out += dt;
        if (n.out > 0.5) needs.splice(i, 1);
      }
    }
    if (tendT >= tendDur && !needs.some((q) => !q.res) && !needTimes.length) {
      step = 'bloom';
      bloomT = 0;
      setStepper(4);
      shell.setInstruction('By sunset, the flower opened.');
      sfx('bloom', { volume: 1 });
    }
  }
  function updateBloom(dt: number) {
    bloomT += dt;
    open = clamp(bloomT / 2.4);
    if (bloomT > 1.1 && bloomT - dt <= 1.1) {
      const hp = headPos(1, 0);
      sfx('bloom_burst', { volume: 1 });
      shake.add(6);
      parts.burst(hp.x, hp.y, 46, { kind: 'spark', color: '225,250,255', speed: [120, 420], size: 8, drag: 2.5, maxLife: [0.5, 1.2] });
      parts.burst(hp.x, hp.y, 22, { kind: 'glow', color: '190,170,255', speed: [30, 160], size: 14, size1: 3, drag: 1.5, maxLife: [0.8, 1.6] });
      parts.add({ kind: 'ring', x: hp.x, y: hp.y, size: 20, size1: sc.ph * 0.8, color: '210,248,255', max: 0.8 });
    }
    if (bloomT > 4.2 && !finished) {
      finished = true;
      const acc = needsTotal ? needsHit / needsTotal : 1;
      const bloomQuality = clamp(0.3 + 0.45 * acc + 0.25 * dose);
      const result: CultivationResult = { success: true, score: Math.round(bloomQuality * 100 + needsHit * 10), seconds: Math.round(shell.seconds), tungstenDose: Math.round(dose * 100) / 100, bloomQuality: Math.round(bloomQuality * 100) / 100 };
      shell.finish({ title: 'The silver bloom', story: 'By sunset, the flower opened — weeks of waiting gone in an afternoon.', stats: [['dose', doseInfo(dose).name.toLowerCase()], ['bloom', `${Math.round(bloomQuality * 100)}%`], ['care', `${Math.round(acc * 100)}%`]], tone: 'silver' }, 3400).then(() => resolveFn(result));
    }
  }

  // ---------------- drawing ----------------
  function stemPts(gv: number, dr: number, t: number) {
    const h = sc.ph * (0.08 + 0.92 * gv);
    const sway = shell.reduced ? 0 : Math.sin(t * 1.3) * sc.ph * 0.012;
    const x0 = sc.cx, y0 = sc.baseY - sc.pw * 0.08;
    const hx = x0 + sway + dr * sc.ph * 0.28 * gv, hy = y0 - h * (1 - dr * 0.35);
    const cx = x0 - sc.ph * 0.05, cy = y0 - h * 0.55;
    return { x0, y0, cx, cy, hx, hy };
  }
  function headPos(gv: number, dr: number) {
    const s = stemPts(clamp(gv), dr, 0);
    return { x: s.hx, y: s.hy };
  }
  function qpt(s: ReturnType<typeof stemPts>, u: number) {
    const a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c = u * u;
    return { x: a * s.x0 + b * s.cx + c * s.hx, y: a * s.y0 + b * s.cy + c * s.hy };
  }
  function drawPlant(t: number, o: { g: number; open: number; droop: number; thread: number; sick: number; silver: number; alpha?: number }) {
    const s = stemPts(o.g, o.droop, t);
    ctx.save();
    ctx.globalAlpha = o.alpha ?? 1;
    const stemCol = mixHex('#4f8a3c', '#9fb0b0', o.sick * 0.8);
    ctx.lineCap = 'round';
    ctx.strokeStyle = stemCol;
    ctx.lineWidth = 3 + 4 * o.g;
    ctx.beginPath();
    ctx.moveTo(s.x0, s.y0);
    ctx.quadraticCurveTo(s.cx, s.cy, s.hx, s.hy);
    ctx.stroke();
    // leaves
    const leafCol = mixHex('#5f9e45', '#b9c9c6', o.sick * 0.85);
    [0.24, 0.42, 0.6].forEach((f, i) => {
      if (o.g < f * 0.7) return;
      const k = clamp((o.g - f * 0.7) * 4);
      const p = qpt(s, f);
      const side = i % 2 ? 1 : -1;
      const L = sc.ph * 0.17 * k;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(side * (1.05 - 0.4 * k) + o.droop * side * 0.9 + (shell.reduced ? 0 : Math.sin(t * 1.5 + i) * 0.05));
      ctx.fillStyle = leafCol;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(side * L * 0.5, -L * 0.35, side * L, 0);
      ctx.quadraticCurveTo(side * L * 0.5, L * 0.25, 0, 0);
      ctx.fill();
      if (o.thread > 0.05) {
        ctx.strokeStyle = `rgba(200,240,250,${0.3 + o.thread * 0.6})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(side * L * 0.9, 0);
      ctx.stroke();
      ctx.restore();
    });
    // silver thread climbing the stem
    if (o.thread > 0.01) {
      const u1 = clamp(o.thread);
      ctx.globalCompositeOperation = 'lighter';
      for (const [w, a] of [[7, 0.15], [3, 0.4], [1.3, 0.95]] as const) {
        ctx.strokeStyle = `rgba(200,245,255,${a * (o.alpha ?? 1)})`;
        ctx.lineWidth = w;
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) {
          const p = qpt(s, (i / 24) * u1);
          const wob = Math.sin(i * 1.7 + t * 2) * 1.2;
          i ? ctx.lineTo(p.x + wob, p.y) : ctx.moveTo(p.x + wob, p.y);
        }
        ctx.stroke();
      }
      const sp = qpt(s, ((t * 0.5) % 1) * u1);
      ctx.drawImage(glow('230,250,255', 32), sp.x - 8, sp.y - 8, 16, 16);
      ctx.globalCompositeOperation = 'source-over';
    }
    // bud / bloom
    if (o.g > 0.5) {
      const bk = smooth(0.5, 0.85, o.g);
      const L = sc.ph * (0.07 + 0.08 * bk) * (1 + o.open * 0.45);
      const n = 7;
      const deep = mixHex('#3d2490', '#46606c', o.silver);
      const mid = mixHex('#8a6cf0', '#b9d2dc', o.silver * 0.85);
      const tip = mixHex('#e6dbff', '#f6fdff', o.silver);
      ctx.save();
      ctx.translate(s.hx, s.hy);
      ctx.rotate(o.droop * 1.4);
      if (o.open > 0.05) {
        ctx.globalCompositeOperation = 'lighter';
        const gs = L * 3.2 * o.open;
        ctx.globalAlpha = (o.alpha ?? 1) * (0.5 + 0.2 * Math.sin(t * 3));
        ctx.drawImage(glow(o.silver > 0.4 ? '200,240,255' : '183,156,255', 128), -gs, -gs, gs * 2, gs * 2);
        ctx.globalAlpha = o.alpha ?? 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      const spread = lerp(0.16, TAU / n, easeOutBack(clamp(o.open)));
      for (let i = 0; i < n; i++) {
        const a = (i - (n - 1) / 2) * spread;
        ctx.save();
        ctx.rotate(a);
        const gr = ctx.createLinearGradient(0, 0, 0, -L);
        gr.addColorStop(0, deep);
        gr.addColorStop(0.55, mid);
        gr.addColorStop(1, tip);
        ctx.fillStyle = gr;
        const Wd = L * (0.32 + 0.12 * o.open);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(Wd, -L * 0.2, Wd, -L * 0.95, 0, -L);
        ctx.bezierCurveTo(-Wd, -L * 0.95, -Wd, -L * 0.2, 0, 0);
        ctx.fill();
        if (o.silver > 0.05) {
          ctx.strokeStyle = `rgba(165,243,252,${0.3 + o.silver * 0.6})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, -L * 0.1);
          ctx.lineTo(0, -L * 0.85);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (o.open > 0.3) {
        ctx.fillStyle = o.silver > 0.4 ? '#f4fdff' : '#ffe9a8';
        ctx.beginPath();
        ctx.arc(0, 0, L * 0.18 * o.open, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }
  function drawPot(sick: number, wet: number) {
    const { cx, baseY, pw } = sc;
    const top = baseY - pw * 0.08;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(cx, baseY + pw * 0.52, pw * 0.6, pw * 0.08, 0, 0, TAU);
    ctx.fill();
    const body = ctx.createLinearGradient(cx - pw / 2, 0, cx + pw / 2, 0);
    body.addColorStop(0, '#3a2418');
    body.addColorStop(0.35, '#7a4a30');
    body.addColorStop(0.6, '#5a3522');
    body.addColorStop(1, '#24160e');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(cx - pw * 0.5, top);
    ctx.lineTo(cx + pw * 0.5, top);
    ctx.lineTo(cx + pw * 0.36, baseY + pw * 0.5);
    ctx.quadraticCurveTo(cx, baseY + pw * 0.58, cx - pw * 0.36, baseY + pw * 0.5);
    ctx.closePath();
    ctx.fill();
    // moss band
    ctx.strokeStyle = 'rgba(127,240,220,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - pw * 0.46, top + pw * 0.16);
    ctx.quadraticCurveTo(cx, top + pw * 0.24, cx + pw * 0.46, top + pw * 0.16);
    ctx.stroke();
    // rim + soil
    ctx.fillStyle = '#8a5638';
    ctx.beginPath();
    ctx.ellipse(cx, top, pw * 0.52, pw * 0.12, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = mixHex(wet > 0.5 ? '#24160d' : '#3a2416', '#6b7074', sick);
    ctx.beginPath();
    ctx.ellipse(cx, top + 1, pw * 0.46, pw * 0.095, 0, 0, TAU);
    ctx.fill();
    const r = seeded(11);
    for (let i = 0; i < 18; i++) {
      const a = r() * TAU, d = Math.sqrt(r());
      ctx.fillStyle = sick > 0.3 && r() < sick ? 'rgba(220,245,255,0.8)' : r() < 0.5 ? 'rgba(110,170,90,0.6)' : 'rgba(0,0,0,0.35)';
      ctx.fillRect(cx + Math.cos(a) * d * pw * 0.42, top + Math.sin(a) * d * pw * 0.08, 2, 1.5);
    }
  }
  function drawMortar(t: number, alpha: number) {
    const cx = sc.cx, cy = mortarY(), R = sc.pw * 0.62;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + R * 0.62, R * 1.05, R * 0.18, 0, 0, TAU);
    ctx.fill();
    const sg = ctx.createLinearGradient(cx - R, 0, cx + R, 0);
    sg.addColorStop(0, '#2c2f33');
    sg.addColorStop(0.4, '#6c7076');
    sg.addColorStop(1, '#1e2023');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.ellipse(cx, cy, R, R * 0.36, 0, 0, Math.PI);
    ctx.quadraticCurveTo(cx - R * 0.9, cy + R * 0.7, cx, cy + R * 0.7);
    ctx.quadraticCurveTo(cx + R * 0.9, cy + R * 0.7, cx + R, cy);
    ctx.fill();
    ctx.fillStyle = '#7d8288';
    ctx.beginPath();
    ctx.ellipse(cx, cy, R, R * 0.36, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#16181a';
    ctx.beginPath();
    ctx.ellipse(cx, cy, R * 0.84, R * 0.28, 0, 0, TAU);
    ctx.fill();
    // dust pile
    const dust = grind;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * (0.3 + dust * 0.7);
    const ds = R * (0.25 + dust * 0.5);
    ctx.drawImage(glow('200,240,255', 64), cx - ds, cy - ds * 0.4, ds * 2, ds * 0.8);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#d9eef5';
    ctx.beginPath();
    ctx.ellipse(cx, cy + R * 0.04, R * 0.5 * dust, R * 0.12 * dust, 0, 0, TAU);
    ctx.fill();
    // shards shrinking
    const r = seeded(2);
    for (let i = 0; i < 3; i++) {
      const k = 1 - grind;
      if (k <= 0.02) break;
      const sx = cx + (r() - 0.5) * R * 0.9, sy = cy + (r() - 0.5) * R * 0.18;
      const s = R * 0.22 * k;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(r() * TAU);
      const gr = ctx.createLinearGradient(0, -s, 0, s);
      gr.addColorStop(0, '#f2fdff');
      gr.addColorStop(1, '#3c5866');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.5, 0);
      ctx.lineTo(0, s * 0.7);
      ctx.lineTo(-s * 0.45, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // pestle (follows pointer while grinding, else idles in circles)
    const idle = !ptrDown;
    const a = idle ? t * 2.2 : Math.atan2(pestle.y - cy, pestle.x - cx);
    const px = cx + Math.cos(a) * R * 0.5, py = cy + Math.sin(a) * R * 0.17;
    ctx.strokeStyle = '#6a4a30';
    ctx.lineWidth = R * 0.16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + R * 0.55, py - R * 1.1);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,220,180,0.25)';
    ctx.lineWidth = R * 0.05;
    ctx.beginPath();
    ctx.moveTo(px - R * 0.03, py - R * 0.05);
    ctx.lineTo(px + R * 0.5, py - R * 1.1);
    ctx.stroke();
    // progress ring
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(cx, cy, R * 1.18, R * 0.5, 0, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(200,245,255,0.95)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, R * 1.18, R * 0.5, 0, -Math.PI / 2, -Math.PI / 2 + TAU * grind);
    ctx.stroke();
    if (idle && grind < 0.15) {
      ctx.strokeStyle = 'rgba(243,196,119,0.7)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 8]);
      ctx.lineDashOffset = -t * 30;
      ctx.beginPath();
      ctx.ellipse(cx, cy, R * 0.6, R * 0.2, 0, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }
  function drawNeed(n: Need) {
    const fade = n.res ? 1 - n.out / 0.5 : clamp(n.t / 0.2);
    const r0 = 22;
    const k = clamp(n.t / NEED_CLOSE);
    const rr = lerp(r0 * 3.2, r0, k);
    const inWin = !n.res && n.t >= NEED_A && n.t <= NEED_B;
    const col = n.kind === 'water' ? '140,200,255' : '255,214,150';
    ctx.save();
    ctx.globalAlpha = clamp(fade);
    ctx.fillStyle = 'rgba(6,10,12,0.7)';
    ctx.beginPath();
    ctx.arc(n.x, n.y, r0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = `rgba(${col},0.9)`;
    ctx.lineWidth = 2;
    ctx.stroke();
    // icon
    ctx.fillStyle = `rgb(${col})`;
    if (n.kind === 'water') {
      ctx.beginPath();
      ctx.moveTo(n.x, n.y - 11);
      ctx.bezierCurveTo(n.x + 9, n.y, n.x + 8, n.y + 9, n.x, n.y + 9);
      ctx.bezierCurveTo(n.x - 8, n.y + 9, n.x - 9, n.y, n.x, n.y - 11);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(n.x, n.y, 6, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = `rgb(${col})`;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        ctx.beginPath();
        ctx.moveTo(n.x + Math.cos(a) * 9, n.y + Math.sin(a) * 9);
        ctx.lineTo(n.x + Math.cos(a) * 13, n.y + Math.sin(a) * 13);
        ctx.stroke();
      }
    }
    if (!n.res) {
      ctx.strokeStyle = inWin ? 'rgba(255,240,200,1)' : `rgba(${col},0.6)`;
      ctx.lineWidth = inWin ? 4 : 2.5;
      ctx.beginPath();
      ctx.arc(n.x, n.y, rr, 0, TAU);
      ctx.stroke();
    } else {
      ctx.font = '700 13px Cinzel, Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = n.res === 'perfect' ? '#ffe6a8' : n.res === 'ok' ? '#e9f6ff' : '#ff9c8f';
      ctx.fillText(n.res === 'perfect' ? 'PERFECT' : n.res === 'ok' ? 'GOOD' : n.res === 'early' ? 'TOO SOON' : 'MISSED', n.x, n.y - r0 - 10 - n.out * 20);
    }
    ctx.restore();
  }
  function drawMoistureBar() {
    const x = sc.cx + sc.pw * 0.72, y0 = sc.baseY + sc.pw * 0.4, h = sc.pw * 1.1, w = 10;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(x - 2, y0 - h - 2, w + 4, h + 4);
    ctx.fillStyle = 'rgba(142,240,164,0.25)';
    ctx.fillRect(x, y0 - h * BAND[1], w, h * (BAND[1] - BAND[0]));
    ctx.strokeStyle = 'rgba(142,240,164,0.8)';
    ctx.strokeRect(x, y0 - h * BAND[1], w, h * (BAND[1] - BAND[0]));
    const gr = ctx.createLinearGradient(0, y0, 0, y0 - h);
    gr.addColorStop(0, '#3b6fd0');
    gr.addColorStop(1, '#9fd0ff');
    ctx.fillStyle = gr;
    ctx.fillRect(x + 2, y0 - h * moisture, w - 4, h * moisture);
    ctx.font = '600 10px Inter, sans-serif';
    ctx.fillStyle = 'rgba(239,232,219,0.7)';
    ctx.textAlign = 'center';
    ctx.fillText('SOIL', x + w / 2, y0 + 14);
  }
  function drawCan(t: number) {
    const x = sc.cx + sc.pw * 0.42, y = sc.baseY - sc.pw * 1.05;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(holding ? -0.55 : -0.15 + Math.sin(t * 2) * 0.03);
    ctx.fillStyle = '#6b4a33';
    ctx.beginPath();
    ctx.ellipse(16, 0, 22, 15, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#8a6448';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-2, -2);
    ctx.lineTo(-24, 8);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(127,240,220,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(16, 0, 14, 8, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // ---------------- result plumbing ----------------
  let resolveFn!: (r: CultivationResult) => void;
  const promise = new Promise<CultivationResult>((r) => (resolveFn = r));
  shell.onSkip(() => {
    if (finished) return;
    finished = true;
    const seconds = Math.round(shell.seconds);
    shell.finish(null).then(() =>
      resolveFn({ success: true, score: 0, seconds, skipped: true, tungstenDose: natural ? 0 : step === 'grind' ? 0.5 : Math.round(dose * 100) / 100, bloomQuality: natural ? 0.2 : 0.6 }),
    );
  });

  debugHook('__mgdbg', { state: () => ({ step, moisture, holding, day, grind, g, open, needWin: needs.some((n) => !n.res && Math.abs(n.t - NEED_CLOSE) < 0.12) }) });
  // ---------------- frame ----------------
  shell.run((dt, t) => {
    // ease scene layout (dose step moves the pot aside)
    const target = scene();
    const k = Math.min(1, dt * 5);
    sc = { cx: lerp(sc.cx, target.cx, k), baseY: lerp(sc.baseY, target.baseY, k), pw: lerp(sc.pw, target.pw, k), ph: lerp(sc.ph, target.ph, k) };
    if (natural) {
      if (step === 'water' || step === 'wait') updateNatural(dt);
      else if (step === 'wilt') updateWilt(dt);
    } else {
      if (step === 'tend') updateTend(dt);
      else if (step === 'bloom') updateBloom(dt);
      if (sceneFade < 1 && step !== 'grind') sceneFade = Math.min(1, sceneFade + dt * 2);
    }
    doseShown = lerp(doseShown, dose, Math.min(1, dt * 8));
    droopPulse = Math.max(0, droopPulse - dt * 1.5);
    shake.update(dt);
    parts.update(dt);

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(shake.x, shake.y);
    if (bg) ctx.drawImage(bg, 0, 0, W, H);

    // window light (time-of-day)
    let light = natural ? 0.5 + 0.5 * Math.sin((dayFrac - 0.25) * TAU) : 1 - sunset * 0.35;
    if (natural && step !== 'wait') light = 0.85;
    const warm = natural ? '255,220,170' : sunset > 0.5 ? '255,150,110' : '255,200,140';
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.25 * light;
    const lg = ctx.createLinearGradient(0, 0, W * 0.6, H * 0.8);
    lg.addColorStop(0, `rgba(${warm},0.9)`);
    lg.addColorStop(1, `rgba(${warm},0)`);
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W * 0.42, 0);
    ctx.lineTo(sc.cx + sc.pw, sc.baseY + sc.pw * 0.5);
    ctx.lineTo(sc.cx - sc.pw * 1.2, sc.baseY + sc.pw * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    const sick = natural ? 0 : (step === 'dose' ? doseShown : dose) * (step === 'dose' ? 1 : Math.max(0.15, g));
    if (!natural && step === 'grind') drawMortar(t, 1);
    else {
      if (!natural && sceneFade < 1) drawMortar(t, 1 - sceneFade);
      ctx.save();
      ctx.globalAlpha = natural ? 1 : sceneFade;
      drawPot(sick, moisture);
      if (natural) {
        drawPlant(t, { g, open: 0, droop: droop + droopPulse * 0.2, thread: 0, sick: step === 'wilt' ? smooth(0, 3, wiltT) * 0.3 : 0, silver: 0 });
        if (step === 'water' || step === 'wait') drawMoistureBar();
        if (step === 'water') drawCan(t);
      } else if (step === 'dose') {
        drawPlant(t, { g: 1, open: 0.85, droop: 0, thread: doseShown * 1.05, sick: doseShown, silver: doseShown, alpha: 0.6 + 0.4 * doseShown });
        ctx.font = 'italic 13px Lora, Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(239,232,219,0.55)';
        if (W > H) ctx.fillText('what it could become', sc.cx, sc.baseY + sc.pw * 0.75);
      } else {
        drawPlant(t, { g, open, droop: droopPulse * 0.25, thread: Math.min(1, dose * 1.15) * g, sick, silver: dose * (0.5 + 0.5 * g) });
      }
      ctx.restore();
    }
    if (natural && step === 'wait') {
      // night overlay as days pass
      ctx.fillStyle = `rgba(4,8,24,${(1 - light) * 0.55})`;
      ctx.fillRect(-20, -20, W + 40, H + 40);
    }
    if (!natural && sunset > 0) {
      ctx.fillStyle = `rgba(90,30,40,${sunset * 0.18})`;
      ctx.fillRect(-20, -20, W + 40, H + 40);
    }
    for (const n of needs) drawNeed(n);
    parts.draw(ctx);
    ctx.restore();
  });

  return promise;
}
