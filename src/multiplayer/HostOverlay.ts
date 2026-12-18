// HostOverlay — projector DOM layer over the 3D Mother Tree: lobby (code, QR, roster by house), the play HUD (day &
// countdown, Tree Integrity, top-8 leaderboard with smooth reordering, house totals, event feed), council votes with
// live tallies, results, the fall, and the end screen with "Was it worth it?". Reads everything from a GroveHost.
import QRCode from 'qrcode';
import { audio } from '../audio';
import type { House } from '../minigames/types';
import { h } from '../ui/dom';
import { PUBLIC_URL } from '../config';
import { TIME_SCALE, USE_SUPABASE } from './flags';
import type { FeedItem, GroveHost, PlayerRec } from './GroveHost';
import { HOUSE_INFO, HOUSES } from './protocol';
import { integrityLabel, voteForNight } from './rules';
import type { TransportStatus } from './transport/types';
import './host.css';

const num = (n: number) => Math.round(n).toLocaleString('en-US');
const clock = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function joinUrl(code: string) {
  let u = `${PUBLIC_URL.replace(/\/$/, '')}/?join=${code}`;
  if (!USE_SUPABASE) u += '&transport=local';
  if (TIME_SCALE !== 1) u += `&fast=${Math.round(1 / TIME_SCALE / 5)}`;
  return u;
}

export interface OverlayHandlers {
  onStart(intro: boolean): void;
  onBack(): void;
  onPlayAgain(): void;
  onLeaderboard(): void;
  onToggleNames(on: boolean): void;
}

export class HostOverlay {
  readonly el: HTMLElement;
  private lobby = h('div');
  private hud = h('div');
  private center = h('div.ho-center');
  private alertEl = h('div');
  private end = h('div');
  private ctl = h('div.ho-ctl');
  private modal = h('div');
  private qrSvg = '';
  private rows = new Map<string, HTMLElement>();
  private raf = 0;
  private centerKey = '';
  private lastTick = -1;
  private lastSlow = 0;
  private endShown = false;
  private names = false;
  private net: TransportStatus = 'online';
  private saved: { done: boolean; remote: boolean } | null = null;
  private destroyed = false;
  private leader = '';
  private sfxGate = new Map<string, number>();
  // lobby (built once per lobby phase, then updated in place so typing and animations survive joins)
  private lobbyKey = '';
  private lobbyChips = new Map<string, HTMLElement>();
  private lobbyCols = new Map<House, { list: HTMLElement; count: HTMLElement; n: number }>();
  private lobbyTotal: HTMLElement | null = null;
  private lobbyEmpty: HTMLElement | null = null;
  private lobbyQr: HTMLElement | null = null;
  private startBtn: HTMLButtonElement | null = null;
  private joinPop: HTMLElement | null = null;
  private joinQueue: string[] = [];
  private joinPopUntil = 0;

  constructor(root: HTMLElement, private host: GroveHost, private hd: OverlayHandlers, private opts: { compact?: boolean } = {}) {
    this.el = h('div.ho', this.lobby, this.hud, this.center, this.alertEl, this.end, this.ctl, this.modal);
    root.appendChild(this.el);
    QRCode.toString(joinUrl(host.code), { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0d1411', light: '#fff8ea' } })
      .then((svg) => {
        this.qrSvg = svg;
        if (this.lobbyQr) this.lobbyQr.innerHTML = svg;
        else this.renderAll();
      })
      .catch(() => {});
    host.events.on((e) => {
      switch (e.k) {
        case 'phase':
          if (e.phase === 'day') this.dayCard(e.day);
          if (e.phase === 'day') this.sfx('round_start');
          if (e.phase === 'night') this.sfx('round_end');
          if (e.phase === 'council') this.sfx('alert', 0.6);
          this.renderAll();
          break;
        case 'join':
          if (!e.rejoin) {
            this.sfx('join_chime', 0.7, 150);
            const ph = this.host.state.phase;
            if (ph === 'lobby' || ph === 'intro') this.joinQueue.push(e.id);
          }
          this.renderRosterParts();
          break;
        case 'final':
          this.renderRosterParts();
          break;
        case 'roster':
        case 'worth':
        case 'leap':
          this.renderRosterParts();
          if (e.k === 'worth') this.sfx('vote_cast', 0.5, 120);
          break;
        case 'tally':
          this.sfx('vote_cast', 0.6, 120);
          this.updateCouncil();
          break;
        case 'voteResult':
          // the verdict lands after the tallies have rolled up (see countUp / .ho-result .big)
          if (!e.vote.skipped) audio.sfx('vote_cast', { volume: 0.5 });
          audio.sfx('title_hit', { volume: 0.95, delay: e.vote.skipped ? 0 : 1.25 });
          this.renderCenter(true);
          break;
        case 'feed':
          this.pushFeed(e.item);
          break;
        case 'infuse':
          this.sfx('tungsten_infuse', e.legal ? 0.55 : 0.7, 180);
          break;
        case 'threshold':
          if (e.level <= 50) this.alert(e.level <= 10 ? 'THE TRUNK IS SPLITTING' : e.level <= 25 ? 'THE MOTHER TREE GROANS' : 'CRACKS IN THE BARK');
          break;
        case 'paused':
          this.renderControls();
          break;
      }
    });
    const loop = () => {
      if (this.destroyed) return;
      this.raf = requestAnimationFrame(loop);
      this.frame();
    };
    loop();
    this.renderAll();
  }

  setNet(s: TransportStatus) {
    this.net = s;
    this.renderAll();
  }
  setSaved(remote: boolean) {
    this.saved = { done: true, remote };
    this.renderEnd();
  }

  private sfx(name: Parameters<typeof audio.sfx>[0], volume = 0.8, gapMs = 0) {
    const now = performance.now();
    if (gapMs && now - (this.sfxGate.get(name) ?? 0) < gapMs) return;
    this.sfxGate.set(name, now);
    audio.sfx(name, { volume });
  }

  // ------------------------------------------------------------------------------------------------ structure
  private renderAll() {
    const ph = this.host.state.phase;
    if (ph !== 'lobby' && ph !== 'intro') this.clearLobby();
    this.hud.innerHTML = '';
    this.rows.clear();
    if (ph === 'lobby' || ph === 'intro') this.renderLobby();
    else if (ph !== 'ended') this.renderHud();
    this.renderCenter();
    this.renderEnd();
    this.renderControls();
  }

  private renderRosterParts() {
    const ph = this.host.state.phase;
    if (ph === 'lobby' || ph === 'intro') this.renderLobby();
    else if (ph === 'ended') this.renderEnd();
    else this.updateHouses();
  }

  private clearLobby() {
    this.lobby.className = '';
    this.lobby.innerHTML = '';
    this.lobbyKey = '';
    this.lobbyChips.clear();
    this.lobbyCols.clear();
    this.lobbyTotal = this.lobbyEmpty = this.lobbyQr = this.startBtn = this.joinPop = null;
    this.joinQueue = [];
  }

  private renderLobby() {
    const s = this.host.state;
    const key = `${s.phase}|${this.net}`;
    if (key !== this.lobbyKey) this.buildLobby(key);
    this.updateLobby();
  }

  private buildLobby(key: string) {
    const s = this.host.state;
    const intro = s.phase === 'intro';
    // keep whatever the presenter was typing into the class name
    const prevInput = this.lobby.querySelector<HTMLInputElement>('.ho-classname input');
    const draft = prevInput ? prevInput.value : s.className;
    const hadFocus = !!prevInput && document.activeElement === prevInput;
    this.clearLobby();
    this.lobbyKey = key;
    const classInput = h('input', { placeholder: 'e.g. ENG3U · Period 2', maxlength: 40, value: draft }) as HTMLInputElement;
    classInput.addEventListener('change', () => this.host.setClassName(classInput.value));
    classInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') classInput.blur();
    });
    const introBox = h('input', { type: 'checkbox' }) as HTMLInputElement;
    this.lobbyQr = h('div.ho-qr', { html: this.qrSvg });
    const url = joinUrl(s.code).replace(/^https?:\/\//, '');
    this.lobbyTotal = h('b', '0');
    this.lobbyEmpty = h('div.ho-empty', 'Waiting for the first villager…');
    this.joinPop = h('div.ho-joinpop');
    const cols = HOUSES.map((hs) => {
      const count = h('div.ho-hcount', '0');
      const list = h('div.ho-chips');
      this.lobbyCols.set(hs, { list, count, n: 0 });
      return h(
        `div.ho-hcol.h-${hs}`,
        h('div.ho-hhead', h('div', h('small', 'House of the'), h('h3', HOUSE_INFO[hs].short), h('div.motto', HOUSE_INFO[hs].motto)), count),
        list,
      );
    });
    this.startBtn = h('button.btn.primary.big', { onclick: () => this.hd.onStart(introBox.checked) }, 'Waiting for villagers') as HTMLButtonElement;
    this.lobby.className = 'ho-lobby';
    this.lobby.append(
      h('div.ho-title', h('div.kick', 'What the Roots Remember · Class Mode'), h('h1', 'The Grove'), h('p.lead', 'One Mother Tree. One village. Tungsten makes you grow faster — but every infusion wounds the tree you all share.')),
      h(
        'div.ho-join.glass',
        h('div.ho-step', h('i', '1'), 'Scan with your phone camera'),
        this.lobbyQr,
        h('div.ho-step', h('i', '2'), 'or open'),
        h('div.ho-url', url),
        h('div.ho-code-label', 'Room code'),
        h('div.ho-code', [...s.code].map((c, i) => h('span', { style: `--i:${i}` }, c))),
        this.netEl(),
        h('label.ho-classname', 'Class', classInput),
      ),
      h('div.ho-roster.glass', h('div.ho-roster-head', h('div.kick', 'Villagers gathered'), this.lobbyTotal), h('div.ho-houses3', cols), this.lobbyEmpty),
      this.joinPop,
      intro
        ? h('div.ho-startbar', h('div.kick', 'The story begins on the big screen…'))
        : h('div.ho-startbar', h('button.btn.ghost', { onclick: () => this.hd.onBack() }, 'Back'), this.startBtn, h('label.ho-check', introBox, 'Play the intro cinematic first')),
    );
    if (hadFocus) classInput.focus();
  }

  /** add/remove/rename chips in place; only newcomers animate */
  private updateLobby() {
    const players = this.host.activePlayers();
    const seen = new Set<string>();
    const counts: Record<string, number> = {};
    for (const p of players) {
      seen.add(p.id);
      counts[p.house] = (counts[p.house] ?? 0) + 1;
      const col = this.lobbyCols.get(p.house);
      if (!col) continue;
      let chip = this.lobbyChips.get(p.id);
      if (!chip || chip.parentElement !== col.list) {
        chip?.remove();
        chip = h('div.ho-chip.pop', p.name);
        chip.addEventListener('animationend', () => chip!.classList.remove('pop'), { once: true });
        col.list.appendChild(chip);
        this.lobbyChips.set(p.id, chip);
      }
      if (chip.textContent !== p.name) chip.textContent = p.name;
      chip.title = p.name;
      chip.classList.toggle('off', !p.online);
    }
    for (const [id, chip] of this.lobbyChips)
      if (!seen.has(id)) {
        chip.remove();
        this.lobbyChips.delete(id);
      }
    for (const [hs, col] of this.lobbyCols) {
      const n = counts[hs] ?? 0;
      if (n !== col.n) {
        col.count.textContent = String(n);
        if (n > col.n) {
          col.count.classList.remove('bump');
          void col.count.offsetWidth;
          col.count.classList.add('bump');
        }
        col.n = n;
      }
    }
    const total = players.length;
    if (this.lobbyTotal) this.lobbyTotal.textContent = String(total);
    this.lobby.classList.toggle('many', total > 18);
    this.lobby.classList.toggle('crowd', total > 30);
    if (this.lobbyEmpty) this.lobbyEmpty.style.display = total ? 'none' : '';
    if (this.startBtn) {
      this.startBtn.disabled = total === 0;
      this.startBtn.textContent = total ? `Begin Day 1 · ${total} villager${total > 1 ? 's' : ''}` : 'Waiting for villagers';
    }
  }

  /** big "Name joined House X" announcements, one at a time (bunched when a crowd arrives at once) */
  private tickJoinPop(now: number) {
    const el = this.joinPop;
    if (!el || now < this.joinPopUntil) return;
    if (!this.joinQueue.length) {
      if (el.classList.contains('on')) el.classList.remove('on');
      return;
    }
    const ids = this.joinQueue.splice(0, this.joinQueue.length > 3 ? this.joinQueue.length : 1);
    const ps = ids.map((id) => this.host.state.players[id]).filter((p): p is PlayerRec => !!p && !p.kicked && !p.bot);
    if (!ps.length) return;
    const last = ps[ps.length - 1];
    el.className = `ho-joinpop h-${last.house}`;
    el.innerHTML = '';
    el.append(
      h('b', last.name),
      h('span', ps.length > 1 ? `and ${ps.length - 1} more joined the village` : `joined ${HOUSE_INFO[last.house].name}`),
    );
    void el.offsetWidth;
    el.classList.add('on');
    this.joinPopUntil = now + (ps.length > 1 ? 2200 : this.joinQueue.length ? 1100 : 1800);
  }

  private netEl() {
    const ok = this.net === 'online';
    return h(`div.ho-net${ok ? '' : '.bad'}`, h('i'), ok ? (USE_SUPABASE ? 'Live · Supabase Realtime' : 'Live · this computer only (local)') : 'Reconnecting…');
  }

  private renderHud() {
    const s = this.host.state;
    this.hud.innerHTML = '';
    this.hud.append(
      h('div.ho-integ.glass', h('div.row', h('div.kick', 'The Mother Tree'), h('div.pct', '100%')), h('div.ho-bar', h('i')), h('div.status', ''), h('div.ho-tags')),
      h('div.ho-day.glass', h('div.lbl', ''), h('div.clock', ''), h('div.sub', '')),
      h('div.ho-board.glass', h('h4.kick', 'Top Cultivators'), h('div.ho-rows')),
      h('div.ho-houses.glass', h('h4.kick', 'The Houses'), HOUSES.map((hs) => h(`div.ho-h.h-${hs}`, h('span', HOUSE_INFO[hs].short), h('div.bar', h('i')), h('span.v', '0')))),
      h('div.ho-feed'),
      this.opts.compact ? h('div') : h('div.ho-mini.glass', h('div.q', { html: this.qrSvg }), h('div', h('small', 'Join late'), h('b', s.code), this.netEl())),
    );
    for (const f of s.feed.slice(-5)) this.pushFeed(f, true);
    this.updateBoard();
    this.updateHouses();
    this.updateTags();
  }

  private updateTags() {
    const s = this.host.state;
    const tags = this.hud.querySelector('.ho-tags');
    if (!tags) return;
    tags.innerHTML = '';
    const t = (cls: string, txt: string) => tags.appendChild(h(`span.ho-tag.${cls}`, txt));
    if (s.day <= 1 && !s.avail) t('good', 'Caves sealed');
    else if (!s.avail) t('good', 'Tungsten sealed · roots resting');
    else if (s.legal) t('silver', 'Tungsten legal');
    else t('danger', 'Tungsten forbidden · smugglers named');
    if (s.woven) t('silver', 'Roots woven · 2× growth');
    if (s.propaganda) t('silver', 'Propaganda on every device');
    if (s.champion && s.players[s.champion]) t('silver', `Champion: ${s.players[s.champion].name}`);
  }

  private updateHouses() {
    const totals = this.host.houseTotals();
    const max = Math.max(1, ...Object.values(totals));
    for (const hs of HOUSES) {
      const row = this.hud.querySelector(`.ho-h.h-${hs}`);
      if (!row) continue;
      (row.querySelector('.bar i') as HTMLElement).style.width = `${(totals[hs] / max) * 100}%`;
      row.querySelector('.v')!.textContent = num(totals[hs]);
    }
  }

  private updateBoard() {
    const wrap = this.hud.querySelector('.ho-rows') as HTMLElement | null;
    if (!wrap) return;
    const s = this.host.state;
    const ranked = this.host.ranked().slice(0, 8);
    wrap.style.height = `${Math.max(1, ranked.length) * 2.55}em`;
    const keep = new Set(ranked.map((p) => p.id));
    for (const [id, el] of this.rows) {
      if (!keep.has(id)) {
        el.style.opacity = '0';
        setTimeout(() => el.remove(), 600);
        this.rows.delete(id);
      }
    }
    ranked.forEach((p, i) => {
      let el = this.rows.get(p.id);
      if (!el) {
        el = h(`div.ho-r.h-${p.house}`, { style: `transform:translateY(${8 * 2.55}em);opacity:0` }, h('span.n'), h('i.d'), h('span.nm'), h('span.t'), h('span.sc'));
        wrap.appendChild(el);
        this.rows.set(p.id, el);
        void el.offsetWidth;
      }
      el.style.transform = `translateY(${i * 2.55}em)`;
      el.style.opacity = '1';
      el.classList.toggle('first', i === 0);
      el.querySelector('.n')!.textContent = String(i + 1);
      const nm = el.querySelector('.nm') as HTMLElement;
      nm.textContent = (s.champion === p.id ? '♛ ' : '') + p.name;
      nm.classList.toggle('off', !p.online);
      const t = el.querySelector('.t') as HTMLElement;
      t.textContent = p.infApplied ? `⚗${p.infApplied}` : '';
      t.classList.toggle('s', p.smuggled > 0);
      el.querySelector('.sc')!.textContent = num(this.host.total(p));
    });
    if (ranked[0] && ranked[0].id !== this.leader) {
      if (this.leader) this.sfx('leaderboard_up', 0.5, 4000);
      this.leader = ranked[0].id;
    }
  }

  private pushFeed(f: FeedItem, quiet = false) {
    const feed = this.hud.querySelector('.ho-feed');
    if (!feed) return;
    const el = h(`div.ho-f.${f.tone}${f.house ? `.h-${f.house}` : ''}`, f.who ? h('b', f.who) : null, f.text, f.em ? h('em', f.em) : null);
    if (quiet) el.style.animation = 'none';
    feed.appendChild(el);
    const items = [...feed.children];
    items.forEach((c, i) => c.classList.toggle('old', i < items.length - 3));
    while (feed.children.length > 5) feed.firstElementChild!.remove();
  }

  private dayCard(day: number) {
    const s = this.host.state;
    const sub =
      day === 1
        ? 'The eastern caves are sealed. Grow your blooms.'
        : !s.avail
          ? 'Tungsten is sealed. The roots rest.'
          : s.legal
            ? 'Tungsten is legal. Every infusion wounds the tree.'
            : 'Tungsten is forbidden. The roots remember every smuggler.';
    const card = h('div.ho-center', h('div.ho-daycard', h('div.big', `Day ${day}`), h('div.sub', day === 5 ? `The final day · ${sub}` : sub)));
    this.alertEl.innerHTML = '';
    this.alertEl.appendChild(card);
    setTimeout(() => card.remove(), 3300);
  }

  private alert(text: string) {
    const el = h('div.ho-alert', text);
    this.alertEl.appendChild(el);
    setTimeout(() => el.remove(), 4100);
  }

  // ------------------------------------------------------------------------------------------------ center cards
  private renderCenter(force = false) {
    const s = this.host.state;
    const v = s.vote;
    let key = s.phase;
    if (s.phase === 'council' && v) key += v.id;
    if (s.phase === 'night') key += `${v?.id}-${v?.result}`;
    if (!force && key === this.centerKey) return;
    this.centerKey = key;
    this.center.innerHTML = '';
    if (s.phase === 'council' && v) {
      const def = voteForNight(v.night)!;
      const ctx = this.host.voteContext();
      this.center.appendChild(
        h(
          'div.ho-council.glass',
          h('div.kick', `Council of Night ${v.night}`),
          h('div.trait', def.trait),
          h('div.q', def.question(ctx)),
          h(
            'div.ho-opts',
            h('div.ho-opt.yes', h('div.k', 'Yes'), h('div.t', def.yesText(ctx)), h('div.bar', h('i')), h('div.c', '0')),
            h('div.ho-opt.no', h('div.k', 'No'), h('div.t', def.noText(ctx)), h('div.bar', h('i')), h('div.c', '0')),
          ),
          h('div.meta', 'Vote on your device · majority decides · a tie keeps the old ways'),
        ),
      );
      this.updateCouncil();
    } else if (s.phase === 'night' && v) {
      this.center.appendChild(
        h(
          `div.ho-result.glass.${v.result ?? 'none'}`,
          h('div.kick', v.skipped ? `Night ${v.night}` : `The council has spoken`),
          v.skipped
            ? null
            : h(
                'div.ho-tally',
                h(`div.yes${v.result === 'yes' ? '.win' : ''}`, h('b', { 'data-n': String(v.yes ?? 0) }, '0'), h('span', 'yes')),
                h('i'),
                h(`div.no${v.result !== 'yes' ? '.win' : ''}`, h('b', { 'data-n': String(v.no ?? 0) }, '0'), h('span', 'no')),
              ),
          h(`div.big${v.skipped ? '.now' : ''}`, v.headline ?? ''),
          h('div.sub', v.sub ?? ''),
        ),
      );
    } else if (s.phase === 'collapse') {
      this.center.appendChild(h('div.ho-fall', h('div.big', 'The Mother Tree Falls')));
    }
    this.countUp();
  }

  /** tally numbers in the verdict card roll up from zero before the headline lands */
  private countUp() {
    const els = [...this.center.querySelectorAll<HTMLElement>('.ho-tally b[data-n]')];
    if (!els.length) return;
    const t0 = performance.now(), dur = 1100;
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      for (const el of els) el.textContent = String(Math.round(Number(el.dataset.n) * e));
      if (k < 1 && el0.isConnected) requestAnimationFrame(step);
      else for (const el of els) el.textContent = el.dataset.n!;
    };
    const el0 = els[0];
    requestAnimationFrame(step);
    setTimeout(() => els.forEach((el) => (el.textContent = el.dataset.n!)), dur + 200); // background tab: rAF may not run
  }

  private updateCouncil() {
    const t = this.host.tally();
    const tot = Math.max(1, t.yes + t.no);
    const set = (sel: string, n: number) => {
      const o = this.center.querySelector(sel);
      if (!o) return;
      (o.querySelector('.bar i') as HTMLElement).style.width = `${(n / tot) * 100}%`;
      o.querySelector('.c')!.textContent = String(n);
    };
    set('.ho-opt.yes', t.yes);
    set('.ho-opt.no', t.no);
    const meta = this.center.querySelector('.ho-council .meta');
    if (meta) meta.textContent = `${t.yes + t.no} of ${t.of} voted · majority decides · a tie keeps the old ways`;
  }

  // ------------------------------------------------------------------------------------------------ end
  private renderEnd() {
    const s = this.host.state;
    this.end.className = '';
    this.end.innerHTML = '';
    if (s.phase !== 'ended' || !s.final) return;
    const f = s.final;
    const ranked = this.host.activePlayers().sort((a, b) => (f.scores[a.id]?.[5] ?? 99) - (f.scores[b.id]?.[5] ?? 99));
    const pod = (p: PlayerRec | undefined, place: number, hgt: number) =>
      p
        ? h(`div.ho-pod.p${place}.h-${p.house}`, { style: `--d:${[0, 1.5, 0.8, 0.2][place]}s` }, h('div.nm', p.name), h('div.sc', num(f.scores[p.id]?.[4] ?? 0)), h('div.blk', { style: `height:${hgt}em` }, h('span', String(place))))
        : h('div');
    const houses = (Object.entries(f.houses) as [House, number][]).sort((a, b) => b[1] - a[1]);
    const hmax = Math.max(1, ...houses.map((x) => x[1]));
    const w = f.worth;
    const wt = Math.max(1, w.yes + w.no + w.unsure);
    const wb = (k: 'yes' | 'no' | 'unsure', label: string) =>
      h(`div.ho-wb.${k}`, h('div.k', label), h('div.bar', h('i', { style: `width:${(w[k] / wt) * 100}%` })), h('div.c', `${Math.round((w[k] / wt) * 100)}%`));
    // animate the reveal once; later re-renders (worth tallies) must not restart the podium rise
    this.end.className = `ho-end ${f.stood ? 'stood' : 'fell'}${this.endShown ? ' static' : ''}`;
    if (!this.endShown && !this.opts.compact) {
      // sound follows the podium rising 3rd → 2nd → 1st (see .ho-pod --d)
      audio.sfx('title_hit', { volume: 0.9 });
      audio.sfx('leaderboard_up', { volume: 0.6, delay: 1.0 });
      audio.sfx(f.stood ? 'crowd_cheer' : 'sparkle', { volume: f.stood ? 0.55 : 0.7, delay: 2.4 });
    }
    this.endShown = true;
    this.end.append(
      h('div.kick', s.className ? `${s.className} · Grove ${s.code}` : `Grove ${s.code}`),
      h('div.title', f.stood ? 'The Tree Stands' : 'The Tree Fell'),
      h(
        'div.quote',
        f.stood
          ? '“Just because something grows quickly doesn’t mean it can sustain itself.” The village held back — every cultivator earns +25% harmony.'
          : '“Behind the fallen tree, silver flowers shone like stars along the canyon walls.”',
      ),
      h(
        'div.ho-endgrid',
        h('div.glass', h('div.kick', 'Top Cultivators'), h('div.ho-podium', pod(ranked[1], 2, 7), pod(ranked[0], 1, 10), pod(ranked[2], 3, 5))),
        h(
          'div.glass',
          h('div.kick', 'House Standings'),
          houses.map(([hs, v], i) => h(`div.ho-h.h-${hs}`, h('span', `${i + 1}. ${HOUSE_INFO[hs].short}`), h('div.bar', h('i', { style: `width:${(v / hmax) * 100}%` })), h('span.v', num(v)))),
        ),
        h(
          'div.glass',
          h('div.kick', 'The Class'),
          h('div.ho-stat', h('span', 'Tree integrity'), h('b', `${f.integrity}%`)),
          h('div.ho-stat', h('span', 'Tungsten infusions'), h('b', num(f.totalTungsten))),
          h('div.ho-stat', h('span', 'Requests answered'), h('b', num(f.totalGiven))),
          h('div.ho-stat', h('span', 'Villagers'), h('b', String(ranked.length))),
          s.fell ? h('div.ho-stat', h('span', 'Leapt to safety'), h('b', `${ranked.filter((p) => p.leap === 'ok').length} / ${ranked.length}`)) : null,
        ),
      ),
      h(
        'div.ho-worth.glass',
        h('div.q', 'Was it worth it?'),
        h('div.ho-wbars', wb('yes', 'Yes'), wb('no', 'No'), wb('unsure', 'Not sure')),
        h('div.ho-saved', `${w.yes + w.no + w.unsure} of ${ranked.length} answered${s.worthOpen ? ' · vote on your device' : ''}`),
      ),
      h(
        'div.ho-endbar',
        s.worthOpen ? h('button.btn', { onclick: () => this.host.closeWorth() }, 'Close the vote & save') : null,
        h(`div.ho-saved${this.saved?.done ? '.ok' : ''}`, this.saved?.done ? (this.saved.remote ? '✓ Saved to the Hall of Fame' : '✓ Saved on this computer') : s.worthOpen ? '' : 'Saving…'),
        h('button.btn.ghost', { onclick: () => this.hd.onLeaderboard() }, 'Leaderboards'),
        h('button.btn.primary', { onclick: () => this.hd.onPlayAgain() }, 'New grove'),
        h('button.btn.ghost', { onclick: () => this.hd.onBack() }, 'Main menu'),
      ),
    );
  }

  // ------------------------------------------------------------------------------------------------ controls
  private renderControls() {
    const s = this.host.state;
    this.ctl.innerHTML = '';
    if (this.opts.compact) return;
    const b = (label: string, fn: () => void, cls = '.ghost') => h(`button.btn${cls}`, { onclick: fn }, label);
    const playing = s.phase !== 'lobby' && s.phase !== 'intro' && s.phase !== 'ended';
    this.ctl.append(
      ...[
      playing ? b(this.host.paused ? '▶ Resume' : '⏸ Pause', () => this.host.setPaused(!this.host.paused)) : null,
      playing ? b('⏭ Skip phase', () => this.host.skipPhase()) : null,
      playing ? b('⏹ End game', () => confirm('End the game now and show the results?') && this.host.endNow()) : null,
      b(this.names ? 'Names: on' : 'Names: off', () => {
        this.names = !this.names;
        this.hd.onToggleNames(this.names);
        this.renderControls();
      }),
      b('Villagers', () => this.openRoster()),
      b('⛶', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())),
      ].filter((x): x is HTMLElement => !!x),
    );
  }

  private openRoster() {
    const close = () => (this.modal.innerHTML = '');
    let editing = '';
    const viewRow = (p: PlayerRec) =>
      h(
        'div.ho-kickrow',
        h('span', { style: `color:${HOUSE_INFO[p.house].color}` }, p.name, p.online ? null : h('small', ' (away)')),
        h('button.btn.ghost', { onclick: () => ((editing = p.id), render()) }, 'Rename'),
        h('button.btn.ghost', { onclick: () => (this.host.kick(p.id), render()) }, 'Remove'),
      );
    const editRow = (p: PlayerRec) => {
      const input = h('input', { value: p.name, maxlength: 16, spellcheck: 'false', 'aria-label': `New name for ${p.name}` }) as HTMLInputElement;
      const commit = () => {
        this.host.rename(p.id, input.value);
        editing = '';
        render();
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') ((editing = ''), render());
      });
      setTimeout(() => (input.focus(), input.select()), 0);
      return h('div.ho-kickrow.edit', input, h('button.btn.primary', { onclick: commit }, 'Save'), h('button.btn.ghost', { onclick: () => ((editing = ''), render()) }, 'Cancel'));
    };
    const render = () => {
      this.modal.innerHTML = '';
      const list = this.host.ranked();
      this.modal.appendChild(
        h(
          'div.ho-modal',
          { onclick: (e: Event) => e.target === e.currentTarget && close() },
          h(
            'div.glass',
            h('div.kick', `Villagers · ${list.length}`),
            h('div.ho-kicklist', list.map((p) => (editing === p.id ? editRow(p) : viewRow(p)))),
            h('div.ho-kickhint', 'Rename fixes an unsuitable or confusing name on every screen (leave blank for a random forest name). Remove sends the phone back to the join screen.'),
            h('div', { style: 'text-align:right;margin-top:12px' }, h('button.btn', { onclick: close }, 'Close')),
          ),
        ),
      );
    };
    render();
  }

  // ------------------------------------------------------------------------------------------------ per frame
  private frame() {
    const s = this.host.state;
    if (s.phase === 'lobby' || s.phase === 'intro') return this.tickJoinPop(performance.now());
    if (s.phase === 'ended') return;
    const left = this.host.timeLeft();
    const day = this.hud.querySelector('.ho-day');
    if (day) {
      const lbl = s.phase === 'day' ? `Day ${s.day} of 5` : s.phase === 'council' ? `Night ${s.day} · Council` : s.phase === 'night' ? `Night ${s.day}` : 'The Fall';
      day.querySelector('.lbl')!.textContent = lbl;
      const c = day.querySelector('.clock') as HTMLElement;
      c.textContent = this.host.paused ? 'Paused' : clock(left);
      c.classList.toggle('hot', left < 6000 && (s.phase === 'day' || s.phase === 'council'));
      day.querySelector('.sub')!.textContent = `${this.host.onlineCount()} villagers · grove ${s.code}`;
      const sec = Math.ceil(left / 1000);
      if (sec !== this.lastTick) {
        this.lastTick = sec;
        if (sec <= 5 && sec > 0 && (s.phase === 'day' || s.phase === 'council') && !this.host.paused) this.sfx('countdown_tick', 0.5);
      }
    }
    const integ = this.hud.querySelector('.ho-integ');
    if (integ) {
      const v = Math.max(0, s.integrity);
      integ.querySelector('.pct')!.textContent = `${Math.ceil(v)}%`;
      const bar = integ.querySelector('.ho-bar') as HTMLElement;
      (bar.querySelector('i') as HTMLElement).style.width = `${v}%`;
      bar.className = `ho-bar ${v < 15 ? 'crit' : v < 45 ? 'low' : v < 75 ? 'mid' : ''}`;
      const st = integ.querySelector('.status')!;
      const label = integrityLabel(v);
      if (st.textContent !== label) st.textContent = label;
    }
    const now = performance.now();
    if (now - this.lastSlow > 450) {
      this.lastSlow = now;
      this.updateBoard();
      this.updateHouses();
      this.updateTags();
    }
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.el.remove();
  }
}
