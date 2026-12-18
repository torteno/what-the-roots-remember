// Headless screenshot helper for agents/devs: node scripts/shot.mjs <url> <out.png> [waitMs] [width] [height] [--click] [--eval "js"]
// Uses the locally installed Chrome (no download). WebGL runs via ANGLE.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const args = process.argv.slice(2);
const flags = { click: args.includes('--click') };
const evalIdx = args.indexOf('--eval');
const evalJs = evalIdx >= 0 ? args[evalIdx + 1] : null;
const pos = args.filter((a, i) => !a.startsWith('--') && !(evalIdx >= 0 && i === evalIdx + 1));
const [url, out = 'shots/shot.png', waitMs = '4000', w = '1600', h = '900'] = pos;
const candidates = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const executablePath = candidates.find((p) => fs.existsSync(p));
const browser = await puppeteer.launch({
  executablePath,
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', `--window-size=${w},${h}`],
  defaultViewport: { width: +w, height: +h },
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
if (flags.click) { await new Promise((r) => setTimeout(r, 800)); await page.mouse.click(+w / 2, +h / 2); }
if (evalJs) { try { const r = await page.evaluate(evalJs); if (r !== undefined) logs.push('[eval] ' + JSON.stringify(r)); } catch (e) { logs.push('[eval-error] ' + e.message); } }
await new Promise((r) => setTimeout(r, +waitMs));
fs.mkdirSync(out.replace(/[\\/][^\\/]*$/, '') || '.', { recursive: true });
await page.screenshot({ path: out });
console.log(logs.slice(-60).join('\n'));
console.log('saved', out);
await browser.close();
