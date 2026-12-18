// Class chat & emotes, end to end: one projector and two students in one browser (local transport).
//   npx vite --port 5198            (any dev server: it imports /src modules, so not a production build)
//   node scripts/social-e2e.mjs --port 5198 [--shots shots/social]
// It can't cover the real Supabase connection: src/multiplayer/flags.ts keeps automated browsers off it, on purpose.
// Check that by hand with a projector and one other device.
// Covers delivery, the filter on both sides, spam, impostors, the teacher's controls, the wheel, the mouse handover,
// history after a refresh, and the reveal. Exits 1 if anything fails.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const BASE = `http://localhost:${arg('port', '5190')}`;
const SHOTS = arg('shots', '');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (name, pass, info = '') => {
  if (!pass) failed++;
  console.log(`${pass ? '  ok  ' : ' FAIL '} ${name}${pass || info === '' ? '' : `  → ${JSON.stringify(info)}`}`);
};

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  protocolTimeout: 300000,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});
const problems = [];
// each device gets its own window: a background tab stops rendering, and the story pauses itself in one
const device = async (who) => {
  const p = await browser.newPage({ type: 'window', windowBounds: { width: 1300, height: 820 } });
  await p.emulateFocusedPage(true);
  await p.setViewport({ width: 1280, height: 720 });
  p.on('pageerror', (e) => problems.push(`[${who}] ${e.message.slice(0, 300)}`));
  p.on('console', (m) => {
    if (m.type() === 'error' || /\[social\]/.test(m.text())) problems.push(`[${who}] ${m.text().slice(0, 300)}`);
  });
  return p;
};
const boot = async (p, url) => {
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForSelector('#boot .gate.show', { timeout: 120000 });
  await p.click('#begin');
};
const until = async (p, fn, ms = 8000, a) => {
  try {
    await p.waitForFunction(fn, { timeout: ms, polling: 100 }, a);
    return true;
  } catch {
    return false;
  }
};
const lines = (p) => p.evaluate(() => [...document.querySelectorAll('.ws-chat .ws-line')].map((l) => l.querySelector('.ws-n').textContent + ': ' + l.querySelector('.ws-m').textContent));
const hostLines = (p) => p.evaluate(() => [...document.querySelectorAll('.ws-hline')].map((l) => l.textContent));
const note = (p) => p.evaluate(() => document.querySelector('.ws-note.in')?.textContent ?? '');
const say = async (p, text) => {
  await p.evaluate(() => {
    const i = document.querySelector('.ws-chat .ws-input');
    i.value = '';
    i.focus();
  });
  await p.keyboard.type(text);
  await p.keyboard.press('Enter');
};
const teacher = (host, s) => host.evaluate((s) => window.__social.relay.setState(s), s);
const shot = async (p, name) => SHOTS && (await p.screenshot({ path: `${SHOTS}/${name}.png` }));

try {
  const host = await device('host');
  await boot(host, `${BASE}/?host=story&transport=local`);
  await until(host, () => !!window.__tgHost?.code && !!window.__social, 60000);
  const code = await host.evaluate(() => window.__tgHost.code);
  await host.evaluate(() => window.__tgHost.host.setOpts({ opening: false }));
  await teacher(host, { chat: 'open', emotes: true });
  const ava = await device('ava');
  const ben = await device('ben');
  await boot(ava, `${BASE}/?together=${code}&transport=local&name=Ava&pid=soc0&autojoin=1`);
  await boot(ben, `${BASE}/?together=${code}&transport=local&name=Ben&pid=soc1&autojoin=1`);
  for (const p of [ava, ben]) ok('chat panel in the lobby', await until(p, () => !!document.querySelector('.ws-room .ws-chat.panel'), 60000));

  console.log('\nLobby');
  await say(ava, 'Hello from Ava');
  ok('a line reaches the other student', await until(ben, () => /Ava.*Hello from Ava/.test(document.querySelector('.ws-log')?.textContent ?? '')));
  ok('and the projector', (await hostLines(host)).some((l) => l.includes('Hello from Ava')));
  await ava.click('.ws-emobtn[title="Hello!"]');
  ok('an emote rises on the other device', await until(ben, () => !!document.querySelector('.ws-rise')));
  ok('and on the projector', await until(host, () => !!document.querySelector('.ws-rise')));

  console.log('\nFilter on the device');
  for (const [text, want] of [
    ['what the fuck', /kind/],
    ['join discord.gg/abc', /[Ll]ink/],
    ['call 555 123 4567', /number/],
  ]) {
    await say(ben, text);
    const n = await note(ben);
    ok(`refused: ${want}`, want.test(n), n);
  }
  ok('nothing refused was delivered', !(await lines(ava)).some((l) => l.startsWith('Ben')), await lines(ava));

  const raw = (m) => ben.evaluate((m) => window.__raw(m), m);
  console.log('\nA tampered client (skips its own checks)');
  await ben.evaluate(async (code) => {
    const { createTransport } = await import('/src/multiplayer/transport/index.ts');
    const t = await createTransport('social-' + code, 'player', 'soc1');
    await t.connect(3000);
    window.__raw = (m) => t.send(m);
  }, code);
  const before = (await hostLines(host)).length;
  await raw({ t: 'say', id: 'soc1', c: 'x1', m: 'what the fuck' });
  await raw({ t: 'say', id: 'nobody', c: 'x2', m: 'I am not in this class' });
  await raw({ t: 'say', id: 'soc1', c: 'x3', q: 999 });
  await raw({ t: 'emo', id: 'soc1', e: '<img src=x onerror=alert(1)>' });
  await sleep(1200);
  ok('swearing, strangers and bad data stop at the projector', (await hostLines(host)).length === before, await hostLines(host));
  for (let i = 0; i < 25; i++) await raw({ t: 'say', id: 'soc1', c: 'f' + i, m: 'flood number ' + 'abcdefghijklmnopqrstuvwxyz'[i] });
  await sleep(1500);
  const flood = (await hostLines(host)).filter((l) => l.includes('flood')).length;
  ok('a flood of 25 is cut to a handful', flood > 0 && flood <= 6, flood);
  await raw({ t: 'say', id: 'soc0', c: 'h1', m: '<b id="inj">bold</b>' });
  await sleep(1200);
  ok('markup is shown as text', await host.evaluate(() => !document.getElementById('inj')));

  console.log("\nThe teacher's controls");
  await teacher(host, { chat: 'phrases' });
  ok('phrases only: the text box goes', await until(ava, () => getComputedStyle(document.querySelector('.ws-chat .ws-form')).display === 'none'));
  const n0 = (await hostLines(host)).length;
  await sleep(6000); // let Ben's flood bucket refill
  await raw({ t: 'say', id: 'soc1', c: 'p1', m: 'typed anyway' });
  await sleep(900);
  ok('typed lines are refused at the projector', (await hostLines(host)).length === n0);
  await teacher(host, { chat: 'off', emotes: false });
  ok('off: phrases and emotes go', await until(ava, () => getComputedStyle(document.querySelector('.ws-phrases')).display === 'none' && getComputedStyle(document.querySelector('.ws-emobar')).display === 'none'));
  await teacher(host, { chat: 'open', emotes: true });
  await until(ava, () => document.querySelector('.ws-chat').dataset.chat === 'open');
  const first = await host.$('.ws-hline');
  const gone = await first.evaluate((e) => e.querySelector('.ws-m').textContent);
  await first.click();
  ok('one click only arms the hide', (await first.evaluate((e) => e.className)).includes('armed'));
  await first.click();
  ok('two clicks hide a line for everyone', await until(ava, (t) => !document.querySelector('.ws-log').textContent.includes(t), 5000, gone));

  console.log('\nIn the story');
  await host.click('[data-role=begin]');
  await sleep(9000);
  for (const p of [ava, ben]) await p.evaluate(() => void window.__app.go('story', { chapter: 0, step: 'gather' }));
  for (const p of [ava, ben]) ok('chat dock and wheel mount', await until(p, () => !!document.querySelector('.ws-chat.dock') && !!document.querySelector('.ws-wheel'), 90000));
  const place = (p, dx, dz) =>
    p.evaluate(
      (dx, dz) => {
        const s = window.__story;
        s.setPaused(false);
        const b = s.propPos('fallenBeam');
        const V = s.player.pos.constructor;
        s.player.teleport(new V(b.x + dx, s.space.groundAt?.(b.x + dx, 50, b.z + dz) ?? 0, b.z + dz));
      },
      dx,
      dz,
    );
  await place(ava, -9, 10);
  await place(ben, -4, 6);
  ok("a classmate's lantern is near", await until(ava, () => !!window.__together.layer.wisps.lightOf('soc1'), 20000));
  await ava.mouse.click(640, 300);
  await until(ava, () => !!document.pointerLockElement, 4000);
  const facing = () => ava.evaluate(() => [...window.__story.space.camera.matrixWorld.elements].slice(8, 11).map((v) => +v.toFixed(2)).join());
  await ava.mouse.move(640, 300);
  await sleep(1200);
  const f0 = await facing();
  await ava.keyboard.down('KeyB');
  await sleep(200);
  await ava.mouse.move(720, 220, { steps: 6 });
  await sleep(250);
  ok('hold B and push the mouse: "Over here!"', (await ava.evaluate(() => document.querySelector('.ws-wheel-label').textContent)).startsWith('Over here!'));
  ok('the camera holds still meanwhile', (await facing()) === f0, [f0, await facing()]);
  await shot(ava, 'wheel');
  await ava.keyboard.up('KeyB');
  ok('letting go sends it to the classmate', await until(ben, () => /Over here!/.test(document.querySelector('.ws-bubbles')?.textContent ?? '')));
  ok('and over their lantern on the projector', await until(host, () => /Over here!/.test(document.querySelector('.ws-bubbles.host')?.textContent ?? '')));
  await shot(ben, 'emote-received');

  const st = () => ava.evaluate(() => ({ open: document.querySelector('.ws-chat.dock').classList.contains('open'), wheel: document.querySelector('.ws-wheel').classList.contains('open'), paused: window.__story.paused, lock: !!document.pointerLockElement }));
  await ava.keyboard.press('KeyT');
  await sleep(400);
  let s = await st();
  ok('T opens the chat, frees the mouse, story keeps going', s.open && !s.lock && !s.paused, s);
  const at = () => ava.evaluate(() => window.__story.player.pos.toArray().map((v) => +v.toFixed(2)).join());
  const p0 = await at();
  await ava.keyboard.type('we bet jade waits');
  await shot(ava, 'chat');
  s = await st();
  ok('letters typed do nothing in the game', (await at()) === p0 && !s.wheel && s.open, s);
  await ava.keyboard.press('Enter');
  ok('the line hangs over the sender for a classmate', await until(ben, () => /we bet jade waits/.test(document.querySelector('.ws-bubbles')?.textContent ?? '')));
  await sleep(500);
  s = await st();
  ok('sending closes the chat and takes the mouse back', !s.open && s.lock && !s.paused, s);
  for (const chat of ['open', 'phrases']) {
    await teacher(host, { chat });
    await until(ava, (c) => document.querySelector('.ws-chat.dock').dataset.chat === c, 4000, chat);
    await ava.keyboard.press('KeyT');
    await sleep(350);
    await ava.keyboard.press('Escape');
    await sleep(350);
    s = await st();
    ok(`Esc closes the chat without pausing (${chat})`, !s.open && !s.paused, s);
    await ava.mouse.click(640, 300);
    await sleep(500);
  }
  await teacher(host, { chat: 'open' });
  await ava.evaluate(() => window.__story.setPaused(true));
  ok('paused: the dock steps aside', await until(ava, () => document.querySelector('.ws-chat.dock').classList.contains('ws-hidden')));
  await ava.evaluate(() => window.__story.setPaused(false));

  console.log('\nAfter a refresh');
  await boot(ben, ben.url());
  ok('a student gets the recent lines back', await until(ben, () => /we bet jade waits/.test(document.querySelector('.ws-log')?.textContent ?? ''), 40000));

  console.log('\nThe reveal');
  const begin = await host.evaluateHandle(() => [...document.querySelectorAll('.tg-pv-ctl button')].find((b) => /reveal/i.test(b.textContent)));
  await begin.click();
  ok("the teacher's chat panel steps aside for the reveal", await until(host, () => document.querySelector('.ws-host-layer').dataset.view === 'reveal' && getComputedStyle(document.querySelector('.ws-hpanel')).opacity < 0.05, 30000), await host.evaluate(() => document.querySelector('.ws-host-layer').dataset.view));
  await sleep(2500);
  await shot(host, 'reveal-host');
  await shot(ben, 'reveal-student');
  ok('a student in the class room keeps chat behind its button', await ben.evaluate(() => !!document.querySelector('.ws-fab.show')));
} catch (e) {
  ok('the run finished', false, String(e?.stack || e));
}

console.log('');
ok('no page errors', problems.length === 0, problems.slice(0, 8));
console.log(failed ? `\n${failed} failed` : '\nall passed');
await browser.close();
process.exit(failed ? 1 : 0);
