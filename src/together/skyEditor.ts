// DRAW YOUR STARS — three to eight stars on an empty patch of night. They join up in the order they're placed, take a
// name from the village's list, and hang in everybody's sky from then on (and can be drawn again at any time).
import { audio } from '../audio';
import { openLayer } from '../polish/ui/layer';
import { h } from '../ui/dom';
import { BLOOM_INFO } from './blooms';
import { packSky, SKY_MAX, SKY_MIN, SKY_NAMES, unpackSky } from './commons';
import { note, PENTA } from './play/paint';
import { drawConstellation, fitCanvas, nightSky } from './skyArt';
import type { TogetherClient } from './TogetherClient';

/** resolves true if the sky was changed */
export function openSkyEditor(c: TogetherClient): Promise<boolean> {
  const color = BLOOM_INFO[c.bloom].css;
  const was = c.sky.get(c.id), old = was ? unpackSky(was[3]) : null;
  let pts: [number, number][] = old ? old.pts.map((p) => [...p]) : [];
  let name = old?.name ?? Math.floor(Math.random() * SKY_NAMES.length);
  let cur: [number, number] | null = null, hover: [number, number] | null = null, done = false, hung = 0;

  const cv = h('canvas', { tabindex: 0, 'aria-label': 'The night sky. Arrow keys move, Enter places a star, Backspace takes the last one away.' }) as HTMLCanvasElement;
  const title = h('b.nm', { 'aria-live': 'polite' }), say = h('div.say', { role: 'status' });
  const undo = h('button.btn.ghost', { type: 'button', onclick: () => back() }, 'Take one back') as HTMLButtonElement;
  const clear = h('button.btn.ghost', { type: 'button', onclick: () => { pts = []; draw(); } }, 'Clear') as HTMLButtonElement;
  const hang = h('button.btn.silver', { type: 'button', onclick: () => finish() }, 'Hang it in the sky') as HTMLButtonElement;
  const turn = (d: number) => {
    name = (name + d + SKY_NAMES.length) % SKY_NAMES.length;
    audio.sfx('ui_click', { volume: 0.3 });
    draw();
  };
  const layer = openLayer({
    className: 'tg-sky-layer',
    z: 72,
    onKey: (e) => {
      const on = document.activeElement === cv;
      const dir = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[e.code];
      if (dir && on) {
        const s = e.shiftKey ? 0.08 : 0.03;
        cur ??= [0.5, 0.5];
        cur = [Math.max(0, Math.min(1, cur[0] + dir[0] * s)), Math.max(0, Math.min(1, cur[1] + dir[1] * s))];
        return true;
      }
      if ((e.code === 'Enter' || e.code === 'Space') && on && cur) return add(cur), true;
      if (e.code === 'Enter' || e.code === 'Space') {
        const a = document.activeElement as HTMLElement | null;
        if (a && layer.el.contains(a) && a.tagName === 'BUTTON') return a.click(), true;
      }
      if (e.code === 'Backspace') return back(), true;
      if (e.code === 'KeyQ' || e.code === 'BracketLeft') return turn(-1), true;
      if (e.code === 'KeyE' || e.code === 'BracketRight') return turn(1), true;
      return false;
    },
  });
  layer.el.append(
    h('div.tg-sky.panel', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Draw your stars' },
      h('header', h('div.tg-kicker', 'The class sky'), h('h2', 'Draw your stars'), h('p', `Place ${SKY_MIN} to ${SKY_MAX} stars. They join up in the order you place them, and hang in the night sky of everyone in your class.`)),
      h('div.field', cv),
      h('div.name', h('button.btn.ghost', { type: 'button', 'aria-label': 'Previous name', onclick: () => turn(-1) }, '‹'), h('div', h('span', 'You call it'), title), h('button.btn.ghost', { type: 'button', 'aria-label': 'Next name', onclick: () => turn(1) }, '›')),
      say,
      h('div.btns', h('button.btn.ghost', { type: 'button', onclick: () => layer.close() }, 'Not now'), undo, clear, hang),
    ),
  );

  const PAD = 0.07;
  const at = (e: PointerEvent): [number, number] => {
    const r = cv.getBoundingClientRect(), s = side(r.width, r.height);
    const q = (v: number) => Math.max(0, Math.min(1, v));
    return [q((e.clientX - r.left - s.x) / s.s), q((e.clientY - r.top - s.y) / s.s)];
  };
  const side = (w: number, hh: number) => {
    const s = Math.min(w, hh) * (1 - PAD * 2);
    return { s, x: (w - s) / 2, y: (hh - s) / 2 };
  };
  const add = (p: [number, number]) => {
    if (done || pts.length >= SKY_MAX) return;
    if (pts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.045)) return;
    pts.push([p[0], p[1]]);
    note(PENTA[Math.min(7, pts.length - 1)] * 2, { v: 0.7, len: 1.6, pan: p[0] * 2 - 1 });
    draw();
  };
  const back = () => {
    if (done || !pts.length) return;
    pts.pop();
    audio.sfx('ui_back', { volume: 0.3 });
    draw();
  };
  const draw = () => {
    title.textContent = SKY_NAMES[name];
    undo.disabled = clear.disabled = !pts.length;
    hang.disabled = pts.length < SKY_MIN;
    say.textContent = pts.length < SKY_MIN ? (pts.length ? `${SKY_MIN - pts.length} more to go` : 'Click or tap anywhere in the dark') : pts.length >= SKY_MAX ? 'That’s all eight' : 'Keep going, or hang it as it is';
  };
  const finish = () => {
    if (done || pts.length < SKY_MIN) return;
    done = true;
    hung = performance.now();
    const d = packSky({ name, pts });
    c.sky.set(c.id, [c.id, c.name, c.bloom, d]); // (their own sky has it at once)
    c.add('sky', { d });
    pts.forEach((p, i) => note(PENTA[i % 8] * 2, { v: 0.6, len: 2, pan: p[0] * 2 - 1, delay: i * 0.13 }));
    say.textContent = `“${SKY_NAMES[name]}” is in the sky.`;
    hang.disabled = undo.disabled = clear.disabled = true;
    setTimeout(() => layer.close(), 1900);
  };
  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    cv.focus({ preventScroll: true });
    cur = null;
    add(at(e));
  });
  cv.addEventListener('pointermove', (e) => {
    hover = e.pointerType === 'touch' ? null : at(e);
  });
  cv.addEventListener('pointerleave', () => (hover = null));

  let raf = 0;
  const loop = (ms: number) => {
    raf = requestAnimationFrame(loop);
    const f = fitCanvas(cv);
    if (!f) return;
    const { g, w, h: hh } = f, t = ms / 1000, s = side(w, hh);
    nightSky(g, w, hh, t, 170);
    const ghost = cur ?? hover;
    if (ghost && !done && pts.length < SKY_MAX) {
      const x = s.x + ghost[0] * s.s, y = s.y + ghost[1] * s.s;
      if (pts.length) {
        const l = pts[pts.length - 1];
        g.setLineDash([3, 6]);
        g.strokeStyle = color;
        g.globalAlpha = 0.5;
        g.beginPath();
        g.moveTo(s.x + l[0] * s.s, s.y + l[1] * s.s);
        g.lineTo(x, y);
        g.stroke();
        g.setLineDash([]);
        g.globalAlpha = 1;
      }
      g.strokeStyle = 'rgba(255,255,255,0.75)';
      g.lineWidth = 1.4;
      g.beginPath();
      g.arc(x, y, cur ? 9 + Math.sin(t * 5) : 7, 0, Math.PI * 2);
      g.stroke();
    }
    const glow = done ? Math.min(1, (ms - hung) / 500) : 0;
    drawConstellation(g, { pts }, s.x, s.y, s.s, s.s, { color, t, size: 1.9 + glow * 0.7, alpha: 1 });
  };
  raf = requestAnimationFrame(loop);
  draw();
  setTimeout(() => cv.focus({ preventScroll: true }), 60);
  return layer.closed.then(() => {
    cancelAnimationFrame(raf);
    return done;
  });
}
