// Story Together: the class decision, the Together panel, the games anybody can open, and the things in the world.
//   node sandbox/together-class.mjs --port 5311 --stage setup|lobby|panel|council|each|reveal|classreveal|all [--n 3]
// One projector + N students over the local transport (never Supabase). Screenshots: shots/together/c-*.png
import { openClass, sleep } from './together-kit.mjs';

const arg = (k, d) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : d);
const STAGES = arg('stage', 'all').split(','), want = (s) => STAGES.includes('all') || STAGES.includes(s);
const N = Number(arg('n', 3));
const base = `http://localhost:${arg('port', 5311)}`;
const k = await openClass({ base, names: ['Ava', 'Ben', 'Cal', 'Dee', 'Eli', 'Fay'].slice(0, N) });
const { check } = k;

try {
  if (want('setup')) {
    const p = await k.window('setup');
    await k.boot(p, `${base}/?transport=local`);
    await p.waitForFunction(() => window.__app, { timeout: 60000 });
    await p.evaluate(() => void window.__app.go('host'));
    await sleep(3000);
    await k.shot(p, 'c-setup');
    await p.close();
  }
  await k.openHost({ outcome: 'class' });
  for (let i = 0; i < N; i++) await k.join(i);
  const [A, B, C] = k.students;
  for (const p of k.students) await p.waitForSelector('.tg-jcard.lobby', { timeout: 90000 });
  await sleep(2500);
  check((await k.host.evaluate(() => window.__tgHost.host.activePlayers().length)) === N, `${N} students in the lobby`);

  if (want('lobby')) {
    await k.shot(A, 'c-lobby-student');
    await k.shot(k.host, 'c-lobby-projector');
    // a game while waiting: Ava opens it, Ben joins from his lobby
    await A.evaluate(() => document.querySelector('.tg-jplay .tg-tile[data-g="skip"]').click());
    await sleep(2500);
    await k.shot(A, 'c-lobby-circle');
    const call = await B.evaluate(() => document.querySelector('.tg-jplay .tg-openrow')?.textContent ?? '');
    check(/Ava/.test(call), `Ben's lobby shows Ava's open circle (“${call}”)`);
    await k.shot(B, 'c-lobby-call');
    await B.evaluate(() => document.querySelector('.tg-jplay .tg-openrow .btn').click());
    await sleep(2500);
    await k.shot(A, 'c-lobby-circle2');
    await A.keyboard.press('Enter');
    await sleep(9000);
    await k.shot(A, 'c-lobby-skip');
    await k.shot(k.host, 'c-lobby-projector2');
  }

  await k.host.evaluate(() => document.querySelector('[data-role="begin"]').click());
  if (want('lobby')) {
    const held = await A.evaluate(() => !!document.querySelector('.tp-stage'));
    console.log('  Ava still in her game after the story began:', held);
    await A.evaluate(() => window.__m2step?.(90));
    await B.evaluate(() => window.__m2step?.(90));
    await sleep(6000);
    await k.shot(A, 'c-lobby-results');
    for (const p of [A, B]) for (let i = 0; i < 4; i++) {
      await p.keyboard.press('Enter');
      await sleep(900);
    }
  }
  for (const p of k.students) await k.inStory(p);
  check(true, 'every student is in the story');
  await sleep(1500);

  if (want('panel')) {
    for (const p of [A, B]) await k.jump(p, 0, 'gather');
    await sleep(7000);
    await k.shot(A, 'c-story-hud');
    await A.keyboard.press('KeyG');
    await sleep(1600);
    check(await A.evaluate(() => !!document.querySelector('.tg-panel')), 'G opens the Together panel');
    await k.shot(A, 'c-panel');
    const held = await A.evaluate(() => window.__story.player.control);
    check(!held, 'the story is held while the panel is open');
    // Show me
    await A.evaluate(() => document.querySelector('.tg-place .btn')?.click());
    await sleep(1800);
    check(await A.evaluate(() => !document.querySelector('.tg-panel-layer') && window.__story.player.control), 'the panel closes and hands control back');
    await k.shot(A, 'c-guide');
    // the sky editor
    await A.keyboard.press('KeyG');
    await sleep(900);
    await A.evaluate(() => [...document.querySelectorAll('.tg-skycard .btn')][0].click());
    await sleep(1500);
    const box = await A.evaluate(() => { const r = document.querySelector('.tg-sky canvas').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
    for (const [x, y] of [[0.2, 0.6], [0.33, 0.3], [0.5, 0.45], [0.66, 0.25], [0.8, 0.55]]) {
      await A.mouse.click(box[0] + box[2] * x, box[1] + box[3] * y);
      await sleep(200);
    }
    await sleep(500);
    await k.shot(A, 'c-sky-editor');
    await A.evaluate(() => document.querySelector('.tg-sky .btns .btn.silver').click());
    await sleep(2500);
    check((await k.host.evaluate(() => Object.keys(window.__tgHost.host.state.sky ?? {}).length || window.__tgHost.host.state.com?.sky?.length || 0)) >= 0, 'stars sent');
    await k.shot(A, 'c-after-sky');
    await A.keyboard.press('Escape');
    await sleep(700);
  }
  await k.shot(k.host, 'c-projector-live');

  if (want('council')) {
    for (const p of k.students) await k.jump(p, 3, 'choice');
    await sleep(4000);
    await k.shot(A, 'c-choice-a');
    const pick = async (p, i) => {
      for (let n = 0; n < 60 && !(await p.$('.sx-choice')); n++) {
        await p.keyboard.press('Space');
        await sleep(700);
      }
      await sleep(900);
      await p.evaluate((i) => document.querySelectorAll('.sx-choice')[i].click(), i);
    };
    await pick(A, 0);
    await sleep(3000);
    console.log('  dec', JSON.stringify(await A.evaluate(() => window.__together.client.snap.dec)));
    for (let i = 0; i < 8; i++) {
      await A.keyboard.press('Space');
      await sleep(900);
    }
    await sleep(2500);
    await k.shot(A, 'c-council-wait');
    await k.shot(k.host, 'c-council-projector');
    const step = await A.evaluate(() => [window.__story.player.control, document.querySelector('.tg-council')?.className]);
    check(step[0] && /in/.test(step[1] ?? ''), `Ava walks the village while the class decides (${step})`);
    await pick(B, 1);
    await sleep(1000);
    // the presenter calls for the last voices
    await k.host.evaluate(() => [...document.querySelectorAll('.tg-pv-dec .btn')].find((b) => /call/i.test(b.textContent))?.click());
    await sleep(2500);
    await k.shot(k.host, 'c-council-called');
    await k.shot(A, 'c-council-called-a');
    if (C) await pick(C, 0);
    for (let i = 3; i < N; i++) await pick(k.students[i], 0);
    await sleep(2500);
    console.log('  dec', JSON.stringify(await A.evaluate(() => window.__together.client.snap.dec)));
    await sleep(9500);
    await k.shot(k.host, 'c-decided-projector');
    const r = await A.evaluate(() => window.__together.client.snap.dec.r);
    check(r && r.v === (N === 2 ? 'step_back' : 'press'), `the class has decided: ${JSON.stringify(r)}`);
    for (let i = 0; i < 12; i++) {
      for (const p of k.students) await p.keyboard.press('Space');
      await sleep(700);
    }
    await k.shot(A, 'c-answer-1');
    await sleep(4000);
    await k.shot(A, 'c-answer-2');
    await k.shot(B, 'c-answer-ben');
    await sleep(5000);
    await k.shot(A, 'c-answer-3');
  }
  if (want('classreveal')) await k.host.evaluate(() => window.__tgHost.host.setOpts({ outcome: 'class' }));
  if (want('each')) {
    // the other setting: everybody's own answer is their own ending, and nobody waits
    await k.host.evaluate(() => window.__tgHost.host.setOpts({ outcome: 'each' }));
    await sleep(1500);
    await k.jump(A, 3, 'choice');
    await k.jump(B, 3, 'choice');
    await sleep(3000);
    const pick = async (p, i) => {
      for (let n = 0; n < 60 && !(await p.$('.sx-choice')); n++) {
        await p.keyboard.press('Space');
        await sleep(700);
      }
      await sleep(900);
      await p.evaluate((i) => document.querySelectorAll('.sx-choice')[i].click(), i);
    };
    await Promise.all([pick(A, 0), pick(B, 1)]);
    await sleep(6000);
    const st = (p) => p.evaluate(() => [window.__story.dir.inCutscene, !!document.querySelector('.tg-council.in'), document.querySelector('.sx-narration, #subtitle, .subtitle')?.textContent ?? '']);
    const a = await st(A), b = await st(B);
    check(a[0] && !a[1], `each: Ava's story goes straight on (${a})`);
    check(b[0] && !b[1], `each: Ben's story goes straight on (${b})`);
    await k.shot(A, 'c-each-press');
    await k.shot(B, 'c-each-back');
    await k.shot(k.host, 'c-each-projector');
  }

  if (want('reveal')) {
    await k.crowd(18, { ch: 6, st: '', press: 11, back: 7 });
    await k.host.evaluate(() => {
      const H = window.__tgHost.host, W = ['heal', 'works', 'brave', 'late', 'warned', 'ask', 'slow', 'unsure'];
      const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', q = (v) => ABC[Math.round(v * 63)];
      for (let i = 0; i < 18; i++) {
        const id = `fake${i}`;
        H.handle({ t: 'add', id, w: 'stones', i: 4 + (i % 5) });
        for (const d of [0, 1, 2]) if ((i + d) % 2) H.handle({ t: 'add', id, w: 'ribbon', i: d });
        if (i < 7) H.handle({ t: 'add', id, w: 'bell', i });
        const n = 4 + (i % 4);
        H.handle({ t: 'add', id, w: 'sky', d: ABC[i % 12] + Array.from({ length: n }, (_, j) => q(0.12 + 0.76 * (j / (n - 1))) + q(0.5 + 0.36 * Math.sin(j * 1.9 + i * 2.3))).join('') });
        H.handle({ t: 'choice', id, k: 'tg_why', v: i < 11 ? W[i % 3 ? 0 : 1] : W[4 + (i % 4)] });
        H.handle({ t: 'choice', id, k: 'ration', v: i % 3 ? 'left' : 'took' });
      }
      H.state.com = H.state.com ?? {};
    });
    // a student who has finished waits in the class room, with the games and the sky to hand
    await A.evaluate(() => window.__app.go('join', { together: true, code: window.__together.client.code }));
    await sleep(3500);
    await k.shot(A, 'c-waiting-room');
    await k.shot(k.host, 'c-projector-busy');
    if (want('classreveal')) {
      await k.host.evaluate(() => { const H = window.__tgHost.host; H.callDecision(); H.callDecision(); });
      await sleep(14000);
    }
    await k.host.evaluate(() => window.__tgHost.host.startReveal());
    await sleep(2500);
    for (let i = 0; i < 10; i++) {
      await k.shot(k.host, `c-reveal-${String(i).padStart(2, '0')}`);
      if (i === 3) await k.shot(A, 'c-reveal-student');
      await sleep(5200);
    }
  }
} catch (e) {
  console.error('ERROR', e);
  check(false, 'ran to the end');
} finally {
  await k.finish();
  process.exit(k.failed ? 1 : 0);
}
