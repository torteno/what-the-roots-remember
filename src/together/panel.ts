// "TOGETHER" — everything a student can do with their class, in one place: games open right now, the games themselves,
// places nearby in the story, the sky they can draw in, and what the class has made so far. Opened with G (or the
// class badge) in the story; its pieces are reused in the lobby and the class waiting room. All of it is optional.
import type * as THREE from 'three';
import { audio } from '../audio';
import { openLayer, type Layer } from '../polish/ui/layer';
import { h } from '../ui/dom';
import { BLOOM_INFO } from './blooms';
import { BELL_TOTAL } from './commons';
import type { PlayGame, RoundGame } from './fest';
import { SEATS } from './play/circle';
import { GAME_INFO, isPlayGame, PLAY_GAMES } from './play/info';
import { openSkyEditor } from './skyEditor';
import { drawClassSky } from './skyArt';
import type { TogetherClient } from './TogetherClient';

export interface Place {
  id: string;
  title: string;
  line: string;
  /** where to point the way (absent: it has to be looked for) */
  pos?: THREE.Vector3;
  /** already done, or nothing left to do there */
  done?: boolean;
}
export interface CatchUp {
  title: string;
  text: string;
  button: string;
  go(): void;
}
export interface PanelOptions {
  c: TogetherClient;
  play(g: PlayGame): void;
  /** in the story: what's around, how far, and a way to be shown there */
  places?(): (Place & { d: number })[];
  show?(p: Place): void;
  shown?: string | null;
  /** the class is deciding (or about to look back) and this student is still far from the roots */
  catchUp?(): CatchUp | null;
  /** open the drawing screen (absent: it just opens) */
  draw?(): void;
  /** `next`: something else is opening straight after */
  onClose?(next: boolean): void;
}

/** circles a student could join from where they are */
export function openGames(c: TogetherClient) {
  return (c.snap?.fest ?? []).filter((r) => !r.on && isPlayGame(r.g) && r.m.length > 0 && r.m.length < SEATS && !r.m.includes(c.id)) as { k: string; g: PlayGame; m: string[]; at: number }[];
}

const names = (c: TogetherClient, ids: string[]) => {
  const n = ids.map((id) => c.snap?.roster.find((r) => r[0] === id)?.[1] ?? 'A classmate');
  return n.length < 3 ? n.join(' and ') : `${n[0]}, ${n[1]} and ${n.length - 2} more`;
};

/** "Open now" rows + the five tiles; keeps itself up to date. Returns the element and a way to stop. */
export function gameBoard(c: TogetherClient, play: (g: PlayGame) => void, o: { compact?: boolean } = {}) {
  const open = h('div.tg-open');
  const tiles = PLAY_GAMES.map((g) => {
    const i = GAME_INFO[g];
    const call = h('span.call');
    const el = h('button.tg-tile', { type: 'button', 'data-g': g, onclick: () => play(g) }, h('span.art', { html: i.art }), h('span.tx', h('b', i.title), h('span', i.line)), call);
    return { g, el, call };
  });
  const el = h(`div.tg-games${o.compact ? '.compact' : ''}`, open, h('div.tg-tiles', ...tiles.map((t) => t.el)));
  let sig = '';
  const draw = () => {
    const list = openGames(c);
    const s = list.map((r) => r.k + r.m.join()).join('|');
    if (s === sig) return;
    sig = s;
    const had = open.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.k : '';
    open.replaceChildren(
      ...list.map((r) => {
        const info = GAME_INFO[r.g];
        return h(
          'div.tg-openrow',
          h('span.dots', ...r.m.slice(0, 8).map((id) => h('i', { style: `--bc:${BLOOM_INFO[c.snap?.roster.find((x) => x[0] === id)?.[2] ?? 'violet'].css}` }))),
          h('span.tx', h('b', names(c, r.m)), r.m.length > 1 ? ' want players for ' : ' wants players for ', h('b', info.title)),
          h('button.btn.primary', { type: 'button', 'data-k': r.k, onclick: () => play(r.g) }, 'Join'),
        );
      }),
    );
    if (had) open.querySelector<HTMLElement>(`[data-k="${had}"]`)?.focus();
    for (const t of tiles) {
      const n = list.filter((r) => r.g === t.g).reduce((a, r) => a + r.m.length, 0);
      t.el.classList.toggle('calling', n > 0);
      t.call.textContent = n ? `${n} waiting` : '';
    }
  };
  draw();
  const off = c.events.on((e) => e.k === 'snap' && draw());
  return { el, stop: off };
}

/** the class sky in a small frame, with the way in to the drawing screen */
export function skyCard(c: TogetherClient, o: { onDraw?: () => void } = {}) {
  const cv = h('canvas', { 'aria-hidden': 'true' }) as HTMLCanvasElement;
  const cap = h('span.cap');
  const btn = h('button.btn', { type: 'button' }, 'Draw your stars') as HTMLButtonElement;
  btn.addEventListener('click', () => (o.onDraw ? o.onDraw() : void openSkyEditor(c)));
  const el = h('div.tg-skycard', cv, h('div.row', cap, btn));
  let raf = 0, last = 0;
  const loop = (t: number) => {
    raf = requestAnimationFrame(loop);
    if (t - last < 50) return;
    last = t;
    drawClassSky(cv, c.sky.values(), t / 1000, { me: c.id });
    const n = c.snap?.com?.sn ?? 0, mine = c.sky.has(c.id);
    const text = n ? `${n} ${n === 1 ? 'constellation' : 'constellations'} in the class sky` : 'Nobody has drawn in this sky yet';
    if (cap.textContent !== text) cap.textContent = text;
    const label = mine ? 'Draw yours again' : 'Draw your stars';
    if (btn.textContent !== label) btn.textContent = label;
  };
  raf = requestAnimationFrame(loop);
  return { el, stop: () => cancelAnimationFrame(raf) };
}

function made(c: TogetherClient) {
  const k = c.snap?.com;
  const row = (n: string, l: string) => h('div', h('b', n), h('span', l));
  return [row(String(k?.st ?? 0), 'stones on the class cairn'), row(`${k?.b.length ?? 0}/${BELL_TOTAL}`, 'hidden wind-bells found'), row(String(k?.r.length ?? 0), 'ribbons on the Mother Tree')];
}

export function openTogether(o: PanelOptions): Layer {
  const { c } = o;
  const stops: (() => void)[] = [];
  let then: (() => void) | null = null;
  /** close, then do it (the games and the sky bring their own screens) */
  const leaveFor = (fn: () => void) => {
    then = fn;
    layer.close();
  };
  const layer = openLayer({
    className: 'tg-panel-layer',
    z: 70,
    onKey: (e) => {
      if (e.code === 'KeyG') return layer.close(), true;
      if (e.code === 'Enter' || e.code === 'Space') {
        const a = document.activeElement as HTMLElement | null;
        if (a && layer.el.contains(a) && a.tagName === 'BUTTON') return a.click(), true;
        return false;
      }
      const dir = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[e.code];
      return dir ? (step(dir), true) : false;
    },
    onClose: () => {
      stops.forEach((f) => f());
      o.onClose?.(!!then);
      then?.();
    },
  });
  /** move the focus to the nearest button that way */
  const step = ([dx, dy]: [number, number]) => {
    const all = [...layer.el.querySelectorAll<HTMLButtonElement>('button:not([disabled])')].filter((b) => b.offsetWidth);
    const cur = document.activeElement as HTMLElement | null;
    if (!cur || !layer.el.contains(cur)) return all[0]?.focus();
    const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best: HTMLElement | null = null, bd = Infinity;
    for (const b of all) {
      if (b === cur) continue;
      const r = b.getBoundingClientRect(), x = r.left + r.width / 2 - ax, y = r.top + r.height / 2 - ay;
      const along = x * dx + y * dy, off = Math.abs(x * dy) + Math.abs(y * dx);
      if (along < 6) continue;
      const d = along + off * 2.2;
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    best?.focus();
    best?.scrollIntoView({ block: 'nearest' });
  };

  const board = gameBoard(c, (g) => leaveFor(() => o.play(g)));
  stops.push(board.stop);
  const sky = skyCard(c, { onDraw: () => leaveFor(() => (o.draw ? o.draw() : void openSkyEditor(c))) });
  stops.push(sky.stop);
  const banner = h('div.tg-catch'), places = h('div.tg-places'), class_ = h('div.tg-made', ...made(c));
  const close = h('button.tg-x', { type: 'button', 'aria-label': 'Close', onclick: () => layer.close() }, '✕');
  const card = h(
    'div.tg-panel.panel',
    { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Things to do with your class' },
    h('header', h('div', h('div.tg-kicker', `Class ${c.code}`), h('h2', 'Together')), h('p', 'None of this is part of your story. It will wait for you, and so will the village.'), close),
    banner,
    h('div.cols',
      h('section.main', h('h3', 'Play a game'), h('p.hint', 'Anyone in the class can join, wherever they are in the story. Or play on your own.'), board.el, h('h3', 'What we’ve made'), class_),
      h('section.side', o.places ? [h('h3', 'Near you'), places] : null, h('h3', 'The class sky'), sky.el),
    ),
    h('footer', h('span.key', 'G'), ' or ', h('span.key', 'Esc'), ' back to the village'),
  );
  layer.el.append(card);
  layer.el.addEventListener('pointerdown', (e) => e.target === layer.el && layer.close());

  let cSig = '', pSig = '', mSig = '';
  const draw = () => {
    const cu = o.catchUp?.() ?? null, cs = cu ? cu.title + cu.text + cu.button : '';
    if (cs !== cSig) {
      cSig = cs;
      banner.classList.toggle('show', !!cu);
      banner.replaceChildren(...(cu ? [h('div', h('b', cu.title), h('span', cu.text)), h('button.btn.silver', { type: 'button', onclick: () => leaveFor(cu.go) }, cu.button)] : []));
    }
    const list = o.places?.() ?? [], ps = list.map((p) => `${p.id}${p.done}${Math.round(p.d / 5)}`).join();
    if (o.places && ps !== pSig) {
      pSig = ps;
      places.replaceChildren(
        ...(list.length
          ? list.map((p) =>
              h(
                `div.tg-place${p.done ? '.done' : ''}`,
                h('div.tx', h('b', p.title), h('span', p.line)),
                p.done ? h('span.ok', '✓') : !p.pos ? null : h(`button.btn${o.shown === p.id ? '.on' : ''}`, { type: 'button', onclick: () => leaveFor(() => o.show?.(p)) }, o.shown === p.id ? 'Showing' : 'Show me', h('em', `${Math.round(p.d)} m`)),
              ),
            )
          : [h('div.tg-empty.small', 'Nothing more around here just now.')]),
      );
    }
    const k = c.snap?.com, ms = `${k?.st}|${k?.b.length}|${k?.r.length}`;
    if (ms !== mSig) {
      mSig = ms;
      class_.replaceChildren(...made(c));
    }
  };
  draw();
  const timer = window.setInterval(draw, 500);
  stops.push(() => clearInterval(timer));
  audio.sfx('ui_click', { volume: 0.4 });
  requestAnimationFrame(() => card.querySelector<HTMLElement>('.tg-openrow button, .tg-tile')?.focus({ preventScroll: true }));
  return layer;
}

export const gameTitle = (g: RoundGame) => GAME_INFO[g].title;
