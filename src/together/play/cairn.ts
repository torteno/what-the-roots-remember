// STACK THE CAIRN — the offering shrine under the roots, at dusk. Stones swing in on a cord; let each one go over the
// last. A true one settles and steadies the pile; a crooked one leans it. The pile really has to balance.
import { Shake } from '../../minigames/shared/fx';
import { clamp, easeOutBack, lerp, seeded, sfx, TAU, vibrate } from '../../minigames/shared/util';
import type { GameResult } from '../../minigames/v2/kit/round';
import { grass, Layer, note, PENTA, redwoods, ridge, sky, stars, vignette } from './paint';
import { PlayStage, type PlayOpts } from './stage';

const ROUND = 60;

interface Stone { x: number; w: number; h: number; tone: number; seed: number; t: number }
interface Loose { x: number; y: number; vx: number; vy: number; a: number; va: number; s: Stone }

export function playCairn(o: PlayOpts = {}): Promise<GameResult> {
  return new Promise((resolve) => {
    const st = new PlayStage({
      id: 'cairn', title: 'Stack the Cairn', place: 'The offering shrine', seconds: ROUND, unit: 'Stones', live: o.live,
      epigraph: 'One stone for everything you’re thankful for. Wren says hers goes past the window.',
      how: [
        { icon: '●', text: 'Each stone swings above the pile. Press to let it go.' },
        { icon: '⚖', text: 'The pile has to balance. A true stone, dead centre, steadies everything under it.' },
        { icon: '△', text: 'If it topples, whatever is still standing is yours to build on.' },
      ],
      together: (rows) => ((n) => `${n} stone${n === 1 ? '' : 's'} between you`)(rows.reduce((a, r) => a + r.score, 0)),
    });
    const { fx, floats } = st;
    const shake = new Shake();
    shake.enabled = !st.reduced;
    const rnd = seeded(st.seed + 5);
    // sizes are dealt in order, the same for the whole circle. Units: 1 ≈ the width of the base slab
    const make = (n: number): Stone => {
      const k = Math.max(0.36, 0.86 - n * 0.016);
      return { x: 0, w: k * (0.74 + rnd() * 0.5), h: 0.15 + rnd() * 0.1, tone: rnd(), seed: Math.floor(rnd() * 1e5), t: 0 };
    };
    const pile: Stone[] = [], loose: Loose[] = [];
    let dealt = 0, held: Stone | null = make(dealt++), drop: { s: Stone; y: number; v: number } | null = null, rest = 0;
    let swing = 0, lean = 0, sway = 0, cam = 0, placed = 0, trues = 0, run = 0, tallest = 0, falls = 0;

    const unit = () => clamp(Math.min(st.w * 0.34, st.h * 0.36), 110, 300);
    const sx = (x: number) => st.w / 2 + x * unit();
    // (on a short screen the pile stands higher, clear of the hint)
    const floor = () => st.h * (st.h < 480 ? 0.75 : 0.84);
    const sy = (y: number) => floor() - (y - cam) * unit();
    const topOf = (n = pile.length) => pile.slice(0, n).reduce((a, s) => a + s.h, 0);
    const swingX = () => Math.sin(swing) * (0.62 + Math.min(0.28, pile.length * 0.012));
    const pace = () => 1.5 + Math.min(1.5, pile.length * 0.055);

    const letGo = () => {
      if (!st.playing || !held || drop) return;
      held.x = swingX();
      drop = { s: held, y: topOf() + 0.62, v: 0 };
      held = null;
      sfx('whoosh', { volume: 0.2, pitch: 1.3 });
    };
    /** the first joint whose load hangs past its edge (-1 = standing), and how near the worst one is (0..1) */
    const balance = () => {
      let worst = 0, at = -1, side = 0;
      for (let j = 0; j < pile.length; j++) {
        // stones j and up rest on stone j-1 (or on the slab)
        let m = 0, mx = 0;
        for (let i = j; i < pile.length; i++) {
          const q = pile[i].w * pile[i].h;
          m += q;
          mx += q * pile[i].x;
        }
        const under = j ? pile[j - 1] : { x: 0, w: 1.15 }, top = pile[j];
        const l = Math.max(under.x - under.w / 2, top.x - top.w / 2), r = Math.min(under.x + under.w / 2, top.x + top.w / 2);
        const c = (l + r) / 2, half = Math.max(0.001, (r - l) / 2), k = Math.abs(mx / m - c) / half;
        if (k > worst) {
          worst = k;
          side = Math.sign(mx / m - c);
        }
        if (k > 1 && at < 0) at = j;
      }
      return { worst, at, side };
    };
    const topple = (from: number, side: number) => {
      falls++;
      run = 0;
      let y = topOf(from);
      for (const s of pile.splice(from)) {
        loose.push({ x: s.x, y: y + s.h / 2, vx: side * (0.35 + Math.random() * 0.6), vy: 0.2 + Math.random() * 0.5, a: 0, va: side * (1 + Math.random() * 3), s });
        y += s.h;
      }
      shake.add(16);
      sfx('debris', { volume: 0.55 });
      sfx('door_stone', { volume: 0.35, pitch: 1.5 });
      vibrate([30, 40, 60]);
      st.call('Over it goes', 'warn', from ? `${from} still standing` : 'Start again from the slab');
    };
    const land = (s: Stone) => {
      const last = pile[pile.length - 1], under = last?.x ?? 0, uw = last?.w ?? 1.15, off = s.x - under, y = topOf();
      // missed altogether
      if (Math.abs(off) > (uw + s.w) / 2 - 0.02) {
        loose.push({ x: s.x, y: y + s.h / 2, vx: Math.sign(off) * 0.4, vy: -0.4, a: 0, va: Math.sign(off) * 3, s });
        run = 0;
        floats.add('Missed', sx(s.x), sy(y + 0.5), '#c7b9a4', 18);
        return;
      }
      const dead = Math.abs(off) < 0.05;
      if (dead) {
        run++;
        trues++;
        // a true stone steadies the pile: everything below eases toward the middle
        s.x = under + off * 0.2;
        for (const q of pile) q.x *= 0.82;
        s.x *= 0.82;
      } else run = 0;
      pile.push(s);
      placed++;
      tallest = Math.max(tallest, pile.length);
      const px = sx(s.x), py = sy(y);
      fx.burst(px, py, dead ? 18 : 9, { color: dead ? '255,220,150' : '170,160,145', kind: dead ? 'glow' : 'dust', speed: [30, 150], spread: Math.PI, dir: -Math.PI / 2, g: dead ? -20 : 80, drag: 2, size: dead ? 6 : 12, size1: 0, add: dead, alpha: dead ? 1 : 0.4 });
      sfx('door_stone', { volume: 0.2, pitch: 2 + s.tone * 0.5 });
      if (dead) {
        note(PENTA[Math.min(7, run)] * 2, { v: 0.8, len: 1.1 });
        floats.add(run > 1 ? `True ×${run}` : 'True', px, py - 30, '#ffe3ae', 22);
        vibrate(14);
      } else {
        note(PENTA[0], { v: 0.35, len: 0.35 });
        vibrate(6);
      }
      sway += clamp(off / s.w, -0.5, 0.5) * 0.5;
      const b = balance();
      if (b.at >= 0) topple(b.at, b.side);
    };

    st.canvas.addEventListener('pointerdown', letGo, { signal: st.ac.signal });
    st.onKey((e) => {
      if (!['Space', 'Enter', 'KeyE', 'ArrowDown'].includes(e.code) || e.repeat) return;
      e.preventDefault();
      letGo();
    });
    const finish = async (skipped: boolean) => {
      if (st.over) return;
      const n = pile.length, g = n >= 24 ? 3 : n >= 15 ? 2 : n >= 7 ? 1 : 0;
      resolve(await st.end(n, g, {
        title: ['A small thank-you', 'A fair cairn', 'Past the window', 'Wren is speechless'][g],
        story: falls ? 'It fell, and you built it again. Wren says that counts double.' : 'It never fell. Wren walked round it twice, not breathing, in case that was what was holding it up.',
        stats: [['Standing', String(n)], ['Stones set', String(placed)], ['True', String(trues)], ['Tallest', String(tallest)]],
        gradeLabel: ['Pebbles', 'Steady hands', 'Balanced', 'Hands like roots'][g],
      }, skipped, { placed }));
    };
    st.onSkip(() => void finish(true));

    // -------------------------------------------------------------- the shrine
    const back = new Layer((g, w, h) => {
      sky(g, w, h, [[0, '#141a33'], [0.4, '#3b3a5e'], [0.68, '#8d5c62'], [0.86, '#d9966a']]);
      stars(g, w, h * 0.5, 90, 3);
      ridge(g, w, h, h * 0.66, h * 0.07, 2, '#3b3850');
      redwoods(g, w, h * 0.78, { seed: 8, color: '#272a3c', size: h * 0.5, gap: w / 9 });
      redwoods(g, w, h * 0.86, { seed: 12, color: '#181d29', size: h * 0.72, gap: w / 5 });
    });
    const front = new Layer((g, w, h) => {
      // great roots arching either side of the shrine, and the mossy ground
      const y = h * (h < 480 ? 0.75 : 0.84);
      g.lineCap = 'round';
      for (const [lw, c] of [[0.15, '#1a1216'], [0.115, '#2a1c1e'], [0.05, '#3a2724']] as const) {
        g.lineWidth = h * lw;
        g.strokeStyle = c;
        g.beginPath();
        g.moveTo(-w * 0.05, h * 0.3);
        g.bezierCurveTo(w * 0.06, h * 0.32, w * 0.1, h * 0.62, w * 0.04, h * 0.98);
        g.stroke();
        g.beginPath();
        g.moveTo(w * 1.05, h * 0.2);
        g.bezierCurveTo(w * 0.93, h * 0.28, w * 0.92, h * 0.62, w * 0.98, h);
        g.stroke();
      }
      const gr = g.createLinearGradient(0, y, 0, h);
      gr.addColorStop(0, '#24382c');
      gr.addColorStop(1, '#0a120e');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(0, h);
      g.lineTo(0, y + 6);
      g.quadraticCurveTo(w * 0.5, y - 10, w, y + 6);
      g.lineTo(w, h);
      g.fill();
      grass(g, w, y + 6, { seed: 4, n: Math.round(w / 7), size: h * 0.045, color: '#1d3026' });
      // candles among the offerings
      const r = seeded(19);
      for (let i = 0; i < 11; i++) {
        const side = i % 2 ? 1 : -1, x = w / 2 + side * (w * 0.2 + r() * w * 0.2), cy = y + r() * h * 0.05, s = 5 + r() * 6;
        const gl = g.createRadialGradient(x, cy - s * 2.4, 0, x, cy - s * 2.4, s * 9);
        gl.addColorStop(0, 'rgba(255,188,104,0.55)');
        gl.addColorStop(1, 'rgba(255,150,60,0)');
        g.fillStyle = gl;
        g.fillRect(x - s * 9, cy - s * 12, s * 18, s * 18);
        g.fillStyle = '#e9d6b4';
        g.fillRect(x - s * 0.35, cy - s * 1.8, s * 0.7, s * 1.9);
        g.fillStyle = '#fff3cf';
        g.beginPath();
        g.ellipse(x, cy - s * 2.4, s * 0.26, s * 0.6, 0, 0, TAU);
        g.fill();
      }
    });
    const shape = (ctx: CanvasRenderingContext2D, s: Stone, x: number, y: number, rot: number, squash = 1) => {
      const u = unit(), w2 = (s.w / 2) * u, h2 = (s.h / 2) * u, r = seeded(s.seed), k = s.tone;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.scale(1 / Math.sqrt(squash), squash);
      const v = [0.86 + r() * 0.1, 0.8 + r() * 0.16, 0.84 + r() * 0.12, 0.8 + r() * 0.16];
      ctx.beginPath();
      ctx.moveTo(-w2, h2 * 0.1);
      ctx.bezierCurveTo(-w2 * 0.98, -h2 * v[0], -w2 * 0.55, -h2, 0, -h2 * 0.98);
      ctx.bezierCurveTo(w2 * 0.6, -h2, w2 * 0.98, -h2 * v[1], w2, h2 * 0.06);
      ctx.bezierCurveTo(w2 * 0.98, h2 * v[2], w2 * 0.6, h2, 0, h2 * 0.99);
      ctx.bezierCurveTo(-w2 * 0.6, h2, -w2 * 0.98, h2 * v[3], -w2, h2 * 0.1);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, -h2, 0, h2);
      g.addColorStop(0, `rgb(${lerp(158, 190, k)},${lerp(156, 168, k)},${lerp(168, 150, k)})`);
      g.addColorStop(0.5, `rgb(${lerp(104, 128, k)},${lerp(104, 110, k)},${lerp(118, 102, k)})`);
      g.addColorStop(1, `rgb(${lerp(46, 58, k)},${lerp(46, 48, k)},${lerp(58, 50, k)})`);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.clip();
      // speckle, a pale band, a cushion of moss on some
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = `rgba(${r() > 0.5 ? '255,245,230' : '20,18,26'},${0.1 + r() * 0.12})`;
        ctx.beginPath();
        ctx.arc((r() * 2 - 1) * w2, (r() * 2 - 1) * h2, 1 + r() * 2.2, 0, TAU);
        ctx.fill();
      }
      if (r() > 0.6) {
        ctx.strokeStyle = 'rgba(240,236,228,0.3)';
        ctx.lineWidth = 2 + r() * 4;
        ctx.beginPath();
        ctx.moveTo(-w2, h2 * (r() - 0.5));
        ctx.quadraticCurveTo(0, h2 * (r() - 0.5), w2, h2 * (r() - 0.5));
        ctx.stroke();
      }
      if (r() > 0.62) {
        ctx.fillStyle = 'rgba(96,138,92,0.5)';
        ctx.beginPath();
        ctx.ellipse((r() - 0.5) * w2, -h2 * 1.02, w2 * 0.5, h2 * 0.42, 0, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    };

    st.run((dt, t) => {
      const d = st.tick(dt);
      const { ctx, w, h } = st, u = unit();
      if (st.started && !st.over && st.time >= ROUND && !drop) void finish(false);
      if (!st.over) swing += (d || (st.time < 0 ? dt : 0)) * pace();
      if (drop) {
        drop.v += dt * 5.4;
        drop.y -= drop.v * dt;
        if (drop.y <= topOf()) {
          const s = drop.s;
          drop = null;
          rest = 0.22;
          land(s);
        }
      } else if (!held && !st.over && (rest -= dt) <= 0) held = make(dealt++);
      for (const s of pile) s.t += dt;
      for (let i = loose.length - 1; i >= 0; i--) {
        const l = loose[i];
        l.vy -= dt * 4.6;
        l.x += l.vx * dt;
        l.y += l.vy * dt;
        l.a += l.va * dt;
        let gone = l.y < cam - 1.2;
        if (!gone && l.y < 0.05 && l.vy < 0) {
          l.vy *= -0.3;
          l.vx *= 0.7;
          l.va *= 0.6;
          gone = Math.abs(l.vy) < 0.25;
        }
        if (gone) loose.splice(i, 1);
      }
      const b = balance(), nervous = clamp((b.worst - 0.45) / 0.55);
      sway *= Math.exp(-dt * 2.2);
      lean += (b.side * b.worst * 0.028 + sway * 0.05 - lean) * (1 - Math.exp(-dt * 4));
      const top = topOf(), wantCam = Math.max(0, top - (h * 0.4) / u);
      cam += (wantCam - cam) * (1 - Math.exp(-dt * 3));
      shake.update(dt);
      if (st.playing) st.coach(placed < 2 ? `${st.touch ? '<b>Tap</b>' : '<b>Click</b> or <span class="key">Space</span>'} to let the stone go` : nervous > 0.5 ? 'It’s leaning. Put the next one on the <b>other side</b>.' : '');

      // ------------------------------------------------------------ draw
      ctx.save();
      ctx.translate(shake.x, shake.y);
      const par = cam * u;
      ctx.fillStyle = '#141a33';
      ctx.fillRect(-30, -30, w + 60, h + 60);
      ctx.drawImage(back.get(w, h, 1), 0, par * 0.12, w, h);
      ctx.drawImage(front.get(w, h, 1), 0, par, w, h);
      // the slab
      const gy = sy(0);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(w / 2, gy + u * 0.13, u * 0.8, u * 0.07, 0, 0, TAU);
      ctx.fill();
      const sg = ctx.createLinearGradient(0, gy, 0, gy + u * 0.14);
      sg.addColorStop(0, '#8c8076');
      sg.addColorStop(1, '#3b3434');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.roundRect(w / 2 - u * 0.66, gy, u * 1.32, u * 0.13, u * 0.05);
      ctx.fill();
      // the pile bends the way it wants to fall
      let y = 0;
      for (const s of pile) {
        const k = y + s.h / 2, quiver = nervous > 0.2 ? Math.sin(t * 17 + y * 4) * nervous * 0.0035 * y : 0;
        shape(ctx, s, sx(s.x + lean * k * k * 0.55 + quiver), sy(k), lean * k * 0.6, s.t < 0.3 ? lerp(0.82, 1, easeOutBack(clamp(s.t / 0.3))) : 1);
        y += s.h;
      }
      for (const l of loose) shape(ctx, l.s, sx(l.x), sy(l.y), l.a);
      if (drop) shape(ctx, drop.s, sx(drop.s.x), sy(drop.y + drop.s.h / 2), 0);
      if (held && !st.over) {
        const X = sx(swingX()), hy = sy(top + 0.62 + held.h / 2), half = (held.h / 2) * u;
        ctx.strokeStyle = 'rgba(214,190,150,0.75)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(w / 2, -30);
        ctx.quadraticCurveTo(lerp(w / 2, X, 0.7), hy * 0.5, X, hy - half);
        ctx.stroke();
        // a faint line down to where it would land
        ctx.setLineDash([3, 9]);
        ctx.strokeStyle = 'rgba(255,236,200,0.22)';
        ctx.beginPath();
        ctx.moveTo(X, hy + half + 4);
        ctx.lineTo(X, sy(top) - 2);
        ctx.stroke();
        ctx.setLineDash([]);
        shape(ctx, held, X, hy, -Math.cos(swing) * 0.08);
      }
      fx.update(dt);
      fx.draw(ctx);
      floats.update(dt);
      floats.draw(ctx);
      ctx.restore();
      vignette(ctx, w, h, 0.55);
      st.show(dt, pile.length);
    });
  });
}
