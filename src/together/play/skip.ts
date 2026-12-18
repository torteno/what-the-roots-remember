// SKIPPING STONES — the canyon river, first light. Hold to draw back, let go, then tap each time the stone kisses the
// water to keep it going. Floating lanterns drift at the same places for everybody: touch one and it goes with you.
import { clamp, lerp, noise1, seeded, sfx, TAU, vibrate } from '../../minigames/shared/util';
import type { GameResult } from '../../minigames/v2/kit/round';
import { Layer, note, PENTA, redwoods, ridge, sky, stars, vignette } from './paint';
import { PlayStage, type PlayOpts } from './stage';

const ROUND = 60;
const DRAW = 0.95; // seconds to a full draw
const SWEET = 0.86;
const GAP = 13; // metres between lanterns

interface Ring { x: number; t: number; big: number }

export function playSkip(o: PlayOpts = {}): Promise<GameResult> {
  return new Promise((resolve) => {
    const st = new PlayStage({
      id: 'skip', title: 'Skipping Stones', place: 'The canyon river', seconds: ROUND, unit: 'Skips', live: o.live,
      epigraph: 'A flat stone, a low arm, and somebody to beat.',
      how: [
        { icon: '◐', text: 'Hold to draw your arm back. Let go inside the bright band.' },
        { icon: '≋', text: 'Tap just as the stone touches the water. A clean touch keeps its speed.' },
        { icon: '✦', text: 'Land near a floating lantern and it is worth three skips.' },
      ],
    });
    const rnd = seeded(st.seed);
    const lanterns = Array.from({ length: 40 }, (_, i) => ({ x: 9 + i * GAP + rnd() * 7, got: -9, n: i }));
    type Mode = 'ready' | 'draw' | 'fly' | 'sink';
    let mode: Mode = 'ready', draw = 0, wait = 0;
    let x = 0, y = 1.1, vx = 0, t = 0, T = 0.6, hop = 0, hops = 0, tapped = 0, spin = 0, sunk = 0;
    let cam = 0, score = 0, best = 0, throws = 0, clean = 0, far = 0;
    const rings: Ring[] = [];
    const { fx, floats } = st;

    // -------------------------------------------------------------- the place
    const horizon = () => st.h * 0.44, shore = () => st.h * 0.74, px = () => clamp(st.w / 26, 22, 64); // pixels per metre
    const back = new Layer((g, w, h) => {
      const hz = h * 0.44;
      sky(g, w, hz + 2, [[0, '#121a33'], [0.45, '#3a3f63'], [0.78, '#a86f63'], [1, '#f1b678']]);
      stars(g, w, hz * 0.6, 70, 7);
      ridge(g, w, hz + 2, hz * 0.62, hz * 0.2, 4, '#54506b');
      ridge(g, w, hz + 2, hz * 0.8, hz * 0.14, 9, '#3a3a52');
    });
    const mid = new Layer((g, w, h) => {
      // the far canyon wall: terraces, homes with their lamps lit, redwoods along the bank
      const hz = h * 0.44, r = seeded(21);
      ridge(g, w, hz + 3, hz * 0.95, hz * 0.07, 13, '#252a3a');
      for (let i = 0; i < w / 46; i++) {
        const lx = r() * w, ly = hz * (0.9 + r() * 0.07), s = 1.2 + r() * 1.6;
        g.fillStyle = 'rgba(255,201,128,0.9)';
        g.beginPath();
        g.arc(lx, ly, s, 0, TAU);
        g.fill();
        g.fillStyle = 'rgba(255,190,110,0.12)';
        g.beginPath();
        g.arc(lx, ly, s * 5, 0, TAU);
        g.fill();
      }
      redwoods(g, w, hz + 2, { seed: 31, color: '#161d26', size: hz * 0.46, gap: w / 13 });
    });
    const near = new Layer((g, w, h) => {
      const r = seeded(5);
      for (let i = 0; i < w / 16; i++) {
        const rx = r() * w, ht = h * (0.05 + r() * 0.1), l = (r() - 0.5) * ht * 0.5;
        g.strokeStyle = r() > 0.6 ? '#0c1512' : '#101c18';
        g.lineWidth = 2 + r() * 2.5;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(rx, h + 4);
        g.quadraticCurveTo(rx + l * 0.3, h - ht * 0.5, rx + l, h - ht);
        g.stroke();
      }
    });
    /** a layer that slides past and repeats */
    const slide = (l: Layer, k: number, alpha = 1) => {
      const { ctx, w, h } = st, img = l.get(w, h, Math.min(1.5, st.dpr));
      const off = -(((cam * px() * k) % w) + w) % w;
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, off, 0, w, h);
      ctx.drawImage(img, off + w - 0.5, 0, w, h);
      ctx.globalAlpha = 1;
    };
    const sx = (wx: number) => st.w * 0.3 + (wx - cam) * px();
    const sy = (wy: number) => shore() - wy * px();

    // -------------------------------------------------------------- throwing
    const press = () => {
      if (!st.playing) return;
      if (mode === 'ready' && wait <= 0 && st.left > 0) {
        mode = 'draw';
        draw = 0;
        sfx('creak', { volume: 0.15, pitch: 1.6 });
      } else if (mode === 'fly') tap();
    };
    const release = () => {
      if (mode !== 'draw') return;
      const p = draw <= 1 ? draw : Math.max(0.25, 2 - draw);
      const q = clamp(1 - Math.abs(p - SWEET) / 0.5); // how close to the band
      mode = 'fly';
      throws++;
      x = 0;
      t = 0;
      hop = 0;
      hops = 0;
      tapped = 0;
      vx = lerp(9.5, 17.5, q * q);
      T = 0.5;
      y = 1.1;
      for (const l of lanterns) l.got = -9;
      sfx('whoosh', { volume: 0.5, pitch: 0.9 + q * 0.3 });
      if (q > 0.86) floats.add('Good arm', sx(0), sy(2), '#ffe3ae', 20);
    };
    /** +1 inside the window, -1 too early (the stone has to touch down before you can try again) */
    const tap = () => {
      if (tapped) return;
      const left = T - t, win = window_();
      if (left <= win) tapped = left <= win * 0.42 ? 2 : 1;
      else if (t > win * 0.5) {
        tapped = -1;
        floats.add('Early', sx(x), sy(1.6), '#c7b9a4', 15, 0.7);
      }
    };
    // forgiving at first, then a little tighter with every skip
    const window_ = () => Math.max(0.085, 0.19 - hops * 0.0065);
    const touch = (late: boolean) => {
      const good = late || tapped > 0, perfect = !late && tapped === 2;
      hops++;
      let pts = 1;
      const l = lanterns.find((q) => q.got < 0 && Math.abs(q.x - x) < 1.5);
      if (l) {
        l.got = st.time;
        pts += 2;
        note(PENTA[5 + (l.n % 3)], { v: 0.9, len: 1.8 });
        fx.burst(sx(x), sy(0.4), 18, { color: '255,196,110', speed: [40, 190], g: -40, drag: 2, size: 7, size1: 0 });
      }
      if (perfect) {
        clean++;
        pts++;
      }
      score += pts;
      best = Math.max(best, hops);
      far = Math.max(far, x);
      rings.push({ x, t: 0, big: good ? 1 : 0.7 });
      note(PENTA[Math.min(7, Math.floor(hops / 2))] * (perfect ? 2 : 1), { v: good ? 0.7 : 0.3, len: 0.5 });
      sfx('water_drip', { volume: good ? 0.5 : 0.3, pitch: 0.8 + hops * 0.03 });
      vibrate(perfect ? 12 : 6);
      fx.burst(sx(x), sy(0), perfect ? 16 : 9, { color: '214,236,255', speed: [50, 220], spread: 1.5, dir: -Math.PI / 2 + 0.3, g: 620, size: 3.4, size1: 1, maxLife: [0.3, 0.7] });
      if (perfect || l) floats.add(l ? `Lantern +${pts}` : 'Clean', sx(x), sy(1.5), l ? '#ffce8a' : '#dff6ff', l ? 22 : 17);
      vx *= perfect ? 0.965 : good ? 0.925 : 0.66;
      tapped = 0;
      if (vx < 5 || hops > 60) {
        mode = 'sink';
        sunk = 0;
        sfx('water_pour', { volume: 0.3, pitch: 1.4 });
        return;
      }
      t = 0;
      T = clamp(0.2 + vx * 0.026, 0.3, 0.62);
      hop = T * T * 1.9;
    };

    st.canvas.addEventListener('pointerdown', (e) => {
      st.capture(e);
      press();
    }, { signal: st.ac.signal });
    for (const ev of ['pointerup', 'pointercancel'] as const) st.canvas.addEventListener(ev, release, { signal: st.ac.signal });
    const KEYS = ['Space', 'Enter', 'KeyE'];
    st.onKey((e) => {
      if (!KEYS.includes(e.code) || e.repeat) return;
      e.preventDefault();
      press();
    }, (e) => KEYS.includes(e.code) && release());

    const finish = async (skipped: boolean) => {
      if (st.over) return;
      const g = score >= 85 ? 3 : score >= 48 ? 2 : score >= 20 ? 1 : 0;
      resolve(await st.end(score, g, {
        title: ['Plip', 'A fair arm', 'River-hand', 'It may still be going'][g],
        story: best >= 14 ? `The longest went ${best} skips, and out of sight. Somewhere downstream it is still telling people about you.` : 'The river took every one of them, the way it takes everything, and smoothed them a little more.',
        stats: [['Skips', String(score)], ['Longest run', String(best)], ['Clean touches', String(clean)], ['Farthest', `${Math.round(far)} m`]],
        gradeLabel: ['Keep your arm low', 'Steady', 'Sharp', 'Uncanny'][g],
      }, skipped, { best, throws }));
    };
    st.onSkip(() => void finish(true));
    if (st.round) st.coach('');

    // -------------------------------------------------------------- frame
    st.run((dt, clock) => {
      st.tick(dt);
      const { ctx, w, h } = st;
      // a class round ends on the clock; a stone already in the air gets to finish
      if (st.started && !st.over && st.time >= ROUND && (mode === 'ready' || mode === 'draw' || st.time > ROUND + 9)) void finish(false);
      if (!st.over) {
        wait = Math.max(0, wait - dt);
        spin += dt * (mode === 'fly' ? 15 : 0.6);
        if (mode === 'draw') {
          draw += dt / DRAW;
          if (draw > 1.75) draw = 0.25;
        } else if (mode === 'fly') {
          t += dt;
          x += vx * dt;
          const k = clamp(t / T);
          y = hops === 0 ? lerp(1.1, 0, k * k) : 4 * hop * k * (1 - k);
          if (t >= T) {
            // a hair late still counts: nobody's eyes and hands are in perfect step
            if (tapped > 0 || tapped < 0 || t >= T + 0.06) touch(false);
          }
        } else if (mode === 'sink') {
          sunk += dt;
          x += vx * 0.25 * dt;
          if (sunk > 0.95) {
            mode = 'ready';
            wait = 0.1;
            x = 0;
            y = 1.1;
          }
        }
        const want = mode === 'fly' || mode === 'sink' ? x - 1.5 : 0;
        cam += (want - cam) * (1 - Math.exp(-dt * (want < cam ? 5 : 7)));
        if (st.time > 0 && st.time < ROUND) {
          if (mode === 'ready') st.coach(throws < 2 ? `<b>Hold</b> ${st.touch ? 'anywhere' : 'the mouse or <span class="key">Space</span>'} to draw back` : '');
          else if (mode === 'draw') st.coach('Let go in the <b>bright band</b>');
          else if (throws < 3) st.coach('<b>Tap</b> as it touches the water');
          else st.coach('');
        }
      }

      // ------------------------------------------------------------ draw
      ctx.drawImage(back.get(w, h, 1), 0, 0, w, h);
      slide(mid, 0.14);
      const hz = horizon();
      const gr = ctx.createLinearGradient(0, hz, 0, h);
      gr.addColorStop(0, '#d99f78');
      gr.addColorStop(0.1, '#8d7483');
      gr.addColorStop(0.38, '#38506a');
      gr.addColorStop(1, '#0d1a24');
      ctx.fillStyle = gr;
      ctx.fillRect(0, hz, w, h - hz);
      // glints: long near the horizon, quick and broken near the bank
      ctx.lineCap = 'round';
      for (let i = 0; i < 90; i++) {
        const k = Math.pow((i + 0.5) / 90, 1.7), gy = hz + 3 + k * (h - hz), speed = lerp(0.16, 1.15, k);
        const span = w + 260, raw = ((i * 977) % 1000) / 1000 * span - cam * px() * speed - clock * 9 * (0.4 + k);
        const gx = ((raw % span) + span) % span - 130, len = lerp(26, 110, k) * (0.6 + 0.4 * noise1(clock * 0.7 + i, 3));
        ctx.strokeStyle = `rgba(${k < 0.2 ? '255,214,160' : '190,220,240'},${(0.1 + 0.17 * Math.abs(noise1(clock * 0.9 + i * 3.1, 8))) * (1 - k * 0.45)})`;
        ctx.lineWidth = lerp(1, 2.6, k);
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx + len, gy);
        ctx.stroke();
      }
      // ripples
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i];
        r.t += dt;
        if (r.t > 2.2) {
          rings.splice(i, 1);
          continue;
        }
        for (let j = 0; j < 3; j++) {
          const a = r.t - j * 0.16;
          if (a <= 0) continue;
          const R = (0.15 + a * 1.35) * r.big * px();
          ctx.strokeStyle = `rgba(226,240,255,${0.5 * (1 - r.t / 2.2) * (1 - j * 0.28)})`;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.ellipse(sx(r.x), sy(0), R, R * 0.24, 0, 0, TAU);
          ctx.stroke();
        }
      }
      // floating lanterns
      for (const l of lanterns) {
        const X = sx(l.x);
        if (X < -60 || X > w + 60) continue;
        const up = l.got >= 0 ? st.time - l.got : 0;
        if (up > 2.4) continue;
        const by = sy(0) - 4 + Math.sin(clock * 1.5 + l.n) * 2 - up * up * 46, s = px() * 0.34, a = 1 - up / 2.4;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const gl = ctx.createRadialGradient(X, by - s * 0.5, 0, X, by - s * 0.5, s * 3.6);
        gl.addColorStop(0, `rgba(255,186,96,${0.5 * a})`);
        gl.addColorStop(1, 'rgba(255,150,60,0)');
        ctx.fillStyle = gl;
        ctx.fillRect(X - s * 4, by - s * 4.5, s * 8, s * 8);
        ctx.restore();
        ctx.globalAlpha = a;
        ctx.fillStyle = '#ffd493';
        ctx.beginPath();
        ctx.moveTo(X - s * 0.5, by);
        ctx.lineTo(X - s * 0.42, by - s * 1.05);
        ctx.lineTo(X + s * 0.42, by - s * 1.05);
        ctx.lineTo(X + s * 0.5, by);
        ctx.fill();
        ctx.fillStyle = '#7b4a2c';
        ctx.fillRect(X - s * 0.62, by - 2, s * 1.24, 4);
        ctx.globalAlpha = 1;
      }
      // the stone
      if (mode !== 'sink' || sunk < 0.3) {
        const X = sx(mode === 'ready' || mode === 'draw' ? -(mode === 'draw' ? Math.min(1, draw) * 1.1 : 0) : x), Y = sy(y), s = px() * 0.27;
        if (mode === 'fly') {
          // a ring on the water closes on the spot and the moment it will touch
          const left = Math.max(0, T - t), win = window_(), land = sx(x + vx * left), R = s * (0.8 + (left / Math.max(0.2, T)) * 4);
          ctx.strokeStyle = left <= win ? 'rgba(255,240,200,0.95)' : 'rgba(200,226,245,0.5)';
          ctx.lineWidth = left <= win ? 3 : 1.6;
          ctx.beginPath();
          ctx.ellipse(land, sy(0), R, R * 0.26, 0, 0, TAU);
          ctx.stroke();
          ctx.fillStyle = 'rgba(6,12,18,0.4)';
          ctx.beginPath();
          ctx.ellipse(X, sy(0), s * 1.1, s * 0.28, 0, 0, TAU);
          ctx.fill();
        }
        ctx.save();
        ctx.translate(X, Y);
        ctx.rotate(mode === 'fly' ? -0.16 : -0.1);
        const tilt = 0.34 + 0.08 * Math.sin(spin);
        ctx.fillStyle = '#39434d';
        ctx.beginPath();
        ctx.ellipse(0, s * 0.14, s, s * tilt, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#8b97a3';
        ctx.beginPath();
        ctx.ellipse(0, 0, s, s * tilt, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,220,180,0.55)';
        ctx.beginPath();
        ctx.ellipse(Math.cos(spin) * s * 0.4, -s * 0.06, s * 0.34, s * 0.1, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      // the draw: an arc beside the stone, with the band to let go in
      if (mode === 'draw' && !st.over) {
        const X = sx(0), Y = sy(1.1), R = px() * 1.9, a0 = Math.PI * 0.72, a1 = Math.PI * 1.62, p = draw <= 1 ? draw : 2 - draw, at = (k: number) => lerp(a0, a1, k);
        ctx.lineCap = 'round';
        ctx.lineWidth = 9;
        ctx.strokeStyle = 'rgba(8,12,16,0.6)';
        ctx.beginPath();
        ctx.arc(X, Y, R, a0, a1);
        ctx.stroke();
        ctx.lineWidth = 9;
        ctx.strokeStyle = 'rgba(255,226,160,0.5)';
        ctx.beginPath();
        ctx.arc(X, Y, R, at(SWEET - 0.08), at(SWEET + 0.08));
        ctx.stroke();
        ctx.lineWidth = 4;
        ctx.strokeStyle = Math.abs(p - SWEET) < 0.08 ? '#fff4d6' : '#f3c477';
        ctx.beginPath();
        ctx.arc(X, Y, R, a0, at(clamp(p, 0.01, 1)));
        ctx.stroke();
      }
      fx.update(dt);
      fx.draw(ctx);
      floats.update(dt);
      floats.draw(ctx);
      slide(near, 1.7, 0.95);
      vignette(ctx, w, h, 0.5);
      st.show(dt, score);
    });
  });
}
