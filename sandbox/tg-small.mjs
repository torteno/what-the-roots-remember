// Class Mode on small screens: a phone held sideways, a phone held upright, and a small school laptop.
import { openClass, sleep } from './together-kit.mjs';
const arg = (k, d) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : d);
const want = arg('only', '').split(',').filter(Boolean);
const k = await openClass({ base: `http://localhost:${arg('port', 5311)}`, names: ['Ava', 'Ben', 'Cal'] });
const { check } = k;
const SIZES = [['land', 844, 390, true], ['port', 390, 844, true], ['lap', 1280, 620, false]];
const open = k.window;
k.window = async (who, vw, vh) => {
  const p = await open(who, vw, vh), s = SIZES.find((x) => x[1] === vw && x[2] === vh);
  if (s?.[3]) {
    await p.setViewport({ width: vw, height: vh, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await p.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36');
  }
  return p;
};
// what is cut off or under the thumb controls: every visible button must be inside the screen or inside something that scrolls
const audit = (p, label) => p.evaluate((label) => {
  const W = innerWidth, H = innerHeight, bad = [];
  if (document.documentElement.scrollWidth > W + 1) bad.push(`page is ${document.documentElement.scrollWidth} wide`);
  for (const b of document.querySelectorAll('button, .sx-choice, input')) {
    const r = b.getBoundingClientRect(), cs = getComputedStyle(b);
    if (!r.width || cs.visibility === 'hidden' || cs.opacity === '0' || !b.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    let sc = b.parentElement, scrolls = false;
    while (sc && sc !== document.body) { const o = getComputedStyle(sc); if (/(auto|scroll)/.test(o.overflowY) && sc.scrollHeight > sc.clientHeight + 1 || /(auto|scroll)/.test(o.overflowX) && sc.scrollWidth > sc.clientWidth + 1) { scrolls = true; break; } sc = sc.parentElement; }
    if (!scrolls && (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1)) bad.push(`${(b.className + ' ' + b.textContent.trim()).slice(0, 50)} at ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
  }
  return bad;
}, label);
const look = async (p, tag, name) => {
  await k.shot(p, `s-${tag}-${name}`);
  const bad = await audit(p, name);
  check(!bad.length, `${tag} ${name}: every button is reachable ${bad.slice(0, 5).join(' | ')}`);
};
try {
  await k.openHost({ outcome: 'class' });
  const use = SIZES.filter((s) => !want.length || want.includes(s[0]));
  for (const [i, s] of use.entries()) await k.join(i, s[1], s[2]);
  for (const p of k.students) await p.waitForSelector('.tg-jcard.lobby', { timeout: 90000 });
  await sleep(1500);
  for (const [i, s] of use.entries()) await look(k.students[i], s[0], 'lobby');
  await k.host.evaluate(() => document.querySelector('[data-role="begin"]').click());
  for (const p of k.students) await k.inStory(p);
  for (const p of k.students) await k.jump(p, 0, 'gather');
  await sleep(4000);
  for (const [i, s] of use.entries()) await look(k.students[i], s[0], 'story');
  for (const p of k.students) await p.evaluate(() => document.querySelector('.tg-strip .do, .tg-strip')?.click());
  await sleep(1400);
  for (const [i, s] of use.entries()) {
    check(!!(await k.students[i].$('.tg-panel')), `${s[0]}: tapping the class badge opens Together`);
    await look(k.students[i], s[0], 'panel');
    await k.students[i].evaluate(() => { const e = document.querySelector('.tg-panel'); e.scrollTop = 99999; });
    await sleep(300);
    await look(k.students[i], s[0], 'panel2');
  }
  // each game, alone
  for (const g of arg('games', 'cairn,skip,echo,flies,breath').split(',').filter((x) => x !== 'none')) {
    for (const p of k.students) {
      await p.evaluate(() => document.querySelector('.tg-panel') || window.__together.layer.openPanel());
      await sleep(700);
      await p.evaluate((g) => { const n = { cairn: 'Cairn', skip: 'Skipping', echo: 'Echo', flies: 'Firefly', breath: 'Breath' }[g]; [...document.querySelectorAll('.tg-panel .tg-tile')].find((x) => x.textContent.includes(n)).click(); }, g);
    }
    await sleep(1500);
    if (g === 'cairn') for (const [i, s] of use.entries()) await look(k.students[i], s[0], 'circle');
    for (const p of k.students) await p.evaluate(() => [...document.querySelectorAll('.ff-lobby .btn')].find((x) => /alone/i.test(x.textContent))?.click());
    await sleep(1500);
    for (const [i, s] of use.entries()) await look(k.students[i], s[0], `${g}-intro`);
    for (const p of k.students) await p.evaluate(() => [...document.querySelectorAll('.m2-intro button')].find((x) => /begin|start|play/i.test(x.textContent))?.click());
    await sleep(6500);
    for (const [i, s] of use.entries()) await look(k.students[i], s[0], g);
    for (const p of k.students) {
      // (the button asks once: "Skip? Tap again")
      for (let n = 0; n < 2; n++) { await p.evaluate(() => document.querySelector('.m2-skip')?.click()); await sleep(350); }
    }
    await sleep(2600);
    for (const [i, s] of use.entries()) check(await k.students[i].evaluate(() => window.__story.player.control && !document.querySelector('.m2-root')), `${s[0]}: back in the story after ${g}`);
  }
  // drawing a constellation with a finger
  for (const p of k.students) { await p.evaluate(() => window.__together.layer.openPanel()); await sleep(700); await p.evaluate(() => [...document.querySelectorAll('.tg-panel .btn, .tg-panel button')].find((x) => /draw your stars/i.test(x.textContent)).click()); }
  await sleep(1500);
  for (const [i, s] of use.entries()) {
    const p = k.students[i], r = await p.evaluate(() => { const r = document.querySelector('.tg-sky canvas').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
    for (const [x, y] of [[0.2, 0.6], [0.4, 0.3], [0.6, 0.55], [0.8, 0.35]]) { if (s[3]) await p.touchscreen.tap(r[0] + r[2] * x, r[1] + r[3] * y); else await p.mouse.click(r[0] + r[2] * x, r[1] + r[3] * y); await sleep(200); }
    await look(p, s[0], 'sky');
    await p.evaluate(() => { const e = document.querySelector('.tg-sky'); e.scrollTop = 9999; [...e.querySelectorAll('button')].find((x) => /hang|keep|add|save|done/i.test(x.textContent)).click(); });
  }
  await sleep(2500);
  const drawn = await k.host.evaluate(() => window.__tgHost.host.commons.st.sky.length);
  check(drawn === use.length, `every drawing reached the class sky (${drawn})`);
  // the waiting card and the presenter's call
  for (const p of k.students) await k.jump(p, 3, 'council');
  await sleep(6000);
  for (const p of k.students) for (let n = 0; n < 14 && !(await p.evaluate(() => window.__story.player.control)); n++) { await p.keyboard.press('Space'); await sleep(700); }
  await sleep(1500);
  for (const [i, s] of use.entries()) await look(k.students[i], s[0], 'wait');
  // a classmate who hasn't answered hears the presenter's call
  for (const p of k.students) await k.jump(p, 0, 'gather');
  await k.crowd(6, { press: 3, back: 2 });
  await k.host.evaluate(() => window.__tgHost.host.callDecision());
  await sleep(2200);
  for (const [i, s] of use.entries()) await look(k.students[i], s[0], 'call');
} catch (e) { console.error('ERROR', e); check(false, 'ran to the end'); } finally { await k.finish(); process.exit(k.failed ? 1 : 0); }
