// The Silver Festival with a class (src/festival/net.ts + src/together/fest.ts), over the LOCAL transport.
//   node sandbox/festival-class.mjs [--port 5193] [--games drums,toss,tug] [--n 3] [--q low]
// One projector and N students, each in its own window (so every page keeps running), all in one Chrome profile.
// The students go to the festival, meet at each booth, play a bot round, and the standings are compared.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const BASE = `http://localhost:${arg('port', 5193)}`, N = +arg('n', 3), Q = arg('q', 'low'), GAMES = arg('games', 'toss,tug,drums').split(',');
const OUT = 'shots/festival';
fs.mkdirSync(OUT, { recursive: true });
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const browser = await puppeteer.launch({ executablePath: exe, headless: 'new', protocolTimeout: 600000, defaultViewport: { width: 1280, height: 720 }, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-audio-output', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
const t0 = Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...a);
let failed = false;
const check = (ok, msg) => { log(ok ? 'PASS' : 'FAIL', msg); if (!ok) failed = true; };
const errors = new Set();
const windowPage = async (who) => {
  const cdp = await browser.target().createCDPSession();
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', newWindow: true, width: 1280, height: 720 });
  const t = await browser.waitForTarget((x) => x._targetId === targetId);
  const p = await t.page();
  await p.setViewport({ width: 1280, height: 720 });
  p.on('pageerror', (e) => errors.add(`[${who}] ${e.stack?.slice(0, 400) ?? e.message}`));
  p.on('console', (m) => { const x = m.text(); if (m.type() === 'error' && !/favicon|fonts\.g|WebGL|X4122/.test(x)) errors.add(`[${who}] ${x.slice(0, 300)}`); if (/\[festival\]|\[together\]/.test(x)) log(who, x.slice(0, 200)); });
  return p;
};
const boot = async (p, url) => { await p.goto(BASE + url, { waitUntil: 'domcontentloaded', timeout: 90000 }); await p.waitForSelector('#boot .gate.show', { timeout: 120000 }); await p.click('#begin'); };
const shot = async (p, n) => { await p.screenshot({ path: `${OUT}/${n}.png` }).catch((e) => log('shot failed', e.message)); };
try {
  const host = await windowPage('host');
  await boot(host, `/?host=story&transport=local&q=${Q}`);
  await host.waitForFunction(() => window.__tgHost?.code, { timeout: 60000, polling: 300 });
  const code = await host.evaluate(() => window.__tgHost.code);
  await host.evaluate(() => window.__tgHost.host.setOpts({ opening: false }));
  const names = ['Ava', 'Ben', 'Cai', 'Dee', 'Eli', 'Fen'].slice(0, N), st = [];
  for (let i = 0; i < N; i++) { const p = await windowPage(names[i]); await boot(p, `/?together=${code}&transport=local&name=${names[i]}&pid=fcl${i}&autojoin=1&q=${Q}`); st.push(p); }
  for (const p of st) await p.waitForSelector('.tg-jcard.lobby', { timeout: 60000 });
  log('everyone is in the class lobby');
  await host.evaluate(() => document.querySelector('[data-role="begin"]').click());
  for (const p of st) await p.waitForFunction(() => window.__story && window.__together?.layer, { timeout: 90000, polling: 500 });
  for (const p of st) await p.evaluate(() => window.__app.go('story', { chapter: 2, step: 'festival' }));
  for (const p of st) await p.waitForFunction(() => window.__fest?.arrived && window.__story?.player.control && window.__fest.net, { timeout: 120000, polling: 500 });
  check(true, 'all students are at the festival with the class connected');
  // a ring near the booths so they can see one another's lanterns
  for (const [i, p] of st.entries()) await p.evaluate((i) => { const s = window.__story, b = window.__fest.grove.anchors.booth.drums.play; s.player.teleport(b.pos.clone().add(b.pos.clone().set(i * 1.6 - 1.6, 0, 3.4)), b.yaw, true); s.player.snapCameraBehind(0.12); }, i);
  await sleep(6000);
  check((await st[0].evaluate(() => window.__fest.net.others())) === N - 1, 'Ava sees the others in the grove');
  await shot(st[0], 'cl-grove');
  for (const G of GAMES) {
    log('---', G);
    const t1 = Date.now();
    const toLobby = async (p, i) => {
      await p.evaluate((g) => { const s = window.__story, sp = window.__fest.grove.anchors.booth[g].play; s.player.teleport(sp.pos.clone(), sp.yaw, true); s.player.snapCameraBehind(0.16); }, G);
      await sleep(1200);
      for (let k = 0; k < 6 && !(await p.evaluate(() => window.__story.dlg.active)); k++) { await p.keyboard.press('KeyE'); await sleep(700); }
      for (let k = 0; k < 60; k++) {
        const c = await p.evaluate(() => [...document.querySelectorAll('.sx-choice:not(.faded):not(.picked)')].map((x) => x.textContent));
        if (c.length) { if (i === 1) { await sleep(400); await shot(p, `cl-${G}-choice`); log(names[i], c.join(' / ')); } const j = c.findIndex((x) => /classmates|Join /.test(x)); check(j >= 0, `${names[i]} is offered the class round`); await sleep(350); await p.keyboard.press('Digit' + (j + 1)); break; }
        await p.keyboard.press('KeyE'); await sleep(300);
      }
      await p.waitForSelector('.ff-lobby.show', { timeout: 15000 });
    };
    await toLobby(st[0], 0);
    await sleep(2200);
    if (N > 1) { await shot(st[1], `cl-${G}-invite`); await shot(st[0], `cl-${G}-alone`); }
    await Promise.all(st.slice(1).map((p, i) => toLobby(p, i + 1)));
    await st[0].waitForFunction((n) => document.querySelectorAll('.ff-lobby .seat.on').length === n, { timeout: 15000, polling: 200 }, N).catch(() => {});
    await sleep(700);
    await shot(st[0], `cl-${G}-lobby`);
    check((await st[0].evaluate(() => document.querySelectorAll('.ff-lobby .seat.on').length)) === N, `${N} seats are filled`);
    await st[0].keyboard.press('Enter');
    await Promise.all(st.map((p) => p.waitForFunction(() => document.querySelector('.ff-stage') && window.__game && !window.__game.stage.done, { timeout: 15000, polling: 100 })));
    const until = await Promise.all(st.map((p) => p.evaluate(() => [window.__game.stage.round.untilStart() + (performance.timeOrigin + performance.now()) / 1000, window.__game.stage.round.seed])));
    const spread = Math.max(...until.map((x) => x[0])) - Math.min(...until.map((x) => x[0]));
    check(spread < 0.25 && new Set(until.map((x) => x[1])).size === 1, `same seed and same start everywhere (spread ${(spread * 1000).toFixed(0)} ms)`);
    for (const [i, p] of st.entries()) await p.evaluate((G, ACC) => {
      const g = window.__game, plan = new Map(); let target = null;
      const tick = () => {
        if (g.stage.done) return;
        if (G === 'toss') { if (g.stage.time > 0 && g.hand && !target) { const s = g.solve(Math.random() < 0.2 ? 3 : Math.floor(Math.random() * 3)); target = { ...s, x: s.x + (Math.random() - 0.5) * (1 - ACC) * 3 }; g.aim(target.x); g.press(); } else if (target && g.power >= target.p) { g.release(); target = null; } }
        else { const b = g.clock.beat; for (const q of G === 'tug' ? g.heaves : g.notes) { if (q.state === 'held' && b >= q.beat + q.len + 0.1) g.letGo(); if (q.silver || q.state !== 'wait') continue; if (q.beat - b > 0.4) break; if (!plan.has(q)) plan.set(q, Math.random() < ACC ? q.beat + (Math.random() - 0.5) * 0.14 : 1e9); if (b >= plan.get(q)) { if (G === 'tug') { g.press(); if (!q.len) g.letGo(); } else g.strike(q.lane); plan.set(q, 1e9); } } }
        requestAnimationFrame(tick);
      }; tick();
    }, G, [0.95, 0.7, 0.85, 0.6, 0.9, 0.5][i]);
    await sleep(14000); await shot(st[0], `cl-${G}-play1`); await shot(st[1], `cl-${G}-play2`);
    await sleep(18000); await shot(st[0], `cl-${G}-play3`);
    if (G !== 'drums') await shot(host, `cl-${G}-host`);
    await Promise.all(st.map((p) => p.waitForFunction(() => document.querySelector('.m2-result.show'), { timeout: 70000, polling: 200 })));
    await sleep(2600); await shot(st[0], `cl-${G}-end1`); await shot(st[1], `cl-${G}-end2`);
    const boards = await Promise.all(st.map((p) => p.evaluate(() => [...document.querySelectorAll('.ff-board .row')].map((r) => r.innerText.replace(/\n/g, ' ')).join(' | '))));
    boards.forEach((b, i) => log(names[i], b));
    check(new Set(boards).size === 1, 'every device shows the same final standings');
    for (const p of st) await p.keyboard.press('Space');
    for (const p of st) { await p.waitForFunction(() => window.__story.dlg.active, { timeout: 9000 }).catch(() => {}); for (let k = 0; k < 10 && !(await p.evaluate(() => window.__story.player.control)); k++) { await p.keyboard.press('KeyE'); await sleep(350); } }
    check((await Promise.all(st.map((p) => p.evaluate(() => window.__story.player.control && !document.querySelector('.ff-stage') && !document.querySelector('.ff-lobby'))))).every(Boolean), 'everyone is back in the fair');
    log(G, 'took', ((Date.now() - t1) / 1000).toFixed(0), 's');
    await sleep(1500);
  }
  log('feed:', (await host.evaluate(() => window.__tgHost.host.state.feed.map((f) => f.text))).slice(-9).join('  /  '));
} catch (e) { log('ERROR', e.stack); failed = true; } finally {
  for (const e of [...errors].slice(0, 20)) console.log(e);
  await browser.close();
  console.log(failed ? 'RESULT: FAIL' : 'RESULT: OK');
  process.exit(failed ? 1 : 0);
}
