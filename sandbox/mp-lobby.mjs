// Projector lobby showcase: opens the host view and feeds it N joins (as if phones arrived), then captures
// the lobby mid-announcement and once everyone is in. Local transport only.
// usage: node sandbox/mp-lobby.mjs [players=24] [--w 1920] [--h 1080] [--port 5178]
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const N = Number(args.find((a) => /^\d+$/.test(a)) ?? 24);
const W = Number(opt('--w', 1920)), H = Number(opt('--h', 1080));
const BASE = `http://localhost:${opt('--port', 5178)}`;
const OUT = 'shots/mp';
fs.mkdirSync(OUT, { recursive: true });
const NAMES = ['Ava', 'Ben', 'Chloe', 'Dev', 'Emma', 'Finn', 'Grace', 'Hiro', 'Isla', 'Jonah', 'Kiara', 'Leo', 'Maya', 'Noah', 'Olive', 'Priya', 'Quinn', 'Rosa', 'Sam', 'Tariq', 'Uma', 'Viktor', 'Willa', 'Xander', 'Yusuf', 'Zoe', 'Ava', 'Bartholomew Jr.', 'Cleo', 'Dmitri', 'Elif', 'Femi', 'Gus', 'Hana', 'Ines'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const browser = await puppeteer.launch({ executablePath: exe, headless: 'new', protocolTimeout: 600000, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.setViewport({ width: W, height: H });
  await page.goto(`${BASE}/?host&transport=local`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#boot .gate.show', { timeout: 120000 });
  await page.click('#begin');
  await page.waitForFunction(() => window.__mpHost?.host, { timeout: 60000, polling: 300 });
  await sleep(2500);
  const join = (i) =>
    page.evaluate((i, name) => window.__mpHost.host.onMessage({ t: 'join', id: `lob${i}`, sid: `s${i}`, name, v: 1 }), i, NAMES[i % NAMES.length]);
  for (let i = 0; i < N - 1; i++) {
    await join(i);
    await sleep(N > 12 ? 120 : 400);
  }
  await sleep(2600);
  await join(N - 1);
  await sleep(700);
  await page.screenshot({ path: `${OUT}/lobby-${W}-${N}-pop.png` });
  await sleep(2500);
  await page.screenshot({ path: `${OUT}/lobby-${W}-${N}.png` });
  const info = await page.evaluate(() => window.__mpHost.host.activePlayers().map((p) => p.name).filter((n) => /Ava/.test(n)));
  console.log('names', JSON.stringify(info));
  console.log(`wrote ${OUT}/lobby-${W}-${N}{,-pop}.png`);
} finally {
  await browser.close();
}
