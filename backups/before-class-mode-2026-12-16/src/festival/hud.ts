// The festival's on-screen pieces: the Council's programme (what there is to do, ticked off as you go), the
// plate you're carrying, and a pinned note held up to read.
import { h } from '../ui/dom';
import './festival.css';

export type Item = 'taste' | 'play' | 'ledger' | 'note' | 'dance' | 'elder';

const ROWS: { id: Item; text: string; max: number; secret?: boolean }[] = [
  { id: 'taste', text: 'Taste the stalls', max: 5 },
  { id: 'play', text: 'Play the festival games', max: 3 },
  { id: 'ledger', text: 'Sign the Ledger', max: 1 },
  { id: 'note', text: 'Pin a gratitude note', max: 1 },
  { id: 'dance', text: 'Dance round the fire', max: 1 },
  { id: 'elder', text: 'Someone is watching from the trees', max: 1, secret: true },
];

export class FestHud {
  readonly root: HTMLElement;
  private rows = new Map<Item, HTMLElement>();
  private n = new Map<Item, number>();
  private total: HTMLElement;
  private plate: HTMLElement;
  private noteEl: HTMLElement;

  constructor(parent: HTMLElement) {
    this.total = h('span', '');
    const ul = h('ul');
    for (const r of ROWS) {
      const li = h(`li${r.secret ? '.secret' : ''}`, h('i'), h('span', r.text), h('span.n', r.max > 1 ? `0/${r.max}` : ''));
      if (r.secret) li.style.display = 'none';
      this.rows.set(r.id, li);
      this.n.set(r.id, 0);
      ul.append(li);
    }
    this.root = h('div.ff-prog', h('div.t', h('span', 'Programme'), this.total), h('div.by', 'By order of the Council'), ul);
    this.plate = h('div.ff-plate');
    this.noteEl = h('div.ff-note');
    parent.append(this.root, this.plate, this.noteEl);
    this.sum();
  }

  show(on: boolean) {
    this.root.classList.toggle('show', on);
    if (!on) this.plate.classList.remove('show');
  }
  /** step back while somebody is talking, or during a close-up */
  quiet(on: boolean) {
    this.root.classList.toggle('quiet', on);
  }
  reveal(id: Item) {
    this.rows.get(id)!.style.display = '';
  }
  set(id: Item, n: number) {
    const r = ROWS.find((x) => x.id === id)!;
    const was = this.n.get(id)!;
    if (n <= was) return;
    this.n.set(id, n);
    const li = this.rows.get(id)!;
    li.style.display = '';
    li.classList.toggle('done', n >= r.max);
    li.classList.toggle('part', n > 0 && n < r.max);
    if (r.max > 1) li.querySelector('.n')!.textContent = `${Math.min(n, r.max)}/${r.max}`;
    li.classList.remove('pop');
    void li.offsetWidth;
    li.classList.add('pop');
    this.sum();
  }
  get(id: Item) {
    return this.n.get(id)!;
  }
  private sum() {
    let d = 0;
    for (const r of ROWS) if (!r.secret && this.n.get(r.id)! >= r.max) d++;
    this.total.textContent = `${d}/${ROWS.filter((r) => !r.secret).length}`;
  }

  /** what the player is carrying (null = empty hands) */
  holding(name: string | null, left = 0, of = 3, rgb = '243, 196, 119') {
    if (!name) {
      this.plate.classList.remove('show');
      return;
    }
    this.plate.style.setProperty('--fc', rgb);
    this.plate.replaceChildren(h('b', name), h('span.dots', ...Array.from({ length: of }, (_, i) => h(`i${i >= left ? '.gone' : ''}`))));
    this.plate.classList.add('show');
  }

  note(text: string | null, by = '') {
    if (text === null) {
      this.noteEl.classList.remove('show');
      return;
    }
    const p = h('div.paper', { style: 'position:relative' }, text, by ? h('span.by', by) : null);
    this.noteEl.replaceChildren(p);
    this.noteEl.classList.add('show');
  }

  dispose() {
    this.root.remove();
    this.plate.remove();
    this.noteEl.remove();
  }
}
