// LEAP QTE — a dramatic shrinking ring + timing bar drawn over whatever is behind (transparent).
// Press Space / Enter / click / tap while the ring is inside the bright band. Used by Story (Ch. V) and the Grove.
import { glow, Particles } from '../shared/fx';
import { clamp, el, isCoarse, Loop, Pad, reducedMotion, sfx, TAU, vibrate } from '../shared/util';

export interface LeapOptions {
  windowMs?: number;
  label?: string;
  /** mount inside this element (position:absolute) instead of fixed on body */
  parent?: HTMLElement;
  /** ms from appearing to the start of the window */
  leadMs?: number;
}

export function runLeapQTE(o: LeapOptions = {}): Promise<boolean> {
  const windowMs = Math.max(250, o.windowMs ?? 900);
  const leadMs = o.leadMs ?? 1250;
  const reduced = reducedMotion();
  const root = el('div', `lp-root${o.parent ? ' inset' : ''}`);
  root.setAttribute('role', 'alert');
  const canvas = el('canvas');
  const ctx = canvas.getContext('2d')!;
  const label = el('div', 'lp-label');
  const coarse = isCoarse();
  label.innerHTML =
    `<div class="w">${(o.label ?? 'LEAP').replace(/[<>&]/g, '')}</div>` +
    `<div class="k">${coarse ? 'Tap when the ring meets the light' : '<span class="key">Space</span> or click when the ring meets the light'}</div>` +
    `<span class="lp-res"></span>`;
  root.append(canvas, label);
  (o.parent ?? document.body).appendChild(root);
  const res = label.querySelector('.lp-res') as HTMLSpanElement;

  let w = 0, h = 0, dpr = 1;
  const size = () => {
    const r = root.getBoundingClientRect();
    w = r.width || innerWidth;
    h = r.height || innerHeight;
    dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  };
  size();
  const ro = new ResizeObserver(size);
  ro.observe(root);

  const parts = new Particles();
  const t0 = performance.now();
  let outcome: null | boolean = null;
  let outAt = 0;
  let pressAt = 0;
  sfx('whoosh', { volume: 0.7, pitch: 0.7 });
  sfx('heartbeat', { volume: 0.8 });

  return new Promise<boolean>((resolve) => {
    const ac = new AbortController();
    const finish = (ok: boolean, why: string) => {
      if (outcome !== null) return;
      outcome = ok;
      outAt = performance.now();
      root.classList.remove('now');
      root.classList.add(ok ? 'ok' : 'fail');
      res.textContent = why;
      if (ok) {
        sfx('whoosh', { volume: 1 });
        sfx('sparkle', { volume: 0.8 });
        vibrate(30);
        if (!reduced) {
          const R = Math.min(w, h) * 0.2;
          parts.burst(w / 2, h / 2, 46, { kind: 'spark', color: '255,226,170', speed: [260, 720], size: 10, drag: 3, maxLife: [0.35, 0.8] });
          parts.burst(w / 2, h / 2, 18, { kind: 'glow', color: '255,214,150', speed: [60, 260], size: 22, size1: 4, drag: 2.5, maxLife: [0.4, 0.9] });
          parts.add({ kind: 'ring', x: w / 2, y: h / 2, size: R, size1: R * 2.6, color: '255,236,190', max: 0.6 });
        }
      } else {
        sfx('ui_error', { volume: 0.8 });
        sfx('gasp', { volume: 0.7 });
        vibrate([40, 40, 60]);
      }
    };
    const press = (e?: Event) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (outcome !== null) return;
      const el = performance.now() - t0;
      pressAt = el;
      if (el < leadMs - 110) finish(false, 'Too soon…');
      else if (el <= leadMs + windowMs + 60) finish(true, '');
      else finish(false, 'Too late…');
    };
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (['Space', 'Enter', 'NumpadEnter', 'KeyE', 'KeyF', 'ArrowUp', 'KeyW'].includes(e.code)) press(e);
    }, { signal: ac.signal, capture: true });
    root.addEventListener('pointerdown', press, { signal: ac.signal });

    const pad = new Pad();
    pad.poll(); // ignore buttons already held when the prompt appears
    const loop = new Loop((dt) => {
      if (pad.poll().some((b) => b === 'a' || b === 'x' || b === 'up')) press();
      const now = performance.now();
      const el = now - t0;
      if (outcome === null && el > leadMs + windowMs + 60) finish(false, 'Too late…');
      const inWin = el >= leadMs && el <= leadMs + windowMs;
      root.classList.toggle('now', outcome === null && inWin);
      parts.update(dt);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2;
      const R = Math.min(w, h) * 0.2 + 30;
      const band = R * 0.2;
      // ring radius: eased rush-in during lead, linear through band during window, then continues
      let r: number;
      const tEnd = outcome !== null ? (pressAt || el) : el;
      const tt = Math.min(tEnd, el);
      if (tt < leadMs) {
        const k = tt / leadMs;
        const e = 1 - Math.pow(1 - k, 2.2);
        r = R + band / 2 + (R * 2.4 - band / 2) * (1 - e);
      } else {
        r = R + band / 2 - ((tt - leadMs) / windowMs) * band;
      }
      r = Math.max(R * 0.2, r);
      const fadeOut = outcome !== null ? clamp(1 - (now - outAt) / 450) : 1;
      // dark focus vignette
      const vg = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, Math.max(w, h) * 0.75);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, `rgba(0,0,0,${0.55 * fadeOut})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = fadeOut;
      // target band
      const pulse = reduced ? 0 : Math.sin(el / 90) * 0.5 + 0.5;
      ctx.lineWidth = band;
      ctx.strokeStyle = inWin ? `rgba(255,236,190,${0.34 + pulse * 0.2})` : 'rgba(243,196,119,0.18)';
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, TAU);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255,240,210,0.85)';
      ctx.beginPath();
      ctx.arc(cx, cy, R + band / 2, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, R - band / 2, 0, TAU);
      ctx.stroke();
      if (inWin && !reduced) {
        ctx.globalCompositeOperation = 'lighter';
        const g = glow('255,214,150', 128);
        ctx.globalAlpha = 0.35 * fadeOut;
        ctx.drawImage(g, cx - R * 1.6, cy - R * 1.6, R * 3.2, R * 3.2);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = fadeOut;
      }
      // moving ring
      const col = outcome === false ? '255,93,93' : outcome === true ? '255,250,230' : inWin ? '255,255,255' : '230,242,255';
      ctx.lineWidth = outcome === null ? 6 : 8;
      ctx.strokeStyle = `rgba(${col},0.95)`;
      ctx.shadowColor = `rgba(${col},0.9)`;
      ctx.shadowBlur = reduced ? 0 : 18;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.stroke();
      ctx.shadowBlur = 0;
      // timing bar (redundant cue, colour-blind friendly)
      const bw = Math.min(w * 0.7, 520), bx = cx - bw / 2, by = cy + R * 1.0 + 92;
      const total = leadMs + windowMs + 300;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(bx - 2, by - 2, bw + 4, 12);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(bx, by, bw, 8);
      ctx.fillStyle = inWin ? 'rgba(255,236,190,0.95)' : 'rgba(243,196,119,0.6)';
      ctx.fillRect(bx + (leadMs / total) * bw, by, (windowMs / total) * bw, 8);
      const mk = bx + clamp(tt / total) * bw;
      ctx.fillStyle = `rgb(${col})`;
      ctx.fillRect(mk - 2, by - 6, 4, 20);
      ctx.globalAlpha = 1;
      parts.draw(ctx);

      if (outcome !== null && now - outAt > 520) {
        loop.stop();
        ac.abort();
        ro.disconnect();
        root.style.transition = 'opacity 0.25s';
        root.style.opacity = '0';
        setTimeout(() => root.remove(), 260);
        resolve(outcome);
      }
    });
    loop.start();
  });
}
