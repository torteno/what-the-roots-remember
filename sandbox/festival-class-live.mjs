// A class at the festival on a finished build: no dev-only handles (__fest, __game), only the page, the keyboard and the mouse.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('base', 'https://what-the-roots-remember.vercel.app'), N = +arg('n', 3), GAMES = arg('games', 'drums,toss,tug').split(',');
fs.mkdirSync('shots/festival', { recursive: true });
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const browser = await puppeteer.launch({ executablePath: exe, headless: 'new', protocolTimeout: 600000, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
const t0 = Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...a);
let failed = false;
const check = (ok, msg) => { log(ok ? 'PASS' : 'FAIL', msg); if (!ok) failed = true; };
const errors = new Set(), names = ['Ava', 'Ben', 'Cai', 'Dee'].slice(0, N), st = [];
const windowPage = async (who) => {
  const cdp = await browser.target().createCDPSession();
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', newWindow: true, width: 1280, height: 720 });
  const p = await (await browser.waitForTarget((x) => x._targetId === targetId)).page();
  await p.setViewport({ width: 1280, height: 720 });
  p.on('pageerror', (e) => errors.add(`[${who}] ${e.stack?.slice(0, 400) ?? e.message}`));
  p.on('console', (m) => { const x = m.text(); if (m.type() === 'error' && !/favicon|fonts\.g|WebGL|X4122/.test(x)) errors.add(`[${who}] ${x.slice(0, 300)}`); });
  return p;
};
const boot = async (p, url) => { await p.goto(BASE + url, { waitUntil: 'domcontentloaded', timeout: 90000 }); await p.waitForSelector('#boot .gate.show', { timeout: 120000 }); await p.click('#begin'); };
const shot = (p, n) => p.screenshot({ path: `shots/festival/${n}.png` }).catch((e) => log('shot failed', e.message));
try {
  const host = await windowPage('host');
  await boot(host, '/?host=story&transport=local&q=low');
  await host.waitForFunction(() => window.__tgHost?.code, { timeout: 60000, polling: 300 });
  const code = await host.evaluate(() => window.__tgHost.code);
  await host.evaluate(() => window.__tgHost.host.setOpts({ opening: false }));
  for (let i = 0; i < N; i++) { const p = await windowPage(names[i]); await boot(p, `/?together=${code}&transport=local&name=${names[i]}&pid=lcl${i}&autojoin=1&q=low`); st.push(p); }
  for (const p of st) await p.waitForSelector('.tg-jcard.lobby', { timeout: 60000 });
  await host.evaluate(() => document.querySelector('[data-role="begin"]').click());
  for (const p of st) await p.waitForFunction(() => window.__story && window.__together?.layer, { timeout: 90000, polling: 500 });
  for (const p of st) await p.evaluate(() => window.__app.go('story', { chapter: 2, step: 'festival' }));
  for (const p of st) await p.waitForFunction(() => window.__story?.player.control && window.__story.interact.has('fest_booth_toss'), { timeout: 120000, polling: 500 });
  check(true, 'all students are at the festival');
  await sleep(5000);
  for (const G of GAMES) {
    log('---', G);
    const join = async (p, i) => {
      await p.evaluate((g) => { const s = window.__story, it = s.interact.items.get('fest_booth_' + g), q = (typeof it.pos === 'function' ? it.pos() : it.pos).clone(); s.player.teleport(q, 2, true); }, G);
      await sleep(1200);
      for (let k = 0; k < 6 && !(await p.evaluate(() => window.__story.dlg.active)); k++) { await p.keyboard.press('KeyE'); await sleep(700); }
      for (let k = 0; k < 60; k++) {
        const c = await p.evaluate(() => [...document.querySelectorAll('.sx-choice:not(.faded):not(.picked)')].map((x) => x.textContent));
        if (c.length) { const j = c.findIndex((x) => /classmates|Join /.test(x)); check(j >= 0, `${names[i]} is offered the class round (${c[Math.max(0, j)]})`); await sleep(350); await p.keyboard.press('Digit' + (j + 1)); break; }
        await p.keyboard.press('KeyE'); await sleep(300);
      }
      await p.waitForSelector('.ff-lobby.show', { timeout: 15000 });
    };
    await join(st[0], 0); await sleep(1500);
    await Promise.all(st.slice(1).map((p, i) => join(p, i + 1)));
    await st[0].waitForFunction((n) => document.querySelectorAll('.ff-lobby .seat.on').length === n, { timeout: 15000, polling: 200 }, N).catch(() => {});
    check((await st[0].evaluate(() => document.querySelectorAll('.ff-lobby .seat.on').length)) === N, `${N} seats are filled`);
    if (G === GAMES[0]) await st[0].keyboard.press('Enter'); // the other rounds start by themselves, on the 15 s countdown
    await Promise.all(st.map((p) => p.waitForSelector('.ff-stage.playing', { timeout: 25000 })));
    // play by hand until the results appear: different rhythms, so the scores differ
    let over = false, pics = 0;
    const finish = Promise.all(st.map((p) => p.waitForFunction(() => document.querySelector('.m2-result.show'), { timeout: 110000, polling: 200 }))).then(() => (over = true));
    await Promise.all([finish, ...st.map(async (p, i) => {
      for (let k = 0; !over && !(await p.evaluate(() => !!document.querySelector('.m2-result.show'))); k++) {
        if (G === 'toss') { await p.mouse.move(470 + ((k + i) % 3) * 90, 300); await p.mouse.down(); await sleep(440 + ((k * 70 + i * 50) % 260)); await p.mouse.up(); await sleep(650); }
        else if (G === 'drums') { await p.keyboard.press(['KeyA', 'KeyS', 'KeyD'][(k + i) % 3]); await sleep(230 + i * 60); }
        else { await p.keyboard.down('Space'); await sleep(90); await p.keyboard.up('Space'); await sleep(620 + i * 130); }
        if (i === 0 && k === 18 && !pics++) await shot(p, `live-${G}`);
      }
    })]);
    await sleep(3000); await shot(st[1], `live-${G}-end`);
    const boards = await Promise.all(st.map((p) => p.evaluate(() => [...document.querySelectorAll('.ff-board .row')].map((r) => r.innerText.replace(/\n/g, ' ')).join(' | '))));
    log(boards[0]);
    check(boards[0].length > 0 && names.every((n) => boards[0].includes(n)) && new Set(boards).size === 1, 'every device shows the same final standings');
    for (const p of st) await p.keyboard.press('Space');
    for (const p of st) { await p.waitForFunction(() => window.__story.dlg.active, { timeout: 9000 }).catch(() => {}); for (let k = 0; k < 14 && !(await p.evaluate(() => window.__story.player.control)); k++) { await p.keyboard.press('KeyE'); await sleep(350); } }
    check((await Promise.all(st.map((p) => p.evaluate(() => window.__story.player.control && !document.querySelector('.ff-stage') && !document.querySelector('.ff-lobby'))))).every(Boolean), 'everyone is back in the fair');
    await sleep(1500);
  }
  log('feed:', (await host.evaluate(() => window.__tgHost.host.state.feed.map((f) => f.text))).slice(-9).join('  /  '));
  await shot(host, 'live-host');
} catch (e) { log('ERROR', e.stack); failed = true; for (const [i, p] of st.entries()) await shot(p, 'live-err' + i); } finally {
  for (const e of [...errors].slice(0, 20)) console.log(e);
  await browser.close();
  console.log(failed ? 'RESULT: FAIL' : 'RESULT: OK');
  process.exit(failed ? 1 : 0);
}
