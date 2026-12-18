// Lead integration run: boot → menu → New Story → opening cinematic → story hand-off → chapter jumps → credits.
// usage: node scripts/flow.mjs [baseUrl=http://localhost:5190] [outDir=shots/flow] [--quick] [--ipad]
// --ipad: 1024x768 at DPR 2, touch, iPad user agent, lowest quality (what an iPad is given)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const args = process.argv.slice(2);
const pos = args.filter((a) => !a.startsWith('--'));
const base = pos[0] || 'http://localhost:5190';
const out = pos[1] || 'shots/flow';
const quick = args.includes('--quick');
const ipad = args.includes('--ipad');
fs.mkdirSync(out, { recursive: true });

const W = ipad ? 1024 : 1280, H = ipad ? 768 : 720;
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
  defaultViewport: { width: W, height: H, deviceScaleFactor: ipad ? 2 : 1, hasTouch: ipad },
});
const page = await browser.newPage();
if (ipad) await page.setUserAgent('Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1');
const problems = [];
page.on('console', (m) => {
  const t = m.text();
  if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall|deprecated/i.test(t))) problems.push(`[${m.type()}] ${t.slice(0, 220)}`);
});
page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message.slice(0, 300)}`));
page.on('requestfailed', (r) => problems.push(`[reqfail] ${r.url()} ${r.failure()?.errorText}`));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const stats = () => page.evaluate(() => { const s = window.__engine?.stats; return s ? `fps ${Math.round(s.fps)} dc ${s.drawCalls} tri ${(s.triangles / 1e6).toFixed(2)}M` : 'no engine'; });
const shot = async (name) => { await page.screenshot({ path: `${out}/${name}.png` }); log('shot', name, await stats().catch(() => '')); };
const waitFor = async (fn, ms = 60000, arg) => { try { await page.waitForFunction(fn, { timeout: ms, polling: 250 }, arg); return true; } catch { return false; } };
const screenId = () => page.evaluate(() => window.__app?.current ?? window.__app?.currentId ?? document.body.dataset.screen ?? '?');

try {
  await page.goto(`${base}/?q=${ipad ? 'low' : 'medium'}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const gate = await waitFor(() => document.querySelector('#boot .gate.show'), 120000);
  log('boot gate', gate ? 'shown' : 'TIMEOUT');
  await page.click('#begin');
  await wait(4000);
  await shot('01_menu');

  // New story from the menu
  const clicked = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button, .menu-item, [role=button]')].find((e) => /begin the story|new story/i.test(e.textContent || ''));
    if (b) { b.click(); return b.textContent.trim(); }
    return null;
  });
  log('menu click', clicked);
  const cine = await waitFor(() => !!window.__cine, 30000);
  log('opening', cine ? 'running' : 'NOT STARTED');
  if (cine) {
    await wait(9000);
    await shot('02_open_9s');
    for (const t of quick ? [57.6] : [20, 29.5, 36, 44, 52, 57.6, 70]) {
      await page.evaluate((t) => window.__cine.seek(t), t);
      await wait(1800);
      await shot(`03_open_${String(t).replace('.', '_')}`);
    }
    await page.evaluate(() => window.__cine.seek(80));
    const handed = await waitFor(() => !window.__cine, 20000);
    log('hand-off', handed ? 'done' : 'TIMEOUT');
    await wait(600);
    await shot('04_handoff_0_6s');
    await wait(3500);
    await shot('05_story_ch1');
  }

  const chapters = quick ? [4] : [1, 2, 3, 4, 5];
  for (const c of chapters) {
    await page.evaluate((c) => window.__app.go('story', { chapter: c }), c);
    await wait(9000);
    await shot(`06_ch${c}`);
  }
  await page.evaluate(() => window.__app.go('credits'));
  await wait(7000);
  await shot('07_credits');
} catch (e) {
  problems.push('[flow] ' + e.message);
}
console.log(`\n${problems.length} problems`);
for (const p of [...new Set(problems)].slice(0, 40)) console.log(p);
await browser.close();
