// Projector camera gallery: opens the host view, forces every HostVisuals shot in turn and writes one
// montage PNG (shots/mp/cam-montage.png) plus the planner's log, to check no shot sits behind the forest.
// usage: node sandbox/mp-cam.mjs [--port 5178] [--w 1280] [--h 720] [shot,shot,...]
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const BASE = `http://localhost:${opt('--port', 5178)}`;
const W = Number(opt('--w', 1280)), H = Number(opt('--h', 720));
const list = (args.find((a) => /^[a-z,]+$/.test(a)) ?? 'lobby,wide,low,platform,crown,vista,night,crack,end').split(',');
const OUT = 'shots/mp';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const browser = await puppeteer.launch({
  executablePath: exe,
  headless: 'new',
  protocolTimeout: 600000,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
try {
  const page = await browser.newPage();
  page.on('console', (m) => /grove cam|sight map/.test(m.text()) && console.log(m.text()));
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.setViewport({ width: W, height: H });
  await page.goto(`${BASE}/?host&transport=local&mpdebug`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#boot .gate.show', { timeout: 120000 });
  await page.click('#begin');
  await page.waitForFunction(() => window.__mpHost?.visuals, { timeout: 60000, polling: 300 });
  console.log(await page.evaluate(() => {
    const v = window.__mpHost.visuals;
    return `sight=${v.sight ? v.sight.source : 'none'} world.forest=${!!v.world.forest} trees=${v.world.forest?.trees?.length ?? '-'}`;
  }));
  // hide the DOM overlay so the frames show the camera only
  await page.addStyleTag({ content: '.ho, .mp-lantern-labels, .toast, [class*=toast], [class*=ring] { visibility: hidden !important; }' });
  const frames = [];
  for (const name of list) {
    const info = await page.evaluate((n) => {
      const v = window.__mpHost.visuals;
      v.override = null;
      v.cutTo(n, true);
      v.shotT = -1e9; // keep the day cycle from moving on
      return n;
    }, name);
    await sleep(name === 'lobby' ? 3500 : 2500);
    const pos = await page.evaluate(() => {
      const v = window.__mpHost.visuals, p = v.world.camera.position;
      return `az ${((v.az * 180) / Math.PI % 360).toFixed(0)}° pos ${p.x.toFixed(0)},${p.y.toFixed(0)},${p.z.toFixed(0)} lift ${v.lift.toFixed(0)}+${v.safeLift.toFixed(0)}`;
    });
    console.log(info.padEnd(9), pos);
    frames.push({ name, data: await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70 }) });
  }
  // compose a 3-column montage in the page
  const png = await page.evaluate(async (frames, W, H) => {
    const cols = 3, s = 0.36, w = Math.round(W * s), h = Math.round(H * s);
    const c = document.createElement('canvas');
    c.width = cols * w;
    c.height = Math.ceil(frames.length / cols) * h;
    const g = c.getContext('2d');
    for (let i = 0; i < frames.length; i++) {
      const img = new Image();
      img.src = 'data:image/jpeg;base64,' + frames[i].data;
      await img.decode();
      const x = (i % cols) * w, y = Math.floor(i / cols) * h;
      g.drawImage(img, x, y, w, h);
      g.fillStyle = 'rgba(0,0,0,.6)';
      g.fillRect(x, y, 90, 22);
      g.fillStyle = '#fff';
      g.font = '15px sans-serif';
      g.fillText(frames[i].name, x + 6, y + 16);
    }
    return c.toDataURL('image/png').split(',')[1];
  }, frames, W, H);
  fs.writeFileSync(`${OUT}/cam-montage.png`, Buffer.from(png, 'base64'));
  console.log(`wrote ${OUT}/cam-montage.png`);
} finally {
  await browser.close();
}
