// every optional spot the class layer stands in the world: is it there, can it be reached, what does it look like?
import { openClass, sleep } from './together-kit.mjs';
const arg = (k, d) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : d);
const CH = arg('ch', '0,1,c,2,3,4,5').split(',');
const k = await openClass({ base: `http://localhost:${arg('port', 5311)}`, names: ['Ava'] });
const { check } = k;
try {
  await k.openHost({ outcome: 'class' });
  const A = await k.join(0);
  await A.waitForSelector('.tg-jcard.lobby', { timeout: 90000 });
  await k.crowd(9, { ch: 0, st: 'gather' });
  // the class has already made a few things
  await k.host.evaluate(() => {
    const H = window.__tgHost.host;
    for (let i = 0; i < 9; i++) {
      H.handle({ t: 'add', id: `fake${i}`, w: 'stones', i: 6 });
      for (const d of [0, 1, 2]) if ((i + d) % 3) H.handle({ t: 'add', id: `fake${i}`, w: 'ribbon', i: d });
    }
    H.handle({ t: 'add', id: 'fake1', w: 'bell', i: 2 });
    const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', q = (v) => ABC[Math.round(v * 63)];
    for (let i = 0; i < 9; i++) {
      const n = 4 + (i % 4);
      H.handle({ t: 'add', id: `fake${i}`, w: 'sky', d: ABC[i] + Array.from({ length: n }, (_, j) => q(0.12 + 0.76 * (j / (n - 1))) + q(0.5 + 0.36 * Math.sin(j * 1.9 + i * 2.3))).join('') });
    }
  });
  await k.host.evaluate(() => document.querySelector('[data-role="begin"]').click());
  await k.inStory(A);
  const look = async (name, p, d = 4.2) => {
    // stand on the open side of it, looking at it
    await A.evaluate((p, d) => {
      const s = window.__story, V = s.player.pos.constructor;
      let best = null;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * 6.283, x = p[0] + Math.cos(a) * d, z = p[2] + Math.sin(a) * d, g = s.space.groundAt(x, p[1] + 1.2, z, 2);
        if (g === null || Math.abs(g - p[1]) > 1) continue;
        const q = new V(x, g, z);
        s.space.collide(q, 0.5, g);
        const off = Math.hypot(q.x - x, q.z - z) + Math.abs(g - p[1]) * 0.3 + (Math.hypot(x, z) < Math.hypot(p[0], p[2]) ? 0.4 : 0);
        if (!best || off < best.off) best = { off, p: new V(x, g, z) };
      }
      if (!best) best = { p: new V(p[0] + 2, p[1], p[2]) };
      s.player.teleport(best.p);
      s.player.faceToward(new V(...p), true);
      s.player.camPitch = 0.22;
      s.player.camYaw += 0.42;
    }, p, d);
    await sleep(1600);
    await k.shot(A, `c-place-${name}`);
  };
  const info = () =>
    A.evaluate(() => {
      const P = window.__together.layer.places, v = (p) => [p.x, p.y, p.z].map((x) => +x.toFixed(2));
      return { space: P.space, step: window.__story ? document.querySelector('#objective')?.textContent : '', time: window.__story.world.timeOfDay, spots: P.spots.map((s) => [s.g, v(s.pos), s.on()]), bells: P.bells.map((b) => [b.i, v(b.pos)]), decks: P.decks.map((d) => [d.deck, v(d.pos)]), cairn: P.cairn ? v(P.cairn.root.position) : null, ribbons: P.ribbons?.count, list: P.list().map((x) => `${x.title} — ${x.line}`) };
    });
  const go = { 0: [0, 'gather'], 1: [1, 'canyon'], c: [1, 'cave'], 2: [2, 'distribute'], 3: [3, 'choice'], 4: [4, 'climb'], 5: [5, 'ruins'] };
  for (const c of CH) {
    const [ch, step] = go[c];
    await k.jump(A, ch, step);
    await sleep(6000);
    for (let i = 0; i < 12; i++) {
      if (await A.evaluate(() => !window.__story.dir.inCutscene && !window.__story.dlg.active)) break;
      await A.keyboard.press('Space');
      await sleep(1500);
    }
    const I = await info();
    console.log(`--- ${c} ${step}`, JSON.stringify(I));
    for (const [g, p] of I.spots) await look(`${c}-${g}`, p);
    if (!I.spots.length && I.cairn) await look(`${c}-cairn`, I.cairn);
    if (c === '0' || c === '2' || c === '3') {
      const want = { 0: 7, 2: 6, 3: 6 }[c];
      check(I.bells.length === want, `chapter ${c}: ${I.bells.length}/${want} bells placed`);
      for (const [i, p] of I.bells.slice(0, c === '0' ? 7 : 2)) await look(`${c}-bell${i}`, p, 3.4);
    }
    if (c === '4' || c === '5') {
      // the class sky: look straight at somebody's stars
      await A.evaluate(() => { const s = window.__story, V = s.player.pos.constructor; s.player.teleport(new V(-6, s.world.heightAt(-6, -66), -66)); });
      await sleep(3500);
      const S = await A.evaluate(() => { const st = window.__together.layer.stars; const w = [...st.where].sort((a, b) => a.dir.z - b.dir.z)[0]; if (!w) return { n: 0, k: st.k }; const s = window.__story; s.player.camYaw = Math.atan2(w.dir.x, w.dir.z); s.player.camPitch = -0.35; return { n: st.where.length, k: +st.k.toFixed(2), dir: w.dir.toArray().map((x) => +x.toFixed(2)), who: w.row[1] }; });
      console.log('  stars', JSON.stringify(S));
      await sleep(2500);
      await k.shot(A, `c-place-${c}-stars`);
      if (c === '5') check(!!I.cairn, 'the class cairn still stands after the fall');
    }
    if (I.decks.length) for (const [d, p] of I.decks) await look(`${c}-ribbon${d}`, p, 2.6);
  }
} catch (e) {
  console.error('ERROR', e);
  check(false, 'ran to the end');
} finally {
  await k.finish();
  process.exit(k.failed ? 1 : 0);
}
