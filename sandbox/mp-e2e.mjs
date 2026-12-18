// Class Mode end-to-end test over the LOCAL (BroadcastChannel) transport — never touches Supabase.
//   node sandbox/mp-e2e.mjs [players=2] [--greedy] [--refresh] [--port 5178] [--noshots]
//   --refresh also reloads the projector on day 3 and checks the grove resumes (slow: the 3D world rebuilds).
// Opens 1 projector (1280×720) + N phones (390×844) in one Chrome profile, plays a full fast-forwarded game
// (?fast=1 → 5× timers), votes through the real phone UI, screenshots every phase into shots/mp/, and asserts.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const args = process.argv.slice(2);
const N = Number(args.find((a) => /^\d+$/.test(a)) ?? 2);
const GREEDY = args.includes('--greedy');
const SHOTS = !args.includes('--noshots');
const REFRESH = args.includes('--refresh');
const portIdx = args.indexOf('--port');
const BASE = `http://localhost:${portIdx >= 0 ? args[portIdx + 1] : 5178}`;
const OUT = 'shots/mp';
const tag = GREEDY ? 'greedy' : 'calm';
fs.mkdirSync(OUT, { recursive: true });

const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const browser = await puppeteer.launch({
  executablePath: exe,
  headless: 'new',
  protocolTimeout: 600000,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const watch = (page, who) => {
  page.on('pageerror', (e) => errors.push(`[${who}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|fonts\.g/.test(m.text())) errors.push(`[${who}] console.error: ${m.text().slice(0, 200)}`);
  });
};
// background tabs don't advance CSS transitions/rAF: bring the page forward so the capture shows the settled UI
const shot = async (page, name) => {
  if (!SHOTS) return;
  await page.bringToFront().catch(() => {});
  await sleep(700);
  await page.screenshot({ path: `${OUT}/${tag}-${name}.png` }).catch(() => {});
};

let failed = false;
const check = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failed = true;
};

try {
  // ---------------------------------------------------------------- projector
  const host = await browser.newPage();
  watch(host, 'host');
  await host.setViewport({ width: 1280, height: 720 });
  await host.goto(`${BASE}/?host&transport=local&fast=1`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await host.waitForSelector('#boot .gate.show', { timeout: 120000 });
  await host.click('#begin');
  await host.waitForFunction(() => window.__mpHost?.code, { timeout: 60000, polling: 300 });
  const code = await host.evaluate(() => window.__mpHost.code);
  console.log('room code', code);

  // ---------------------------------------------------------------- phones
  const names = ['Ava', 'Ben', 'Chloe', 'Dev', 'Ema', 'Finn'];
  const phones = [];
  for (let i = 0; i < N; i++) {
    const p = await browser.newPage();
    watch(p, names[i]);
    await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await p.goto(`${BASE}/?join=${code}&transport=local&fast=1&name=${names[i]}&pid=e2e${i}&autojoin=1`, { waitUntil: 'domcontentloaded' });
    phones.push(p);
  }
  for (const p of phones)
    await p.waitForFunction(() => window.__mpJoin?.state().status === 'joined', { timeout: 20000, polling: 300 }).catch(async (e) => {
      console.log('phone state:', await p.evaluate(() => JSON.stringify({ st: window.__mpJoin?.state(), url: location.href, txt: document.body.innerText.slice(0, 200) })));
      throw e;
    });
  const roster = await host.evaluate(() => window.__mpHost.host.activePlayers().map((p) => `${p.name}:${p.house}`));
  check(roster.length === N, `all ${N} phones joined the roster (${roster.join(', ')})`);
  const houses = new Set(roster.map((r) => r.split(':')[1]));
  check(houses.size === Math.min(3, N), 'houses auto-balanced');
  await sleep(1500);
  await shot(host, 'host-lobby');
  await shot(phones[0], 'phone-lobby');

  // refresh a phone in the lobby → must re-join with the same id, not duplicate
  await phones[1].reload({ waitUntil: 'domcontentloaded' });
  await phones[1].waitForFunction(() => window.__mpJoin?.state().status === 'joined', { timeout: 20000, polling: 300 });
  check((await host.evaluate(() => window.__mpHost.host.activePlayers().length)) === N, 'phone refresh re-joins without duplicating');

  // ---------------------------------------------------------------- play
  await host.evaluate(() => document.querySelector('.ho-startbar .btn.primary')?.click());
  const seen = new Set();
  let lastPhase = '';
  const t0 = Date.now();
  let refreshedHost = false;
  let lateDone = false;
  while (Date.now() - t0 < 240000) {
    const st = await host.evaluate(() => {
      const h = window.__mpHost?.host;
      if (!h) return null;
      return { phase: h.state.phase, day: h.state.day, integ: h.state.integrity, worthOpen: h.state.worthOpen, saved: h.state.saved, avail: h.state.avail, legal: h.state.legal, vote: h.state.vote };
    });
    if (!st) {
      // the projector reloaded (dev-server HMR or a teacher pressing F5): click through the boot gate again
      await host.evaluate(() => document.querySelector('#boot .gate.show #begin')?.click()).catch(() => {});
      await sleep(500);
      continue;
    }
    const key = `${st.phase}-${st.day}`;
    if (key !== lastPhase) {
      lastPhase = key;
      console.log(`phase ${key}  integrity ${st.integ.toFixed(1)}  tungsten ${st.avail ? (st.legal ? 'legal' : 'smuggled') : 'none'}`);
    }
    if (st.phase === 'day') {
      for (let i = 0; i < phones.length; i++) {
        const infuse = st.avail && (GREEDY ? i === 0 || Math.random() < 0.5 : i === 0 && Math.random() < 0.1);
        await phones[i].evaluate((o) => window.__mpJoin.sim(o), { score: 15 + Math.round(Math.random() * 20), infuse });
      }
      if (!seen.has(key) && Date.now() % 3 === 0) {
        seen.add(key);
        if (st.day === 2 || st.day === 4) {
          await sleep(800);
          await shot(host, `host-day${st.day}`);
          await shot(phones[0], `phone-day${st.day}`);
        }
      }
      // a late arrival on a small phone (with a name that is already taken) must land straight in the current day
      if (st.day === 2 && !lateDone) {
        lateDone = true;
        const late = await browser.newPage();
        watch(late, 'Late');
        await late.setViewport({ width: 360, height: 740, isMobile: true, hasTouch: true });
        await late.goto(`${BASE}/?join=${code}&transport=local&fast=1&name=${names[0]}&pid=e2eLate&autojoin=1`, { waitUntil: 'domcontentloaded' });
        await late.waitForFunction(() => window.__mpJoin?.state().status === 'joined' && window.__mpJoin.state().phase, { timeout: 20000, polling: 300 });
        const ls = await late.evaluate(() => window.__mpJoin.state());
        check(ls.phase === 'day' && ls.day === 2, `late joiner lands in the current phase (${ls.phase} ${ls.day})`);
        const lname = await host.evaluate(() => window.__mpHost.host.activePlayers().find((p) => p.id === 'e2eLate')?.name);
        check(lname === `${names[0]} 2`, `duplicate name de-duplicated (${lname})`);
        await host.evaluate(() => window.__mpHost.host.rename('e2eLate', 'Latecomer'));
        const renamed = await late
          .waitForFunction(() => document.querySelector('.pv-who span')?.textContent === 'Latecomer', { timeout: 8000, polling: 300 })
          .then(() => true, () => false);
        check(renamed, 'presenter rename reaches the phone');
        await shot(late, 'phone-late-360');
        phones.push(late);
      }
      // refresh the projector once mid-game → must resume the same grove
      if (REFRESH && st.day === 3 && !refreshedHost) {
        refreshedHost = true;
        await host.reload({ waitUntil: 'domcontentloaded' });
        await host.waitForSelector('#boot .gate.show', { timeout: 120000 });
        await host.click('#begin');
        await host.waitForFunction(() => window.__mpHost?.code, { timeout: 60000, polling: 300 });
        check((await host.evaluate(() => window.__mpHost.code)) === code, 'refreshed projector resumed the same room code');
        check((await host.evaluate(() => window.__mpHost.host.activePlayers().length)) === phones.length, 'refreshed projector kept the roster');
        // mimic the lead's wiring for the intro when testing: nothing to do here
      }
    } else if (st.phase === 'council' && st.vote?.open) {
      for (let i = 0; i < phones.length; i++) {
        const choice = GREEDY ? 'yes' : i % 2 === 0 ? (st.day === 2 ? 'yes' : 'no') : 'no';
        await phones[i].evaluate((c) => document.querySelector(`.pv-vote.${c}`)?.click(), choice);
      }
      if (!seen.has(key)) {
        seen.add(key);
        await sleep(250);
        await shot(host, `host-council${st.day}`);
        await shot(phones[0], `phone-council${st.day}`);
      }
    } else if (st.phase === 'night') {
      if (!seen.has(key)) {
        seen.add(key);
        await sleep(300);
        await shot(host, `host-night${st.day}`);
        if (st.day === 1) await shot(phones[1], `phone-night${st.day}`);
      }
    } else if (st.phase === 'collapse') {
      if (!seen.has(key)) {
        seen.add(key);
        await sleep(2500);
        await shot(host, 'host-collapse');
        await shot(phones[0], 'phone-collapse');
      }
    } else if (st.phase === 'ended') {
      if (!seen.has('ended')) {
        seen.add('ended');
        await sleep(1200);
        await shot(phones[0], 'phone-end');
        const answers = ['yes', 'no', 'unsure'];
        for (let i = 0; i < phones.length; i++) await phones[i].evaluate((c) => document.querySelector(`.pv-worth.${c}`)?.click(), answers[i % 3]);
        await sleep(1200);
        await shot(host, 'host-end');
        await shot(phones[0], 'phone-end-voted');
      }
      if (st.saved) break;
    }
    await sleep(350);
  }

  // ---------------------------------------------------------------- assertions
  const fin = await host.evaluate(() => {
    const h = window.__mpHost.host;
    return { s: h.state, players: h.activePlayers().map((p) => ({ name: p.name, inf: p.infApplied, base: h.base(p), leap: p.leap })) };
  });
  const f = fin.s.final;
  check(fin.s.phase === 'ended', 'game reached the end');
  check(!!f, 'final results computed');
  check(fin.s.votesDone.length >= (fin.s.fell ? 1 : 3), `council votes resolved (${fin.s.votesDone.map((v) => `${v.id}:${v.result}`).join(', ')})`);
  check(f && Object.keys(f.scores).length === phones.length, 'every player has a final score');
  check(f && f.worth.yes + f.worth.no + f.worth.unsure === phones.length, `"Was it worth it?" counted all ${phones.length} answers`);
  check(fin.s.saved, 'run saved (local fallback)');
  if (GREEDY) check(fin.s.fell, 'greedy class collapsed the tree');
  else check(!fin.s.fell, 'calm class kept the tree standing');
  if (fin.s.fell) check(fin.players.every((p) => p.leap), 'every phone ran the LEAP');
  const phoneEnd = await phones[0].evaluate(() => window.__mpJoin.state());
  check(phoneEnd.phase === 'ended' && phoneEnd.rank > 0, `phone sees the end (rank #${phoneEnd.rank})`);
  console.log('players', JSON.stringify(fin.players));
  console.log('final integrity', f?.integrity, 'stood', f?.stood);
  const saved = await host.evaluate(() => JSON.parse(localStorage.getItem('wtr_lb_runs') || '[]').length);
  check(saved > 0, `local hall of fame has ${saved} run(s)`);
} catch (e) {
  failed = true;
  console.error('E2E ERROR', e);
} finally {
  const uniq = [...new Set(errors)];
  console.log(uniq.length ? `\n${uniq.length} page error(s):\n` + uniq.slice(0, 25).join('\n') : '\nno page errors');
  await browser.close();
  console.log(failed ? '\nE2E FAILED' : '\nE2E PASSED');
  process.exit(failed ? 1 : 0);
}
