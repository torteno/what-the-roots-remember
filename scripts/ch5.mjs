// Lead check: play the Chapter V summit → collapse → leap in the real app and capture frames.
// usage: node scripts/ch5.mjs [baseUrl=http://localhost:5190] [outDir=shots/ch5]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const base = process.argv[2] || 'http://localhost:5190';
const out = process.argv[3] || 'shots/ch5';
fs.mkdirSync(out, { recursive: true });
const W = 1280, H = 720;
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
  defaultViewport: { width: W, height: H },
});
const page = await browser.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message.slice(0, 200)}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`[error] ${m.text().slice(0, 200)}`); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto(`${base}/?q=medium`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.querySelector('#boot .gate.show'), { timeout: 120000, polling: 250 });
await page.click('#begin');
await wait(2500);
await page.evaluate(() => window.__app.go('story', { chapter: 4, step: 'summit' }));
await wait(3000);
await page.mouse.click(W / 2, H / 2); // focus / pointer
const t0 = Date.now();
let n = 0;
await page.keyboard.down('w');
while (Date.now() - t0 < 42000) {
  const state = await page.evaluate(() => {
    const leap = document.querySelector('.mg-leap, .leap, [class*="leap"]');
    const obj = document.querySelector('#objective .text')?.textContent || '';
    return { leap: !!(leap && getComputedStyle(leap).display !== 'none'), obj };
  });
  if (state.leap) await page.keyboard.press('Space');
  if (n % 2 === 0) await page.screenshot({ path: `${out}/f${String(n).padStart(2, '0')}.png` });
  console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', state.leap ? 'LEAP' : '', state.obj.slice(0, 70));
  n++;
  await wait(1300);
}
await page.keyboard.up('w');
console.log(`${problems.length} problems`);
for (const p of [...new Set(problems)].slice(0, 15)) console.log(p);
await browser.close();
