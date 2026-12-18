// Headless driver for checking the Silver Festival (src/festival) in the real game.
//   node sandbox/festival-drive.mjs <flow.mjs> [--port 5193] [--q high] [--w 1280] [--h 720] [--url "?x"]
// flow.mjs: export default async ({ page, ev, shot, sleep, log, story, until }) => { ... }
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const port = arg('port', '5193'), q = arg('q', 'high'), w = +arg('w', 1280), h = +arg('h', 720);
const out = path.resolve(arg('out', 'shots/festival'));
fs.mkdirSync(out, { recursive: true });
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const browser = await puppeteer.launch({ executablePath: exe, headless: 'new', protocolTimeout: 240000, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', `--window-size=${w},${h}`], defaultViewport: { width: w, height: h } });
const t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const open = async (url = `?q=${q}`) => {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h });
  page.on('console', (m) => { const t = m.text(); if (['error', 'warn', 'warning'].includes(m.type()) && !/vite|MeshBVH|GPU stall|X4122|X4008|X3595|Pointer|autoplay/i.test(t)) log(`[${m.type()}]`, t.slice(0, 500)); });
  page.on('pageerror', (e) => log('[pageerror]', e.stack?.slice(0, 600) ?? e.message));
  await page.goto(`http://localhost:${port}/${url}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  return page;
};
const tools = (page) => {
  const ev = (fn, ...a) => page.evaluate(fn, ...a);
  return {
    page, ev, sleep, log,
    shot: async (name) => { const p = path.join(out, name + '.png'); await page.screenshot({ path: p }); log('shot', name); },
    until: async (fn, ms = 30000, what = 'condition') => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(fn)) return true; await sleep(150); } log('TIMEOUT waiting for', what); return false; },
    begin: async () => { await page.waitForSelector('#boot .gate.show', { timeout: 120000 }); await sleep(300); await page.click('#begin'); await sleep(1500); },
    story: async (chapter, step) => { await ev(async (c, st) => { const { app } = await import('/src/app.ts'); await app.go('story', { chapter: c, step: st }); }, chapter, step); },
  };
};
try {
  const flow = (await import(pathToFileURL(path.resolve(process.argv[2])).href)).default;
  const page = await open(arg('url', `?q=${q}`));
  await flow({ ...tools(page), open: async (u) => tools(await open(u)), browser });
} catch (e) {
  log('FLOW ERROR', e.stack);
} finally {
  await browser.close();
}
