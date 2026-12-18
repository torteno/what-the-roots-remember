// FIREFLY LANTERNS — a meadow after dark. Fireflies follow a small light if it moves gently, and scatter if it doesn't.
// Lead as many as you can into whichever lantern is open. More at once is worth more. The same gusts for everybody.
import { clamp, lerp, noise1, seeded, sfx, TAU, vibrate } from '../../minigames/shared/util';
import { glow } from '../../minigames/shared/fx';
import type { GameResult } from '../../minigames/v2/kit/round';
import { grass, Layer, note, PENTA, redwoods, ridge, sky, stars, vignette } from './paint';
import { PlayStage, type PlayOpts } from './stage';

const ROUND = 60;
const COUNT = 34;
const FAST = 0.95; // light speed (screen heights per second) that frightens them
const OPEN = 11; // seconds each lantern stays open

interface Fly { x: number; y: number; vx: number; vy: number; ph: number; fear: number; on: number; tail: number }

export function playFlies(o: PlayOpts = {}): Promise<GameResult> {
  return new Promise((resolve) => {
    const st = new PlayStage({
      id: 'flies', title: 'Firefly Lanterns', place: 'The meadow', seconds: ROUND, unit: 'Fireflies', live: o.live,
      epigraph: 'Don’t chase them. Nobody ever caught one by chasing.',
      how: [
        { icon: '✦', text: 'Move your light slowly. Fireflies near it will follow. Move fast and they scatter.' },
        { icon: '⌂', text: 'Lead them into the lantern that is open. It changes every few seconds.' },
        { icon: '≈', text: 'When the wind picks up, hold still and keep them close.' },
      ],
    });
    const { fx, floats } = st;
    const rnd = seeded(st.seed + 41);
    // positions are in screen heights (x from -a/2 to a/2, y 0 top to 1 bottom), so every screen plays the same size
    const A = () => clamp(st.w / st.h, 0.5, 2.1);
    const flies: Fly[] = [];
    const spawn = (f?: Fly): Fly => {
      const q = f ?? ({} as Fly);
      return Object.assign(q, { x: (rnd() - 0.5) * A() * 0.94, y: 0.84 + rnd() * 0.1, vx: 0, vy: -0.05 - rnd() * 0.05, ph: rnd() * 9, fear: 0, on: 0, tail: 0 });
    };
    for (let i = 0; i < COUNT; i++) {
      const f = spawn();
      f.y = 0.35 + rnd() * 0.5;
      f.on = 1;
      flies.push(f);
    }
    const homes: [number, number][] = [[-0.38, 0.3], [0.36, 0.27], [0, 0.22], [-0.2, 0.46], [0.24, 0.5]];
    const order = Array.from({ length: 12 }, () => Math.floor(rnd() * 5)).reduce<number[]>((a, v) => (a.push(v === a[a.length - 1] ? (v + 1 + Math.floor(rnd() * 3)) % 5 : v), a), []);
    const gusts = [13 + rnd() * 4, 27 + rnd() * 4, 41 + rnd() * 4].map((at) => ({ at, dir: rnd() > 0.5 ? 1 : -1, told: false }));
    const light = { x: 0, y: 0.6, tx: 0, ty: 0.6, sp: 0 };
    const keys = new Set<string>();
    let score = 0, best = 0, batch = 0, batchT = 0, scared = 0, open = -1, caught = 0;
    const full = [0, 0, 0, 0, 0], pulse = [0, 0, 0, 0, 0];

    const aim = (e: PointerEvent) => {
      const p = st.pos(e);
      light.tx = clamp((p.x - st.w / 2) / st.h, -A() / 2, A() / 2);
      light.ty = clamp(p.y / st.h, 0.04, 0.95);
    };
    st.canvas.addEventListener('pointermove', aim, { signal: st.ac.signal });
    st.canvas.addEventListener('pointerdown', aim, { signal: st.ac.signal });
    const DIRS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] };
    st.onKey((e) => {
      if (!DIRS[e.code]) return;
      keys.add(e.code);
      e.preventDefault();
    }, (e) => keys.delete(e.code));

    const finish = async (skipped: boolean) => {
      if (st.over) return;
      bank();
      const g = score >= 130 ? 3 : score >= 75 ? 2 : score >= 28 ? 1 : 0;
      resolve(await st.end(score, g, {
        title: ['A little light', 'Enough to read by', 'A lantern-keeper', 'The meadow came with you'][g],
        story: best >= 12 ? `${best} at once. For a moment you could not see the lantern for the light.` : 'In the morning you open the lids. They are in no hurry to leave.',
        stats: [['Score', String(score)], ['Fireflies', String(caught)], ['Most at once', String(best)], ['Scares', String(scared)]],
        gradeLabel: ['Too eager', 'Patient', 'Gentle', 'Still as a tree'][g],
      }, skipped, { best, caught }));
    };
    st.onSkip(() => void finish(true));
    /** a group that went in together is worth more than the same number one by one */
    const bank = () => {
      if (!batch) return;
      const pts = batch + Math.floor((batch * (batch - 1)) / 8);
      score += pts;
      best = Math.max(best, batch);
      if (batch > 1) floats.add(`${batch} together +${pts}`, st.w / 2 + lampAt(Math.max(0, open)).x * st.h, lampAt(Math.max(0, open)).y * st.h - 44, '#ffe9b4', 20 + Math.min(14, batch));
      batch = 0;
    };
    const lampAt = (i: number) => ({ x: homes[i][0] * A() * 0.92, y: homes[i][1] + (st.portrait ? 0.04 : 0) });

    // -------------------------------------------------------------- the meadow
    const back = new Layer((g, w, h) => {
      sky(g, w, h, [[0, '#070d1f'], [0.5, '#12233b'], [0.8, '#1f3a45'], [1, '#14261f']]);
      stars(g, w, h * 0.6, 160, 11);
      ridge(g, w, h, h * 0.64, h * 0.06, 6, '#12212c');
      redwoods(g, w, h * 0.76, { seed: 14, color: '#0e1a22', size: h * 0.46, gap: w / 11 });
      ridge(g, w, h, h * 0.8, h * 0.03, 3, '#0d1a17');
      grass(g, w, h * 0.83, { seed: 2, n: Math.round(w / 4), size: h * 0.06, color: '#12241d' });
      // the bough the lanterns hang from
      g.strokeStyle = '#0a1114';
      g.lineCap = 'round';
      g.lineWidth = h * 0.035;
      g.beginPath();
      g.moveTo(-10, h * 0.02);
      g.bezierCurveTo(w * 0.3, h * 0.1, w * 0.65, -h * 0.02, w + 10, h * 0.07);
      g.stroke();
    });
    const frontG = new Layer((g, w, h) => {
      grass(g, w, h + 4, { seed: 6, n: Math.round(w / 5), size: h * 0.17, color: '#0a1511' });
      grass(g, w, h + 4, { seed: 9, n: Math.round(w / 9), size: h * 0.12, color: '#060d0b' });
    });

    st.run((dt, t) => {
      const d = st.tick(dt);
      const { ctx, w, h } = st, a = A();
      if (st.started && !st.over && st.time >= ROUND) void finish(false);
      const T = Math.max(0, st.time), slot = Math.floor(T / OPEN), was = open;
      open = st.time > 0 ? order[slot % order.length] : order[0];
      if (open !== was && was >= 0 && st.playing) {
        bank();
        sfx('ui_confirm', { volume: 0.25, pitch: 0.8 });
        pulse[open] = 1;
      }
      const closing = OPEN - (T % OPEN);
      // gusts
      let wind = noise1(t * 0.2, 3) * 0.03;
      for (const g of gusts) {
        const k = T - g.at;
        if (k > -1.6 && k < 2.6) {
          wind += g.dir * 0.34 * Math.sin(Math.PI * clamp((k + 0.2) / 2.8));
          if (!g.told && st.playing) {
            g.told = true;
            st.call('The wind', 'info', 'Hold still');
            sfx('wind_gust', { volume: 0.5 });
          }
        }
      }
      // the light
      const ax = st.stick();
      let kx = ax.x, ky = ax.y;
      for (const k of keys) (kx += DIRS[k][0]), (ky += DIRS[k][1]);
      if (kx || ky) {
        light.tx = clamp(light.tx + clamp(kx, -1, 1) * dt * 0.62, -a / 2, a / 2);
        light.ty = clamp(light.ty + clamp(ky, -1, 1) * dt * 0.62, 0.04, 0.95);
      }
      const px = light.x, py = light.y, f = 1 - Math.exp(-dt * 13);
      light.x += (light.tx - light.x) * f;
      light.y += (light.ty - light.y) * f;
      const sp = dt > 0 ? Math.hypot(light.x - px, light.y - py) / dt : 0;
      light.sp += (sp - light.sp) * (1 - Math.exp(-dt * 10));
      const scare = light.sp > FAST && st.time > 0;

      // fireflies
      let near = 0;
      const lamp = lampAt(open);
      let startled = false;
      for (const q of flies) {
        q.ph += dt * (2 + (q.fear > 0 ? 5 : 0));
        q.on = Math.min(1, q.on + dt * 0.9);
        q.fear = Math.max(0, q.fear - dt);
        const dx = light.x - q.x, dy = light.y - q.y, r = Math.hypot(dx, dy) || 1e-3;
        let fx_ = noise1(t * 0.5 + q.ph, 5) * 0.12, fy_ = noise1(t * 0.5 + q.ph, 12) * 0.12 + (0.52 - q.y) * 0.05;
        if (r < 0.3) {
          if (scare && r < 0.24 && q.fear <= 0) {
            q.fear = 1.5;
            q.vx -= (dx / r) * 0.75;
            q.vy -= (dy / r) * 0.75;
            startled = true;
          } else if (q.fear <= 0) {
            near++;
            // drawn in, but never quite touching: they circle
            const pull = clamp((r - 0.045) / 0.12, -0.6, 1) * 1.7;
            fx_ += (dx / r) * pull + (-dy / r) * 0.5 * (q.ph % 2 > 1 ? 1 : -1);
            fy_ += (dy / r) * pull + (dx / r) * 0.5 * (q.ph % 2 > 1 ? 1 : -1);
          }
        }
        const ldx = lamp.x - q.x, ldy = lamp.y - q.y, lr = Math.hypot(ldx, ldy);
        if (st.playing && lr < 0.12 && q.fear <= 0) {
          fx_ += (ldx / lr) * 2.6;
          fy_ += (ldy / lr) * 2.6;
        }
        fx_ += wind * (q.fear > 0 ? 1.3 : r < 0.12 ? 0.7 : 1.5);
        q.vx += fx_ * dt;
        q.vy += fy_ * dt;
        const drag = Math.exp(-dt * (q.fear > 0 ? 1.1 : 2.6));
        q.vx *= drag;
        q.vy *= drag;
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        if (st.playing && lr < 0.036 && q.fear <= 0) {
          batch++;
          batchT = 0.8;
          caught++;
          full[open] = Math.min(1, full[open] + 0.07);
          pulse[open] = 1;
          note(PENTA[Math.min(7, batch - 1)] * 2, { v: 0.5, len: 0.7, pan: lamp.x });
          if (batch % 4 === 1) vibrate(8);
          fx.burst(w / 2 + lamp.x * h, lamp.y * h, 6, { color: '226,255,150', speed: [20, 90], drag: 2, size: 5, size1: 0 });
          spawn(q);
        } else if (Math.abs(q.x) > a / 2 + 0.06 || q.y < -0.06 || q.y > 1.05) spawn(q);
      }
      if (startled && st.playing) {
        scared++;
        sfx('leaves_rustle', { volume: 0.25, pitch: 1.5 });
        if (scared < 4) floats.add('Too fast', w / 2 + light.x * h, light.y * h - 34, '#c7b9a4', 16);
      }
      if (batch && (batchT -= d) <= 0) bank();
      if (st.playing) st.coach(caught < 3 ? (near > 2 ? 'Now lead them to the <b>open lantern</b>, gently' : `${st.touch ? 'Drag' : 'Move'} your light <b>slowly</b> among the fireflies`) : closing < 3 ? 'This lantern is closing' : '');

      // ------------------------------------------------------------ draw
      ctx.drawImage(back.get(w, h, 1), 0, 0, w, h);
      const X = (x: number) => w / 2 + x * h, Y = (y: number) => y * h;
      // lanterns
      for (let i = 0; i < 5; i++) {
        pulse[i] = Math.max(0, pulse[i] - dt * 1.8);
        const L = lampAt(i), on = i === open && st.time > -2.5, s = h * 0.042, sw = Math.sin(t * 0.9 + i * 2) * 0.05 + wind * 0.5, lx = X(L.x) + sw * h * 0.06, ly = Y(L.y);
        ctx.strokeStyle = 'rgba(150,130,100,0.6)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(X(L.x) - sw * 10, Y(0.045));
        ctx.lineTo(lx, ly - s * 1.25);
        ctx.stroke();
        const lit = Math.min(1, full[i] * 0.8 + pulse[i] * 0.5 + (on ? 0.22 : 0));
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const R = s * (2.6 + lit * 3.4);
        ctx.globalAlpha = 0.18 + lit * 0.72;
        ctx.drawImage(glow('236,246,150', 128), lx - R, ly - R, R * 2, R * 2);
        ctx.restore();
        ctx.fillStyle = `rgba(${lerp(60, 250, lit)},${lerp(66, 246, lit)},${lerp(56, 176, lit)},${0.5 + lit * 0.4})`;
        ctx.beginPath();
        ctx.roundRect(lx - s * 0.62, ly - s, s * 1.24, s * 2, s * 0.35);
        ctx.fill();
        ctx.strokeStyle = on ? '#ffe9b0' : 'rgba(150,128,92,0.85)';
        ctx.lineWidth = on ? 3 : 2;
        ctx.stroke();
        ctx.fillStyle = on ? '#8a6a3c' : '#4a3b28';
        // the lid swings back on the open one
        ctx.save();
        ctx.translate(lx + s * 0.66, ly - s * 1.02);
        ctx.rotate(on ? -2.1 + pulse[i] * 0.2 : 0);
        ctx.fillRect(-s * 1.32, -s * 0.18, s * 1.32, s * 0.2);
        ctx.restore();
        if (on) {
          ctx.strokeStyle = `rgba(255,236,180,${closing < 3 ? 0.35 + 0.5 * Math.abs(Math.sin(t * 6)) : 0.6})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(lx, ly, s * 2.1, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(closing / OPEN));
          ctx.stroke();
        }
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const img = glow('214,255,120', 64), core = glow('255,255,225', 32);
      for (const q of flies) {
        const b = q.on * (0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(q.ph * 1.6), 2)), R = h * 0.024, x = X(q.x), y = Y(q.y);
        ctx.globalAlpha = b;
        ctx.drawImage(img, x - R, y - R, R * 2, R * 2);
        ctx.drawImage(core, x - R * 0.28, y - R * 0.28, R * 0.56, R * 0.56);
      }
      // your own light: steadier and warmer, and it reddens when you move too quickly
      const hot = clamp((light.sp - FAST * 0.55) / (FAST * 0.45)), R = h * (0.085 + 0.006 * Math.sin(t * 3)), lx = X(light.x), ly = Y(light.y);
      ctx.globalAlpha = 0.85;
      ctx.drawImage(glow(hot > 0.5 ? '255,140,90' : '255,214,140', 128), lx - R, ly - R, R * 2, R * 2);
      ctx.drawImage(core, lx - 9, ly - 9, 18, 18);
      ctx.globalAlpha = 0.2 + hot * 0.4;
      ctx.strokeStyle = hot > 0.5 ? '#ff9b6a' : '#ffe3ae';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(lx, ly, h * 0.12, 0, TAU);
      ctx.stroke();
      ctx.restore();
      fx.update(dt);
      fx.draw(ctx);
      floats.update(dt);
      floats.draw(ctx);
      ctx.save();
      ctx.translate(wind * 40, 0);
      ctx.drawImage(frontG.get(w, h, 1), -8, 0, w + 16, h);
      ctx.restore();
      vignette(ctx, w, h, 0.55);
      st.show(dt, score + batch, score);
    });
  });
}
