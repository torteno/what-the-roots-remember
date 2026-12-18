// LEADERBOARDS — Top Cultivators · Class Hall of Fame · "Was it worth it?" (Supabase, or this device's records).
import type { Screen } from '../app';
import { app } from '../app';
import { h } from '../ui/dom';
import { fetchClassHallOfFame, fetchTopPlayers, fetchVoteTotals, type Tally } from './leaderboard';
import { HOUSE_INFO } from './protocol';
import './board.css';

type Tab = 'players' | 'classes' | 'worth';
const num = (n: number) => Math.round(n).toLocaleString('en-US');
const date = (s?: string) => (s ? new Date(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');

export default class LeaderboardScreen implements Screen {
  private body!: HTMLElement;
  private note!: HTMLElement;
  private tabs: Record<Tab, HTMLElement> = {} as any;
  private tab: Tab = 'players';
  private req = 0;
  /** runs to light up: a class's room code (projector → leaderboard) or a solo player's name */
  private hl: { code: string; name?: string; since: number } | null = null;
  private isMine(code: string, at?: string, name?: string) {
    const hl = this.hl;
    if (!hl || code !== hl.code) return false;
    if (hl.name && name !== hl.name) return false;
    return !at || Date.parse(at) >= hl.since;
  }
  private onKey = (e: KeyboardEvent) => e.key === 'Escape' && app.go('menu');

  mount(root: HTMLElement, params: Record<string, any> = {}) {
    const hl = params.highlight;
    this.hl = hl && typeof hl.code === 'string' ? { code: hl.code, name: typeof hl.name === 'string' ? hl.name : undefined, since: Number(hl.since) || 0 } : null;
    const mk = (t: Tab, label: string) => (this.tabs[t] = h('button.lb-tab', { onclick: () => this.show(t) }, label));
    this.body = h('div.lb-body.scroll');
    this.note = h('div.lb-note');
    root.appendChild(
      h(
        'div.lb',
        h(
          'div.lb-panel',
          h('div.lb-head', h('button.btn.ghost', { onclick: () => app.go('menu') }, '← Back'), h('div', h('div.lb-kick', 'What the Roots Remember'), h('h1', 'Leaderboards'))),
          h('div.lb-tabs', mk('players', 'Top Cultivators'), mk('classes', 'Class Hall of Fame'), mk('worth', '“Was it worth it?”')),
          this.body,
          this.note,
        ),
      ),
    );
    window.addEventListener('keydown', this.onKey);
    this.show((['players', 'classes', 'worth'] as Tab[]).includes(params.tab) ? params.tab : 'players');
  }

  private async show(t: Tab) {
    this.tab = t;
    for (const [k, el] of Object.entries(this.tabs)) el.classList.toggle('on', k === t);
    const id = ++this.req;
    this.body.innerHTML = '';
    this.body.appendChild(h('div.lb-empty', 'Listening to the roots…'));
    let remote = false;
    let content: HTMLElement;
    if (t === 'players') {
      const r = await fetchTopPlayers(30);
      remote = r.remote;
      const mineRows = r.rows.map((p) => this.isMine(p.room_code, p.created_at, p.player_name));
      const nMine = mineRows.filter(Boolean).length;
      const podium = r.rows.slice(0, 3).map((p, i) => {
        const hs = HOUSE_INFO[p.house as keyof typeof HOUSE_INFO] ?? HOUSE_INFO.violet;
        return h(
          `div.lb-medal.m${i + 1}${mineRows[i] ? '.mine' : ''}`,
          { style: `--hc:${hs.color};--i:${i}` },
          h('div.disc', String(i + 1)),
          h('div.nm', p.player_name),
          h('span.lb-house', { style: `--hc:${hs.color}` }, h('i'), hs.short),
          h('div.sc', num(p.score)),
        );
      });
      content = r.rows.length
        ? h(
            'div',
            this.hl ? h('div.lb-banner', nMine ? (this.hl.name ? `Your run is on the board — #${mineRows.indexOf(true) + 1}` : `${nMine} of your class made the top ${r.rows.length}`) : this.hl.name ? 'Your run didn’t make the top 30 this time.' : 'Nobody from this grove made the top 30 — yet.') : null,
            h('div.lb-podium', [podium[1], podium[0], podium[2]].filter(Boolean)),
            h(
            'table.lb-table',
            h('thead', h('tr', h('th', '#'), h('th', 'Cultivator'), h('th', 'House'), h('th.r', 'Score'), h('th.r', 'Tungsten'), h('th.r', 'Requests'), h('th', 'Ending'), h('th.r', 'When'))),
            h(
              'tbody',
              r.rows.map((p, i) => {
                const hs = HOUSE_INFO[p.house as keyof typeof HOUSE_INFO] ?? HOUSE_INFO.violet;
                return h(
                  `tr${i < 3 ? '.top' : ''}${mineRows[i] ? '.mine' : ''}`,
                  { style: `--i:${Math.min(i, 20)}` },
                  h('td.rank', String(i + 1)),
                  h('td.name', p.player_name),
                  h('td', h('span.lb-house', { style: `--hc:${hs.color}` }, h('i'), hs.short)),
                  h('td.r.score', num(p.score)),
                  h('td.r', p.tungsten_used ? `⚗ ${p.tungsten_used}` : '—'),
                  h('td.r', String(p.flowers_given)),
                  h('td', h(`span.lb-end.${/fell/.test(p.ending) ? 'fell' : 'stood'}`, /fell/.test(p.ending) ? (p.leapt ? 'Fell · leapt' : 'Fell') : 'Stood'), /solo/.test(p.ending) ? h('small', ' solo') : null),
                  h('td.r.muted', date(p.created_at)),
                );
              }),
            ),
          ),
          )
        : h('div.lb-empty', 'No cultivators yet. Host a Grove or play Solo Grove to plant the first name.');
    } else if (t === 'classes') {
      const r = await fetchClassHallOfFame(20);
      remote = r.remote;
      const mineIdx = r.rows.findIndex((c) => this.isMine(c.room_code, c.created_at));
      content = r.rows.length
        ? h(
            'div',
            this.hl && !this.hl.name
              ? h('div.lb-banner', mineIdx >= 0 ? `Your class is #${mineIdx + 1} in the Hall of Fame` : 'Your class isn’t in the top 20 yet — the Hall of Fame ranks by total score.')
              : null,
            h(
            'div.lb-classes',
            r.rows.map((c, i) => {
              const wt = Math.max(1, c.worth_yes + c.worth_no + c.worth_unsure);
              return h(
                `div.lb-class.${c.tree_survived ? 'stood' : 'fell'}${i === mineIdx ? '.mine' : ''}`,
                { style: `--i:${Math.min(i, 20)}` },
                h('div.rank', String(i + 1)),
                h('div.main', h('div.nm', c.class_name || `Grove ${c.room_code}`, i === mineIdx ? h('span.lb-you', 'your class') : null), h('div.muted', `${c.players} villagers · ${date(c.created_at)} · code ${c.room_code}`)),
                h('div.out', h('b', c.tree_survived ? 'The Tree Stood' : 'The Tree Fell'), h('small', `${c.tree_integrity}% integrity`)),
                h('div.sc', num(c.total_score), h('small', 'total')),
                h('div.w', h('div.wbar', h('i.y', { style: `width:${(c.worth_yes / wt) * 100}%` }), h('i.n', { style: `width:${(c.worth_no / wt) * 100}%` }), h('i.u', { style: `width:${(c.worth_unsure / wt) * 100}%` })), h('small', `worth it? ${c.worth_yes} yes · ${c.worth_no} no · ${c.worth_unsure} unsure`)),
              );
            }),
          ),
          )
        : h('div.lb-empty', 'No class has gathered around the Mother Tree yet.');
    } else {
      const r = await fetchVoteTotals();
      remote = r.remote;
      const v = r.rows;
      const block = (title: string, t: Tally | undefined, big = false) => {
        const tt = t ?? { yes: 0, no: 0, unsure: 0 };
        const tot = tt.yes + tt.no + tt.unsure;
        const pct = (n: number) => (tot ? Math.round((n / tot) * 100) : 0);
        return h(
          `div.lb-worth${big ? '.big' : ''}`,
          h('div.lb-kick', title),
          (['yes', 'no', 'unsure'] as const).map((k) =>
            h(`div.lb-wrow.${k}`, h('span', k === 'unsure' ? 'Not sure' : k === 'yes' ? 'Yes' : 'No'), h('div.bar', h('i', { style: `width:${pct(tt[k])}%` })), h('b', `${pct(tt[k])}%`)),
          ),
          h('small', `${num(tot)} answer${tot === 1 ? '' : 's'}`),
        );
      };
      content = h(
        'div',
        h('p.lb-q', 'Was the world left better than it started — or was our idea of success misguided? There is no right answer.'),
        block('Everyone', v.all, true),
        h(
          'div.lb-worthgrid',
          block('After the story', v.bySource.story),
          block('After a class Grove', v.bySource.class),
          block('After Solo Grove', v.bySource.solo),
          block('When the tree stood', v.byEnding.stood),
          block('When the tree fell', v.byEnding.fell),
        ),
      );
    }
    if (id !== this.req) return;
    this.body.innerHTML = '';
    this.body.appendChild(content);
    // bring the highlighted run into view
    const mine = this.body.querySelector<HTMLElement>('tr.mine, .lb-class.mine');
    if (mine)
      setTimeout(() => {
        const b = this.body.getBoundingClientRect(), r = mine.getBoundingClientRect();
        if (r.top < b.top || r.bottom > b.bottom) mine.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 450);
    this.note.textContent = remote ? 'Live from the shared Hall of Fame' : 'Showing results saved on this device';
  }

  unmount() {
    window.removeEventListener('keydown', this.onKey);
    this.req++;
  }
}
