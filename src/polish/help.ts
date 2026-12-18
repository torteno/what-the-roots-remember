// Controls reference + "How to play" overlay (F1 anywhere, or from Settings → Controls).
import { app } from '../app';
import { audio } from '../audio';
import { input } from '../core/input';
import { h } from '../ui/dom';
import { overStory } from './storyHooks';
import { anyLayerOpen, openLayer } from './ui/layer';

type Binding = [action: string, keys: (string | string[])[]];

const KB: Binding[] = [
  ['Move', [['W', 'A', 'S', 'D'], 'or arrows']],
  ['Look', ['Mouse', '(click to capture)']],
  ['Sprint', ['Shift']],
  ['Interact · talk', ['E', 'F', 'or click']],
  ['Next line', ['E', 'Space', 'click']],
  ['Choose', [['1', '2', '3']]],
  ['Pause', ['Esc', 'P']],
  ['Codex', ['Tab', 'C']],
  ['Journal · reread lines', ['J']],
  ['Skip cinematic', ['hold', 'Space']],
  ['Photo Mode', ['Esc', '→ Photo Mode']],
  ['Class: emotes', ['hold', 'B']],
  ['Class: chat', ['T']],
  ['This help', ['F1']],
];
const TOUCH: Binding[] = [
  ['Move', ['Left thumb stick']],
  ['Look', ['Drag on the right']],
  ['Interact · talk', ['Tap the prompt']],
  ['Next line', ['Tap the screen']],
  ['Pause', ['Pause button']],
  ['Class: emotes · chat', ['Buttons, top right']],
];
const PAD: Binding[] = [
  ['Move', ['Left stick']],
  ['Look', ['Right stick']],
  ['Sprint on / off', ['Click left stick']],
  ['Interact · talk', ['X', '/ □']],
  ['Next line · jump', ['A', '/ ✕']],
  ['Pause', ['Start']],
  ['Choose (dialogue)', ['D-pad', 'then', 'A']],
  ['Menus', ['D-pad', 'A select', 'B back']],
  ['Skip cinematic', ['hold', 'A', '/ ✕']],
  ['Lost? Go to the goal', ['hold', 'Y', '/ △']],
  ['Class: emotes', ['hold', 'D-pad ↑', 'point with right stick']],
  ['Settings tabs', ['LB', 'RB']],
  ['This help', ['View', '/ Share']],
];

function bindings(list: Binding[]) {
  return h('div.wp-binds', ...list.map(([act, keys]) =>
    h('div.wp-bind',
      h('span.wp-bind-a', act),
      h('span.wp-bind-k', ...keys.map((k) => (Array.isArray(k) ? h('span.wp-keys', ...k.map((x) => h('span.key', x))) : /^[A-Z0-9]{1,5}$|^Esc$|^Tab$|^Shift$|^Space$|^F1$|^LB$|^RB$/.test(k) ? h('span.key', k) : h('span.wp-k-txt', k)))),
    )));
}

/** Controls cards. 'pad' shows only the controller card. */
export function controlsReference(which: 'all' | 'pad' = 'all') {
  const card = (title: string, icon: string, list: Binding[]) => h('div.wp-ref-card', h('div.wp-ref-h', h('span.wp-ref-i', icon), title), bindings(list));
  if (which === 'pad') return h('div.wp-ref', card('Controller', '◎', PAD));
  return h('div.wp-ref',
    card('Keyboard & mouse', '⌨', KB),
    input.isTouch ? card('Touch', '☝', TOUCH) : null,
    card('Controller', '◎', PAD),
  );
}

let open = false;

export async function openHelp() {
  if (open) return;
  open = true;
  audio.sfx('page_turn', { volume: 0.5 });
  try {
    await overStory(async () => {
      const layer = openLayer({ className: 'wp-help' });
      const tips = [
        ['Follow the objective', 'Your current goal is always written at the top left. A marker shows where to go.'],
        ['Mind your heart', 'Sprinting and climbing raise your heartbeat. Above about 130 BPM the world closes in; rest and it slows again.'],
        ['Talk to everyone', 'Villagers, the healers and the Elder each unlock part of the Codex: the dystopian signs hidden in the village.'],
        ['Your choices are remembered', 'There is more than one ending. The Journal (J) keeps every line you have read and every choice you made.'],
      ];
      layer.el.append(
        h('div.wp-help-card.panel',
          h('div.wp-help-head',
            h('div', h('div.wp-kicker', 'How to play'), h('div.wp-title', 'What the Roots Remember')),
            h('button.btn.ghost', { type: 'button', onclick: () => layer.close() }, 'Close  ·  Esc'),
          ),
          h('div.wp-help-tips', ...tips.map(([t, d]) => h('div.wp-tip', h('b', t), h('span', d)))),
          controlsReference(),
        ),
      );
      layer.el.addEventListener('pointerdown', (e) => {
        if (e.target === layer.el) layer.close();
        e.stopPropagation();
      });
      await layer.closed;
    });
  } finally {
    open = false;
  }
}

export function installHelp() {
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'F1') return;
    e.preventDefault();
    if (anyLayerOpen()) return;
    if (app.current === 'join' || app.current === 'opening') return;
    void openHelp();
  });
}
