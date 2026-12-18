// CHAPTER V — THE LEAP (new version). Drawn over the 3D scene while the world slows down.
// "Only the heart and the wind." A heartbeat trace runs across the screen toward a gate. Two beats pass to set the
// rhythm; the third is the leap. Press (Space / Enter / click / tap / A) while its golden band is in the gate.
// Presses before the second beat has passed are ignored (with a gentle "wait"), so nobody fails by tapping along.
// Resolves true on success. Never blocks: no input at all simply runs out as "Too late…", which the story retries.
import '../v2.css';
import { glow, Particles } from '../../shared/fx';
import { clamp, debugHook, el, isCoarse, Loop, Pad, reducedMotion, sfx, vibrate } from '../../shared/util';

export function runLeap2(opts: { windowMs?: number; label?: string } = {}): Promise<boolean> {
  const windowMs = Math.max(300, opts.windowMs ?? 1100);
  const word = (opts.label ?? 'LEAP!').replace(/[<>&]/g, '');
  const reduced = reducedMotion();
  const coarse = isCoarse();
  // timeline (ms, real time): beats arrive at the gate at B1, B2, B3; the window is centred on B3
  // beats spread out when the story widens the window after a miss, so the window always sits on the third beat
  const BEAT = Math.max(950, windowMs / 2 + 250);
  const B1 = 1000, B2 = B1 + BEAT, B3 = B2 + BEAT;
  const W0 = B3 - windowMs / 2, W1 = B3 + windowMs / 2;
  const TRAVEL = 1250; // ms a beat takes from the edge of the trace to the gate

  const root = el('div', 'l2-root');
  root.setAttribute('role', 'alert');
  const canvas = el('canvas');
  const ctx = canvas.getContext('2d')!;
  root.innerHTML =
    `<div class="l2-bar t"></div><div class="l2-bar b"></div>` +
    `<div class="l2-word">${word}</div>` +
    `<div class="l2-cap"><b>On the third heartbeat.</b> ${coarse ? 'Tap anywhere' : '<span class="key">Space</span> or click'} when the gold reaches the light.</div>` +
    `<div class="l2-res"></div>`;
  root.prepend(canvas);
  document.body.appendChild(root);
  const capEl = root.querySelector('.l2-cap') as HTMLElement;
  const resEl = root.querySelector('.l2-res') as HTMLElement;
  const capText = capEl.innerHTML;
  let capRestore = 0;
  void root.offsetWidth; // start the letterbox and caption transitions from their hidden state
  root.classList.add('in');

  let w = 0, h = 0, dpr = 1;
  const size = () => {
    w = innerWidth;
    h = innerHeight;
    dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  };
  size();
  addEventListener('resize', size);

  const parts = new Particles();
  parts.cap = reduced ? 60 : 260;
  let t0 = performance.now();
  let held = -1; // ?mgdebug only: a frozen moment of the timeline (ms)
  const clock = () => (held >= 0 ? t0 + held : performance.now());
  let outcome: boolean | null = null;
  let outAt = 0;
  let pressAt = -1;
  let waitNudge = 0;
  const beatsPlayed = new Set<number>();
  sfx('wind_gust', { volume: 0.5, pitch: 0.7 });

  return new Promise<boolean>((resolve) => {
    const ac = new AbortController();
    const finish = (ok: boolean, why: string) => {
      if (outcome !== null) return;
      outcome = ok;
      outAt = clock();
      root.classList.remove('win');
      root.classList.add(ok ? 'ok' : 'fail');
      resEl.textContent = why;
      const gx = w / 2, gy = trackY();
      if (ok) {
        sfx('whoosh', { volume: 1 });
        sfx('sparkle', { volume: 0.8 });
        sfx('heartbeat', { volume: 0.9, pitch: 1.15 });
        vibrate(30);
        if (!reduced) {
          parts.burst(gx, gy, 50, { kind: 'spark', color: '255,226,170', speed: [260, 820], size: 10, drag: 3, maxLife: [0.35, 0.8] });
          parts.burst(gx, gy, 18, { kind: 'glow', color: '255,214,150', speed: [60, 260], size: 24, size1: 4, drag: 2.5, maxLife: [0.4, 0.9] });
          parts.add({ kind: 'ring', x: gx, y: gy, size: 30, size1: Math.max(w, h) * 0.6, color: '255,236,190', max: 0.7 });
        }
      } else {
        sfx('gasp', { volume: 0.7 });
        sfx('ui_error', { volume: 0.5 });
        vibrate([40, 40, 60]);
      }
    };
    const press = (e?: Event) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (outcome !== null) return;
      const t = clock() - t0;
      if (t < W0 - 110) {
        if (t < B2 + 150) {
          // tapping along with the first beats: not a leap yet
          waitNudge = 1;
          capEl.innerHTML = '<b>Not yet.</b> Wait for the third beat.';
          capRestore = 1.3;
          sfx('ui_hover', { volume: 0.4 });
          return;
        }
        pressAt = t;
        finish(false, 'Too soon…');
      } else if (t <= W1 + 60) {
        pressAt = t;
        finish(true, '');
      }
    };
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (['Space', 'Enter', 'NumpadEnter', 'KeyE', 'KeyF', 'ArrowUp', 'KeyW'].includes(e.code)) press(e);
    }, { signal: ac.signal, capture: true });
    root.addEventListener('pointerdown', press, { signal: ac.signal });
    const pad = new Pad();
    pad.poll(); // ignore buttons already held when the prompt appears

    const trackY = () => h * (h > w * 1.1 ? 0.6 : 0.64);
    const spike = (d: number, amp: number) =>
      // a heartbeat: small dip, tall peak, deep dip, then a slow swell
      amp * (-3 * Math.exp(-((d + 9) ** 2) / 18) + 42 * Math.exp(-(d ** 2) / 14) - 14 * Math.exp(-((d - 9) ** 2) / 20) + 9 * Math.exp(-((d - 34) ** 2) / 150));

    const tick = (dt: number) => {
      if (pad.poll().some((b) => b === 'a' || b === 'x' || b === 'up')) press();
      const now = clock();
      const t = now - t0;
      if (outcome === null && t > W1 + 60) finish(false, 'Too late…');
      const inWin = outcome === null && t >= W0 && t <= W1;
      root.classList.toggle('win', inWin);
      // heartbeats as they reach the gate
      [B1, B2, B3].forEach((b, i) => {
        if (t >= b && !beatsPlayed.has(i)) {
          beatsPlayed.add(i);
          if (outcome === null || i < 2) sfx('heartbeat', { volume: 0.7 + i * 0.15, pitch: 0.95 });
        }
      });
      waitNudge = Math.max(0, waitNudge - dt * 1.5);
      if (capRestore > 0 && (capRestore -= dt) <= 0) capEl.innerHTML = capText;
      parts.update(dt);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const fade = outcome !== null ? clamp(1 - (now - outAt) / 700) : clamp(t / 300);
      const cx = w / 2, ty = trackY();
      const half = Math.min(w * 0.4, 520);
      const speed = half / TRAVEL; // px per ms
      // the world pulses dark with every beat
      let pulse = 0;
      for (const b of [B1, B2, B3]) pulse = Math.max(pulse, Math.exp(-(((t - b) / 120) ** 2)));
      if (reduced) pulse *= 0.3;
      const vg = ctx.createRadialGradient(cx, h / 2, Math.min(w, h) * (0.32 - pulse * 0.06), cx, h / 2, Math.max(w, h) * 0.75);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, `rgba(${Math.round(20 * pulse)},0,0,${(0.55 + 0.25 * pulse) * fade})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = fade;

      // the golden window travelling with the third beat
      const xOf = (tb: number) => cx + (tb - (outcome !== null && pressAt >= 0 ? pressAt : t)) * speed;
      const tv = outcome !== null && pressAt >= 0 ? pressAt : t;
      const wx0 = clamp(xOf(W0), cx - half, cx + half), wx1 = clamp(xOf(W1), cx - half, cx + half);
      if (wx1 > wx0) {
        const g = ctx.createLinearGradient(wx0, 0, wx1, 0);
        g.addColorStop(0, 'rgba(255,214,150,0)');
        g.addColorStop(0.15, 'rgba(255,214,150,0.5)');
        g.addColorStop(0.85, 'rgba(255,214,150,0.5)');
        g.addColorStop(1, 'rgba(255,214,150,0)');
        ctx.fillStyle = g;
        ctx.fillRect(wx0, ty - 7, wx1 - wx0, 14);
      }
      // the trace
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      const trace = (lw: number, col: string | CanvasGradient) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = lw;
        ctx.beginPath();
        for (let x = cx - half; x <= cx + half; x += 2) {
          let y = ty;
          for (const [b, amp] of [[B1, 1], [B2, 1], [B3, 1.45]] as const) y -= spike(x - xOf(b), amp);
          x === cx - half ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      const edgeFade = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
      const base = outcome === false ? '255,120,110' : '235,244,255';
      edgeFade.addColorStop(0, `rgba(${base},0)`);
      edgeFade.addColorStop(0.2, `rgba(${base},0.35)`);
      edgeFade.addColorStop(0.5, `rgba(${base},0.95)`);
      edgeFade.addColorStop(0.85, `rgba(${base},0.6)`);
      edgeFade.addColorStop(1, `rgba(${base},0)`);
      if (!reduced) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.35 * fade;
        trace(8, edgeFade);
        ctx.restore();
        ctx.globalAlpha = fade;
      }
      trace(2.2, edgeFade);
      // the third beat is gold
      const x3 = xOf(B3);
      if (x3 > cx - half && x3 < cx + half) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.8 * fade;
        ctx.drawImage(glow('255,214,150', 64), x3 - 34, ty - 76, 68, 68);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = fade;
      }
      // the gate
      const gateHot = inWin ? 1 : outcome === true ? 1 - clamp((now - outAt) / 500) : 0;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (0.35 + 0.65 * gateHot + 0.3 * pulse) * fade;
      ctx.drawImage(glow(gateHot > 0.3 ? '255,226,170' : '210,230,255', 128), cx - 60, ty - 80, 120, 160);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = fade;
      ctx.strokeStyle = gateHot > 0.3 ? '#fff3d6' : 'rgba(230,240,255,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, ty - 62);
      ctx.lineTo(cx, ty + 30);
      ctx.stroke();
      for (const yy of [ty - 62, ty + 30]) {
        ctx.beginPath();
        ctx.moveTo(cx - 7, yy);
        ctx.lineTo(cx + 7, yy);
        ctx.stroke();
      }
      // a countdown of beats: three small hearts under the gate, filling as each beat passes
      for (let i = 0; i < 3; i++) {
        const passed = tv >= [B1, B2, B3][i];
        const x = cx + (i - 1) * 22, y = ty + 52;
        ctx.fillStyle = passed ? (i === 2 ? '#ffd9a0' : '#ff8a8a') : 'rgba(255,255,255,0.18)';
        ctx.beginPath();
        ctx.moveTo(x, y + 5);
        ctx.bezierCurveTo(x - 9, y - 1, x - 5, y - 8, x, y - 3);
        ctx.bezierCurveTo(x + 5, y - 8, x + 9, y - 1, x, y + 5);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // nudge when pressing too early (tapping along)
      if (waitNudge > 0) {
        ctx.strokeStyle = `rgba(255,236,190,${waitNudge * 0.6})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, ty - 16, 40 + (1 - waitNudge) * 30, 0, Math.PI * 2);
        ctx.stroke();
      }
      parts.draw(ctx);

      if (outcome !== null && now - outAt > 650) {
        loop.stop();
        ac.abort();
        removeEventListener('resize', size);
        root.classList.add('out');
        setTimeout(() => root.remove(), 320);
        resolve(outcome);
      }
    };
    const loop = new Loop(tick);
    loop.start();
    // ?mgdebug only: jump to a moment of the prompt (ms since it appeared) and draw it; or press at that moment
    debugHook('__l2', {
      at: (ms: number) => ((held = ms), tick(0)),
      pressAt: (ms: number) => ((held = ms), press(), tick(0)),
      release: () => ((t0 = performance.now() - Math.max(0, held)), (held = -1)),
      times: { B1, B2, B3, W0, W1 },
    });
  });
}
