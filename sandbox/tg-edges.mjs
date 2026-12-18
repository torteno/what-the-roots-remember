// the class decision when things don't go in order: a student far behind, a refresh while waiting, a late arrival, a
// teacher who changes the setting halfway, a projector that goes quiet
import { openClass, sleep } from './together-kit.mjs';
const arg = (k, d) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : d);
const k = await openClass({ base: `http://localhost:${arg('port', 5311)}`, names: ['Ava', 'Ben', 'Cal'] });
const { check } = k;
const choose = async (p, i) => {
  for (let n = 0; n < 60 && !(await p.$('.sx-choice')); n++) {
    await p.keyboard.press('Space');
    await sleep(600);
  }
  await sleep(900);
  await p.evaluate((i) => document.querySelectorAll('.sx-choice')[i].click(), i);
};
const through = async (p, n = 14) => {
  for (let i = 0; i < n; i++) {
    if (await p.evaluate(() => window.__story.player.control && !window.__story.dlg.active && !window.__story.dir.inCutscene)) return true;
    await p.keyboard.press('Space');
    await sleep(700);
  }
  return false;
};
const st = (p) => p.evaluate(() => ({ ch: window.__story?.chapterIndex, control: window.__story?.player.control, card: document.querySelector('.tg-council')?.className + '|' + document.querySelector('.tg-council')?.textContent, obj: document.querySelector('#objective')?.textContent, cut: window.__story?.dir.inCutscene, dec: window.__together?.client?.snap?.dec }));
try {
  await k.openHost({ outcome: 'class' });
  await k.join(0);
  await k.join(1);
  const [A, B] = k.students;
  for (const p of [A, B]) await p.waitForSelector('.tg-jcard.lobby', { timeout: 90000 });
  await k.host.evaluate(() => document.querySelector('[data-role="begin"]').click());
  for (const p of [A, B]) await k.inStory(p);
  await k.jump(B, 0, 'gather');
  await k.jump(A, 3, 'choice');
  await sleep(3500);
  await choose(A, 1);
  check(await through(A), 'Ava is free to wander after answering');

  // ---- a refresh while waiting: straight back to waiting, not through the question again
  await A.reload({ waitUntil: 'domcontentloaded' });
  await A.waitForSelector('#boot .gate.show', { timeout: 120000 });
  await A.click('#begin');
  await sleep(4000);
  const btn = await A.evaluate(() => { const b = [...document.querySelectorAll('.tg-jcard .btn')].find((x) => /return|continue|story/i.test(x.textContent)); b?.click(); return b?.textContent ?? (window.__story ? 'already in' : 'none'); });
  console.log('  after refresh:', btn);
  await k.inStory(A, 3);
  await sleep(5000);
  await through(A);
  await sleep(1500);
  const a1 = await st(A);
  check(/in/.test(a1.card) && /of 2/.test(a1.card), `after a refresh Ava is waiting with the class (${a1.card} · ${a1.obj})`);
  check(!(await A.$('.sx-choice')), 'and is not asked again');
  await k.shot(A, 'c-edge-refresh');

  // ---- the presenter calls; Ben is still in Chapter I
  await k.host.evaluate(() => window.__tgHost.host.callDecision());
  await sleep(1800);
  const b1 = await st(B);
  check(/closing/.test(b1.card), `Ben sees the call from Chapter I (${b1.card})`);
  await k.shot(B, 'c-edge-call');
  await B.keyboard.press('KeyG');
  await sleep(1200);
  await k.shot(B, 'c-edge-catchup');
  const can = await B.evaluate(() => { const b = document.querySelector('.tg-catch.show .btn'); b?.click(); return !!b; });
  check(can, 'Ben is offered the way to the roots');
  await sleep(1500);
  await k.inStory(B, 3);
  await choose(B, 1);
  await sleep(10500);
  const d = (await st(A)).dec;
  check(d?.r?.v === 'step_back' && d.r.b === 2, `decided: ${JSON.stringify(d)}`);
  await sleep(2000);
  await k.shot(A, 'c-edge-answer');

  // ---- somebody joins after the decision: their own voice still counts as theirs, and the class's answer stands
  await k.join(2);
  const C = k.students[2];
  await sleep(4000);
  await C.evaluate(() => [...document.querySelectorAll('.tg-jcard .btn')].find((x) => /story|begin/i.test(x.textContent))?.click());
  await k.inStory(C);
  await k.jump(C, 3, 'choice');
  await sleep(3500);
  await choose(C, 0);
  await sleep(3500);
  await k.shot(C, 'c-edge-late');
  const c1 = await st(C);
  check(c1.cut, 'the late student goes straight into the answer scene');
  let ending = '';
  for (let i = 0; i < 40 && !ending; i++) {
    await sleep(1500);
    ending = await C.evaluate(() => (/unwound|dimmed|curled/.test(document.body.innerText) ? 'restraint' : /pressed the flower into|Silver light travelled/.test(document.body.innerText) ? 'fall' : ''));
  }
  check(ending === 'restraint', `the late student lives with the class's answer (${ending})`);
  const r2 = await k.host.evaluate(() => window.__tgHost.host.state.decision.r);
  check(r2.p === 0 && r2.b === 2, `the result hasn't moved (${JSON.stringify(r2)})`);
} catch (e) {
  console.error('ERROR', e);
  check(false, 'ran to the end');
} finally {
  await k.finish();
  process.exit(k.failed ? 1 : 0);
}
