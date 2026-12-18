// Multi-step screenshot driver for the polish layer (src/polish).
// node scripts/polish-shot.mjs <steps.json>
// steps.json: { "url": "...", "w":1600, "h":900, "steps": [ {"begin":true}, {"wait":2000}, {"eval":"js"}, {"key":"Escape"},
//              {"click":[x,y]}, {"shot":"shots/polish/x.png"} ] }
// "strictAudio": true keeps the browser's normal autoplay rules (sound needs a real click or key press).
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const w = spec.w ?? 1600;
const h = spec.h ?? 900;
const candidates = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
const executablePath = candidates.find((p) => fs.existsSync(p));
const browser = await puppeteer.launch({
  executablePath,
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', ...(spec.strictAudio ? [] : ['--autoplay-policy=no-user-gesture-required']), `--window-size=${w},${h}`],
  defaultViewport: { width: w, height: h },
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => {
  const t = m.text();
  if (!/\[vite\]/.test(t)) logs.push(`[${m.type()}] ${t}`);
});
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(spec.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const s of spec.steps) {
  try {
    if (s.begin) {
      await page.waitForSelector('#boot .gate.show', { timeout: 90000 });
      await sleep(300);
      await page.click('#begin');
      await sleep(s.begin === true ? 2500 : s.begin);
    } else if (s.wait) await sleep(s.wait);
    else if (s.eval) {
      const r = await page.evaluate(s.eval);
      if (r !== undefined) logs.push('[eval] ' + JSON.stringify(r).slice(0, 2000));
    } else if (s.key) await page.keyboard.press(s.key);
    else if (s.down) await page.keyboard.down(s.down);
    else if (s.up) await page.keyboard.up(s.up);
    else if (s.type) await page.keyboard.type(s.type);
    else if (s.click) await page.mouse.click(s.click[0], s.click[1]);
    else if (s.move) await page.mouse.move(s.move[0], s.move[1]);
    else if (s.sel) await page.click(s.sel);
    else if (s.shot) {
      fs.mkdirSync(s.shot.replace(/[\\/][^\\/]*$/, '') || '.', { recursive: true });
      await page.screenshot({ path: s.shot });
      logs.push('saved ' + s.shot);
    }
  } catch (e) {
    logs.push('[step-error] ' + JSON.stringify(s).slice(0, 120) + ' :: ' + e.message);
  }
}
console.log(logs.slice(-80).join('\n'));
await browser.close();
