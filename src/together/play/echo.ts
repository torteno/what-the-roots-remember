// ECHO STONES — five standing stones in the caves, each with its own note. The dark sings a phrase; sing it back. Each
// phrase is one note longer, and every third one the cave wants to hear backwards. The same phrases for the whole circle.
import { input } from '../../core/input';
import { clamp, lerp, seeded, sfx, TAU, vibrate } from '../../minigames/shared/util';
import type { GameResult } from '../../minigames/v2/kit/round';
import { Layer, note, PENTA, rgb, vignette, type RGB } from './paint';
import { PlayStage, type PlayOpts } from './stage';

const ROUND = 70;
const STONES: { c: RGB; f: number }[] = [
  { c: [183, 156, 255], f: PENTA[0] },
  { c: [111, 182, 255], f: PENTA[2] },
  { c: [127, 240, 220], f: PENTA[3] },
  { c: [243, 196, 119], f: PENTA[4] },
  { c: [255, 138, 122], f: PENTA[6] },
];

export function playEcho(o: PlayOpts = {}): Promise<GameResult> {
  return new Promise((resolve) => {
    const st = new PlayStage({
      id: 'echo', title: 'Echo Stones', place: 'The singing cave', seconds: ROUND, unit: 'Notes', tone: 'silver', live: o.live,
      epigraph: 'Whatever you say to the dark, it says back. So say something worth hearing twice.',
      how: [
        { icon: '♪', text: 'Listen while the stones light up, one after another.' },
        { icon: '◆', text: input.isTouch ? 'Tap them in the same order.' : 'Strike them in the same order. Click them, or press <span class="key">1</span> to <span class="key">5</span>.' },
        { icon: '⇄', text: 'When the cave turns the phrase around, answer it backwards.' },
      ],
      together: (rows) => ((n) => `${n} note${n === 1 ? '' : 's'} between you`)(rows.reduce((a, r) => a + r.score, 0)),
    });
    const { fx, floats } = st;
    /** phrase number n is the same for a whole circle, however fast each player gets there */
    const deal = (turn: number, n: number) => {
      const rnd = seeded(st.seed * 31 + turn * 7919);
      const p: number[] = [];
      while (p.length < n) {
        const k = Math.floor(rnd() * 5);
        if (p.length > 1 && p[p.length - 1] === k && p[p.length - 2] === k) continue;
        p.push(k);
      }
      return p;
    };
    let phrase: number[] = [], back = false, len = 3, turn = 0, at = 0, mode: 'wait' | 'listen' | 'answer' | 'right' | 'wrong' = 'wait', clock = 0, next = 0;
    let score = 0, longest = 0, right = 0, wrong = 0, focus = 2, keyed = false, over = -1;
    const lit = [0, 0, 0, 0, 0], hover = [0, 0, 0, 0, 0];

    const start = (delay: number) => {
      phrase = deal(turn, len);
      back = turn % 3 === 2;
      turn++;
      at = 0;
      mode = 'wait';
      next = clock + delay + (back ? 0.9 : 0);
      if (back) st.banner('The cave turns it around', 'Answer backwards', 1500);
    };
    const want = () => (back ? phrase[phrase.length - 1 - at] : phrase[at]);

    const place = (i: number) => {
      const { w, h } = st, k = (i - 2) / 2, wide = Math.min(w * 0.38, h * 0.72);
      const s = clamp(Math.min(w / 7.4, h / 4.6), 42, 150) * (1 - Math.abs(k) * 0.12);
      return { x: w / 2 + k * wide, y: h * (st.portrait ? 0.6 : 0.74) - Math.abs(k) * h * 0.045, s };
    };
    const strike = (i: number, mine: boolean) => {
      lit[i] = 1;
      const p = place(i), c = STONES[i].c;
      note(STONES[i].f * 2, { v: mine ? 1 : 0.8, len: 1.4, pan: (i - 2) * 0.3 });
      note(STONES[i].f, { v: 0.5, len: 1.8, pan: (i - 2) * 0.3 });
      fx.burst(p.x, p.y - p.s * 1.1, mine ? 16 : 8, { color: c.join(','), speed: [20, 130], g: -30, drag: 1.6, size: 6, size1: 0, maxLife: [0.5, 1.1] });
    };
    const answer = (i: number) => {
      if (!st.playing || mode !== 'answer') return;
      strike(i, true);
      vibrate(8);
      if (i !== want()) {
        mode = 'wrong';
        wrong++;
        next = clock + 1.15;
        len = Math.max(3, len - 1);
        sfx('rumble', { volume: 0.3, pitch: 1.3 });
        st.call('The dark swallowed it', 'warn', 'It tries a shorter one');
        return;
      }
      at++;
      score++;
      if (at < phrase.length) return;
      mode = 'right';
      right++;
      longest = Math.max(longest, phrase.length);
      const bonus = phrase.length >= 6 ? 2 : 1;
      score += bonus;
      next = clock + 0.95;
      len = Math.min(9, len + 1);
      floats.add(`+${phrase.length + bonus}`, st.w / 2, st.h * 0.34, '#dffbff', 30, 1.2);
      for (let k = 0; k < 5; k++) note(STONES[k].f * 4, { v: 0.22, len: 0.9, delay: 0.08 + k * 0.06 });
    };

    const hit = (e: PointerEvent) => {
      const p = st.pos(e);
      let b = -1, bd = 1;
      for (let i = 0; i < 5; i++) {
        const q = place(i), d = Math.hypot((p.x - q.x) / (q.s * 0.72), (p.y - (q.y - q.s * 0.85)) / (q.s * 1.35));
        if (d < bd) {
          bd = d;
          b = i;
        }
      }
      return b;
    };
    st.canvas.addEventListener('pointermove', (e) => {
      over = hit(e);
      st.canvas.style.cursor = over >= 0 ? 'pointer' : '';
    }, { signal: st.ac.signal });
    st.canvas.addEventListener('pointerdown', (e) => {
      const i = hit(e);
      keyed = false;
      if (i >= 0) answer(i);
    }, { signal: st.ac.signal });
    st.onKey((e) => {
      const n = /^(?:Digit|Numpad)([1-5])$/.exec(e.code);
      if (n) return answer(+n[1] - 1);
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') focus = Math.max(0, focus - 1);
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') focus = Math.min(4, focus + 1);
      else if (e.code === 'Enter' || e.code === 'Space') {
        if (!e.repeat) answer(focus);
      } else return;
      keyed = true;
      e.preventDefault();
    });

    const finish = async (skipped: boolean) => {
      if (st.over) return;
      const g = score >= 62 ? 3 : score >= 36 ? 2 : score >= 14 ? 1 : 0;
      resolve(await st.end(score, g, {
        title: ['The cave hums to itself', 'An answer', 'A conversation', 'The dark knows your voice'][g],
        story: longest >= 7 ? `${longest} notes in a row, and not one of them lost. Far below, something hummed the last one again.` : 'You could still hear it on the way out: your own small tune, going on without you.',
        stats: [['Notes', String(score)], ['Longest phrase', String(longest)], ['Answered', String(right)], ['Swallowed', String(wrong)]],
        gradeLabel: ['Listen first', 'In tune', 'Clear as water', 'Perfect pitch'][g],
        tone: 'silver',
      }, skipped, { longest }));
    };
    st.onSkip(() => void finish(true));

    // -------------------------------------------------------------- the cave
    const cave = new Layer((g, w, h) => {
      const bg = g.createRadialGradient(w / 2, h * 0.42, 0, w / 2, h * 0.5, Math.max(w, h) * 0.7);
      bg.addColorStop(0, '#1d3340');
      bg.addColorStop(0.45, '#0f1b24');
      bg.addColorStop(1, '#05090d');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      const r = seeded(77);
      // hanging stone, far to near
      for (let d = 0; d < 3; d++) {
        g.fillStyle = ['#142632', '#0d1a23', '#070e14'][d];
        for (let x = -20; x < w + 40; x += w / (26 - d * 7)) {
          const l = h * (0.07 + 0.05 * d + r() * (0.13 + d * 0.06)) * (0.5 + Math.abs(x / w - 0.5) * 1.5), b = (w / 26) * (0.7 + r() * 0.9 + d * 0.5);
          g.beginPath();
          g.moveTo(x - b, -4);
          g.quadraticCurveTo(x - b * 0.2, l * 0.4, x + (r() - 0.5) * 6, l);
          g.quadraticCurveTo(x + b * 0.3, l * 0.4, x + b, -4);
          g.fill();
        }
      }
      // silver threads in the wall
      for (let i = 0; i < 9; i++) {
        let x = r() * w, y = h * (0.12 + r() * 0.3);
        g.strokeStyle = `rgba(190,236,250,${0.08 + r() * 0.15})`;
        g.lineWidth = 1 + r();
        g.beginPath();
        g.moveTo(x, y);
        for (let k = 0; k < 8; k++) g.lineTo((x += (r() - 0.45) * 44), (y += r() * 26));
        g.stroke();
      }
      // a still pool
      const py = h * 0.74, pg = g.createLinearGradient(0, py, 0, h);
      pg.addColorStop(0, '#173441');
      pg.addColorStop(1, '#060c11');
      g.fillStyle = pg;
      g.fillRect(0, py, w, h - py);
      g.strokeStyle = 'rgba(150,200,215,0.12)';
      for (let i = 0; i < 14; i++) {
        const y = py + 6 + r() * (h - py), x = r() * w;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 40 + r() * 120, y);
        g.stroke();
      }
    });
    const tint = (c: RGB, base: RGB, k: number): RGB => [0, 1, 2].map((i) => Math.round(lerp(base[i], c[i], k))) as RGB;
    const stone = (ctx: CanvasRenderingContext2D, i: number, t: number) => {
      const { x, y, s } = place(i), c = STONES[i].c, l = lit[i], glow = Math.min(1, l + hover[i] * 0.25 + (keyed && focus === i ? 0.22 : 0));
      const r = seeded(300 + i);
      const pts: [number, number][] = [[-0.36, 0], [-0.44, -0.6], [-0.3 + r() * 0.08, -1.35], [-0.06, -1.82 - r() * 0.22], [0.22, -1.5], [0.4, -0.75], [0.34, 0]];
      const path = (f: number) => {
        ctx.beginPath();
        pts.forEach(([a, b], k) => (k ? ctx.lineTo(x + a * s, y + b * s * f) : ctx.moveTo(x + a * s, y + b * s * f)));
        ctx.closePath();
      };
      // its reflection in the pool
      ctx.globalAlpha = 0.16 + glow * 0.34;
      path(-0.5);
      const rg = ctx.createLinearGradient(0, y, 0, y + s);
      rg.addColorStop(0, rgb(c, 0.8));
      rg.addColorStop(1, rgb(c, 0));
      ctx.fillStyle = rg;
      ctx.fill();
      ctx.globalAlpha = 1;
      if (glow > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const R = s * (1.7 + l * 0.8), gl = ctx.createRadialGradient(x, y - s * 0.95, 0, x, y - s * 0.95, R);
        gl.addColorStop(0, rgb(c, 0.5 * glow));
        gl.addColorStop(1, rgb(c, 0));
        ctx.fillStyle = gl;
        ctx.fillRect(x - R, y - s * 0.95 - R, R * 2, R * 2);
        ctx.restore();
      }
      path(1);
      const g = ctx.createLinearGradient(x - s * 0.4, y - s * 1.8, x + s * 0.4, y);
      g.addColorStop(0, rgb(tint(c, [70, 90, 105], 0.35 + glow * 0.6)));
      g.addColorStop(1, rgb(tint(c, [18, 28, 36], glow * 0.35)));
      ctx.fillStyle = g;
      ctx.fill();
      // facets and a carved spiral
      ctx.strokeStyle = rgb([255, 255, 255], 0.1 + glow * 0.4);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(x + pts[3][0] * s, y + pts[3][1] * s);
      ctx.lineTo(x + 0.03 * s, y - 0.8 * s);
      ctx.lineTo(x - 0.02 * s, y);
      ctx.moveTo(x + 0.03 * s, y - 0.8 * s);
      ctx.lineTo(x + pts[5][0] * s, y + pts[5][1] * s);
      ctx.stroke();
      ctx.strokeStyle = rgb(c, 0.5 + glow * 0.5);
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k <= 26; k++) {
        const a = (k / 26) * TAU * 1.6 + t * 0.05, q = (k / 26) * s * 0.15;
        ctx[k ? 'lineTo' : 'moveTo'](x - 0.1 * s + Math.cos(a) * q, y - 0.42 * s + Math.sin(a) * q);
      }
      ctx.stroke();
      if (!st.touch) {
        ctx.font = '600 13px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = `rgba(225,240,245,${0.4 + glow * 0.5})`;
        ctx.fillText(String(i + 1), x, y + 20);
      }
    };

    st.run((dt, t) => {
      const d = st.tick(dt);
      clock += d;
      const { ctx, w, h } = st;
      if (st.started && !st.over && st.time >= ROUND) void finish(false);
      if (st.playing) {
        if (!phrase.length) start(0.3);
        const pace = Math.max(0.3, 0.52 - phrase.length * 0.022);
        if (mode === 'wait' && clock >= next) {
          mode = 'listen';
          at = 0;
          next = clock;
        }
        if (mode === 'listen' && clock >= next) {
          if (at < phrase.length) {
            strike(phrase[at++], false);
            next = clock + pace;
          } else {
            at = 0;
            mode = 'answer';
          }
        }
        if ((mode === 'right' || mode === 'wrong') && clock >= next) start(mode === 'wrong' ? 0.4 : 0.25);
        st.coach(mode === 'answer' ? (back ? 'Now sing it <b>backwards</b>' : 'Now sing it <b>back</b>') : mode === 'listen' || mode === 'wait' ? 'Listen…' : '');
      }
      for (let i = 0; i < 5; i++) {
        lit[i] = Math.max(0, lit[i] - dt * 2.4);
        hover[i] += ((over === i && mode === 'answer' ? 1 : 0) - hover[i]) * Math.min(1, dt * 10);
      }

      ctx.drawImage(cave.get(w, h, 1), 0, 0, w, h);
      for (const i of [0, 4, 1, 3, 2]) stone(ctx, i, t);
      // what has been sung so far
      if (phrase.length) {
        const n = phrase.length, gap = Math.min(30, (w * 0.8) / n), y = h * 0.2, done = mode === 'right' ? n : at;
        for (let k = 0; k < n; k++) {
          const X = w / 2 + (k - (n - 1) / 2) * gap, on = (mode === 'answer' || mode === 'right') && k < done;
          const c: RGB = on ? STONES[back ? phrase[n - 1 - k] : phrase[k]].c : [160, 190, 200];
          ctx.beginPath();
          ctx.arc(X, y, on ? 6 : 4, 0, TAU);
          ctx.fillStyle = rgb(c, on ? 1 : mode === 'listen' && k < at ? 0.7 : 0.25);
          ctx.fill();
        }
        if (back) {
          ctx.font = 'italic 15px Lora, Georgia, serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(200,240,250,0.8)';
          ctx.fillText('backwards', w / 2, y + 28);
        }
      }
      fx.update(dt);
      fx.draw(ctx);
      floats.update(dt);
      floats.draw(ctx);
      vignette(ctx, w, h, 0.5);
      st.show(dt, score);
    });
  });
}
