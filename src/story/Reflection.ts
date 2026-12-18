import * as THREE from 'three';
// Reflection screen: stats + "Was it worth it?" [Yes] [No] [I'm not sure] → stored (leaderboard module if present,
// else local) → totals shown → resolves (runtime then routes to the credits).
import { audio } from '../audio';
import { input } from '../core/input';
import { save } from '../core/save';
import { h, sleep } from '../ui/dom';
import { fade, letterbox, objective, prompt, subtitles } from '../ui/overlay';
import type { Story } from './runtime';
import { CHAPTERS, recordChoice, storyState } from './state';

type Vote = 'yes' | 'no' | 'unsure';
const LABELS: Record<Vote, string> = { yes: 'Yes', no: 'No', unsure: 'I’m not sure' };
const LOCAL_KEY = 'wtr_votes_local_v1';
const lbModules = import.meta.glob('../multiplayer/leaderboard.ts');

interface Totals {
  yes: number;
  no: number;
  unsure: number;
}

async function leaderboard(): Promise<any | null> {
  const loader = lbModules['../multiplayer/leaderboard.ts'];
  if (!loader) return null;
  try {
    return await loader();
  } catch (e) {
    console.warn('[story] leaderboard module failed', e);
    return null;
  }
}

function localTotals(): Totals {
  try {
    return { yes: 0, no: 0, unsure: 0, ...JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '{}') };
  } catch {
    return { yes: 0, no: 0, unsure: 0 };
  }
}

async function castVote(choice: Vote, ending: string): Promise<{ totals: Totals; global: boolean }> {
  const local = localTotals();
  local[choice]++;
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(local));
  } catch {
    /* ignore */
  }
  const lb = await leaderboard();
  if (lb && typeof lb.saveVote === 'function') {
    try {
      await Promise.race([lb.saveVote({ source: 'story', choice, ending, tungsten_used: save.stats.tungstenUsed }), sleep(4000)]);
    } catch (e) {
      console.warn('[story] saveVote failed', e);
    }
    if (typeof lb.fetchVoteTotals === 'function') {
      try {
        const t = await Promise.race([lb.fetchVoteTotals(), sleep(4000).then(() => null)]);
        if (t && typeof t === 'object') {
          const norm = normaliseTotals(t);
          if (norm.yes + norm.no + norm.unsure > 0) return { totals: norm, global: true };
        }
      } catch (e) {
        console.warn('[story] fetchVoteTotals failed', e);
      }
    }
  }
  return { totals: local, global: false };
}

function normaliseTotals(t: any): Totals {
  const pickN = (...keys: string[]) => {
    for (const k of keys) if (typeof t?.[k] === 'number') return t[k];
    return 0;
  };
  if (Array.isArray(t)) {
    const out: Totals = { yes: 0, no: 0, unsure: 0 };
    for (const r of t) {
      const c = String(r.choice ?? r.vote ?? '') as Vote;
      if (c in out) out[c] += Number(r.count ?? r.total ?? 1);
    }
    return out;
  }
  return { yes: pickN('yes', 'Yes'), no: pickN('no', 'No'), unsure: pickN('unsure', 'not_sure', 'notSure') };
}

export async function runReflection(s: Story, ending: 'fall' | 'restraint') {
  s.setControl(false);
  input.exitPointerLock();
  s.hud.setVisible(false);
  objective.set(null);
  prompt.hide();
  subtitles.clear();
  letterbox.show(false);
  // a quiet wide shot behind the panel: the Mother Tree (standing, or fallen) from the edge of the village
  try {
    const from = s.A('villageView', new THREE.Vector3(-58, 30, 62));
    const look = ending === 'fall' ? new THREE.Vector3(30, 6, -18) : new THREE.Vector3(0, 30, 0);
    s.dir.take();
    s.dir.cut({ pos: from, look, fov: 48 });
    void s.dir.move({ pos: from.clone().add(new THREE.Vector3(6, -3, -4)), look, fov: 44 }, 60, 'sine.inOut');
  } catch {
    /* keep the last camera */
  }
  const st = save.stats;
  const days = CHAPTERS[Math.min(s.chapterIndex, CHAPTERS.length - 1)].day;
  const el = h('div.sx-reflect');
  const stat = (label: string, value: string | number, cls = '') => h(`div.sx-stat${cls}`, h('b', String(value)), h('span', label));
  const stats = [
    stat('Days in the village', days),
    stat('Flowers grown', st.flowersGrown),
    stat('Tungsten used', st.tungstenUsed, '.silver'),
    stat('Villagers helped', st.villagersHelped),
    stat('Heart episodes', st.heartEpisodes),
    stat('Times you held back', st.restraint, '.green'),
  ];
  const prosp = ending === 'restraint' ? Math.min(storyState.prosperity, 30) : storyState.prosperity;
  const forest = ending === 'restraint' ? Math.max(storyState.forest, 70) : storyState.forest;
  const vs = h('div.sx-vs',
    h('div.sx-bar.prosperity', h('div.sx-bar-label', 'Village Prosperity', h('span.sx-bar-val', String(Math.round(prosp)))), h('div.sx-bar-track', h('i', { style: 'width:0' }))),
    h('div.sx-bar.forest', h('div.sx-bar-label', 'Forest', h('span.sx-bar-val', String(Math.round(forest)))), h('div.sx-bar-track', h('i', { style: 'width:0' }))),
  );
  const question = h('div.sx-question', 'Was it worth it?');
  const results = h('div.sx-results');
  const vote = h('div.sx-vote');
  const title = ending === 'fall' ? 'The Tree Fell' : 'Some Things Grow Slowly';
  const line = ending === 'fall'
    ? 'The village has brighter flowers than ever before. The Mother Tree is gone.'
    : 'The Mother Tree still stands. Your heart is still weak. The village still waits.';
  el.append(h('div.sx-reflect-inner',
    h('div.sx-reflect-kicker', 'Reflection'),
    h('div.sx-reflect-ending', title),
    h('div.sx-reflect-line', line),
    h('div.sx-stats', ...stats),
    vs,
    question,
    vote,
    results,
  ));
  s.root.appendChild(el);
  await fade.to(0, 900);
  requestAnimationFrame(() => el.classList.add('show'));
  await sleep(900);
  for (const x of stats) {
    x.classList.add('show');
    audio.sfx('ui_hover', { volume: 0.2 });
    await sleep(160);
  }
  const fills = vs.querySelectorAll<HTMLElement>('.sx-bar-track i');
  fills[0].style.width = `${prosp}%`;
  fills[1].style.width = `${forest}%`;
  await sleep(1200);
  s.codex('theme');
  question.classList.add('show');
  audio.sfx('title_hit', { volume: 0.4 });

  const choice = await new Promise<Vote>((resolve) => {
    const mk = (v: Vote) => h('button.btn.big.ghost', { onclick: () => resolve(v), onmouseenter: () => audio.sfx('ui_hover', { volume: 0.25 }) }, LABELS[v]);
    vote.append(mk('yes'), mk('no'), mk('unsure'));
    vote.classList.add('show');
  });
  audio.sfx('vote_cast', { volume: 0.8 });
  recordChoice('worth_it', choice);
  vote.querySelectorAll('button').forEach((b) => ((b as HTMLButtonElement).disabled = true));
  results.append(h('div.sx-res-note', 'Counting the village’s answers…'));
  const { totals, global } = await castVote(choice, ending);
  const sum = Math.max(1, totals.yes + totals.no + totals.unsure);
  const rows = (['yes', 'no', 'unsure'] as Vote[]).map((v) => {
    const pct = Math.round((totals[v] / sum) * 100);
    const i = h('i');
    const row = h(`div.sx-res-row${v === choice ? '.mine' : ''}`, h('div.lbl', h('span', LABELS[v] + (v === choice ? '  (you)' : '')), h('b', `${pct}%`)), h('div.trk', i));
    requestAnimationFrame(() => requestAnimationFrame(() => (i.style.width = `${pct}%`)));
    return row;
  });
  results.replaceChildren(...rows, h('div.sx-res-note', global ? `${sum} answers from everyone who has played` : `${sum} answer${sum === 1 ? '' : 's'} on this device`));
  await sleep(1200);
  const cont = await new Promise<void>((resolve) => {
    results.append(h('div', { style: 'margin-top:26px;text-align:center' },
      h('p.t-story.t-muted', { style: 'font-style:italic;margin-bottom:18px' }, 'There is no right answer. Only the one you give.'),
      h('button.btn.primary.big', { onclick: () => resolve() }, 'Continue')));
  });
  void cont;
  audio.sfx('ui_confirm', { volume: 0.6 });
  await fade.to(1, 1200);
  el.remove();
}
