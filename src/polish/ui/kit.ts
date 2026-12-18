// Small control kit shared by the polish screens (settings, photo mode). Every control is fully
// operable by mouse, keyboard (left/right/enter via the owning screen) and gamepad (through the
// same keys, see gamepadNav.ts).
import { audio } from '../../audio';
import { h } from '../../ui/dom';

export interface Control {
  el: HTMLElement;
  /** keyboard / gamepad adjust */
  left?(): void;
  right?(): void;
  activate?(): void;
  /** re-read the value from the model */
  refresh?(): void;
}

const click = () => {
  try {
    audio.sfx('ui_click', { volume: 0.55 });
  } catch {
    /* audio optional */
  }
};

export function toggle(get: () => boolean, set: (v: boolean) => void): Control {
  const el = h('button.wp-tog', { type: 'button', role: 'switch' });
  const refresh = () => {
    const v = get();
    el.classList.toggle('on', v);
    el.setAttribute('aria-checked', String(v));
  };
  const flip = (v = !get()) => {
    if (v === get()) return;
    set(v);
    click();
    refresh();
  };
  el.addEventListener('click', () => flip());
  refresh();
  return { el, refresh, left: () => flip(false), right: () => flip(true), activate: () => flip() };
}

export interface SegOption<T extends string> {
  value: T;
  label: string;
}

export function segmented<T extends string>(options: SegOption<T>[], get: () => T, set: (v: T) => void): Control {
  const el = h('div.wp-seg', { role: 'radiogroup' });
  const btns = options.map((o) => {
    const b = h('button', { type: 'button', role: 'radio' }, o.label);
    b.addEventListener('click', () => choose(o.value));
    el.appendChild(b);
    return b;
  });
  const refresh = () => {
    const v = get();
    options.forEach((o, i) => {
      btns[i].classList.toggle('on', o.value === v);
      btns[i].setAttribute('aria-checked', String(o.value === v));
    });
  };
  const choose = (v: T) => {
    if (v === get()) return;
    set(v);
    click();
    refresh();
  };
  const step = (d: number) => {
    const i = options.findIndex((o) => o.value === get());
    const n = Math.max(0, Math.min(options.length - 1, i + d));
    choose(options[n].value);
  };
  refresh();
  return { el, refresh, left: () => step(-1), right: () => step(1) };
}

export interface SliderOpts {
  min: number;
  max: number;
  step: number;
  get: () => number;
  set: (v: number) => void;
  format?: (v: number) => string;
  /** fired when the user lets go (e.g. play a test sound) */
  commit?: (v: number) => void;
  wide?: boolean;
}

export function slider(o: SliderOpts): Control {
  const input = h('input.wp-rng', { type: 'range', min: o.min, max: o.max, step: o.step }) as HTMLInputElement;
  const out = h('span.wp-rng-val');
  const el = h(`div.wp-rng-wrap${o.wide ? '.wide' : ''}`, input, out);
  const paint = (v: number) => {
    const p = ((v - o.min) / (o.max - o.min)) * 100;
    input.style.setProperty('--p', `${p}%`);
    out.textContent = o.format ? o.format(v) : String(v);
  };
  const refresh = () => {
    const v = o.get();
    input.value = String(v);
    paint(v);
  };
  input.addEventListener('input', () => {
    const v = Number(input.value);
    o.set(v);
    paint(v);
  });
  input.addEventListener('change', () => o.commit?.(Number(input.value)));
  // keep keyboard arrows for the owning screen's row navigation
  input.addEventListener('keydown', (e) => {
    if (e.key.startsWith('Arrow')) e.preventDefault();
  });
  let commitT: number | undefined;
  const nudge = (d: number) => {
    const v = Math.max(o.min, Math.min(o.max, Math.round((o.get() + d * o.step) / o.step) * o.step));
    const fixed = Number(v.toFixed(4));
    if (fixed === o.get()) return;
    o.set(fixed);
    refresh();
    clearTimeout(commitT);
    commitT = window.setTimeout(() => o.commit?.(fixed), 260);
  };
  refresh();
  return { el, refresh, left: () => nudge(-1), right: () => nudge(1) };
}

export interface SelectOption {
  value: string;
  label: string;
}

/** Styled native <select> (keeps native keyboard / screen-reader behaviour). */
export function select(options: () => SelectOption[], get: () => string, set: (v: string) => void): Control {
  const sel = h('select.wp-sel') as HTMLSelectElement;
  const el = h('div.wp-sel-wrap', sel);
  const refresh = () => {
    const opts = options();
    const v = get();
    sel.replaceChildren(...opts.map((o) => h('option', { value: o.value }, o.label)));
    if (opts.some((o) => o.value === v)) sel.value = v;
    else if (opts.length) sel.value = opts[0].value;
  };
  sel.addEventListener('change', () => {
    set(sel.value);
    click();
  });
  const step = (d: number) => {
    const opts = options();
    const i = Math.max(0, opts.findIndex((o) => o.value === sel.value));
    const n = Math.max(0, Math.min(opts.length - 1, i + d));
    if (opts[n] && opts[n].value !== sel.value) {
      sel.value = opts[n].value;
      set(sel.value);
      click();
    }
  };
  refresh();
  return { el, refresh, left: () => step(-1), right: () => step(1) };
}

export function action(label: string, fn: () => void, cls = '.ghost'): Control {
  const el = h(`button.btn${cls}.wp-act`, { type: 'button' }, label);
  el.addEventListener('click', () => {
    click();
    fn();
  });
  return { el, activate: () => el.click() };
}

/** Performance-impact meter (0..3 filled pips). */
export function impact(level: 0 | 1 | 2 | 3, label = 'Performance impact') {
  const names = ['None', 'Low', 'Medium', 'High'];
  return h('div.wp-impact', h('span', label), h('span.wp-pips', ...[1, 2, 3].map((i) => h(`i${i <= level ? '.on' : ''}`))), h('b', names[level]));
}
