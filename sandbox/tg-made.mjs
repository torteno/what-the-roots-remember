// Small things a class makes: a bell rung by one student is found for everybody, ribbons stay on the rail, the drawn
// stars hang over everyone, and a tied class steps back.
import { openClass, sleep } from './together-kit.mjs';
const k = await openClass({ base: `http://localhost:${process.argv.includes('--port') ? process.argv[process.argv.indexOf('--port') + 1] : 5311}`, names: ['Ava', 'Ben'] });
const { check } = k;
const com = () => k.host.evaluate(() => JSON.parse(JSON.stringify(window.__tgHost.host.commons.st)));
const ids = (p) => p.evaluate(() => [...window.__story.interact['items'].keys()].filter((x) => x.startsWith('tg_')));
try {
  await k.openHost({ outcome: 'class' });
  await k.join(0); await k.join(1);
  const [A, B] = k.students;
  for (const p of [A, B]) await p.waitForSelector('.tg-jcard.lobby', { timeout: 90000 });
  await k.host.evaluate(() => document.querySelector('[data-role="begin"]').click());
  for (const p of [A, B]) { await k.inStory(p); await k.jump(p, 0, 'gather'); }
  await sleep(2500);
  console.log('  before', JSON.stringify(await com()).slice(0, 300), (await ids(A)).join());
  check(await k.use(A, 'tg_bell2'), 'Ava can ring a bell');
  await sleep(2500);
  await k.shot(A, 'm-bell');
  const c1 = await com();
  check(c1.bells[2] === 'Ava', `the class has found it (${JSON.stringify(c1.bells)})`);
  await B.evaluate(() => window.__together.layer.openPanel());
  await sleep(900);
  check(/1\/19/.test(await B.evaluate(() => document.querySelector('.tg-panel').textContent)), 'Ben sees 1 of 19 in his panel');
  await B.keyboard.press('Escape');
  // ribbons: the deck you tie at is in the chapters where the Mother Tree can be climbed
  for (const ch of [4]) {
    await k.jump(A, ch, null);
    await sleep(6000);
    const r = (await ids(A)).filter((x) => /ribbon/.test(x));
    console.log('  chapter', ch, r.join());
    if (r.length) {
      check(await k.use(A, r[0]), 'Ava can tie a ribbon');
      for (let n = 0; n < 8; n++) { await sleep(800); if (await A.$('.sx-choice')) { await k.shot(A, 'm-ribbon-choice'); await A.evaluate(() => document.querySelector('.sx-choice').click()); } }
      await k.shot(A, 'm-ribbon');
      const c2 = await com();
      check(JSON.stringify(c2.ribbons ?? c2.rib ?? c2.ribbon ?? '').length > 4, `the ribbon is on the tree (${JSON.stringify(c2).slice(0, 240)})`);
    }
  }
  // a tie: the Elder steps back for everybody
  await k.crowd(12, { ch: 3, st: 'council', at: [0, 30], press: 6, back: 6 });
  await k.host.evaluate(() => { const H = window.__tgHost.host; for (let i = 0; i < 12; i++) H.handle({ t: 'add', id: `fake${i}`, w: 'sky', d: 'BKKZZppKK9Z' }); H.callDecision(); });
  await sleep(1500);
  await k.shot(k.host, 'm-projector-call');
  await k.host.evaluate(() => window.__tgHost.host.callDecision());
  await sleep(2200);
  await k.shot(k.host, 'm-projector-1');
  await sleep(4500);
  await k.shot(k.host, 'm-projector-2');
  const r = await k.host.evaluate(() => window.__tgHost.host.state.decision.r);
  check(r.v === 'step_back' && r.p === 6 && r.b === 6, `a tie steps back (${JSON.stringify(r)})`);
  await sleep(9000);
  await k.shot(k.host, 'm-projector-3');
} catch (e) { console.error('ERROR', e); check(false, 'ran to the end'); } finally { await k.finish(); process.exit(k.failed ? 1 : 0); }
