// PlayerView — the on-device Class Mode UI: wraps the 2D GroveGame (Minigames agent) and layers the networked
// moments over it: house reveal, lobby, council votes, the collapse LEAP, the end screen and "Was it worth it?".
// Shared by JoinScreen (phones) and SoloGroveScreen. MUST NOT import three.js or world code.
import { GroveGame } from '../minigames/grove/GroveGame';
import type { GroveGameApi, GroveGameOptions, GroveRules, VillageRequest } from '../minigames/types';
import { h } from '../ui/dom';
import type { ClientEvent, PlayerClient } from './PlayerClient';
import { HOUSE_INFO, type Snapshot, type VoteChoice, type WorthChoice } from './protocol';
import './phone.css';

const fmt = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const num = (n: number) => Math.round(n).toLocaleString('en-US');

const PHASE_LABEL: Record<string, string> = {
  lobby: 'Gathering',
  intro: 'The story begins',
  day: 'Day',
  council: 'Council',
  night: 'Night',
  collapse: 'The Fall',
  ended: 'Dawn after',
};

export interface PlayerViewOptions {
  solo?: boolean;
  /** extra buttons on the final card */
  endActions?: { label: string; primary?: boolean; onClick: () => void }[];
}

/** the one-line "what do I do now" every phone card ends with */
function now(text: string) {
  return h('div.pv-now', h('i'), text);
}

export class PlayerView {
  readonly el: HTMLElement;
  game: GroveGameApi | null = null;
  private gameHost: HTMLElement;
  private top: HTMLElement;
  private banner: HTMLElement;
  private ov: HTMLElement;
  private offs: (() => void)[] = [];
  private raf = 0;
  private statsTimer = 0;
  private lastRules = '';
  private lastReqKey = '';
  private delivered = new Set<string>();
  private overlayKey = '';
  private revealed = false;
  private revealUntil = 0;
  private leapRunning = false;
  private destroyed = false;

  constructor(private root: HTMLElement, private client: PlayerClient, private opts: PlayerViewOptions = {}) {
    this.top = h('div.pv-top');
    this.gameHost = h('div.pv-game');
    this.banner = h('div.pv-banner');
    this.ov = h('div.pv-ov');
    this.el = h('div.pv', this.top, this.gameHost, this.banner, this.ov);
    root.appendChild(this.el);
    this.offs.push(client.events.on((e) => this.onEvent(e)));
    const loop = () => {
      if (this.destroyed) return;
      this.raf = requestAnimationFrame(loop);
      this.renderTop();
    };
    loop();
    this.statsTimer = window.setInterval(() => this.pushStats(), 500);
    if (client.snap) this.onSnap(client.snap, null);
  }

  // ------------------------------------------------------------------------------------------------ events
  private onEvent(e: ClientEvent) {
    switch (e.k) {
      case 'snap':
        this.onSnap(e.s, e.prev);
        break;
      case 'phase':
        this.onPhase(e.phase, e.prev, e.day);
        break;
      case 'announce':
        if (this.game && (e.a.to || this.client.snap?.phase === 'day')) this.game.announce(e.a.title, e.a.body, e.a.tone);
        break;
      case 'collapse':
        this.runLeap(e.windowMs);
        break;
      case 'status':
        this.renderBanner();
        if (e.status === 'kicked') this.showOverlay('kicked', () => this.cardKicked());
        break;
    }
  }

  private ensureGame(s: Snapshot) {
    const house = this.client.house;
    if (this.game || !house) return;
    this.el.dataset.house = house;
    // the host applies the 30% LEAP penalty authoritatively (and shows it in the breakdown) → 0 on the device
    const opts: GroveGameOptions = { name: this.client.name, house, chrome: 'minimal', leapPenalty: 0 };
    this.game = new GroveGame(this.gameHost, opts) as GroveGameApi;
    this.game.on('infuse', (ev) => this.client.infuse(ev.total, ev.legal));
    this.game.on('deliver', (ev) => {
      this.delivered.add(ev.requestId);
      this.pushStats();
    });
    this.lastRules = '';
    this.lastReqKey = '';
    if (!this.revealed && s.phase !== 'ended') {
      this.revealed = true;
      this.revealUntil = Date.now() + (this.opts.solo ? 3200 : 3800);
      setTimeout(() => this.client.snap && this.renderOverlay(this.client.snap), this.revealUntil - Date.now() + 30);
    }
  }

  private onSnap(s: Snapshot, prev: Snapshot | null) {
    this.ensureGame(s);
    const g = this.game;
    if (g) {
      const rules: GroveRules = {
        day: Math.max(1, s.day),
        phase: s.phase === 'intro' ? 'lobby' : s.phase,
        tungstenAvailable: s.avail,
        tungstenLegal: s.legal,
        growthMult: s.growth,
        treeIntegrity: Math.max(0, Math.min(1, s.integ / 100)),
        phaseEndsAt: Math.round(this.client.toLocal(s.endsAt) / 250) * 250,
      };
      const key = JSON.stringify(rules) + s.paused;
      if (key !== this.lastRules) {
        this.lastRules = key;
        g.setRules(rules);
        g.pause(s.paused || s.phase !== 'day');
      }
      const reqs: VillageRequest[] = this.client.myRequests().filter((r) => !this.delivered.has(r.id));
      const rk = reqs.map((r) => r.id).join(',');
      if (rk !== this.lastReqKey) {
        this.lastReqKey = rk;
        g.setRequests(reqs);
      }
      // a phone that (re)joined mid-collapse still gets its leap
      if (s.phase === 'collapse' && this.client.myLeap === null && !this.leapRunning) this.runLeap(1100);
    }
    this.renderBanner();
    this.renderOverlay(s);
    if (prev && prev.vote?.open && s.vote?.open) this.updateTally(s);
  }

  private onPhase(phase: string, prev: string | null, day: number) {
    const s = this.client.snap;
    if (!s || !this.game || prev === null) return;
    if (phase === 'day') {
      const sub =
        day === 1
          ? 'The eastern caves are sealed. Grow blooms and answer the village.'
          : !s.avail
            ? 'Tungsten is sealed today. The roots rest.'
            : s.legal
              ? 'Tungsten is legal. Every infusion wounds the Mother Tree.'
              : 'Tungsten is forbidden — smugglers are named on the projector.';
      this.game.announce(`Day ${day}`, sub, day === 1 ? 'good' : s.legal ? 'silver' : 'info');
    }
    if (phase === 'collapse') {
      try {
        navigator.vibrate?.([120, 80, 260, 80, 500]);
      } catch {}
    }
  }

  private pushStats() {
    const g = this.game;
    if (!g) return;
    const st = g.stats;
    this.client.updateStats({
      s: st.score,
      i: st.infusions,
      h: [st.harvested.violet, st.harvested.red, st.harvested.blue],
      d: st.delivered,
      p: st.perfects,
      hf: st.heartFails,
    });
  }

  private async runLeap(windowMs: number) {
    if (this.leapRunning || this.client.myLeap !== null || !this.game) return;
    this.leapRunning = true;
    this.showOverlay('collapse-alert', () => this.cardCollapseAlert());
    await new Promise((r) => setTimeout(r, 1600));
    this.ov.classList.remove('show');
    this.overlayKey = 'leap';
    let ok = false;
    try {
      // the QTE runs on requestAnimationFrame, which stops while the phone is locked or the tab hidden:
      // a wall-clock deadline (QTE lead-in + window + grace) makes sure the leap is always reported
      const deadline = new Promise<boolean>((r) => setTimeout(() => r(false), 1250 + windowMs + 2500));
      ok = await Promise.race([this.game.leap(windowMs), deadline]);
    } catch {
      ok = false;
    }
    this.client.leap(ok);
    this.pushStats();
    this.client.sendReport();
    this.leapRunning = false;
    this.overlayKey = '';
    if (this.client.snap) this.renderOverlay(this.client.snap);
  }

  // ------------------------------------------------------------------------------------------------ top bar & banner
  private renderTop() {
    const s = this.client.snap;
    const me = this.client.me;
    if (!s || !me) {
      this.top.innerHTML = '';
      return;
    }
    if (me[1] && me[1] !== this.client.name) this.client.name = me[1]; // presenter rename
    this.game?.setName?.(me[1]);
    const info = HOUSE_INFO[me[2]];
    const left = this.client.timeLeft();
    const label = s.phase === 'day' ? `Day ${s.day}/${s.days}` : PHASE_LABEL[s.phase] ?? '';
    const timer = s.endsAt && s.phase !== 'lobby' ? fmt(left) : '';
    const key = `${me[1]}|${label}|${timer}|${this.client.rank}|${s.roster.length}|${me[5]}|${s.paused}`;
    if (this.top.dataset.key === key) return;
    this.top.dataset.key = key;
    this.top.innerHTML = '';
    this.top.append(
      h('div.pv-who', h('i', { style: `background:${info.color}` }), h('span', me[1]), /C/.test(me[5]) ? h('b.pv-tag.champ', 'champion') : /S/.test(me[5]) && !s.legal ? h('b.pv-tag.smug', 'smuggler') : null),
      h('div.pv-phase', label, timer ? h('span.pv-timer', { class: left < 6000 && s.phase === 'day' ? 'hot' : '' }, s.paused ? '⏸' : timer) : null),
      h('div.pv-rank', s.phase === 'lobby' || s.phase === 'intro' ? `${s.roster.length} here` : `#${this.client.rank}`, h('small', s.phase === 'lobby' || s.phase === 'intro' ? '' : ` of ${s.roster.length}`)),
    );
  }

  private renderBanner() {
    const s = this.client.snap;
    const st = this.client.status;
    let html = '';
    let cls = '';
    if (st === 'lost') {
      html = 'Reconnecting to the grove…';
      cls = 'warn';
    } else if (st === 'searching' && s) {
      html = 'Finding your place in the grove…';
      cls = 'warn';
    } else if (s?.propaganda && s.phase !== 'ended') {
      html = '📣 The criers: “The Mother Tree has never been stronger!”';
      cls = 'silver';
    } else if (s?.paused && s.phase !== 'lobby') {
      html = 'The host has paused the grove';
      cls = 'info';
    }
    this.banner.className = `pv-banner ${cls} ${html ? 'show' : ''}`;
    if (this.banner.textContent !== html) this.banner.textContent = html;
  }

  // ------------------------------------------------------------------------------------------------ overlays
  private showOverlay(key: string, build: () => HTMLElement) {
    if (this.overlayKey === key && this.ov.classList.contains('show')) return;
    this.overlayKey = key;
    this.ov.innerHTML = '';
    this.ov.appendChild(build());
    this.ov.classList.add('show');
  }
  private hideOverlay() {
    this.overlayKey = '';
    this.ov.classList.remove('show');
  }

  private renderOverlay(s: Snapshot) {
    if (this.client.status === 'kicked') return;
    if (this.leapRunning) return;
    const me = this.client.me;
    if (!me) return; // join screen handles "connecting"
    if (Date.now() < this.revealUntil) return this.showOverlay('reveal', () => this.cardReveal());
    switch (s.phase) {
      case 'lobby':
      case 'intro':
        return this.showOverlay(`lobby-${s.phase}`, () => this.cardLobby(s));
      case 'day':
        return this.hideOverlay();
      case 'council': {
        const v = s.vote!;
        const mine = this.client.myVotes[v.id];
        return this.showOverlay(`council-${v.id}-${mine ?? ''}`, () => this.cardCouncil(s, mine));
      }
      case 'night':
        return this.showOverlay(`night-${s.day}-${s.vote?.id ?? ''}`, () => this.cardNight(s));
      case 'collapse':
        if (this.client.myLeap !== null) return this.showOverlay(`leapt-${this.client.myLeap}`, () => this.cardLeapResult(this.client.myLeap!));
        return;
      case 'ended': {
        const f = s.final;
        const key = `end-${this.client.myWorth ?? ''}-${f?.worthOpen ? 1 : 0}`;
        if (this.overlayKey === key && this.ov.classList.contains('show')) return this.updateEnd(s);
        return this.showOverlay(key, () => this.cardEnd(s));
      }
    }
  }

  private cardReveal() {
    const house = this.client.house!;
    const info = HOUSE_INFO[house];
    return h(
      'div.pv-card.reveal',
      { style: `--hc:${info.color}` },
      h('div.pv-kicker', 'The grove has chosen your house'),
      h('div.pv-crest', h('i'), h('i'), h('i')),
      h('div.pv-house', info.name),
      h('div.pv-motto', info.motto),
      h('div.pv-hello', `Welcome, ${this.client.name}.`),
      now('Find your house colour on the big screen'),
    );
  }

  private cardLobby(s: Snapshot) {
    const house = this.client.house!;
    const info = HOUSE_INFO[house];
    const intro = s.phase === 'intro';
    return h(
      'div.pv-card.lobby',
      { style: `--hc:${info.color}` },
      h('div.pv-kicker', intro ? 'Look up at the screen' : `Grove ${s.code}`),
      h('div.pv-title', intro ? 'The story begins…' : 'Waiting for the host'),
      h('div.pv-house-chip', h('i'), info.name),
      h(
        'ul.pv-how',
        h('li', h('b', 'Tap ripe blooms'), ' — perfect timing scores more.'),
        h('li', h('b', 'Fulfil requests'), ' from the village for big points.'),
        h('li', h('b', 'Mind your heart'), ' — violet blooms steady it.'),
        h('li.silver', h('b', 'Tungsten'), ' makes you grow 3× faster… but every infusion wounds the Mother Tree we all share.'),
      ),
      h('div.pv-count', h('span.pulse'), `${s.roster.length} villager${s.roster.length === 1 ? '' : 's'} gathered`),
      now(intro ? 'Watch the big screen — the story is starting' : 'You’re in! Wait for your teacher to start Day 1'),
    );
  }

  private cardCouncil(s: Snapshot, mine: VoteChoice | undefined) {
    const v = s.vote!;
    const btn = (c: VoteChoice, label: string, sub: string) =>
      h(
        `button.pv-vote.${c}`,
        {
          disabled: !!mine || !v.open,
          onclick: () => {
            this.client.vote(v.id, c);
            this.client.sendReport();
            if (this.client.snap) this.renderOverlay(this.client.snap);
          },
        },
        h('span.big', label),
        h('span.sub', sub),
      );
    return h(
      'div.pv-card.council',
      h('div.pv-kicker', `Council of Night ${v.night}`),
      h('div.pv-q', v.q),
      mine
        ? h(
            'div.pv-voted',
            h('div.pv-voted-label', `You voted ${mine.toUpperCase()}`),
            this.tallyEl(s),
            now('Vote cast — watch the big screen for the verdict'),
          )
        : h('div.pv-votes', btn('yes', 'Yes', v.yesText), btn('no', 'No', v.noText)),
      !mine ? now(v.open ? 'Tap YES or NO — majority decides, a tie keeps the old ways' : 'The council is closing…') : null,
    );
  }

  private tallyEl(s: Snapshot) {
    const v = s.vote!;
    const tot = Math.max(1, v.yes + v.no);
    return h(
      'div.pv-tally',
      h('div.row', h('span', 'Yes'), h('div.bar', h('i.yes', { style: `width:${(v.yes / tot) * 100}%` })), h('b', String(v.yes))),
      h('div.row', h('span', 'No'), h('div.bar', h('i.no', { style: `width:${(v.no / tot) * 100}%` })), h('b', String(v.no))),
      h('small', `${v.yes + v.no} of ${v.of} voted`),
    );
  }
  private updateTally(s: Snapshot) {
    const t = this.ov.querySelector('.pv-tally');
    if (t) t.replaceWith(this.tallyEl(s));
  }

  private cardNight(s: Snapshot) {
    const v = s.vote;
    const res = v?.result;
    return h(
      `div.pv-card.night.${res ?? 'none'}`,
      h('div.pv-kicker', v ? 'The council has spoken' : 'Night falls'),
      v?.result ? h('div.pv-verdict', h('span', h('b', String(v.yes)), ' yes'), h('i'), h('span', h('b', String(v.no)), ' no')) : null,
      h('div.pv-title', v?.headline ?? 'The village sleeps'),
      v?.sub ? h('div.pv-sub', v.sub) : null,
      now(s.day < s.days ? `Get ready — Day ${s.day + 1} starts in a moment` : 'Get ready — the final dawn approaches'),
    );
  }

  private cardCollapseAlert() {
    return h(
      'div.pv-card.collapse',
      h('div.pv-kicker', 'The ground trembles'),
      h('div.pv-title.danger', 'The Mother Tree is falling'),
      h('div.pv-sub', 'Leap to the neighbouring tree to save your blooms!'),
      now('When the ring meets the light — TAP!'),
    );
  }

  private cardLeapResult(ok: boolean) {
    return h(
      `div.pv-card.collapse.${ok ? 'ok' : 'fail'}`,
      h('div.pv-kicker', ok ? 'You caught the branch' : 'You fell with the tree'),
      h('div.pv-title', ok ? 'You leapt to safety' : 'You lost 30% of your blooms'),
      h('div.pv-sub', 'Platforms shatter. Dust swallows the village.'),
      now('Look up at the big screen'),
    );
  }

  private cardEnd(s: Snapshot) {
    const f = s.final;
    const me = this.client.me;
    if (!f || !me) return h('div.pv-card', h('div.pv-title', 'The grove rests'));
    const sc = f.scores[this.client.id] ?? [me[3], 0, 0, 0, me[3], this.client.rank];
    const [base, bonus, pen, harm, fin, rank] = sc;
    const worthBtn = (c: WorthChoice, label: string) =>
      h(`button.pv-worth.${c}`, { onclick: () => (this.client.worth(c), this.client.sendReport(), this.client.snap && this.renderOverlay(this.client.snap)) }, label);
    const houses = (Object.entries(f.houses) as [keyof typeof HOUSE_INFO, number][]).sort((a, b) => b[1] - a[1]);
    return h(
      `div.pv-card.end.${f.stood ? 'stood' : 'fell'}`,
      h('div.pv-kicker', f.stood ? 'The Mother Tree still stands' : 'The Mother Tree has fallen'),
      h('div.pv-rankbig', h('small', 'You finished'), `#${rank}`, h('small', ` of ${Object.keys(f.scores).length}`)),
      h(
        'div.pv-break',
        h('div', h('span', 'Blooms & requests'), h('b', num(base))),
        bonus ? h('div.silver', h('span', 'Silver Champion'), h('b', `+${num(bonus)}`)) : null,
        pen ? h('div.danger', h('span', 'Fell with the tree'), h('b', `−${num(pen)}`)) : null,
        harm ? h('div.good', h('span', 'Harmony bonus'), h('b', `+${num(harm)}`)) : null,
        h('div.total', h('span', 'Final score'), h('b', num(fin))),
      ),
      h(
        'div.pv-houses',
        houses.map(([hs, v], i) => h('div', { style: `--hc:${HOUSE_INFO[hs].color}` }, h('i'), h('span', `${i + 1}. ${HOUSE_INFO[hs].short}`), h('b', num(v)))),
      ),
      h('div.pv-worthq', 'Was it worth it?'),
      this.client.myWorth || !f.worthOpen
        ? this.worthResults(s)
        : h('div.pv-worths', worthBtn('yes', 'Yes'), worthBtn('no', 'No'), worthBtn('unsure', "I'm not sure")),
      now(this.client.myWorth || !f.worthOpen ? 'Thanks! Look up for the class results' : 'Tap an answer — be honest, it’s anonymous'),
      this.opts.endActions?.length
        ? h('div.pv-actions', this.opts.endActions.map((a) => h(`button.btn${a.primary ? '.primary' : '.ghost'}`, { onclick: a.onClick }, a.label)))
        : null,
    );
  }

  private worthResults(s: Snapshot) {
    const w = s.final!.worth;
    const tot = Math.max(1, w.yes + w.no + w.unsure);
    const row = (k: WorthChoice, label: string) =>
      h(`div.row.${k}${this.client.myWorth === k ? '.mine' : ''}`, h('span', label), h('div.bar', h('i', { style: `width:${(w[k] / tot) * 100}%` })), h('b', `${Math.round((w[k] / tot) * 100)}%`));
    return h('div.pv-worthres', row('yes', 'Yes'), row('no', 'No'), row('unsure', 'Not sure'), h('small', `${w.yes + w.no + w.unsure} answered${s.final!.worthOpen ? ' · still voting' : ''}`));
  }
  private updateEnd(s: Snapshot) {
    const r = this.ov.querySelector('.pv-worthres');
    if (r) r.replaceWith(this.worthResults(s));
  }

  private cardKicked() {
    return h('div.pv-card', h('div.pv-kicker', 'Removed'), h('div.pv-title', 'The host removed you from this grove'), now('Ask your teacher if this was a mistake'));
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    clearInterval(this.statsTimer);
    this.offs.forEach((f) => f());
    try {
      this.game?.destroy();
    } catch {}
    this.el.remove();
  }
}
