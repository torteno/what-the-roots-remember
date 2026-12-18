// waiting for the class when the presenter hands the choice back, and when the projector goes away
import { openClass, sleep } from './together-kit.mjs';
const k = await openClass({ base: `http://localhost:${process.argv.includes('--port') ? process.argv[process.argv.indexOf('--port') + 1] : 5311}`, names: ['Ava', 'Ben'] });
const { check } = k;
const press = async (p, n) => { for (let i = 0; i < n; i++) { await p.keyboard.press('Space'); await sleep(650); } };
const choose = async (p, i) => {
  for (let n = 0; n < 60 && !(await p.$('.sx-choice')); n++) await press(p, 1);
  await sleep(900);
  await p.evaluate((i) => document.querySelectorAll('.sx-choice')[i].click(), i);
};
const text = (p) => p.evaluate(() => document.body.innerText);
const wait = async (p, re, s) => { for (let i = 0; i < s * 2; i++) { if (re.test(await text(p))) return true; await sleep(500); } return false; };
try {
  await k.openHost({ outcome: 'class' });
  await k.join(0); await k.join(1);
  const [A, B] = k.students;
  for (const p of [A, B]) await p.waitForSelector('.tg-jcard.lobby', { timeout: 90000 });
  await k.host.evaluate(() => document.querySelector('[data-role="begin"]').click());
  for (const p of [A, B]) await k.inStory(p);
  await k.jump(A, 3, 'choice');
  await sleep(3000);
  await choose(A, 0);
  await press(A, 8);
  await sleep(3000);
  // say why
  check(await k.use(A, 'tg_why'), 'the reason can be given at the roots');
  await sleep(1500);
  for (let n = 0; n < 12 && !(await A.$('.sx-choice')); n++) await press(A, 1);
  await sleep(800);
  await k.shot(A, 'c-why');
  await A.evaluate(() => document.querySelectorAll('.sx-choice')[1]?.click());
  await press(A, 6);
  check((await k.host.evaluate(() => window.__tgHost.host.state.players[0].choices.tg_why)) === 'works', 'the reason reached the class');
  await k.host.evaluate(() => window.__tgHost.host.setOpts({ outcome: 'each' }));
  check(await wait(A, /mine to give/, 25), 'choice handed back: the Elder says so');
  check(await wait(A, /pressed the flower into the exposed roots|Silver light/, 40), 'and their own answer stands');
  await k.host.evaluate(() => window.__tgHost.host.setOpts({ outcome: 'class' }));
  // the projector goes away while Ben is waiting
  await k.jump(B, 3, 'choice');
  await sleep(3000);
  await choose(B, 1);
  await press(B, 8);
  await k.host.close();
  check(await wait(B, /class has gone quiet/i, 75), 'projector gone: Ben is told, and can go on');
  await k.shot(B, 'c-quiet');
  await k.use(B, 'tg_alone');
  check(await wait(B, /mine, after all/, 25), 'he goes on with his own answer');
  check(await wait(B, /unwound the strands|wound\./, 60), 'and the story carries on');
} catch (e) { console.error('ERROR', e); check(false, 'ran to the end'); } finally { await k.finish(); process.exit(k.failed ? 1 : 0); }
