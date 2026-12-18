// Screenshots of the non-networked Class Mode screens (Solo Grove, Leaderboards). Local transport only.
//   node sandbox/mp-shots.mjs [--port 5178]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const args = process.argv.slice(2);
const portIdx = args.indexOf('--port');
const BASE = `http://localhost:${portIdx >= 0 ? args[portIdx + 1] : 5178}`;
fs.mkdirSync('shots/mp', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const browser = await puppeteer.launch({ executablePath: exe, headless: 'new', protocolTimeout: 600000, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const errors = [];

async function open(screen, w, h) {
  const p = await browser.newPage();
  p.on('pageerror', (e) => errors.push(`[${screen}] ${e.message}`));
  await p.setViewport({ width: w, height: h });
  await p.goto(`${BASE}/?screen=${screen}&transport=local&fast=1`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#boot .gate.show', { timeout: 180000 });
  await p.click('#begin');
  await sleep(2500);
  return p;
}

try {
  const lb = await open('leaderboard', 1280, 720);
  await lb.screenshot({ path: 'shots/mp/leaderboard-players.png' });
  await lb.evaluate(() => document.querySelectorAll('.lb-tab')[2]?.click());
  await sleep(1200);
  await lb.screenshot({ path: 'shots/mp/leaderboard-worth.png' });
  // seed this device's local Hall of Fame and open it the way the projector does (class TEST lit up)
  await lb.evaluate(() => {
    const now = Date.now(), iso = (m) => new Date(now - m * 60e3).toISOString();
    const hs = ['violet', 'red', 'blue'];
    const names = ['Maya', 'Tariq', 'Isla', 'Jonah', 'Priya', 'Leo', 'Rosa', 'Finn', 'Uma', 'Sam', 'Kiara', 'Noah'];
    const players = names.map((n, i) => ({ room_code: i % 3 === 1 ? 'TEST' : 'OLDR', player_name: n, house: hs[i % 3], score: 2400 - i * 137, tungsten_used: i % 4, flowers_given: 9 - (i % 5), leapt: i % 5 === 0 ? true : null, ending: i % 4 === 0 ? 'fell' : 'stood', created_at: iso(30 + i) }));
    const runs = [
      { room_code: 'OLDR', class_name: 'ENG3U · Period 1', players: 27, total_score: 41200, tree_survived: true, tree_integrity: 71, worth_yes: 9, worth_no: 12, worth_unsure: 6, created_at: iso(2000) },
      { room_code: 'TEST', class_name: 'ENG3U · Period 2', players: 29, total_score: 38900, tree_survived: false, tree_integrity: 0, worth_yes: 5, worth_no: 19, worth_unsure: 5, created_at: iso(20) },
      { room_code: 'PLMX', class_name: '', players: 18, total_score: 22100, tree_survived: true, tree_integrity: 88, worth_yes: 3, worth_no: 10, worth_unsure: 5, created_at: iso(5000) },
    ];
    localStorage.setItem('wtr_lb_players', JSON.stringify(players));
    localStorage.setItem('wtr_lb_runs', JSON.stringify(runs));
    window.__app.go('leaderboard', { tab: 'players', highlight: { code: 'TEST', since: 0 } });
  });
  await sleep(2200);
  await lb.screenshot({ path: 'shots/mp/leaderboard-hl-players.png' });
  await lb.evaluate(() => window.__app.go('leaderboard', { tab: 'classes', highlight: { code: 'TEST', since: 0 } }));
  await sleep(1800);
  await lb.screenshot({ path: 'shots/mp/leaderboard-hl-classes.png' });
  await lb.evaluate(() => localStorage.removeItem('wtr_lb_players') || localStorage.removeItem('wtr_lb_runs'));
  await lb.close();

  const solo = await open('solo-grove', 1280, 720);
  await solo.screenshot({ path: 'shots/mp/solo-intro.png' });
  await solo.evaluate(() => document.querySelector('.solo-intro .btn.primary')?.click());
  await sleep(9000);
  await solo.screenshot({ path: 'shots/mp/solo-day.png' });
  const st = await solo.evaluate(() => {
    const h = window.__mpSolo?.host;
    return h ? { phase: h.state.phase, day: h.state.day, players: h.activePlayers().length, integ: Math.round(h.state.integrity) } : null;
  });
  console.log('solo state', JSON.stringify(st));
} catch (e) {
  console.error('ERROR', e.message);
} finally {
  console.log(errors.length ? errors.join('\n') : 'no page errors');
  await browser.close();
}
