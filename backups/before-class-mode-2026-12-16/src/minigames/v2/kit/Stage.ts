// STAGE — the shared frame for every new (v2) story minigame.
//   intro card (chapter, title, a line from the story, how to play) → play → graded result card → fade out.
// Also: compact header + HUD slot, contextual coach line, centre call-outs and banners, a pause menu
// (Resume · How to play · Play the classic version · Skip), auto-pause when the tab is hidden, a two-step
// Skip button, gamepad support (buttons map to keys; the left stick is exposed as an analog axis),
// reduced-motion awareness and a RAF loop whose clock stops while paused.
import '../v2.css';
import { debugHook, el, Loop, Pad, type PadBtn, reducedMotion, sfx } from '../../shared/util';
import { setMgVersion, type MgId } from '../../prefs';

const PAD_KEYS: Partial<Record<PadBtn, string>> = { a: 'Enter', b: 'Escape', x: 'KeyE', y: 'KeyZ', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', lb: 'KeyQ', rb: 'KeyR' };

export interface HowTo {
  /** small icon glyph or key, e.g. '↕' or '<span class="key">Space</span>' */
  icon: string;
  text: string;
}

export interface StageOptions {
  id: MgId;
  chapter: string;
  title: string;
  /** a line from the story shown under the title on the intro card */
  epigraph?: string;
  how?: HowTo[];
  tone?: 'amber' | 'silver';
  maxDpr?: number;
}

export interface ResultCard2 {
  title: string;
  story?: string;
  stats?: [string, string][];
  /** 0..3 leaves */
  grade?: number;
  gradeLabel?: string;
  tone?: 'amber' | 'silver';
}

export class Stage {
  readonly root: HTMLDivElement;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly hud: HTMLDivElement;
  readonly reduced = reducedMotion();
  readonly ac = new AbortController();
  readonly touch: boolean;
  w = 0;
  h = 0;
  dpr = 1;
  /** gameplay has begun (intro dismissed) */
  started = false;
  paused = false;
  done = false;
  /** seconds of unpaused play since start */
  playTime = 0;

  private head: HTMLDivElement;
  private coachEl: HTMLDivElement;
  private callEl: HTMLDivElement;
  private bannerEl: HTMLDivElement;
  private introEl: HTMLDivElement;
  private pauseEl: HTMLDivElement;
  private resultEl: HTMLDivElement;
  private skipBtn: HTMLButtonElement;
  private pauseBtn: HTMLButtonElement;
  private loop: Loop | null = null;
  private resizeFns: (() => void)[] = [];
  private skipFns: (() => void)[] = [];
  private switchFns: (() => void)[] = [];
  private startFns: (() => void)[] = [];
  private ro: ResizeObserver;
  private pad = new Pad();
  private axes = { x: 0, y: 0 };
  private skipArmed = -1e9;
  private callTimer = 0;
  private bannerTimer = 0;
  private pauseFocus = 0;
  private clock = 0;

  constructor(private o: StageOptions) {
    try {
      if (document.pointerLockElement) document.exitPointerLock();
    } catch {
      /* ignore */
    }
    let coarse = false;
    try {
      coarse = matchMedia('(pointer: coarse)').matches;
    } catch {
      /* ignore */
    }
    this.touch = coarse;
    const root = el('div', `m2-root ${o.tone === 'silver' ? 'silver' : 'amber'}`);
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', o.title);
    if (this.reduced) root.classList.add('m2-reduced');
    this.root = root;
    this.canvas = el('canvas', 'm2-canvas');
    this.ctx = this.canvas.getContext('2d')!;

    this.head = el('div', 'm2-head', `<div class="ch">${o.chapter}</div><div class="tt">${o.title}</div>`);
    this.hud = el('div', 'm2-hud');
    this.coachEl = el('div', 'm2-coach');
    this.coachEl.setAttribute('aria-live', 'polite');
    this.callEl = el('div', 'm2-call');
    this.callEl.setAttribute('aria-live', 'assertive');
    this.bannerEl = el('div', 'm2-banner');
    this.introEl = el('div', 'm2-intro');
    this.pauseEl = el('div', 'm2-pause');
    this.resultEl = el('div', 'm2-result');
    this.skipBtn = el('button', 'm2-skip', 'Skip');
    this.skipBtn.type = 'button';
    this.skipBtn.title = 'Skip this mini game';
    this.pauseBtn = el('button', 'm2-pausebtn', '<i></i><i></i>');
    this.pauseBtn.type = 'button';
    this.pauseBtn.title = 'Pause (Esc)';
    this.pauseBtn.setAttribute('aria-label', 'Pause');
    root.append(this.canvas, this.head, this.hud, this.callEl, this.bannerEl, this.coachEl, this.pauseBtn, this.skipBtn, this.introEl, this.pauseEl, this.resultEl);
    document.body.appendChild(root);

    const sig = { signal: this.ac.signal };
    const stop = (e: Event) => e.stopPropagation();
    for (const b of [this.skipBtn, this.pauseBtn]) b.addEventListener('pointerdown', stop, sig);
    this.skipBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.done) return;
      const now = performance.now();
      if (now - this.skipArmed < 3500) return this.skip();
      this.skipArmed = now;
      this.skipBtn.textContent = 'Skip? Tap again';
      this.skipBtn.classList.add('confirm');
      setTimeout(() => {
        if (performance.now() - this.skipArmed >= 3400) {
          this.skipBtn.textContent = 'Skip';
          this.skipBtn.classList.remove('confirm');
        }
      }, 3500);
    }, sig);
    this.pauseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setPaused(!this.paused);
    }, sig);
    root.addEventListener('contextmenu', (e) => e.preventDefault(), sig);
    window.addEventListener('keydown', (e) => {
      if (this.done) return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (!this.started) return;
        e.preventDefault();
        e.stopPropagation();
        this.setPaused(!this.paused);
      } else if (this.paused) this.pauseKey(e);
      else if (!this.started && (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter')) {
        e.preventDefault();
        // the key that starts the game must not also act in it
        e.stopImmediatePropagation();
        this.begin();
      }
    }, { capture: true, signal: this.ac.signal });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.started && !this.done) this.setPaused(true);
    }, sig);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(root);
    this.resize();
    this.buildIntro();
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('show')));
    sfx('page_turn', { volume: 0.5 });
    window.setTimeout(() => !this.done && sfx('title_hit', { volume: 0.4 }), 420);
  }

  // ------------------------------------------------------------------ sizing
  private resize() {
    const r = this.root.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width || innerWidth));
    const h = Math.max(1, Math.round(r.height || innerHeight));
    const dpr = Math.min(this.o.maxDpr ?? 1.75, window.devicePixelRatio || 1);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.root.classList.toggle('portrait', h > w * 1.1);
    for (const f of this.resizeFns) f();
  }
  get portrait() {
    return this.h > this.w * 1.1;
  }

  // ------------------------------------------------------------------ hooks
  onResize(fn: () => void) {
    this.resizeFns.push(fn);
  }
  onSkip(fn: () => void) {
    this.skipFns.push(fn);
  }
  /** the player chose "Play the classic version" */
  onSwitch(fn: () => void) {
    this.switchFns.push(fn);
  }
  onStart(fn: () => void) {
    if (this.started) fn();
    else this.startFns.push(fn);
  }
  /** keydown during play (not during the intro, pause or result) — ignores Enter/Space on focused buttons */
  onKey(fn: (e: KeyboardEvent) => void, up?: (e: KeyboardEvent) => void) {
    window.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'BUTTON' || t.tagName === 'INPUT') && (e.code === 'Enter' || e.code === 'Space')) return;
      if (!this.live) return;
      fn(e);
    }, { signal: this.ac.signal });
    if (up) window.addEventListener('keyup', (e) => this.started && !this.done && up(e), { signal: this.ac.signal });
  }
  /** play is running (started, not paused, not finished) */
  get live() {
    return this.started && !this.paused && !this.done;
  }
  /** pointer position in canvas CSS pixels */
  pos(e: PointerEvent | MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  /** capture a pointer to the canvas (never throws: some browsers refuse for synthetic or stale pointers) */
  capture(e: PointerEvent) {
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }
  /** gamepad left stick (dead-zoned), for analog steering / tuning */
  stick() {
    return this.axes;
  }

  // ------------------------------------------------------------------ loop
  run(frame: (dt: number, t: number) => void) {
    const step = (rdt: number) => {
      this.pollPad();
      const dt = this.paused ? 0 : rdt;
      this.clock += dt;
      if (this.started && !this.paused && !this.done) this.playTime += rdt;
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      frame(dt, this.clock);
    };
    this.loop = new Loop(step);
    this.loop.start();
    // ?mgdebug only: advance the game by hand (a hidden or throttled tab barely runs animation frames)
    debugHook('__m2step', (seconds: number) => {
      for (let i = 0, n = Math.round(seconds * 60); i < n && this.root.isConnected; i++) step(1 / 60);
    });
  }
  private pollPad() {
    const pressed = this.pad.poll();
    let ax = 0, ay = 0;
    try {
      for (const p of navigator.getGamepads?.() ?? []) {
        if (!p) continue;
        const x = p.axes[0] ?? 0, y = p.axes[1] ?? 0;
        if (Math.abs(x) > Math.abs(ax)) ax = x;
        if (Math.abs(y) > Math.abs(ay)) ay = y;
      }
    } catch {
      /* not allowed */
    }
    const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
    this.axes = { x: dz(ax), y: dz(ay) };
    if (document.querySelector('.l2-root, .lp-root')) return;
    if (!pressed.length && !this.pad.released.length) return;
    if (this.done) {
      if (pressed.includes('a')) this.resultEl.dispatchEvent(new PointerEvent('pointerdown'));
      return;
    }
    if (pressed.includes('start')) {
      if (!this.started) this.begin();
      else this.setPaused(!this.paused);
      return;
    }
    if (!this.started) {
      if (pressed.includes('a')) this.begin();
      return;
    }
    if (this.paused) {
      for (const b of pressed) {
        if (b === 'up' || b === 'down') this.movePauseFocus(b === 'up' ? -1 : 1);
        else if (b === 'a') this.activatePauseFocus();
        else if (b === 'b') this.setPaused(false);
      }
      return;
    }
    const fire = (type: string, b: PadBtn) => {
      const code = PAD_KEYS[b];
      if (code) window.dispatchEvent(new KeyboardEvent(type, { code, key: code === 'Enter' ? 'Enter' : code, bubbles: true }));
    };
    for (const b of pressed) if (b !== 'b') fire('keydown', b);
    for (const b of this.pad.released) fire('keyup', b);
  }

  // ------------------------------------------------------------------ intro
  private buildIntro() {
    const o = this.o;
    const how = (o.how ?? []).map((h) => `<div class="hw"><span class="ic">${h.icon}</span><span>${h.text}</span></div>`).join('');
    this.introEl.innerHTML =
      `<div class="card">` +
      `<div class="ch">${o.chapter}</div><div class="tt">${o.title}</div><div class="rule"></div>` +
      (o.epigraph ? `<div class="ep">${o.epigraph}</div>` : '') +
      (how ? `<div class="how">${how}</div>` : '') +
      `<button class="btn ${o.tone === 'silver' ? 'silver' : 'primary'} go" type="button">Begin</button>` +
      `<div class="hint">${this.touch ? 'Tap Begin' : 'Press <span class="key">Space</span> or click Begin'}</div>` +
      `</div>`;
    const go = this.introEl.querySelector('.go') as HTMLButtonElement;
    go.addEventListener('click', (e) => {
      e.stopPropagation();
      this.begin();
    }, { signal: this.ac.signal });
    this.introEl.addEventListener('pointerdown', (e) => e.stopPropagation(), { signal: this.ac.signal });
    setTimeout(() => {
      try {
        if (!this.touch) go.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }, 350);
  }
  /** dismiss the intro card and start play */
  begin() {
    if (this.started || this.done) return;
    this.started = true;
    this.root.classList.add('playing');
    this.introEl.classList.add('out');
    (document.activeElement as HTMLElement | null)?.blur?.();
    setTimeout(() => this.introEl.remove(), 700);
    sfx('ui_confirm', { volume: 0.5 });
    for (const f of this.startFns.splice(0)) f();
  }

  // ------------------------------------------------------------------ messages
  /** the contextual instruction line at the bottom (simple HTML allowed) */
  coach(html: string) {
    if (this.coachEl.dataset.html === html) return;
    this.coachEl.dataset.html = html;
    this.coachEl.classList.remove('in');
    void this.coachEl.offsetWidth;
    this.coachEl.innerHTML = html;
    if (html) this.coachEl.classList.add('in');
  }
  /** a short centre call-out: "Resonant", "Too soon" … */
  call(text: string, tone: 'good' | 'warn' | 'bad' | 'info' | 'silver' = 'info', sub = '') {
    const m = this.callEl;
    m.className = 'm2-call';
    m.innerHTML = `<b>${text}</b>${sub ? `<small>${sub}</small>` : ''}`;
    void m.offsetWidth;
    m.className = `m2-call show ${tone}`;
    clearTimeout(this.callTimer);
    this.callTimer = window.setTimeout(() => (m.className = 'm2-call'), 1800);
  }
  hideCall() {
    clearTimeout(this.callTimer);
    this.callEl.className = 'm2-call';
  }
  /** a big chapter-style banner between phases: "Seam II · The Wandering Note" */
  banner(kicker: string, title: string, ms = 2200) {
    const b = this.bannerEl;
    b.className = 'm2-banner';
    b.innerHTML = `<div class="k">${kicker}</div><div class="t">${title}</div>`;
    void b.offsetWidth;
    b.className = 'm2-banner show';
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => (b.className = 'm2-banner'), ms);
    sfx('title_hit', { volume: 0.3 });
  }

  // ------------------------------------------------------------------ pause
  setPaused(p: boolean) {
    if (this.done || !this.started || p === this.paused) return;
    this.paused = p;
    this.root.classList.toggle('paused', p);
    if (p) {
      const how = (this.o.how ?? []).map((h) => `<div class="hw"><span class="ic">${h.icon}</span><span>${h.text}</span></div>`).join('');
      this.pauseEl.innerHTML =
        `<div class="card panel"><div class="tt">Paused</div><div class="rule"></div>` +
        `<div class="btns">` +
        `<button class="btn primary" data-a="resume" type="button">Resume</button>` +
        `<button class="btn ghost" data-a="how" type="button">How to play</button>` +
        `<button class="btn ghost" data-a="classic" type="button">Play the classic version</button>` +
        `<button class="btn ghost" data-a="skip" type="button">Skip this mini game</button>` +
        `</div><div class="howbox">${how}</div>` +
        `<div class="note">The classic version is the original, simpler mini game. You can switch any mini game back in Settings → Game.</div></div>`;
      this.pauseEl.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((b) =>
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          this.pauseAction(b.dataset.a!);
        }),
      );
      this.pauseEl.addEventListener('pointerdown', (e) => e.stopPropagation());
      this.pauseFocus = 0;
      this.movePauseFocus(0);
      sfx('ui_back', { volume: 0.5 });
    } else {
      (document.activeElement as HTMLElement | null)?.blur?.();
      sfx('ui_confirm', { volume: 0.4 });
    }
  }
  private pauseBtns() {
    return Array.from(this.pauseEl.querySelectorAll<HTMLButtonElement>('[data-a]'));
  }
  private movePauseFocus(d: number) {
    const b = this.pauseBtns();
    if (!b.length) return;
    this.pauseFocus = (this.pauseFocus + d + b.length) % b.length;
    b[this.pauseFocus].focus({ preventScroll: true });
    if (d) sfx('ui_hover', { volume: 0.35 });
  }
  private activatePauseFocus() {
    const b = this.pauseBtns()[this.pauseFocus];
    if (b) this.pauseAction(b.dataset.a!);
  }
  private pauseKey(e: KeyboardEvent) {
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp' || e.code === 'KeyS' || e.code === 'KeyW') {
      e.preventDefault();
      this.movePauseFocus(e.code === 'ArrowUp' || e.code === 'KeyW' ? -1 : 1);
    } else if (e.code === 'Tab') {
      e.preventDefault();
      this.movePauseFocus(e.shiftKey ? -1 : 1);
    }
    // Enter/Space activate the focused button natively
  }
  private pauseAction(a: string) {
    if (a === 'resume') this.setPaused(false);
    else if (a === 'how') {
      this.pauseEl.classList.toggle('showhow');
      sfx('page_turn', { volume: 0.4 });
    } else if (a === 'classic') {
      if (this.done) return;
      sfx('ui_confirm', { volume: 0.5 });
      setMgVersion(this.o.id, 'classic');
      this.done = true;
      this.root.classList.add('out');
      setTimeout(() => {
        this.destroy();
        for (const f of this.switchFns) f();
      }, 450);
    } else if (a === 'skip') this.skip();
  }
  private skip() {
    if (this.done) return;
    this.paused = false;
    this.root.classList.remove('paused');
    for (const f of this.skipFns) f();
  }

  // ------------------------------------------------------------------ result
  /** show the result card, wait for a tap (or a while), fade out, tear down */
  async finish(card: ResultCard2 | null, holdMs = 9000): Promise<void> {
    this.done = true;
    this.root.classList.add('ending');
    if (card) {
      const g = Math.max(0, Math.min(3, Math.round(card.grade ?? -1)));
      const leaves = card.grade === undefined ? '' : `<div class="grade">${[0, 1, 2].map((i) => `<i class="leaf${i < g ? ' on' : ''}" style="--d:${0.5 + i * 0.28}s"></i>`).join('')}</div>${card.gradeLabel ? `<div class="gl">${card.gradeLabel}</div>` : ''}`;
      const r = this.resultEl;
      r.className = `m2-result ${card.tone === 'silver' ? 'silver' : 'amber'}`;
      r.innerHTML =
        `<div class="card">` +
        `<div class="rt">${card.title}</div><div class="rule"></div>` +
        leaves +
        (card.story ? `<div class="rs">${card.story}</div>` : '') +
        (card.stats?.length ? `<div class="rl">${card.stats.map(([k, v]) => `<span><b>${v}</b>${k}</span>`).join('')}</div>` : '') +
        `<div class="rc">${this.touch ? 'Tap to continue' : 'Click or press Space to continue'}</div></div>`;
      void r.offsetWidth;
      r.classList.add('show');
      sfx(card.tone === 'silver' ? 'shimmer' : 'achievement', { volume: 0.5 });
      for (let i = 0; i < g; i++) window.setTimeout(() => sfx('sparkle', { volume: 0.45, pitch: 1 + i * 0.12 }), 600 + i * 280);
      await new Promise<void>((res) => {
        const t0 = performance.now();
        const end = () => {
          clearTimeout(timer);
          window.removeEventListener('keydown', onKey, true);
          r.removeEventListener('pointerdown', onTap);
          this.root.removeEventListener('pointerdown', onTap);
          res();
        };
        const onTap = () => performance.now() - t0 > 900 && end();
        const onKey = (e: KeyboardEvent) => {
          if ((e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Escape') && performance.now() - t0 > 900) {
            e.preventDefault();
            e.stopPropagation();
            end();
          }
        };
        const timer = window.setTimeout(end, holdMs);
        r.addEventListener('pointerdown', onTap);
        this.root.addEventListener('pointerdown', onTap);
        window.addEventListener('keydown', onKey, true);
      });
    }
    this.root.classList.add('out');
    await new Promise((r) => setTimeout(r, 650));
    this.destroy();
  }

  destroy() {
    this.done = true;
    this.loop?.stop();
    this.ac.abort();
    this.ro.disconnect();
    clearTimeout(this.callTimer);
    clearTimeout(this.bannerTimer);
    this.root.remove();
  }
}
