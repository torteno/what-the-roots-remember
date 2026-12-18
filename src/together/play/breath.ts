// ONE BREATH — at the Mother Tree's roots. The tree breathes, slowly. Hold to breathe in with it, let go to breathe out.
// There is nothing to win: the closer the circle keeps together, the further the light climbs up the trunk.
import { clamp, lerp, noise1, seeded, sfx, TAU } from '../../minigames/shared/util';
import { glow } from '../../minigames/shared/fx';
import type { GameResult } from '../../minigames/v2/kit/round';
import { Voice } from '../../minigames/v2/kit/sound';
import { grass, Layer, sky, stars, vignette } from './paint';
import { PlayStage, type PlayOpts } from './stage';

const ROUND = 62;

export function playBreath(o: PlayOpts = {}): Promise<GameResult> {
  return new Promise((resolve) => {
    const st = new PlayStage({
      id: 'breath', title: 'One Breath', place: 'The Mother Tree', seconds: ROUND, unit: 'Together', tone: 'silver', live: o.live,
      epigraph: 'Put your back against the roots. It has been breathing longer than any of us.',
      how: [
        { icon: '○', text: 'The silver ring is the tree. The warm one is you.' },
        { icon: '↑', text: 'Hold to breathe in while the tree’s ring grows. Let go to breathe out as it falls.' },
        { icon: '∞', text: 'Breathe along for real. It’s easier that way.' },
      ],
      together: (rows) => {
        const on = rows.filter((r) => r.score > 0);
        return on.length ? `${Math.round(on.reduce((a, r) => a + r.score, 0) / on.length)}% as one` : 'Finding each other';
      },
    });
    const rnd = seeded(st.seed + 3);
    // the tree's breaths: in, a pause, out, a pause. They lengthen as everyone settles
    const breaths: { at: number; in: number; top: number; out: number; rest: number; to: number }[] = [];
    for (let t = 1.2, i = 0; t < ROUND + 8; i++) {
      const b = { at: t, in: 2.7 + i * 0.18 + rnd() * 0.6, top: 0.5 + rnd() * 0.6, out: 3.1 + i * 0.22 + rnd() * 0.7, rest: 0.35 + rnd() * 0.5, to: 0.82 + rnd() * 0.18 };
      breaths.push(b);
      t += b.in + b.top + b.out + b.rest;
    }
    const ease = (k: number) => k * k * (3 - 2 * k);
    const treeAt = (t: number): { v: number; say: 'in' | 'hold' | 'out' | 'rest' } => {
      const b = breaths.find((x) => t < x.at + x.in + x.top + x.out + x.rest) ?? breaths[breaths.length - 1];
      let k = t - b.at;
      if (k < 0) return { v: 0, say: 'rest' };
      if (k < b.in) return { v: ease(k / b.in) * b.to, say: 'in' };
      k -= b.in;
      if (k < b.top) return { v: b.to, say: 'hold' };
      k -= b.top;
      if (k < b.out) return { v: (1 - ease(k / b.out)) * b.to, say: 'out' };
      return { v: 0, say: 'rest' };
    };
    let me = 0, vel = 0, held = false, sum = 0, n = 0, streak = 0, longest = 0, climb = 0, close = 0, said = '';
    const hum = new Voice('sine', 110, { cutoff: 700 }), mine = new Voice('triangle', 165, { cutoff: 900 });
    st.onClose(() => {
      hum.stop(0.6);
      mine.stop(0.4);
    });

    const set = (v: boolean) => () => {
      held = v;
    };
    st.canvas.addEventListener('pointerdown', (e) => {
      st.capture(e);
      held = true;
    }, { signal: st.ac.signal });
    for (const ev of ['pointerup', 'pointercancel'] as const) st.canvas.addEventListener(ev, set(false), { signal: st.ac.signal });
    const KEYS = ['Space', 'Enter', 'KeyE', 'ArrowUp', 'KeyW'];
    st.onKey((e) => {
      if (!KEYS.includes(e.code)) return;
      e.preventDefault();
      held = true;
    }, (e) => {
      if (KEYS.includes(e.code)) held = false;
    });
    const percent = () => (n > 0.5 ? Math.round((sum / n) * 100) : 0);
    const finish = async (skipped: boolean) => {
      if (st.over) return;
      hum.level(0, 0, 0.5);
      mine.level(0, 0, 0.3);
      const p = percent(), g = p >= 86 ? 3 : p >= 72 ? 2 : p >= 50 ? 1 : 0;
      const board = st.round?.board().filter((r) => r.online !== false) ?? [];
      const all = board.length > 1 ? Math.round(board.reduce((a, r) => a + (r.me ? p : r.score), 0) / board.length) : p;
      resolve(await st.end(p, g, {
        title: ['Your own rhythm', 'Nearly together', 'In step with the tree', 'One breath'][g],
        story: board.length > 1 ? `${all}% of the time, ${board.length === 2 ? 'the two of you' : `all ${board.length} of you`} and the tree were the same breath.` : 'For a minute, nobody asked you for anything. The tree didn’t either.',
        stats: [['In time', `${p}%`], ['Longest together', `${Math.round(longest)} s`]],
        gradeLabel: ['A little fast', 'Settling', 'Calm', 'Rooted'][g],
        tone: 'silver',
      }, skipped, { longest: Math.round(longest) }));
    };
    st.onSkip(() => void finish(true));

    // -------------------------------------------------------------- the tree
    const back = new Layer((g, w, h) => {
      sky(g, w, h, [[0, '#0a1024'], [0.55, '#1a2740'], [1, '#17251f']]);
      stars(g, w, h * 0.7, 190, 23);
      const cx = w / 2, gy = h * 0.86, tw = Math.min(w * 0.24, h * 0.32);
      const bark = g.createLinearGradient(cx - tw, 0, cx + tw, 0);
      bark.addColorStop(0, '#130d10');
      bark.addColorStop(0.35, '#33211f');
      bark.addColorStop(0.6, '#2a1b1b');
      bark.addColorStop(1, '#0e0a0d');
      g.fillStyle = bark;
      g.beginPath();
      g.moveTo(cx - tw * 2.4, gy + 30);
      g.bezierCurveTo(cx - tw * 1.2, gy - h * 0.02, cx - tw * 0.98, gy - h * 0.2, cx - tw * 0.8, -10);
      g.lineTo(cx + tw * 0.8, -10);
      g.bezierCurveTo(cx + tw * 0.98, gy - h * 0.2, cx + tw * 1.2, gy - h * 0.02, cx + tw * 2.4, gy + 30);
      g.fill();
      const r = seeded(9);
      for (let i = 0; i < 46; i++) {
        const k = r() * 2 - 1;
        g.strokeStyle = r() > 0.5 ? 'rgba(8,5,8,0.5)' : 'rgba(120,80,66,0.16)';
        g.lineWidth = 1 + r() * 3;
        g.beginPath();
        g.moveTo(cx + k * tw * 0.8, r() * h * 0.3);
        g.bezierCurveTo(cx + k * tw * 0.82, h * 0.4, cx + k * tw * 0.95, h * 0.6, cx + k * tw * (1.1 + r()), gy + 20);
        g.stroke();
      }
      g.fillStyle = '#0f1c17';
      g.beginPath();
      g.moveTo(0, h);
      g.lineTo(0, gy + 14);
      g.quadraticCurveTo(cx, gy - 6, w, gy + 14);
      g.lineTo(w, h);
      g.fill();
      grass(g, w, gy + 14, { seed: 3, n: Math.round(w / 6), size: h * 0.04, color: '#16291f' });
    });
    /** the paths the light takes up the bark */
    const veins = (w: number, h: number) => {
      const r = seeded(51), cx = w / 2, gy = h * 0.87, tw = Math.min(w * 0.24, h * 0.32);
      return Array.from({ length: 11 }, (_, i) => {
        const k = (i / 10) * 2 - 1;
        return Array.from({ length: 26 }, (_, j): [number, number] => {
          const q = j / 25;
          return [cx + k * tw * lerp(2.0, 0.66, Math.pow(q, 0.35)) + (r() - 0.5) * 12, gy - q * (gy + 10)];
        });
      });
    };
    let vs: [number, number][][] = [], vk = '';

    st.run((dt, t) => {
      st.tick(dt);
      const { ctx, w, h } = st;
      if (st.started && !st.over && st.time >= ROUND) void finish(false);
      const { v: tree, say } = treeAt(st.time);
      // lungs: they fill and empty with a little weight, never instantly
      const target = held ? 0.36 : -0.31;
      vel += (target - vel) * (1 - Math.exp(-dt * 5));
      me = clamp(me + vel * dt);
      if (me <= 0 || me >= 1) vel *= 0.4;
      const off = Math.abs(me - tree), hit = clamp(1 - off / 0.34);
      if (st.playing && st.time > 1.2) {
        sum += hit * dt;
        n += dt;
        if (off < 0.15) longest = Math.max(longest, (streak += dt));
        else streak = 0;
      }
      close += ((off < 0.15 ? 1 : 0) - close) * (1 - Math.exp(-dt * 3));
      const board = st.round?.board() ?? [];
      const all = board.length > 1 ? board.reduce((a, r) => a + (r.me ? percent() : r.score), 0) / board.length / 100 : percent() / 100;
      climb += (clamp(Math.max(0, st.time) / ROUND) * clamp(all * 1.12) - climb) * (1 - Math.exp(-dt * 0.8));
      hum.freq(lerp(98, 147, tree), 0.1);
      mine.freq(lerp(98, 147, me) * 1.5, 0.08);
      hum.level(st.started && !st.over && !st.paused ? 0.35 + tree * 0.5 : 0, tree * 0.3, 0.15);
      mine.level(st.playing ? 0.1 + me * 0.3 : 0, 0.1, 0.12);
      if (st.playing && say !== said) {
        said = say;
        st.coach(say === 'in' ? `Breathe <b>in</b> · hold${st.touch ? '' : ' the mouse or <span class="key">Space</span>'}` : say === 'hold' ? 'And <b>stay</b>' : say === 'out' ? 'Breathe <b>out</b> · let go' : '');
        if (say === 'in') sfx('breath_relief', { volume: 0.12, pitch: 0.8 });
      }

      // ------------------------------------------------------------ draw
      ctx.drawImage(back.get(w, h, 1), 0, 0, w, h);
      if (vk !== `${w}x${h}`) (vk = `${w}x${h}`), (vs = veins(w, h));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (const [i, v] of vs.entries()) {
        const end = climb * 25 * (0.82 + 0.18 * Math.sin(i * 2.4));
        for (let j = 0; j < Math.min(25, Math.ceil(end)); j++) {
          const a = clamp(end - j) * (0.2 + 0.28 * tree) * (0.7 + 0.3 * Math.sin(t * 1.2 - j * 0.4 + i));
          ctx.strokeStyle = `rgba(165,243,252,${a})`;
          ctx.lineWidth = lerp(3.4, 1.2, j / 25);
          ctx.beginPath();
          ctx.moveTo(v[j][0], v[j][1]);
          ctx.lineTo(v[j + 1][0], v[j + 1][1]);
          ctx.stroke();
        }
      }
      const cx = w / 2, cy = h * 0.47, R0 = Math.min(w, h) * 0.11, R1 = Math.min(w, h) * 0.3;
      const rt = lerp(R0, R1, tree), rm = lerp(R0, R1, me);
      ctx.globalAlpha = 0.2 + tree * 0.3;
      ctx.drawImage(glow('165,243,252', 256), cx - rt * 1.8, cy - rt * 1.8, rt * 3.6, rt * 3.6);
      ctx.globalAlpha = 0.12 + me * 0.2 + close * 0.12;
      ctx.drawImage(glow('255,206,130', 256), cx - rm * 1.6, cy - rm * 1.6, rm * 3.2, rm * 3.2);
      ctx.globalAlpha = 1;
      // the tree's ring, and how near counts as together
      ctx.strokeStyle = 'rgba(165,243,252,0.1)';
      ctx.lineWidth = (R1 - R0) * 0.28;
      ctx.beginPath();
      ctx.arc(cx, cy, rt, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(214,250,255,0.9)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, rt, 0, TAU);
      ctx.stroke();
      // you: a living line, smoother the closer you are
      ctx.strokeStyle = `rgba(255,${Math.round(lerp(188, 232, close))},${Math.round(lerp(120, 186, close))},0.95)`;
      ctx.lineWidth = 3.5 + close * 1.5;
      ctx.beginPath();
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * TAU, wob = (1 - close) * 5 * noise1(Math.cos(a) * 1.6 + t * 0.8, 4) + 2 * noise1(Math.sin(a) * 2 + t, 7);
        ctx[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * (rm + wob), cy + Math.sin(a) * (rm + wob));
      }
      ctx.stroke();
      // the others, sitting round the ring: brighter the closer they keep to it
      const others = board.filter((r) => !r.me && r.online !== false);
      for (const [i, r] of others.entries()) {
        const a = Math.PI / 2 + ((i + 1) / (others.length + 1)) * TAU, q = lerp(R0, R1, tree) + R0 * 0.75, x = cx + Math.cos(a) * q, y = cy + Math.sin(a) * q, s = lerp(12, 30, r.score / 100);
        ctx.globalAlpha = 0.4 + (r.score / 100) * 0.6;
        ctx.drawImage(glow('255,222,160', 64), x - s, y - s, s * 2, s * 2);
        ctx.globalAlpha = 0.8;
        ctx.font = '600 12px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#f3e6cd';
        ctx.fillText(r.name, x, y + s * 0.6 + 14);
      }
      ctx.restore();
      st.fx.update(dt);
      st.fx.draw(ctx);
      if (close > 0.7 && st.playing && Math.random() < dt * 9) {
        const a = Math.random() * TAU;
        st.fx.add({ x: cx + Math.cos(a) * rm, y: cy + Math.sin(a) * rm, vy: -26, vx: Math.cos(a) * 14, max: 1.6, size: 4, size1: 0, color: '236,246,220', alpha: 0.7 });
      }
      vignette(ctx, w, h, 0.5);
      st.show(dt, `${percent()}%`, percent());
    });
  });
}
