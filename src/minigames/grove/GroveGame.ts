// GROVE — the class-mode per-device 2D game (Canvas 2D + light DOM HUD; no three.js, runs on low-end phones).
// A 3×3 bed of root plots grows violet/red/blue blooms. Tap ripe blooms (gold ring = PERFECT), fill village
// requests, mind your heart, and decide whether to infuse with tungsten (fast & rich now — the shared
// Mother Tree pays). Networking is done by the Multiplayer wrapper through this class's API.
import type { BloomKind, GroveEventMap, GroveGameApi, GroveGameOptions, GroveRules, GroveStats, House, VillageRequest } from '../types';
import { Emitter } from '../../core/events';
import { bloomSprite, KIND_HEX, KIND_RGB, paintBloomIcon } from '../shared/bloom';
import { FloatTexts, glow, Particles, Shake } from '../shared/fx';
import { runLeapQTE } from '../leap/LeapQTE';
import { clamp, easeOutBack, el, isCoarse, lerp, Loop, makeCanvas, Pad, pick, rand, reducedMotion, seeded, sfx, TAU, vibrate } from '../shared/util';

const KINDS: BloomKind[] = ['violet', 'red', 'blue'];
const HOUSE_NAME: Record<House, string> = { violet: 'House of the Violet Heart', red: 'House of the Red Span', blue: 'House of the Blue Mend' };
const HOUSE_SHORT: Record<House, string> = { violet: 'Violet Heart', red: 'Red Span', blue: 'Blue Mend' };
const BASE_GROW: Record<BloomKind, number> = { violet: 7.5, red: 6.5, blue: 7 };
const RING_T = 1.35; // s for the perfect ring to close
const PERF_A = 0.92, PERF_B = 1.6; // perfect window (s into ripeness)
const RIPE_END = 3.8, OVER_END = 6.2;
const INFUSE_S = 10, INFUSE_CD = 8, REST_S = 4;
const BASE_PTS = 10;

interface Plot {
  i: number;
  kind: BloomKind;
  g: number; // growth 0..1
  grow: number; // seconds to ripen at 1×
  ripeT: number; // seconds since ripe (-1 = not ripe)
  empty: number; // seconds left empty after harvest/wither
  pop: number; // harvest/bloom pop anim
  nudge: number; // "not yet" shake
  x: number; y: number; r: number;
  seed: number;
}

/** Extra (non-contract) constructor options: `new GroveGame(el, { name, house, chrome: 'minimal', leapPenalty: 0.3 })` */
export interface GroveExtraOptions {
  /** 'full' (default): the game shows its own lobby / night / council / collapse / end cards.
   *  'minimal': host-driven phases only dim + pause the field; the wrapper draws its own cards. */
  chrome?: 'full' | 'minimal';
  /** fraction of score lost when the LEAP fails (default 0.3; 0 disables the local penalty) */
  leapPenalty?: number;
}

const DEFAULT_RULES: GroveRules = { day: 1, phase: 'day', tungstenAvailable: true, tungstenLegal: true, growthMult: 1, treeIntegrity: 1, phaseEndsAt: 0 };

const REQ_TEXT: Record<BloomKind, string[]> = {
  red: ['Builders need {n} red blossoms', 'The beam crew needs {n} red', 'Bridge-weavers need {n} red'],
  blue: ['Healers need {n} blue blossoms', 'A scraped knee needs {n} blue', 'The mender’s hut needs {n} blue'],
  violet: ['A failing heart needs {n} violet', 'The heart-healers need {n} violet', 'An old weaver’s heart: {n} violet'],
};
const KIND_HOUSE: Record<BloomKind, House> = { violet: 'violet', red: 'red', blue: 'blue' };

const HOUSE_ICON: Record<House, string> = {
  violet: '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-7.5-10.2C4.5 7.6 6.8 5.5 9.3 5.5c1.3 0 2.2.6 2.7 1.5.5-.9 1.4-1.5 2.7-1.5 2.5 0 4.8 2.1 4.8 5.3C19.5 16.4 12 21 12 21z" fill="#fff"/></svg>',
  red: '<svg viewBox="0 0 24 24"><path d="M3 18h18M5 18v-3a7 7 0 0 1 14 0v3M9 18v-4M12 18v-5M15 18v-4" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round"/></svg>',
  blue: '<svg viewBox="0 0 24 24"><path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z" fill="#fff"/><path d="M9 14.5h6M12 11.5v6" stroke="rgba(30,70,140,0.9)" stroke-width="1.9" stroke-linecap="round"/></svg>',
};
const HEART_SVG = `<svg viewBox="0 0 32 29"><path d="M16 28.5S1 19.6 1 9.2C1 4.6 4.6 1 9 1c3 0 5.6 1.7 7 4.2C17.4 2.7 20 1 23 1c4.4 0 8 3.6 8 8.2C31 19.6 16 28.5 16 28.5z" fill="#ff5d5d" stroke="#ffb3a8" stroke-width="1.2"/><path d="M7 7.5c1.2-1.6 3-2.2 4.6-1.6" stroke="rgba(255,255,255,0.7)" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`;

export class GroveGame implements GroveGameApi {
  readonly stats: GroveStats = { score: 0, harvested: { violet: 0, red: 0, blue: 0 }, perfects: 0, delivered: 0, infusions: 0, heartFails: 0 };
  private ev = new Emitter<GroveEventMap & Record<string, unknown>>();
  private ac = new AbortController();
  private rules: GroveRules = { ...DEFAULT_RULES };
  private reduced = reducedMotion();
  private touch = isCoarse();
  private leapPenalty: number;
  private minimal = false;

  // dom
  private root: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bedEl: HTMLDivElement;
  private reqsEl: HTMLElement;
  private scoreEl: HTMLElement;
  private dayEl: HTMLElement;
  private timeEl: HTMLElement;
  private treeWrap: HTMLElement;
  private treeCanvas: HTMLCanvasElement;
  private treePct: HTMLElement;
  private basketEls = {} as Record<BloomKind, { wrap: HTMLElement; n: HTMLElement }>;
  private heartEl: HTMLElement;
  private heartBar: HTMLElement;
  private heartBpm: HTMLElement;
  private heartIco: HTMLElement;
  private heartTip: HTMLElement;
  private infuseBtn: HTMLButtonElement;
  private infuseA: HTMLElement;
  private infuseB: HTMLElement;
  private infuseCdEl: HTMLElement;
  private phaseEl: HTMLDivElement;
  private restEl: HTMLDivElement;
  private restBar: HTMLElement;
  private bannerEl: HTMLDivElement;
  private summaryEl: HTMLDivElement;
  private pauseEl: HTMLDivElement;
  private ro: ResizeObserver;

  // sim
  private plots: Plot[] = [];
  private basket: Record<BloomKind, number> = { violet: 0, red: 0, blue: 0 };
  private reqs: VillageRequest[] = [];
  private reqCards = new Map<string, HTMLButtonElement>();
  private delivered = new Set<string>();
  private reqTimer = 0.4;
  private heart = 0.18;
  private resting = 0;
  private lastAction = -10;
  private infuseLeft = 0;
  private infuseCd = 0;
  private silverVis = 0;
  private dim = 0;
  private paused = false;
  private leaping = false;
  private destroyed = false;
  private time = 0;
  private banners: { title: string; body: string; tone: string }[] = [];
  private bannerBusy = false;
  private lastShownTime = '';
  private lastTreeInteg = -1;
  private lastPhase: GroveRules['phase'] | '' = '';

  // render
  private loop: Loop;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private maxDpr = 2;
  private bg: HTMLCanvasElement | null = null;
  private silverBg: HTMLCanvasElement | null = null;
  private bed = { x: 0, y: 0, w: 0, h: 0, s: 0 };
  private pad = new Pad();
  private ghosts: { kind: BloomKind; silver: boolean; over: boolean; x: number; y: number; s: number; t: number }[] = [];
  private ripples: { x: number; y: number; t: number }[] = [];
  private flash = { a: 0, rgb: '255,255,255' };
  private streak = 0;
  private shownScore = 0;
  private parts = new Particles();
  private texts = new FloatTexts();
  private shake = new Shake();
  private flyers: { kind: BloomKind; x: number; y: number; t: number; silver: boolean }[] = [];
  private frameAcc = 0;
  private frameN = 0;
  private motes = Array.from({ length: 26 }, () => ({ x: Math.random(), y: Math.random(), p: Math.random() * TAU, s: 0.5 + Math.random() }));

  constructor(container: HTMLElement, private opts: GroveGameOptions) {
    const ext = opts as GroveGameOptions & GroveExtraOptions;
    this.leapPenalty = ext.leapPenalty ?? 0.3;
    this.minimal = ext.chrome === 'minimal';
    this.shake.enabled = !this.reduced;
    this.parts.cap = this.reduced ? 120 : 320;
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    const house = opts.house;
    const root = el('div', 'gv-root');
    root.dataset.house = house;
    if (this.reduced) root.classList.add('gv-reduced');
    this.root = root;
    this.canvas = el('canvas', 'gv-canvas');
    this.ctx = this.canvas.getContext('2d')!;

    const safeName = (opts.name || 'Cultivator').replace(/[<>&"]/g, '');
    const layout = el('div', 'gv-layout');
    // top bar
    const top = el('header', 'gv-top');
    top.innerHTML = `
      <div class="gv-house"><i class="em">${HOUSE_ICON[house]}</i><div><div class="nm">${safeName}</div><div class="hs"><span class="long">${HOUSE_NAME[house]}</span><span class="short">${HOUSE_SHORT[house]}</span></div></div></div>
      <div class="gv-day"><span class="d">Day 1</span><span class="t">—</span></div>
      <div class="gv-scorebox"><div class="gv-score"><span class="l">Score</span><b>0</b></div><div class="gv-tree" title="The Mother Tree"><canvas></canvas><span>100%</span></div></div>`;
    this.scoreEl = top.querySelector('.gv-score b')!;
    this.dayEl = top.querySelector('.gv-day .d')!;
    this.timeEl = top.querySelector('.gv-day .t')!;
    this.treeWrap = top.querySelector('.gv-tree')!;
    this.treeCanvas = top.querySelector('.gv-tree canvas')!;
    this.treePct = top.querySelector('.gv-tree span')!;
    // requests
    this.reqsEl = el('section', 'gv-reqs');
    this.reqsEl.setAttribute('aria-label', 'Village requests');
    // bed placeholder
    this.bedEl = el('div', 'gv-bed');
    // basket
    const basket = el('div', 'gv-basket');
    KINDS.forEach((k, i) => {
      const b = el('div', `gv-bk k-${k}`);
      const c = el('canvas');
      const n = el('span', '', '0');
      b.append(c, n);
      if (!this.touch) b.append(el('span', 'kh', ''));
      basket.append(b);
      this.basketEls[k] = { wrap: b, n };
      void i;
    });
    // bottom
    const bottom = el('footer', 'gv-bottom');
    this.heartEl = el('div', 'gv-heart');
    this.heartEl.innerHTML = `<div class="ico">${HEART_SVG}</div><div class="mid"><div class="row"><span>HEART</span><b>72 bpm</b></div><div class="bar"><i></i></div><div class="tip">Violet blooms calm your heart</div></div>`;
    this.heartBar = this.heartEl.querySelector('.bar i')!;
    this.heartBpm = this.heartEl.querySelector('.row b')!;
    this.heartIco = this.heartEl.querySelector('.ico svg') as unknown as HTMLElement;
    this.heartTip = this.heartEl.querySelector('.tip')!;
    this.infuseBtn = el('button', 'gv-infuse');
    this.infuseBtn.type = 'button';
    this.infuseBtn.innerHTML = `<span class="a">Infuse with Tungsten</span><span class="b">10s · 3× growth · 2× points</span><i class="cd"></i>`;
    this.infuseA = this.infuseBtn.querySelector('.a')!;
    this.infuseB = this.infuseBtn.querySelector('.b')!;
    this.infuseCdEl = this.infuseBtn.querySelector('.cd')!;
    bottom.append(this.heartEl, this.infuseBtn);
    const side = el('div', 'gv-side');
    side.append(basket, bottom);
    layout.append(top, this.reqsEl, this.bedEl, side);
    if (!this.touch) {
      const keys = el('div', 'gv-keys', '<span class="key">1</span>–<span class="key">9</span> harvest · <span class="key">Space</span> best bloom · <span class="key">D</span> deliver · <span class="key">F</span> infuse');
      root.append(keys);
    }

    this.phaseEl = el('div', 'gv-phase');
    this.restEl = el('div', 'gv-rest');
    this.restEl.innerHTML = `<div class="box"><div class="hb">${HEART_SVG}</div><div class="tt">Your heart is racing</div><div class="bd">Rest. Breathe. The blooms will wait.</div><div class="ring"><i></i></div></div>`;
    this.restBar = this.restEl.querySelector('.ring i')!;
    this.bannerEl = el('div', 'gv-banner panel');
    this.summaryEl = el('div', 'gv-summary');
    this.pauseEl = el('div', 'gv-pause', 'Paused');
    root.append(this.canvas, layout, this.phaseEl, this.restEl, this.summaryEl, this.pauseEl, this.bannerEl);
    container.appendChild(root);
    KINDS.forEach((k) => paintBloomIcon(this.basketEls[k].wrap.querySelector('canvas')!, k));

    // plots
    const r = seeded(Math.floor(Math.random() * 1e6));
    for (let i = 0; i < 9; i++) {
      const kind = this.plantKind(r);
      this.plots.push({ i, kind, g: 0.15 + r() * 0.75, grow: BASE_GROW[kind] * (0.85 + r() * 0.3), ripeT: -1, empty: 0, pop: 0, nudge: 0, x: 0, y: 0, r: 0, seed: r() * 100 });
    }

    // input
    const sig = { signal: this.ac.signal };
    this.canvas.addEventListener('pointerdown', (e) => this.onPointer(e), sig);
    this.infuseBtn.addEventListener('click', () => this.infuse(), sig);
    window.addEventListener('keydown', (e) => this.onKey(e), sig);
    root.addEventListener('contextmenu', (e) => e.preventDefault(), sig);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(root);
    this.ro.observe(this.bedEl);
    this.resize();
    this.applyRules(true);
    this.renderRequests();
    this.loop = new Loop((dt) => this.frame(dt));
    this.loop.start();
  }

  // ------------------------------------------------------------------ API
  setRules(r: Partial<GroveRules>) {
    if (this.destroyed) return;
    this.rules = { ...this.rules, ...r };
    this.applyRules(false);
  }
  setRequests(reqs: VillageRequest[]) {
    if (this.destroyed) return;
    const now = Date.now();
    this.reqs = reqs.filter((q) => !this.delivered.has(q.id) && q.expiresAt > now).slice(0, 4);
    this.renderRequests();
  }
  on<K extends keyof GroveEventMap>(type: K, fn: (e: GroveEventMap[K]) => void): () => void {
    return this.ev.on(type, fn as (e: unknown) => void);
  }
  announce(title: string, body = '', tone: 'info' | 'silver' | 'danger' | 'good' = 'info') {
    if (this.destroyed) return;
    this.banners.push({ title, body, tone });
    if (this.banners.length > 4) this.banners.shift();
    this.nextBanner();
  }
  async leap(windowMs = 900): Promise<boolean> {
    if (this.destroyed) return true;
    this.leaping = true;
    const ok = await runLeapQTE({ windowMs, parent: this.root, label: 'LEAP' });
    this.leaping = false;
    if (this.destroyed) return ok;
    if (!ok && this.leapPenalty > 0 && this.stats.score > 0) {
      const lost = Math.round(this.stats.score * this.leapPenalty);
      this.addScore(-lost);
      this.toast(`You fell — −${lost}`, 'warn');
    } else if (ok) this.toast('You made it!', 'silver');
    return ok;
  }
  pause(paused: boolean) {
    this.paused = paused;
    this.pauseEl.classList.toggle('show', paused);
  }
  setName(name: string) {
    const clean = (name || 'Cultivator').replace(/[<>&"]/g, '');
    if (clean === this.opts.name) return;
    this.opts = { ...this.opts, name: clean };
    const nm = this.root.querySelector('.gv-house .nm');
    if (nm) nm.textContent = clean;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.loop.stop();
    this.ac.abort();
    this.ro.disconnect();
    this.ev.clear();
    this.root.remove();
  }

  // ------------------------------------------------------------------ rules / phases
  private applyRules(first: boolean) {
    const R = this.rules;
    this.dayEl.textContent = `Day ${R.day}`;
    const legal = R.tungstenLegal;
    this.infuseBtn.classList.toggle('smuggle', !legal && R.tungstenAvailable);
    this.infuseBtn.classList.toggle('locked', !R.tungstenAvailable);
    if (!R.tungstenAvailable) {
      this.infuseA.textContent = 'Tungsten sealed';
      this.infuseB.textContent = 'The eastern caves are closed';
    } else if (!legal) {
      this.infuseA.textContent = 'Smuggle tungsten';
      this.infuseB.textContent = 'Forbidden · you will be named';
    } else {
      this.infuseA.textContent = 'Infuse with Tungsten';
      this.infuseB.textContent = `${INFUSE_S}s · 3× growth · 2× points`;
    }
    if (Math.abs(R.treeIntegrity - this.lastTreeInteg) > 0.004) this.drawTree();
    if (R.phase !== this.lastPhase) {
      const prev = this.lastPhase;
      this.lastPhase = R.phase;
      this.showPhase(R.phase, prev, first);
    }
    this.updateInfuseBtn();
  }

  private showPhase(p: GroveRules['phase'], prev: string, first: boolean) {
    const pe = this.phaseEl;
    pe.className = 'gv-phase';
    this.summaryEl.classList.remove('show');
    const house = this.opts.house;
    const name = (this.opts.name || 'Cultivator').replace(/[<>&"]/g, '');
    let html = '';
    if (p === 'lobby') {
      html = `<div class="box"><div class="ic">❀</div><div class="tt">Welcome, ${name}</div><div class="bd">You tend the grove for the <b style="color:var(--house)">${HOUSE_NAME[house]}</b>. Waiting for the grove to open…</div>
        <div class="how"><div><span class="n">1</span><span>Tap blooms when ripe — tap inside the <b>gold ring</b> for PERFECT.</span></div>
        <div><span class="n">2</span><span>Tap a <b>village request</b> to deliver the blooms it needs.</span></div>
        <div><span class="n">3</span><span>Don't rush: your <b>heart</b> races. <b style="color:var(--violet)">Violet</b> blooms calm it.</span></div></div></div>`;
    } else if (p === 'night') {
      html = `<div class="box"><div class="ic">☾</div><div class="tt">Night falls</div><div class="bd">The village sleeps. The blooms rest. The council gathers by the fire…</div></div>`;
      pe.classList.add('night');
    } else if (p === 'council') {
      html = `<div class="box"><div class="ic">✦</div><div class="tt">The Council</div><div class="bd">The village must decide. Look up at the projector.</div></div>`;
      pe.classList.add('night');
    } else if (p === 'collapse') {
      html = `<div class="box"><div class="ic">⚠</div><div class="tt">The Mother Tree is falling</div><div class="bd">Hold on…</div></div>`;
      pe.classList.add('collapse');
      sfx('crack_big', { volume: 1 });
      sfx('tree_groan', { volume: 1 });
      vibrate([80, 40, 120, 40, 200]);
      this.shake.add(20);
    } else if (p === 'ended') {
      this.showSummary();
    } else if (p === 'day' && !first && (prev === 'night' || prev === 'council' || prev === 'lobby')) {
      this.toast(`Day ${this.rules.day} — the grove wakes`, 'info');
      sfx('round_start', { volume: 0.7 });
    }
    if (this.minimal) {
      html = '';
      this.summaryEl.classList.remove('show');
    }
    pe.innerHTML = html;
    pe.classList.toggle('show', !!html);
    if (p !== 'day') this.infuseLeft = Math.min(this.infuseLeft, 0);
  }

  private showSummary() {
    const s = this.stats;
    const total = s.harvested.violet + s.harvested.red + s.harvested.blue;
    this.summaryEl.innerHTML = `<div class="box panel"><div class="tt">The grove rests</div><div class="sc">${s.score.toLocaleString()}</div><div class="hn">${HOUSE_NAME[this.opts.house]}</div>
      <div class="grid"><div><b>${total}</b><span>blooms</span></div><div><b>${s.perfects}</b><span>perfect</span></div><div><b>${s.delivered}</b><span>delivered</span></div>
      <div class="silverv"><b>${s.infusions}</b><span>tungsten</span></div><div><b>${s.heartFails}</b><span>heart rests</span></div><div><b>${Math.round(this.rules.treeIntegrity * 100)}%</b><span>the tree</span></div></div>
      <div class="q">Was it worth it?</div></div>`;
    this.summaryEl.classList.add('show');
  }

  // ------------------------------------------------------------------ banner / toast
  private nextBanner() {
    if (this.bannerBusy || !this.banners.length || this.destroyed) return;
    const b = this.banners.shift()!;
    this.bannerBusy = true;
    const e = this.bannerEl;
    const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!);
    e.className = `gv-banner panel ${b.tone}`;
    e.innerHTML = `<div class="tt">${esc(b.title)}</div>${b.body ? `<div class="bd">${esc(b.body)}</div>` : ''}<div class="rule"></div>`;
    void e.offsetWidth;
    e.classList.add('show');
    sfx(b.tone === 'danger' ? 'alert' : b.tone === 'silver' ? 'shimmer' : b.tone === 'good' ? 'achievement' : 'title_hit', { volume: 0.7 });
    if (b.tone === 'danger') vibrate([60, 40, 60]);
    const hold = 2600 + Math.min(2400, (b.title.length + b.body.length) * 28);
    setTimeout(() => {
      e.classList.remove('show');
      setTimeout(() => {
        this.bannerBusy = false;
        this.nextBanner();
      }, 550);
    }, hold);
  }
  private toast(text: string, tone: 'info' | 'silver' | 'warn' = 'info') {
    const t = el('div', `gv-toast ${tone === 'info' ? '' : tone}`, text.replace(/[<>&]/g, ''));
    this.root.appendChild(t);
    setTimeout(() => t.remove(), 1900);
  }

  // ------------------------------------------------------------------ requests
  private renderRequests() {
    const keep = new Set(this.reqs.map((r) => r.id));
    for (const [id, card] of this.reqCards) {
      if (!keep.has(id)) {
        this.reqCards.delete(id);
        if (!card.classList.contains('done')) card.classList.add('gone');
        setTimeout(() => card.remove(), 600);
      }
    }
    for (const r of this.reqs) {
      if (this.reqCards.has(r.id)) continue;
      const card = el('button', `gv-req k-${r.kind}${r.house === this.opts.house ? ' mine' : ''}`);
      card.type = 'button';
      const houseLbl = r.house === 'any' ? 'Anyone' : HOUSE_SHORT[r.house as House] ?? '';
      card.innerHTML = `<div class="top"><canvas class="bl"></canvas><span class="cnt">×${r.count}</span><span class="pts">+${r.points}</span></div>
        <div class="lb">${r.label.replace(/[<>&]/g, '')}</div><div class="hb">${houseLbl}</div><i class="exp"></i>`;
      card.addEventListener('click', () => this.deliver(r.id), { signal: this.ac.signal });
      this.reqsEl.appendChild(card);
      paintBloomIcon(card.querySelector('canvas')!, r.kind);
      this.reqCards.set(r.id, card);
      sfx('ui_hover', { volume: 0.5 });
    }
    let empty = this.reqsEl.querySelector('.empty');
    if (!this.reqs.length && !empty) {
      empty = el('div', 'empty', 'No requests yet — the village will call for blooms.');
      this.reqsEl.appendChild(empty);
    } else if (this.reqs.length && empty) empty.remove();
    this.updateReqReady();
  }
  private updateReqReady() {
    for (const r of this.reqs) {
      const c = this.reqCards.get(r.id);
      if (!c) continue;
      const have = this.basket[r.kind];
      c.classList.toggle('ready', have >= r.count);
      const cnt = c.querySelector('.cnt')!;
      const t = have >= r.count ? `×${r.count}` : `×${r.count} <small>(${have})</small>`;
      if (cnt.innerHTML !== t) cnt.innerHTML = t;
    }
  }
  private deliver(id: string) {
    if (!this.canPlay()) return;
    const r = this.reqs.find((q) => q.id === id);
    const card = this.reqCards.get(id);
    if (!r || !card) return;
    if (this.basket[r.kind] < r.count) {
      card.classList.remove('no');
      void card.offsetWidth;
      card.classList.add('no');
      sfx('ui_error', { volume: 0.6 });
      this.toast(`Need ${r.count - this.basket[r.kind]} more ${r.kind}`, 'warn');
      return;
    }
    this.basket[r.kind] -= r.count;
    this.delivered.add(id);
    this.reqs = this.reqs.filter((q) => q.id !== id);
    card.classList.add('done');
    this.reqCards.delete(id);
    setTimeout(() => card.remove(), 650);
    this.stats.delivered++;
    this.addScore(r.points);
    this.ev.emit('deliver', { requestId: id, points: r.points });
    sfx('ui_confirm', { volume: 0.9 });
    sfx('crowd_cheer', { volume: 0.35 });
    vibrate(25);
    // celebratory burst from the card
    const cr = card.getBoundingClientRect(), rr = this.root.getBoundingClientRect();
    const cx = cr.left + cr.width / 2 - rr.left, cy = cr.top + cr.height / 2 - rr.top;
    this.parts.burst(cx, cy, 22, { kind: 'petal', color: KIND_HEX[r.kind], speed: [80, 260], size: 5, g: 300, drag: 1.5, maxLife: [0.6, 1.1], add: false });
    this.parts.burst(cx, cy, 12, { kind: 'glow', color: '255,214,150', speed: [40, 180], size: 12, size1: 2, drag: 2, maxLife: [0.5, 0.9] });
    this.texts.add(`+${r.points}`, cx, cy - 10, '#ffdf9e', 22);
    this.updateBasket(r.kind);
    this.renderRequests();
  }
  private genRequest() {
    const kind = pick(KINDS);
    const count = 2 + Math.floor(Math.random() * 3);
    const house: House | 'any' = Math.random() < 0.6 ? KIND_HOUSE[kind] : 'any';
    let points = count * 14 + (count >= 4 ? 12 : 0);
    if (house === this.opts.house) points = Math.round(points * 1.25);
    const label = pick(REQ_TEXT[kind]).replace('{n}', String(count));
    this.reqs.push({ id: `L${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`, house, kind, count, points, expiresAt: Date.now() + (28 + Math.random() * 12) * 1000, label });
    this.renderRequests();
  }

  // ------------------------------------------------------------------ actions
  private canPlay() {
    return !this.destroyed && !this.paused && !this.leaping && this.rules.phase === 'day' && this.resting <= 0;
  }
  private plantKind(r: () => number = Math.random): BloomKind {
    // slight bias toward the player's house bloom
    const v = r();
    if (v < 0.4) return KIND_HOUSE[this.opts.house];
    return KINDS[Math.floor(r() * 3)];
  }
  private onPointer(e: PointerEvent) {
    const rr = this.canvas.getBoundingClientRect();
    const x = e.clientX - rr.left, y = e.clientY - rr.top;
    if (!this.reduced) this.ripples.push({ x, y, t: 0 });
    let best: Plot | null = null, bd = 1e9;
    for (const p of this.plots) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < Math.max(p.r * 1.3, 30) && d < bd) (bd = d), (best = p);
    }
    if (best) this.harvest(best);
  }
  private onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (document.querySelector('.lp-root')) return; // leap QTE owns keys
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (m) {
      const idx = +m[1] - 1;
      this.harvest(this.plots[idx]);
      return;
    }
    if (e.code === 'Space') {
      if (t && t.tagName === 'BUTTON') return;
      e.preventDefault();
      this.harvestBest();
    } else if (e.code === 'KeyD' || e.code === 'Enter') {
      if (t && t.tagName === 'BUTTON' && e.code === 'Enter') return;
      this.deliverFirst();
    } else if (e.code === 'KeyF' || e.code === 'KeyI') {
      this.infuse();
    }
  }

  /** best ripe plot: perfect first, then the ripest */
  private harvestBest() {
    let best: Plot | null = null, bs = -1;
    for (const p of this.plots) {
      if (p.ripeT < 0 || p.empty > 0) continue;
      const s = p.ripeT >= PERF_A && p.ripeT <= PERF_B ? 100 : p.ripeT;
      if (s > bs) (bs = s), (best = p);
    }
    if (best) this.harvest(best);
  }
  private deliverFirst() {
    const r = this.reqs.find((q) => this.basket[q.kind] >= q.count) ?? this.reqs[0];
    if (r) this.deliver(r.id);
  }

  private harvest(p: Plot) {
    if (!this.canPlay() || p.empty > 0) return;
    const now = this.time;
    if (p.ripeT < 0) {
      p.nudge = 1;
      vibrate(8);
      this.texts.add('Not yet', p.x, p.y - p.r * 0.6, 'rgba(240,232,214,0.95)', 15, 0.8);
      sfx('leaves_rustle', { volume: 0.4 });
      return;
    }
    const silver = this.infuseLeft > 0;
    const perfect = p.ripeT >= PERF_A && p.ripeT <= PERF_B;
    const over = p.ripeT > RIPE_END;
    this.streak = perfect ? this.streak + 1 : 0;
    let pts = perfect ? BASE_PTS * 2 + 5 * Math.min(5, this.streak - 1) : over ? Math.round(BASE_PTS * 0.4) : BASE_PTS;
    if (silver) pts *= 2;
    const kind = p.kind;
    this.basket[kind]++;
    this.stats.harvested[kind]++;
    if (perfect) this.stats.perfects++;
    this.addScore(pts);
    this.ev.emit('harvest', { kind, perfect, points: pts });

    // heart
    const fast = now - this.lastAction < 0.7;
    this.lastAction = now;
    if (kind === 'violet') this.heart = Math.max(0, this.heart - 0.2);
    else this.heart += 0.065 + (fast ? 0.05 : 0) + (silver ? 0.03 : 0);
    if (this.heart >= 1) this.heartFail();

    // juice
    const col = silver ? '220,248,255' : KIND_RGB[kind];
    if (perfect) {
      sfx('harvest_perfect', { volume: 1 });
      vibrate([20, 30, 20]);
      this.texts.add(this.streak > 1 ? `+${pts} PERFECT ×${this.streak}` : `+${pts} PERFECT`, p.x, p.y - p.r * 0.7, '#ffe6a8', 20, 1.2);
      if (!this.reduced) this.flash = { a: 1, rgb: silver ? '165,243,252' : KIND_RGB[kind] };
      this.parts.burst(p.x, p.y, 16, { kind: 'spark', color: '255,226,160', speed: [150, 420], size: 8, drag: 3, maxLife: [0.3, 0.7] });
      this.parts.add({ kind: 'ring', x: p.x, y: p.y, size: p.r * 0.5, size1: p.r * 1.9, color: '255,220,150', max: 0.5 });
      this.shake.add(3);
    } else {
      sfx(over ? 'wilt' : 'harvest', { volume: 0.85 });
      vibrate(12);
      this.texts.add(over ? `+${pts} wilted` : `+${pts}`, p.x, p.y - p.r * 0.6, over ? '#c9b49a' : '#fff1d6', 17);
    }
    this.parts.burst(p.x, p.y, perfect ? 18 : 10, { kind: 'petal', color: over ? '#8a6a52' : silver ? '#dff6ff' : KIND_HEX[kind], speed: [60, 220], size: p.r * 0.12, g: 260, drag: 1.6, maxLife: [0.5, 1], add: false });
    this.parts.burst(p.x, p.y, perfect ? 10 : 5, { kind: 'glow', color: col, speed: [20, 120], size: p.r * 0.35, size1: 2, drag: 2, maxLife: [0.4, 0.8] });
    this.ghosts.push({ kind, silver, over, x: p.x, y: p.y, s: p.r * 2.05, t: 0 });
    if (!this.reduced) this.flyers.push({ kind, x: p.x, y: p.y, t: 0, silver });
    else this.updateBasket(kind);

    // replant
    p.empty = 0.7;
    p.pop = 1;
    p.ripeT = -1;
    p.g = 0;
    p.kind = this.plantKind();
    p.grow = BASE_GROW[p.kind] * (0.85 + Math.random() * 0.3);
    this.updateReqReady();
  }

  private heartFail() {
    this.heart = 1;
    this.resting = REST_S;
    this.stats.heartFails++;
    this.ev.emit('heartFail', {});
    this.restEl.classList.add('show');
    sfx('heartbeat', { volume: 1 });
    sfx('gasp', { volume: 0.8 });
    vibrate([100, 80, 100, 80, 100]);
  }

  private infuse() {
    const R = this.rules;
    if (!R.tungstenAvailable) {
      this.toast('The caves are sealed', 'warn');
      sfx('ui_error', { volume: 0.5 });
      return;
    }
    if (!this.canPlay() || this.infuseLeft > 0 || this.infuseCd > 0) return;
    this.infuseLeft = INFUSE_S;
    this.stats.infusions++;
    this.ev.emit('infuse', { total: this.stats.infusions, legal: R.tungstenLegal });
    sfx('tungsten_infuse', { volume: 1 });
    sfx('shimmer', { volume: 0.7 });
    vibrate([30, 30, 60]);
    this.shake.add(6);
    for (const p of this.plots) this.parts.burst(p.x, p.y, 6, { kind: 'spark', color: '210,248,255', speed: [60, 240], size: 7, drag: 3, maxLife: [0.3, 0.7] });
    this.toast(R.tungstenLegal ? 'Silver floods the roots' : 'Smuggled. The roots remember.', R.tungstenLegal ? 'silver' : 'warn');
    this.updateInfuseBtn();
  }

  private updateInfuseBtn() {
    const R = this.rules;
    const can = R.tungstenAvailable && R.phase === 'day' && this.resting <= 0 && !this.paused && this.infuseLeft <= 0 && this.infuseCd <= 0;
    this.infuseBtn.disabled = !can && R.tungstenAvailable;
    this.infuseBtn.classList.toggle('active', this.infuseLeft > 0);
    const frac = this.infuseLeft > 0 ? this.infuseLeft / INFUSE_S : this.infuseCd > 0 ? 1 - this.infuseCd / INFUSE_CD : 0;
    this.infuseCdEl.style.transform = `scaleX(${frac.toFixed(3)})`;
  }

  private addScore(d: number) {
    this.stats.score = Math.max(0, this.stats.score + d);
    if (d < 0 || this.reduced) this.shownScore = this.stats.score;
    this.scoreEl.classList.remove('bump');
    void this.scoreEl.offsetWidth;
    this.scoreEl.classList.add('bump');
    setTimeout(() => this.scoreEl.classList.remove('bump'), 220);
    this.ev.emit('score', { score: this.stats.score });
  }
  private updateBasket(k: BloomKind) {
    const b = this.basketEls[k];
    b.n.textContent = String(this.basket[k]);
    b.wrap.classList.add('bump');
    setTimeout(() => b.wrap.classList.remove('bump'), 180);
    for (const kk of KINDS) this.basketEls[kk].n.textContent = String(this.basket[kk]);
  }

  // ------------------------------------------------------------------ layout / bake
  private resize() {
    if (this.destroyed) return;
    const rr = this.root.getBoundingClientRect();
    const W = Math.max(1, Math.round(rr.width)), H = Math.max(1, Math.round(rr.height));
    const dpr = Math.min(this.maxDpr, devicePixelRatio || 1);
    const br = this.bedEl.getBoundingClientRect();
    const bw = Math.max(90, br.width), bh = Math.max(90, br.height);
    // fill the available rectangle: cells may be taller than wide on tall phones (no dead space)
    let ch = Math.min(bh / 3, (bw / 3) * 1.45);
    const cw = Math.min(bw / 3, ch * 1.12);
    ch = Math.min(ch, bh / 3);
    const bed = { x: br.left - rr.left + (bw - cw * 3) / 2, y: br.top - rr.top + (bh - ch * 3) / 2, w: cw * 3, h: ch * 3, s: Math.min(cw, ch) * 3 };
    const changed = W !== this.W || H !== this.H || dpr !== this.dpr || Math.abs(bed.w - this.bed.w) > 0.5 || Math.abs(bed.h - this.bed.h) > 0.5 || Math.abs(bed.x - this.bed.x) > 0.5 || Math.abs(bed.y - this.bed.y) > 0.5;
    if (!changed) return;
    this.W = W;
    this.H = H;
    this.dpr = dpr;
    this.bed = bed;
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
    for (const p of this.plots) {
      const cx = p.i % 3, cy = Math.floor(p.i / 3);
      p.x = bed.x + cw * (cx + 0.5);
      p.y = bed.y + ch * (cy + 0.5);
      p.r = Math.min(cw, ch) * 0.41;
    }
    this.parts.scale = clamp(bed.s / 380, 0.7, 1.6);
    this.bake();
  }

  private bake() {
    const { W, H, dpr, bed } = this;
    const mk = () => {
      const c = makeCanvas(W * dpr, H * dpr);
      const g = c.getContext('2d')!;
      g.scale(dpr, dpr);
      return [c, g] as const;
    };
    const [bg, g] = mk();
    const r = seeded(31);
    // forest floor
    const bcy = bed.y + bed.h / 2;
    const base = g.createRadialGradient(W / 2, bcy, 0, W / 2, bcy, Math.max(W, H) * 0.8);
    base.addColorStop(0, '#2a3622');
    base.addColorStop(0.55, '#141e16');
    base.addColorStop(1, '#070a08');
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    // house colour washes in from the corners: your house is everywhere on your screen
    const hr = KIND_RGB[this.opts.house];
    for (const [x, y, rad, a] of [[0, 0, Math.max(W, H) * 0.75, 0.26], [W, H, Math.max(W, H) * 0.8, 0.2]] as const) {
      const hg = g.createRadialGradient(x, y, 0, x, y, rad);
      hg.addColorStop(0, `rgba(${hr},${a})`);
      hg.addColorStop(1, `rgba(${hr},0)`);
      g.fillStyle = hg;
      g.fillRect(0, 0, W, H);
    }
    const lp = g.createRadialGradient(W / 2, bcy, 0, W / 2, bcy, Math.max(bed.w, bed.h) * 0.8);
    lp.addColorStop(0, 'rgba(243,196,119,0.14)');
    lp.addColorStop(1, 'rgba(243,196,119,0)');
    g.fillStyle = lp;
    g.fillRect(0, 0, W, H);
    // soil blotches
    for (let i = 0; i < 160; i++) {
      const x = r() * W, y = r() * H, s = 10 + r() * 60;
      g.fillStyle = r() < 0.5 ? `rgba(60,40,26,${0.05 + r() * 0.08})` : `rgba(0,0,0,${0.06 + r() * 0.1})`;
      g.beginPath();
      g.ellipse(x, y, s, s * (0.5 + r() * 0.5), r() * TAU, 0, TAU);
      g.fill();
    }
    // moss patches
    for (let i = 0; i < 26; i++) {
      const x = r() * W, y = r() * H, s = 24 + r() * 80;
      const mg = g.createRadialGradient(x, y, 0, x, y, s);
      mg.addColorStop(0, 'rgba(60,120,80,0.22)');
      mg.addColorStop(1, 'rgba(40,90,60,0)');
      g.fillStyle = mg;
      g.fillRect(x - s, y - s, s * 2, s * 2);
    }
    // roots connecting plots (the whole bed is one root system)
    const roots: [number, number, number, number, number][] = [];
    const cell = bed.s / 3;
    for (const p of this.plots) {
      const cx = p.i % 3, cy = Math.floor(p.i / 3);
      if (cx < 2) roots.push([p.x, p.y, this.plots[p.i + 1].x, this.plots[p.i + 1].y, 0.13]);
      if (cy < 2) roots.push([p.x, p.y, this.plots[p.i + 3].x, this.plots[p.i + 3].y, 0.13]);
    }
    // big roots leaving the bed toward the edges (toward the Mother Tree)
    for (let i = 0; i < 7; i++) {
      const p = this.plots[Math.floor(r() * 9)];
      const a = r() * TAU;
      roots.push([p.x, p.y, p.x + Math.cos(a) * Math.max(W, H), p.y + Math.sin(a) * Math.max(W, H), 0.18]);
    }
    const rootPath = (gg: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, k: number) => {
      const dx = x1 - x0, dy = y1 - y0;
      const mx = (x0 + x1) / 2 - dy * k * (r() < 0.5 ? 1 : -1), my = (y0 + y1) / 2 + dx * k;
      gg.beginPath();
      gg.moveTo(x0, y0);
      gg.quadraticCurveTo(mx, my, x1, y1);
    };
    const rootSeed = seeded(77);
    const savedR = r;
    void savedR;
    g.lineCap = 'round';
    const drawRoots = (gg: CanvasRenderingContext2D, silver: boolean) => {
      const rr = seeded(77);
      for (const [x0, y0, x1, y1, k] of roots) {
        const w = cell * (k > 0.15 ? 0.1 : 0.075);
        const dx = x1 - x0, dy = y1 - y0;
        const sgn = rr() < 0.5 ? 1 : -1;
        const mx = (x0 + x1) / 2 - dy * k * sgn, my = (y0 + y1) / 2 + dx * k * sgn;
        const path = () => {
          gg.beginPath();
          gg.moveTo(x0, y0);
          gg.quadraticCurveTo(mx, my, x1, y1);
        };
        if (silver) {
          path();
          gg.strokeStyle = 'rgba(165,243,252,0.18)';
          gg.lineWidth = w * 1.8;
          gg.stroke();
          path();
          gg.strokeStyle = 'rgba(230,250,255,0.8)';
          gg.lineWidth = Math.max(1, w * 0.18);
          gg.stroke();
        } else {
          path();
          gg.strokeStyle = 'rgba(0,0,0,0.45)';
          gg.lineWidth = w * 1.35;
          gg.stroke();
          path();
          gg.strokeStyle = '#3a2619';
          gg.lineWidth = w;
          gg.stroke();
          path();
          gg.strokeStyle = 'rgba(150,100,64,0.35)';
          gg.lineWidth = w * 0.35;
          gg.stroke();
        }
      }
    };
    void rootPath;
    void rootSeed;
    drawRoots(g, false);
    // plots: soil mounds with a root ring
    for (const p of this.plots) {
      const sg = g.createRadialGradient(p.x - p.r * 0.25, p.y - p.r * 0.3, p.r * 0.1, p.x, p.y, p.r * 1.05);
      sg.addColorStop(0, '#6e4c31');
      sg.addColorStop(0.7, '#3d2919');
      sg.addColorStop(1, '#1d130c');
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.beginPath();
      g.ellipse(p.x, p.y + p.r * 0.12, p.r * 1.08, p.r * 1.02, 0, 0, TAU);
      g.fill();
      g.fillStyle = sg;
      g.beginPath();
      g.arc(p.x, p.y, p.r, 0, TAU);
      g.fill();
      // soil crumbs
      for (let k = 0; k < 26; k++) {
        const a = r() * TAU, d = Math.sqrt(r()) * p.r * 0.9;
        g.fillStyle = r() < 0.5 ? 'rgba(120,85,55,0.35)' : 'rgba(0,0,0,0.3)';
        g.fillRect(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 1.5, 1.5);
      }
      // root ring
      g.strokeStyle = '#5c3c24';
      g.lineWidth = p.r * 0.16;
      g.beginPath();
      g.arc(p.x, p.y, p.r * 1.0, 0, TAU);
      g.stroke();
      g.strokeStyle = 'rgba(200,150,100,0.55)';
      g.lineWidth = p.r * 0.05;
      g.beginPath();
      g.arc(p.x, p.y, p.r * 0.98, Math.PI * 1.05, Math.PI * 1.75);
      g.stroke();
      // moss tufts on the ring
      for (let k = 0; k < 7; k++) {
        const a = r() * TAU;
        const mx = p.x + Math.cos(a) * p.r, my = p.y + Math.sin(a) * p.r;
        g.fillStyle = `rgba(${70 + r() * 40},${130 + r() * 50},${90 + r() * 40},0.7)`;
        g.beginPath();
        g.arc(mx, my, p.r * (0.06 + r() * 0.07), 0, TAU);
        g.fill();
      }
      // plot number (keyboard)
      if (!this.touch) {
        g.font = `600 ${Math.max(10, p.r * 0.2)}px Inter, sans-serif`;
        g.fillStyle = 'rgba(239,232,219,0.28)';
        g.textAlign = 'center';
        g.fillText(String(p.i + 1), p.x + p.r * 0.78, p.y - p.r * 0.72);
      }
    }
    // glowing moss specks
    for (let i = 0; i < (W * H) / 2600; i++) {
      const x = r() * W, y = r() * H;
      g.fillStyle = `rgba(127,240,220,${0.15 + r() * 0.5})`;
      g.fillRect(x, y, 1.6, 1.6);
    }
    this.bg = bg;
    const [sb, sg2] = mk();
    sg2.lineCap = 'round';
    drawRoots(sg2, true);
    for (const p of this.plots) {
      sg2.strokeStyle = 'rgba(230,250,255,0.75)';
      sg2.lineWidth = Math.max(1, p.r * 0.04);
      sg2.beginPath();
      sg2.arc(p.x, p.y, p.r * 1.0, 0, TAU);
      sg2.stroke();
      // silver crazing on the soil
      const rr = seeded(p.i * 13 + 5);
      sg2.strokeStyle = 'rgba(200,240,250,0.35)';
      sg2.lineWidth = 1;
      for (let k = 0; k < 5; k++) {
        let a = rr() * TAU, x = p.x, y = p.y;
        sg2.beginPath();
        sg2.moveTo(x, y);
        for (let j = 0; j < 4; j++) {
          a += (rr() - 0.5) * 1.2;
          x += Math.cos(a) * p.r * 0.22;
          y += Math.sin(a) * p.r * 0.22;
          sg2.lineTo(x, y);
        }
        sg2.stroke();
      }
    }
    this.silverBg = sb;
  }

  private drawTree() {
    const integ = clamp(this.rules.treeIntegrity);
    this.lastTreeInteg = integ;
    const c = this.treeCanvas;
    const d = Math.min(2, devicePixelRatio || 1);
    const S = 40;
    c.width = S * d;
    c.height = S * d;
    const g = c.getContext('2d')!;
    g.scale(d, d);
    const silver = 1 - integ;
    const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
    // trunk
    g.fillStyle = mix([120, 70, 44], [200, 215, 222], silver * 0.9);
    g.beginPath();
    g.moveTo(17, 38);
    g.lineTo(18.5, 20);
    g.lineTo(21.5, 20);
    g.lineTo(23, 38);
    g.closePath();
    g.fill();
    // crown: blobs disappear as integrity falls
    const blobs = [[20, 13, 9], [12, 17, 6], [28, 17, 6], [14, 10, 5.5], [26, 10, 5.5], [20, 6, 5]];
    const keep = Math.max(1, Math.round(blobs.length * (0.35 + integ * 0.65)));
    blobs.slice(0, keep).forEach(([x, y, r]) => {
      g.fillStyle = mix([58, 150, 90], [170, 190, 196], silver);
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    });
    // silver veins
    if (integ < 0.85) {
      g.strokeStyle = `rgba(165,243,252,${0.5 + silver * 0.5})`;
      g.lineWidth = 0.9;
      g.beginPath();
      g.moveTo(19, 38);
      g.lineTo(19.6, 30);
      g.lineTo(19, 24);
      g.moveTo(21.5, 38);
      g.lineTo(21, 31);
      g.lineTo(22, 25);
      g.stroke();
    }
    // crack
    if (integ < 0.5) {
      g.strokeStyle = '#120a08';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(20, 7);
      g.lineTo(21.5, 13);
      g.lineTo(19.2, 18);
      g.lineTo(21, 25);
      g.lineTo(19.8, 32);
      g.stroke();
    }
    // roots
    g.strokeStyle = mix([120, 70, 44], [200, 215, 222], silver);
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(17, 38);
    g.lineTo(12, 39.5);
    g.moveTo(23, 38);
    g.lineTo(28, 39.5);
    g.stroke();
    this.treePct.textContent = `${Math.round(integ * 100)}%`;
    this.treeWrap.classList.toggle('hurt', integ < 0.75);
    this.treeWrap.classList.toggle('crit', integ < 0.35);
  }

  // ------------------------------------------------------------------ frame
  private frame(dt: number) {
    if (this.destroyed) return;
    this.time += dt;
    // adaptive resolution for weak phones
    this.frameAcc += dt;
    this.frameN++;
    if (this.frameN >= 90) {
      const avg = this.frameAcc / this.frameN;
      if (avg > 0.026 && this.maxDpr > 1) {
        this.maxDpr = Math.max(1, this.maxDpr - 0.5);
        this.W = 0;
        this.resize();
      }
      this.frameAcc = 0;
      this.frameN = 0;
    }
    const R = this.rules;
    const active = R.phase === 'day' && !this.paused;
    for (const b of this.pad.poll()) {
      if (document.querySelector('.lp-root')) break;
      if (b === 'a') this.harvestBest();
      else if (b === 'x' || b === 'b') this.deliverFirst();
      else if (b === 'y' || b === 'rb') this.infuse();
    }
    if (this.shownScore !== this.stats.score) {
      const diff = this.stats.score - this.shownScore;
      this.shownScore = Math.abs(diff) < 1 ? this.stats.score : this.shownScore + Math.sign(diff) * Math.max(1, Math.ceil(Math.abs(diff) * Math.min(1, dt * 12)));
      this.scoreEl.textContent = Math.round(this.shownScore).toLocaleString();
    }
    const simDt = active && !this.leaping ? dt : 0;

    // timers
    if (this.resting > 0 && !this.paused) {
      this.resting -= dt;
      this.restBar.style.transform = `scaleX(${clamp(this.resting / REST_S).toFixed(3)})`;
      if (this.resting <= 0) {
        this.restEl.classList.remove('show');
        this.heart = 0.5;
        sfx('breath_relief', { volume: 0.8 });
      }
    }
    if (simDt > 0) {
      if (this.infuseLeft > 0) {
        this.infuseLeft -= simDt;
        if (this.infuseLeft <= 0) {
          this.infuseCd = INFUSE_CD;
          sfx('glitch', { volume: 0.5 });
        }
      } else if (this.infuseCd > 0) this.infuseCd -= simDt;
      // heart decays (faster when calm)
      const idle = this.time - this.lastAction > 2;
      if (this.resting <= 0) this.heart = Math.max(0, this.heart - simDt * (0.022 + (idle ? 0.03 : 0)));
      // local requests
      if (this.opts.localRequests) {
        this.reqTimer -= simDt;
        if (this.reqTimer <= 0) {
          this.reqTimer = this.reqs.length < 2 ? 2.5 : 5 + Math.random() * 4;
          if (this.reqs.length < 3) this.genRequest();
        }
      }
    }
    // expire requests
    const now = Date.now();
    if (this.reqs.some((q) => q.expiresAt <= now)) {
      this.reqs = this.reqs.filter((q) => q.expiresAt > now);
      this.renderRequests();
    }
    for (const q of this.reqs) {
      const c = this.reqCards.get(q.id);
      const e = c?.querySelector('.exp') as HTMLElement | null;
      if (e) {
        const total = Math.max(1, (q as VillageRequest & { _t?: number })._t ?? ((q as VillageRequest & { _t?: number })._t = q.expiresAt - now));
        e.style.transform = `scaleX(${clamp((q.expiresAt - now) / total).toFixed(3)})`;
      }
    }

    // growth
    const infused = this.infuseLeft > 0;
    const gm = Math.max(0.05, R.growthMult) * (infused ? 3 : 1);
    for (const p of this.plots) {
      p.pop = Math.max(0, p.pop - dt * 2.5);
      p.nudge = Math.max(0, p.nudge - dt * 3);
      if (simDt <= 0) continue;
      if (p.empty > 0) {
        p.empty -= simDt;
        continue;
      }
      if (p.ripeT < 0) {
        p.g += (simDt * gm) / p.grow;
        if (p.g >= 1) {
          p.g = 1;
          p.ripeT = 0;
          p.pop = 1;
        }
      } else {
        p.ripeT += simDt;
        if (p.ripeT > OVER_END) {
          // withered: lost
          p.ripeT = -1;
          p.g = 0;
          p.empty = 0.8;
          this.parts.burst(p.x, p.y, 8, { kind: 'petal', color: '#6b4b3e', speed: [20, 80], size: p.r * 0.1, g: 120, drag: 1, maxLife: [0.6, 1.1], add: false });
          sfx('wilt', { volume: 0.4 });
          p.kind = this.plantKind();
          p.grow = BASE_GROW[p.kind] * (0.85 + Math.random() * 0.3);
        }
      }
    }

    // HUD bits
    const bpm = Math.round(68 + this.heart * 112);
    const hbt = `${bpm} bpm`;
    if (this.heartBpm.textContent !== hbt) this.heartBpm.textContent = hbt;
    this.heartBar.style.width = `${(this.heart * 100).toFixed(1)}%`;
    const hot = this.heart > 0.72;
    this.heartEl.classList.toggle('hot', hot);
    const tip = hot ? 'Slow down — harvest violet to calm it' : 'Violet blooms calm your heart';
    if (this.heartTip.textContent !== tip) this.heartTip.textContent = tip;
    const beat = (this.time * bpm) / 60;
    const bf = beat - Math.floor(beat);
    const sc = this.reduced ? 1 : 1 + (bf < 0.12 ? (bf / 0.12) * 0.16 : bf < 0.3 ? 0.16 * (1 - (bf - 0.12) / 0.18) : 0);
    this.heartIco.style.transform = `scale(${sc.toFixed(3)})`;
    let ts = '';
    if (R.phaseEndsAt > now && R.phase !== 'ended') {
      const s = Math.ceil((R.phaseEndsAt - now) / 1000);
      ts = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      this.timeEl.classList.toggle('low', s <= 5);
      if (ts !== this.lastShownTime && s <= 5 && s > 0 && R.phase === 'day') sfx('countdown_tick', { volume: 0.5 });
    } else ts = R.phase === 'day' ? '—' : R.phase === 'ended' ? 'End' : R.phase === 'lobby' ? 'Soon' : R.phase === 'collapse' ? '!' : '☾';
    if (ts !== this.lastShownTime) {
      this.timeEl.textContent = ts;
      this.lastShownTime = ts;
    }
    this.updateInfuseBtn();

    // fx
    this.silverVis += ((infused ? 1 : 0) - this.silverVis) * Math.min(1, dt * 3);
    const dimT = R.phase === 'day' ? 0 : R.phase === 'collapse' ? 0.25 : 0.55;
    this.dim += (dimT - this.dim) * Math.min(1, dt * 3);
    if (R.phase === 'collapse' && !this.reduced) {
      if (Math.random() < dt * 4) this.shake.add(3 + Math.random() * 5);
      if (Math.random() < dt * 14)
        this.parts.add({ kind: Math.random() < 0.5 ? 'petal' : 'chunk', x: Math.random() * this.W, y: -10, vx: rand(-40, 40), vy: rand(60, 160), g: 500, max: 2.5, size: rand(3, 7), vr: rand(-6, 6), color: Math.random() < 0.5 ? '#4f6b3a' : '#5a3a26', add: false });
    }
    this.shake.update(dt);
    this.parts.update(dt);
    this.texts.update(dt);
    this.render(dt);
  }

  private render(dt: number) {
    const { ctx, W, H, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(this.shake.x, this.shake.y);
    if (this.bg) ctx.drawImage(this.bg, 0, 0, W, H);
    const integ = clamp(this.rules.treeIntegrity);
    const silverA = clamp(Math.max(this.silverVis, (1 - integ) * 0.55));
    if (this.silverBg && silverA > 0.01) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = silverA * (0.6 + 0.25 * Math.sin(this.time * 3));
      ctx.drawImage(this.silverBg, 0, 0, W, H);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    if (this.silverVis > 0.01) {
      const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.72);
      vg.addColorStop(0, 'rgba(165,243,252,0)');
      vg.addColorStop(1, `rgba(165,243,252,${0.26 * this.silverVis})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
    }
    // ambient motes
    ctx.globalCompositeOperation = 'lighter';
    for (const m of this.motes) {
      const x = ((m.x * W + Math.sin(this.time * 0.4 + m.p) * 20 + this.time * 4 * m.s) % W + W) % W;
      const y = ((m.y * H - this.time * 6 * m.s) % H + H) % H;
      ctx.globalAlpha = (0.25 + 0.25 * Math.sin(this.time * 1.3 + m.p)) * (1 - this.dim * 0.6);
      const s = 3 + m.s * 3;
      ctx.drawImage(glow(this.silverVis > 0.5 ? '210,245,255' : '127,240,220', 32), x - s, y - s, s * 2, s * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    const t = this.time;
    const silver = this.silverVis > 0.5;
    for (const p of this.plots) this.drawPlot(p, t, silver);
    // harvested bloom "ghost" swells and fades
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i];
      g.t += dt / 0.42;
      if (g.t >= 1) {
        this.ghosts.splice(i, 1);
        continue;
      }
      const sz = g.s * (1 + easeOutBack(g.t) * 0.55);
      ctx.globalAlpha = (1 - g.t) * 0.9;
      ctx.drawImage(bloomSprite(g.kind, g.over ? 'wilt' : 'bloom', g.silver, 160), g.x - sz / 2, g.y - sz / 2, sz, sz);
      ctx.globalAlpha = 1;
    }
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.t += dt / 0.35;
      if (r.t >= 1) {
        this.ripples.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = `rgba(255,255,255,${0.5 * (1 - r.t)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 8 + r.t * 26, 0, TAU);
      ctx.stroke();
    }
    this.parts.draw(ctx);
    this.texts.draw(ctx);

    // blooms flying to the basket
    const rr = this.root.getBoundingClientRect();
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i];
      f.t += dt / 0.55;
      const br = this.basketEls[f.kind].wrap.getBoundingClientRect();
      const tx = br.left - rr.left + 18, ty = br.top - rr.top + br.height / 2;
      const e = 1 - Math.pow(1 - clamp(f.t), 2);
      const x = lerp(f.x, tx, e), y = lerp(f.y, ty, e) - Math.sin(e * Math.PI) * 50;
      const s = lerp(this.bed.s * 0.1, 18, e);
      ctx.drawImage(bloomSprite(f.kind, 'bloom', f.silver, 64), x - s / 2, y - s / 2, s, s);
      if (f.t >= 1) {
        this.flyers.splice(i, 1);
        this.updateBasket(f.kind);
      }
    }
    if (this.flash.a > 0.01) {
      this.flash.a = Math.max(0, this.flash.a - dt * 3.2);
      const fg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.72);
      fg.addColorStop(0, `rgba(${this.flash.rgb},0)`);
      fg.addColorStop(1, `rgba(${this.flash.rgb},${0.38 * this.flash.a})`);
      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, W, H);
    }
    if (this.dim > 0.01) {
      ctx.fillStyle = `rgba(2,4,8,${this.dim * 0.7})`;
      ctx.fillRect(-20, -20, W + 40, H + 40);
    }
    if (this.rules.phase === 'collapse') {
      const a = 0.18 + 0.12 * Math.sin(t * 6);
      const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
      vg.addColorStop(0, 'rgba(120,0,0,0)');
      vg.addColorStop(1, `rgba(140,10,10,${a})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  private drawPlot(p: Plot, t: number, silver: boolean) {
    const { ctx } = this;
    const nud = p.nudge > 0 && !this.reduced ? Math.sin(p.nudge * 30) * p.nudge * p.r * 0.06 : 0;
    const x = p.x + nud, y = p.y;
    const R = p.r;
    if (p.empty > 0) {
      // fresh seed
      ctx.fillStyle = 'rgba(90,64,40,0.9)';
      ctx.beginPath();
      ctx.ellipse(x, y + R * 0.05, R * 0.12, R * 0.07, 0, 0, TAU);
      ctx.fill();
      return;
    }
    const sway = this.reduced ? 0 : Math.sin(t * 1.6 + p.seed) * 0.06;
    if (silver) {
      // cold sheen: tungsten racing through the plant
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.28 + 0.12 * Math.sin(t * 7 + p.seed);
      const gs = R * 1.25;
      ctx.drawImage(glow('165,243,252', 64), x - gs, y - gs, gs * 2, gs * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    if (p.ripeT < 0) {
      const g = p.g;
      if (g < 0.4) {
        // sprout: stem + two leaves (top-down-ish 3/4 view)
        const k = g / 0.4;
        const h = R * (0.15 + 0.35 * k);
        ctx.strokeStyle = silver ? '#7cc08a' : '#5f9a4a';
        ctx.lineWidth = Math.max(1.5, R * 0.05);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y + R * 0.1);
        ctx.quadraticCurveTo(x + R * 0.08, y - h * 0.4, x + sway * R, y - h);
        ctx.stroke();
        ctx.fillStyle = silver ? '#8fd39a' : '#78b85a';
        for (const s of [-1, 1]) {
          ctx.save();
          ctx.translate(x + sway * R * 0.6, y - h * 0.6);
          ctx.rotate(s * (0.9 - k * 0.3));
          ctx.beginPath();
          ctx.ellipse(s * R * 0.12 * k, 0, R * 0.16 * (0.4 + k * 0.6), R * 0.06, 0, 0, TAU);
          ctx.fill();
          ctx.restore();
        }
      } else {
        const k = (g - 0.4) / 0.6;
        const s = R * (0.75 + 0.55 * k);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(sway);
        // leaves
        ctx.fillStyle = silver ? '#72bb80' : '#5e9e4a';
        for (let i = 0; i < 4; i++) {
          ctx.save();
          ctx.rotate((i / 4) * TAU + 0.4);
          ctx.beginPath();
          ctx.ellipse(R * 0.32, 0, R * 0.3, R * 0.1, 0, 0, TAU);
          ctx.fill();
          ctx.restore();
        }
        ctx.drawImage(bloomSprite(p.kind, 'bud', silver, 96), -s / 2, -s * 0.62, s, s);
        ctx.restore();
        // growth arc
        ctx.strokeStyle = `rgba(${KIND_RGB[p.kind]},0.45)`;
        ctx.lineWidth = Math.max(2, R * 0.05);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(x, y, R * 1.12, -Math.PI / 2, -Math.PI / 2 + TAU * g);
        ctx.stroke();
      }
      return;
    }
    // ripe / overripe
    const rt = p.ripeT;
    const over = rt > RIPE_END ? clamp((rt - RIPE_END) / (OVER_END - RIPE_END)) : 0;
    const openK = clamp(rt / 0.35);
    const pop = this.reduced ? 1 : easeOutBack(openK);
    const size = R * 2.05 * pop * (1 - over * 0.2);
    const perfect = rt >= PERF_A && rt <= PERF_B;
    // glow under ripe bloom
    if (over < 0.5) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (0.45 + 0.2 * Math.sin(t * 4 + p.seed)) * (1 - over * 2);
      const gs = R * 1.9;
      ctx.drawImage(glow(silver ? '200,245,255' : KIND_RGB[p.kind], 128), x - gs, y - gs, gs * 2, gs * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(sway * 0.6 + rt * 0.15);
    ctx.globalAlpha = 1 - over;
    ctx.drawImage(bloomSprite(p.kind, 'bloom', silver, 160), -size / 2, -size / 2, size, size);
    if (over > 0) {
      ctx.globalAlpha = over;
      ctx.drawImage(bloomSprite(p.kind, 'wilt', silver, 160), -size / 2, -size / 2 + over * R * 0.1, size, size);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    // perfect-timing ring
    if (rt < PERF_B + 0.25) {
      const k = clamp(rt / RING_T);
      const rr = R * lerp(1.72, 0.98, k);
      const fade = rt > PERF_B ? 1 - (rt - PERF_B) / 0.25 : 1;
      ctx.lineWidth = perfect ? Math.max(3, R * 0.09) : Math.max(2, R * 0.05);
      ctx.strokeStyle = perfect ? `rgba(255,214,120,${0.95 * fade})` : `rgba(255,236,200,${0.5 * fade})`;
      if (perfect && !this.reduced) {
        ctx.shadowColor = 'rgba(255,200,100,0.9)';
        ctx.shadowBlur = 14;
      }
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, TAU);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    // ripeness timer arc (shrinks toward wilting)
    if (rt > PERF_B) {
      const rem = 1 - clamp((rt - PERF_B) / (OVER_END - PERF_B));
      ctx.strokeStyle = over > 0 ? 'rgba(200,150,110,0.7)' : `rgba(${KIND_RGB[p.kind]},0.7)`;
      ctx.lineWidth = Math.max(2, R * 0.05);
      ctx.beginPath();
      ctx.arc(x, y, R * 1.12, -Math.PI / 2, -Math.PI / 2 + TAU * rem);
      ctx.stroke();
    }
    if (over > 0.2 && Math.random() < 0.03 && !this.reduced)
      this.parts.add({ kind: 'petal', x: x + rand(-R * 0.5, R * 0.5), y: y + rand(-R * 0.3, R * 0.3), vx: rand(-10, 10), vy: rand(10, 30), g: 40, max: 1.2, size: R * 0.09, vr: rand(-3, 3), color: '#7a5a46', add: false });
  }
}
