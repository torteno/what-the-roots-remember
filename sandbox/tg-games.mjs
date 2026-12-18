// each of the games that can be opened anywhere: the card, the start, the middle, the end (alone, then as a pair)
import { openClass, sleep } from './together-kit.mjs';
const arg = (k, d) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : d);
const GAMES = arg('games', 'cairn,skip,echo,flies,breath').split(','), PAIR = process.argv.includes('--pair');
const k = await openClass({ base: `http://localhost:${arg('port', 5311)}`, names: PAIR ? ['Ava', 'Ben'] : ['Ava'] });
const { check } = k;
try {
  await k.openHost({ outcome: 'class' });
  for (let i = 0; i < k.names.length; i++) await k.join(i);
  const [A, B] = k.students;
  for (const p of k.students) await p.waitForSelector('.tg-jcard.lobby', { timeout: 90000 });
  await k.host.evaluate(() => document.querySelector('[data-role="begin"]').click());
  for (const p of k.students) await k.inStory(p);
  for (const p of k.students) await k.jump(p, 0, 'gather');
  await sleep(6000);
  const play = async (p, g, s) => {
    // a plausible player: presses on and off, moves the pointer about
    const t0 = Date.now();
    while (Date.now() - t0 < s * 1000) {
      const t = Date.now() / 1000;
      await p.mouse.move(640 + Math.cos(t * 0.9) * 300, 400 + Math.sin(t * 1.3) * 160);
      if (g === 'breath') {
        // follow the ring: hold while it opens
        const grow = await p.evaluate(() => window.__breathIn ?? (performance.now() / 1000) % 8 < 4);
        if (grow) await p.keyboard.down('Space');
        else await p.keyboard.up('Space');
        await sleep(300);
      } else {
        await p.keyboard.down('Space');
        await sleep(g === 'skip' ? 620 : 90);
        await p.keyboard.up('Space');
        if (g === 'echo') await p.keyboard.press(`Digit${1 + Math.floor(Math.random() * 5)}`);
        await sleep(g === 'cairn' ? 900 : 350);
      }
    }
    await p.keyboard.up('Space');
  };
  for (const g of GAMES) {
    console.log('---', g);
    for (const p of k.students) {
      await p.evaluate((g) => void window.__together.layer.playGame(g), g);
      await sleep(900);
    }
    await sleep(1200);
    if (g === GAMES[0]) await k.shot(A, `c-game-${g}-card`);
    if (PAIR) await A.keyboard.press('Enter');
    else await A.evaluate(() => [...document.querySelectorAll('.ff-lobby .btn')].find((b) => /alone/i.test(b.textContent)).click());
    await sleep(PAIR ? 3500 : 2200);
    await k.shot(A, `c-game-${g}-intro`);
    for (let i = 0; i < 3 && !PAIR; i++) {
      await A.keyboard.press('Enter');
      await sleep(400);
    }
    await sleep(PAIR ? 4500 : 3600);
    await Promise.all(k.students.map((p) => play(p, g, 9)));
    await k.shot(A, `c-game-${g}-mid`);
    await Promise.all(k.students.map((p) => play(p, g, 7)));
    await k.shot(A, `c-game-${g}-mid2`);
    if (PAIR) await k.host.waitForFunction((g) => window.__tgHost.host.rounds().some((r) => r.g === g && /^1+$/.test(r.dn)), { timeout: 100000, polling: 500 }, g).catch(() => {});
    else await A.evaluate(() => window.__m2step?.(95));
    await sleep(4200);
    await k.shot(A, `c-game-${g}-end`);
    if (PAIR) console.log('  fest', JSON.stringify(await k.host.evaluate(() => window.__tgHost.host.rounds?.())));
    for (const p of k.students)
      for (let i = 0; i < 5 && (await p.evaluate(() => !!document.querySelector('.tp-stage'))); i++) {
        await p.keyboard.press('Enter');
        await sleep(1300);
      }
    await sleep(900);
    for (const p of k.students) check(await p.evaluate(() => !document.querySelector('.tp-stage, .ff-lobby') && window.__story.player.control && !window.__story.minigameActive), `${g}: back in the story with control`);
  }
  console.log('stones', await k.host.evaluate(() => window.__tgHost.host.state.com?.stones ?? window.__tgHost.host.commons?.st?.stones));
  await k.shot(k.host, 'c-games-projector');
} catch (e) {
  console.error('ERROR', e);
  check(false, 'ran to the end');
} finally {
  await k.finish();
  process.exit(k.failed ? 1 : 0);
}
