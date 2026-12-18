// "Who decides the ending?" — the presenter's two-way choice, the same control on the setup screen, in the projector's
// lobby and in its live view (where it can still be changed until the class has decided).
import { audio } from '../audio';
import { h } from '../ui/dom';
import type { Outcome } from './decision';

const SIDES: { v: Outcome; title: string; short: string; sub: string }[] = [
  { v: 'class', title: 'The class decides', short: 'The class', sub: 'Everyone answers the Elder for themselves. The whole class lives with what most of them said.' },
  { v: 'each', title: 'Each student decides', short: 'Each student', sub: 'Every student’s own answer is their own ending. The reveal compares them.' },
];

export function outcomePick(value: Outcome, change: (v: Outcome) => void, o: { small?: boolean } = {}) {
  const btns = SIDES.map((s) =>
    h(
      'button.tg-oc',
      { type: 'button', role: 'radio', 'aria-checked': 'false', title: s.sub, onclick: () => set(s.v, true) },
      h(`span.tg-oc-art.${s.v}`, ...Array.from({ length: 5 }, () => h('i'))),
      h('span.tg-oc-text', h('b', o.small ? s.short : s.title), o.small ? null : h('span', s.sub)),
    ),
  );
  const el = h(`div.tg-outcome${o.small ? '.small' : ''}`, { role: 'radiogroup', 'aria-label': 'Who decides the ending?' }, h('div.tg-oc-q', 'Who decides the ending?'), h('div.tg-oc-row', ...btns));
  let cur = value;
  const draw = () => btns.forEach((b, i) => {
    const on = SIDES[i].v === cur;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });
  const set = (v: Outcome, tell = false) => {
    if (v === cur) return;
    cur = v;
    draw();
    if (tell) {
      audio.sfx('ui_click', { volume: 0.5 });
      change(v);
    }
  };
  draw();
  return { el, set };
}
