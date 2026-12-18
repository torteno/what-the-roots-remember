// Story Together end-to-end over the LOCAL (BroadcastChannel) transport — never touches Supabase.
//   node sandbox/together-e2e.mjs [--port 5193] [--stage lobby|story|beam|marks|lights|reveal|all]
// Opens 1 projector (1280×720) + 2 students (1280×720) in one Chrome profile: setup → lobby → story begins on both
// devices → lanterns + greeting → the beam gathering (2 hands) → names in the stone → lights → the class reveal.
// Screenshots go to shots/together/. Jumps students to chapters with app.go('story', {chapter, step}) to stay quick.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const args = process.argv.slice(2);
const portIdx = args.indexOf('--port');
const BASE = `http://localhost:${portIdx >= 0 ? args[portIdx + 1] : 5193}`;
const stIdx = args.indexOf('--stage');
const STAGE = stIdx >= 0 ? args[stIdx + 1] : 'all';
const OUT = 'shots/together';
fs.mkdirSync(OUT, { recursive: true });

const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const browser = await puppeteer.launch({
  executablePath: exe,
  headless: 'new',
  protocolTimeout: 600000,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const watch = (page, who) => {
  page.on('pageerror', (e) => errors.push(`[${who}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    const t = m.text();
    if (/\[app\]|\[story\]/.test(t)) console.log(`  (${who}) ${t.slice(0, 200)}`);
    if (m.type() === 'error' && !/favicon|fonts\.g/.test(t)) errors.push(`[${who}] console.error: ${t.slice(0, 240)}`);
    if (/\[together\]/.test(t)) console.log(`  (${who}) ${t.slice(0, 200)}`);
  });
};
// switching tabs pauses a student's story (one device per student in class, so this only happens here)
const unpause = (page) => page.evaluate(() => window.__story?.paused && window.__story.setPaused(false)).catch(() => {});
const shot = async (page, name) => {
  await page.bringToFront().catch(() => {});
  await unpause(page);
  await sleep(800);
  await page.screenshot({ path: `${OUT}/${name}.png` }).catch(() => {});
  console.log(`  shot ${name}`);
};
let failed = false;
const check = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failed = true;
};
const boot = async (page, url) => {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#boot .gate.show', { timeout: 120000 });
  await page.click('#begin');
};
const want = (s) => STAGE === 'all' || STAGE === s;

try {
  // ---------------------------------------------------------------- projector
  const host = await browser.newPage();
  watch(host, 'host');
  await host.setViewport({ width: 1280, height: 720 });
  await boot(host, `${BASE}/?host=story&transport=local`);
  await host.waitForFunction(() => window.__tgHost?.code, { timeout: 60000, polling: 300 });
  const code = await host.evaluate(() => window.__tgHost.code);
  console.log('room code', code);
  await host.evaluate(() => window.__tgHost.host.setOpts({ opening: false }));
  await sleep(1500);

  // ---------------------------------------------------------------- students
  const names = ['Ava', 'Ben'];
  const studs = [];
  for (let i = 0; i < names.length; i++) {
    const p = await browser.newPage();
    watch(p, names[i]);
    await p.setViewport({ width: 1280, height: 720 });
    await boot(p, `${BASE}/?together=${code}&transport=local&name=${names[i]}&pid=tge${i}&autojoin=1`);
    studs.push(p);
  }
  for (const p of studs) await p.waitForSelector('.tg-jcard.lobby', { timeout: 60000 });
  check(true, 'both students reached the class lobby');
  await sleep(2500);
  const rosterN = await host.evaluate(() => window.__tgHost.host.activePlayers().length);
  check(rosterN === 2, `projector roster shows 2 (got ${rosterN})`);
  await shot(studs[0], '01-student-lobby');
  await shot(host, '02-projector-lobby');

  // ---------------------------------------------------------------- begin
  await host.evaluate(() => document.querySelector('[data-role="begin"]').click());
  for (const p of studs) await p.waitForFunction(() => window.__story && window.__together?.layer, { timeout: 90000, polling: 500 });
  check(true, 'story + class layer running on both students');
  await sleep(4000);
  await shot(host, '03-projector-live');

  if (want('story') || want('beam') || STAGE === 'all') {
    // jump both to the village (ch1 'gather' — the beam is open from here) and stand them together
    for (const p of studs) await p.evaluate(() => window.__app.go('story', { chapter: 0, step: 'gather' }));
    for (const p of studs) await p.waitForFunction(() => window.__story && !window.__story.disposed && window.__together?.layer && window.__story.chapterIndex === 0, { timeout: 90000, polling: 500 });
    await sleep(6000);
    for (const p of studs) console.log('  screen now:', await p.evaluate(() => [window.__app.current, !!window.__story, window.__story?.chapterIndex]));
    // put them near the fallen beam, a few metres apart
    const beam = await studs[0].evaluate(() => {
      const s = window.__story;
      const p = s.propPos ? s.propPos('fallenBeam') : null;
      return p ? [p.x, p.y, p.z] : [46, 0, -22];
    });
    console.log('beam at', beam);
    for (let i = 0; i < studs.length; i++) {
      await studs[i].evaluate(
        (b, i) => {
          const s = window.__story;
          const THREE = s.player.pos.constructor;
          const x = b[0] - 6 + i * 2.2,
            z = b[2] + 5;
          s.player.teleport(new THREE(x, s.space.groundAt ? (s.space.groundAt(x, 50, z) ?? 0) : 0, z));
        },
        beam,
        i,
      );
    }
    await studs[0].bringToFront();
    await unpause(studs[0]);
    await sleep(7000);
    const seen = await studs[0].evaluate(() => document.querySelectorAll('.tg-wlabel').length);
    check(seen >= 1, `Ava sees a classmate lantern label element (${seen})`);
    await shot(studs[0], '04-student-lantern');
    await shot(host, '05-projector-lanterns');
    const greet = await studs[0].evaluate(() => [...window.__story.interact['items'].keys()].filter((k) => k.startsWith('tg_')));
    console.log('  tg interactables:', greet.join(', '));

    // greeting: Ava waves to Ben
    await studs[0].evaluate(() => { const it = window.__story.interact['items'].get('tg_greet_tge1'); if (it) Promise.resolve().then(() => it.onInteract()).catch((e) => { if (e?.message !== 'story:cancelled') console.error('[test] interact', e); }); });
    await studs[1].bringToFront();
    await unpause(studs[1]);
    await sleep(2500);
    const waved = await studs[1].evaluate(() => [...document.querySelectorAll('.tg-notice')].map((n) => n.textContent).join(' | '));
    check(/Ava/.test(waved), `Ben was greeted by Ava (“${waved.slice(0, 80)}”)`);
    await shot(studs[1], '06-student-greeted');

    // echo after the ration choice (as if Ava had just chosen)
    await studs[0].evaluate(() => window.__together.layer.onChoice('ration', 'left'));
    await studs[0].bringToFront();
    await unpause(studs[0]);
    await sleep(2600);
    await shot(studs[0], '07-student-echo');
  }

  if (want('beam')) {
    // ---------------------------------------------------------------- Many Hands: both put their hands to the beam
    for (const p of studs) {
      await p.bringToFront();
      await unpause(p);
      await p.evaluate(() => { const it = window.__story.interact['items'].get('tg_beam'); if (it) Promise.resolve().then(() => it.onInteract()).catch((e) => { if (e?.message !== 'story:cancelled') console.error('[test] interact', e); }); });
      await sleep(1500);
    }
    await studs[0].bringToFront();
    await unpause(studs[0]);
    await host.waitForFunction(() => window.__tgHost.host.openCircles().some((c) => c.m.length >= 2), { timeout: 30000, polling: 300 }).catch(() => {});
    const inCircle = await host.evaluate(() => window.__tgHost.host.openCircles().map((c) => c.m.length));
    check(inCircle.some((n) => n >= 2), `two hands in the beam circle (${inCircle})`);
    await sleep(1500);
    await shot(studs[0], '08-student-gather');
    await shot(host, '09-projector-gather');
    await studs[0].bringToFront();
    await unpause(studs[0]);
    await studs[0].keyboard.press('Enter');
    await sleep(3500);
    await shot(studs[0], '10-student-lift');
    await sleep(6000);
    await shot(studs[1], '11-student-lift-ben');
    const hands = await host.evaluate(() => window.__tgHost.host.state.hands);
    check(hands === 2, `projector counted 2 hands on the beam (got ${hands})`);
    await sleep(8000);
  }

  if (want('marks')) {
    // ---------------------------------------------------------------- names in the stone (Chapter II, before the caves)
    for (const p of studs) await p.evaluate(() => window.__app.go('story', { chapter: 1, step: 'pry' }));
    for (const p of studs) await p.waitForFunction(() => window.__story && !window.__story.disposed && window.__story.chapterIndex === 1 && window.__together?.layer, { timeout: 90000, polling: 500 });
    await sleep(6000);
    for (let i = 0; i < studs.length; i++) {
      const p = studs[i];
      await p.bringToFront();
      await unpause(p);
      const has = await p.evaluate(() => window.__story.interact['items'].has('tg_marks'));
      check(has, `${names[i]} has the “newer scratches” interaction`);
      await p.evaluate(() => { const it = window.__story.interact['items'].get('tg_marks'); if (it) Promise.resolve().then(() => it.onInteract()).catch((e) => { if (e?.message !== 'story:cancelled') console.error('[test] interact', e); }); });
      await p.waitForSelector('.sx-choice', { timeout: 40000 }).catch(() => {});
      await sleep(600);
      await shot(p, `12-marks-choice-${names[i]}`);
      await p.evaluate(() => document.querySelector('.sx-choice')?.click());
      await sleep(5500);
    }
    await sleep(2000);
    const marks = await host.evaluate(() => window.__tgHost.host.state.marks.slice());
    check(marks.length === 2, `two names in the stone (${marks.join(', ')})`);
    await studs[1].bringToFront();
    await unpause(studs[1]);
    await sleep(3000);
    await shot(studs[1], '13-marks-glints');
  }

  if (want('lights')) {
    // ---------------------------------------------------------------- a light for the Mother Tree (Epilogue)
    for (const p of studs) await p.evaluate(() => window.__app.go('story', { chapter: 5, step: 'ruins' }));
    for (const p of studs) await p.waitForFunction(() => window.__story && !window.__story.disposed && window.__story.chapterIndex === 5 && window.__together?.layer, { timeout: 90000, polling: 500 });
    await sleep(8000);
    for (let i = 0; i < studs.length; i++) {
      const p = studs[i];
      await p.bringToFront();
      await unpause(p);
      const has = await p.evaluate(() => window.__story.interact['items'].has('tg_light'));
      check(has, `${names[i]} can leave a light`);
      await p.evaluate(() => { const it = window.__story.interact['items'].get('tg_light'); if (it) Promise.resolve().then(() => it.onInteract()).catch((e) => { if (e?.message !== 'story:cancelled') console.error('[test] interact', e); }); });
      await sleep(4500);
      await shot(p, `14-light-${names[i]}`);
      await sleep(5000);
    }
    const lights = await host.evaluate(() => window.__tgHost.host.state.lights.slice());
    check(lights.length === 2, `two lights left (${lights.join(', ')})`);
  }

  if (want('reveal')) {
    // ---------------------------------------------------------------- the class reveal
    await host.evaluate(() => window.__tgHost.host.startReveal());
    for (const p of studs) await p.evaluate(() => window.__app.go('menu'));
    for (const p of studs) await p.waitForSelector('.tg-reveal', { timeout: 60000 });
    check(true, 'students in the class room see the reveal');
    await sleep(2500);
    await shot(host, '15-projector-reveal-1');
    await shot(studs[0], '16-student-reveal-1');
    await sleep(7000);
    await shot(host, '17-projector-reveal-2');
    await sleep(7500);
    await shot(host, '18-projector-reveal-3');
    await sleep(8000);
    await shot(studs[1], '19-student-reveal-4');
  }
  if (want('probe')) {
    // ---------------------------------------------------------------- a late student types the code (?join=, light boot)
    const cal = await browser.newPage();
    watch(cal, 'Cal');
    await cal.setViewport({ width: 1280, height: 720 });
    await cal.goto(`${BASE}/?join=${code}&transport=local&name=Cal&pid=tge2&autojoin=1`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await cal.waitForFunction(() => location.search.includes('together='), { timeout: 30000, polling: 300 }).catch(() => {});
    check(cal.url().includes(`together=${code}`), `?join= found the Story room and reloaded as ?together= (${cal.url().replace(BASE, '')})`);
    await cal.waitForSelector('#boot .gate.show', { timeout: 120000 });
    await cal.click('#begin');
    await cal.waitForFunction(() => window.__together?.layer || document.querySelector('.tg-jcard'), { timeout: 90000, polling: 500 });
    await sleep(4000);
    const where = await cal.evaluate(() => [window.__app.current, !!window.__together?.layer]);
    check(where[0] === 'story' || where[0] === 'join', `late student is in (${where})`);
    await shot(cal, '20-late-join');
  }
} catch (e) {
  console.error('ERROR', e);
  failed = true;
} finally {
  if (errors.length) {
    console.log('--- page errors ---');
    for (const e of [...new Set(errors)].slice(0, 30)) console.log(e);
  }
  await browser.close();
  console.log(failed ? 'RESULT: FAIL' : 'RESULT: OK');
  process.exit(failed ? 1 : 0);
}
