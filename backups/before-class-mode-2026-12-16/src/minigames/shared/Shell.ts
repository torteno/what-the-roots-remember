// Full-screen story-minigame overlay: dark vignette over the 3D view, canvas, title/instruction header,
// goal pill, transient messages, discreet two-step Skip, result card, RAF loop and clean teardown.
import { el, Loop, Pad, type PadBtn, reducedMotion, sfx } from './util';

/** gamepad → the keyboard controls every minigame already understands */
const PAD_KEYS: Partial<Record<PadBtn, string>> = { a: 'Enter', b: 'Escape', x: 'KeyH', y: 'KeyZ', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', lb: 'ArrowLeft', rb: 'ArrowRight' };

export interface ShellOptions {
  chapter: string;
  title: string;
  instruction: string; // may contain simple HTML (<span class="key">)
  tone?: 'amber' | 'silver';
  /** canvas fills the whole screen without edge mask */
  full?: boolean;
  /** max device pixel ratio for the canvas */
  maxDpr?: number;
}

export interface ResultCard {
  title: string;
  story?: string;
  stats?: [string, string][];
  tone?: 'amber' | 'silver';
}

export class Shell {
  readonly root: HTMLDivElement;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly goal: HTMLDivElement;
  readonly tools: HTMLDivElement;
  readonly head: HTMLDivElement;
  readonly instr: HTMLDivElement;
  private msgEl: HTMLDivElement;
  private skipBtn: HTMLButtonElement;
  private result: HTMLDivElement;
  w = 0;
  h = 0;
  dpr = 1;
  readonly reduced = reducedMotion();
  readonly ac = new AbortController();
  private loop: Loop | null = null;
  private resizeFns: (() => void)[] = [];
  private skipFns: (() => void)[] = [];
  private ro: ResizeObserver | null = null;
  private skipArmed = -1e9;
  private pad = new Pad();
  private msgTimer = 0;
  private started = performance.now();
  done = false;

  constructor(private o: ShellOptions) {
    try {
      if (document.pointerLockElement) document.exitPointerLock();
    } catch {
      /* ignore */
    }
    const root = el('div', `mg-root${o.tone === 'silver' ? ' silver' : ''}${o.full ? ' full' : ''}`);
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', o.title);
    this.root = root;
    this.canvas = el('canvas', 'mg-canvas');
    this.ctx = this.canvas.getContext('2d')!;
    this.head = el('div', 'mg-head');
    this.head.append(el('div', 'mg-chapter', o.chapter), el('div', 'mg-title', o.title));
    this.instr = el('div', 'mg-instr', o.instruction);
    this.head.append(this.instr);
    this.goal = el('div', 'mg-goal');
    this.head.append(el('div', '', ''), this.goal);
    this.msgEl = el('div', 'mg-msg');
    this.msgEl.setAttribute('aria-live', 'polite');
    this.tools = el('div', 'mg-tools');
    this.skipBtn = el('button', 'mg-skip', 'Skip');
    this.skipBtn.type = 'button';
    this.skipBtn.title = 'Skip this minigame';
    this.result = el('div', 'mg-result panel');
    root.append(this.canvas, this.head, this.msgEl, this.tools, this.skipBtn, this.result);
    document.body.appendChild(root);

    const sig = { signal: this.ac.signal };
    this.skipBtn.addEventListener(
      'click',
      (e) => {
        e.stopPropagation();
        if (this.done) return;
        const now = performance.now();
        if (now - this.skipArmed < 3500) {
          this.skipFns.forEach((f) => f());
          return;
        }
        this.skipArmed = now;
        this.skipBtn.textContent = 'Skip? Tap again';
        this.skipBtn.classList.add('confirm');
        setTimeout(() => {
          if (performance.now() - this.skipArmed >= 3400) {
            this.skipBtn.textContent = 'Skip';
            this.skipBtn.classList.remove('confirm');
          }
        }, 3500);
      },
      sig,
    );
    this.skipBtn.addEventListener('pointerdown', (e) => e.stopPropagation(), sig);
    // contextmenu off (long-press on touch)
    root.addEventListener('contextmenu', (e) => e.preventDefault(), sig);

    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(root);
    if (this.reduced) root.classList.add('mg-reduced');
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('show')));
    sfx('page_turn', { volume: 0.5 });
    window.setTimeout(() => !this.done && sfx('title_hit', { volume: 0.35 }), 380);
  }

  private resize() {
    const r = this.root.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width || innerWidth));
    const h = Math.max(1, Math.round(r.height || innerHeight));
    const dpr = Math.min(this.o.maxDpr ?? 1.5, window.devicePixelRatio || 1);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    for (const f of this.resizeFns) f();
  }

  onResize(fn: () => void) {
    this.resizeFns.push(fn);
  }
  onSkip(fn: () => void) {
    this.skipFns.push(fn);
  }
  /** add a keydown listener that ignores focused buttons/inputs (so Enter on Skip doesn't double fire) */
  onKey(fn: (e: KeyboardEvent) => void) {
    window.addEventListener(
      'keydown',
      (e) => {
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === 'BUTTON' || t.tagName === 'INPUT') && (e.code === 'Enter' || e.code === 'Space' || t.tagName === 'INPUT')) return;
        if (this.done) return;
        fn(e);
      },
      { signal: this.ac.signal },
    );
  }
  run(frame: (dt: number, t: number) => void) {
    this.loop = new Loop((dt, t) => {
      const ctx = this.ctx;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.pollPad();
      frame(dt, t);
    });
    this.loop.start();
  }
  private pollPad() {
    const pressed = this.pad.poll();
    if (document.querySelector('.lp-root')) return;
    const fire = (type: string, b: PadBtn) => {
      if (b === 'start') {
        if (type === 'keydown') this.skipBtn.click();
        return;
      }
      const code = PAD_KEYS[b];
      if (code) window.dispatchEvent(new KeyboardEvent(type, { code, key: code === 'Enter' ? 'Enter' : code, bubbles: true }));
    };
    for (const b of pressed) fire('keydown', b);
    for (const b of this.pad.released) fire('keyup', b);
  }
  get seconds() {
    return (performance.now() - this.started) / 1000;
  }
  setInstruction(html: string) {
    if (this.instr.innerHTML === html) return;
    this.instr.style.opacity = '0';
    setTimeout(() => {
      this.instr.innerHTML = html;
      this.instr.style.opacity = '1';
    }, 200);
  }
  message(text: string, tone: 'good' | 'warn' | 'bad' | 'info' = 'info', sub = '') {
    const m = this.msgEl;
    m.className = 'mg-msg';
    m.innerHTML = text + (sub ? `<small>${sub}</small>` : '');
    void m.offsetWidth;
    m.className = `mg-msg show ${tone}`;
    clearTimeout(this.msgTimer);
    this.msgTimer = window.setTimeout(() => (m.className = 'mg-msg'), 1700);
  }
  addTool(label: string, key: string, onClick: () => void): HTMLButtonElement {
    const b = el('button', 'mg-tool', `${label}${key ? ` <span class="key">${key}</span>` : ''}`);
    b.type = 'button';
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      sfx('ui_click', { volume: 0.6 });
      onClick();
    }, { signal: this.ac.signal });
    b.addEventListener('pointerdown', (e) => e.stopPropagation(), { signal: this.ac.signal });
    this.tools.appendChild(b);
    return b;
  }
  hideChrome() {
    this.skipBtn.style.display = 'none';
    this.tools.style.display = 'none';
  }
  /** show the end card, wait, fade out, tear down. */
  async finish(card: ResultCard | null, holdMs = 2600): Promise<void> {
    this.done = true;
    this.hideChrome();
    if (card) {
      const r = this.result;
      r.classList.toggle('silver', card.tone === 'silver');
      r.innerHTML =
        `<div class="rt">${card.title}</div>` +
        (card.story ? `<div class="rs">${card.story}</div>` : '') +
        `<div class="rule"></div>` +
        (card.stats?.length ? `<div class="rl">${card.stats.map(([k, v]) => `<span><b>${v}</b>${k}</span>`).join('')}</div>` : '') +
        `<div class="rc">Tap to continue</div>`;
      this.head.style.transition = 'opacity 0.6s';
      this.head.style.opacity = '0.0';
      r.classList.add('show');
      sfx(card.tone === 'silver' ? 'shimmer' : 'achievement', { volume: 0.5 });
      await new Promise<void>((res) => {
        const t0 = performance.now();
        const end = () => {
          clearTimeout(timer);
          window.removeEventListener('keydown', onKey);
          this.root.removeEventListener('pointerdown', onTap);
          res();
        };
        const onTap = () => performance.now() - t0 > 700 && end();
        const onKey = (e: KeyboardEvent) => (e.code === 'Space' || e.code === 'Enter') && performance.now() - t0 > 700 && end();
        const timer = window.setTimeout(end, holdMs);
        this.root.addEventListener('pointerdown', onTap);
        window.addEventListener('keydown', onKey);
      });
    }
    this.root.classList.add('out');
    await new Promise((r) => setTimeout(r, 600));
    this.destroy();
  }
  destroy() {
    this.done = true;
    this.loop?.stop();
    this.ac.abort();
    this.ro?.disconnect();
    clearTimeout(this.msgTimer);
    this.root.remove();
  }
}
