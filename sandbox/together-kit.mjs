// Shared by the Story Together checks: one projector and N students in separate windows of one Chrome profile, over the
// LOCAL (BroadcastChannel) transport. Never touches Supabase.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));

export async function openClass({ base, out = 'shots/together', names = ['Ava', 'Ben', 'Cal'], w = 1280, h = 720, lowGfx = false }) {
  fs.mkdirSync(out, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: exe,
    headless: 'new',
    protocolTimeout: 600000,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-audio-output', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
  });
  const errors = [];
  let failed = 0;
  const kit = {
    browser, errors, names, students: [], host: null, code: '',
    check(cond, msg) {
      console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
      if (!cond) failed++;
      return !!cond;
    },
    get failed() {
      return failed;
    },
    /** a page in a window of its own, so no student's story is paused by another one being in front */
    async window(who, vw = w, vh = h) {
      const cdp = await browser.target().createCDPSession();
      const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', newWindow: true, width: vw, height: vh });
      const target = await browser.waitForTarget((t) => t._targetId === targetId);
      const page = await target.page();
      await page.setViewport({ width: vw, height: vh });
      page.on('pageerror', (e) => errors.push(`[${who}] pageerror: ${e.message} ${String(e.stack).split('\n').slice(1, 5).map((x) => x.trim().replace(/https?:\/\/[^/]+/, '')).join(' < ')}`));
      page.on('console', (m) => {
        const t = m.text();
        if (/\[together\]|\[app\] .*(fail|error)|\[test\]/i.test(t)) console.log(`  (${who}) ${t.slice(0, 260)}`);
        if (m.type() === 'error' && !/favicon|fonts\.g/.test(t)) errors.push(`[${who}] console.error: ${t.slice(0, 300)}`);
      });
      return page;
    },
    async boot(page, url) {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('#boot .gate.show', { timeout: 120000 });
      await page.click('#begin');
    },
    async openHost(opts = {}) {
      const p = (kit.host = await kit.window('host'));
      await kit.boot(p, `${base}/?host=story&transport=local`);
      await p.waitForFunction(() => window.__tgHost?.code, { timeout: 60000, polling: 300 });
      kit.code = await p.evaluate(() => window.__tgHost.code);
      await p.evaluate((o) => window.__tgHost.host.setOpts({ opening: false, ...o }), opts);
      console.log('room', kit.code);
    },
    async join(i, vw, vh, extra = '') {
      const p = await kit.window(names[i], vw, vh);
      await kit.boot(p, `${base}/?together=${kit.code}&transport=local&name=${names[i]}&pid=tge${i}&autojoin=1${lowGfx ? '&quality=low' : ''}&mgdebug${extra}`);
      kit.students[i] = p;
      return p;
    },
    async inStory(p, ch = null) {
      await p.waitForFunction((c) => window.__story && !window.__story.disposed && window.__together?.layer && (c === null || window.__story.chapterIndex === c), { timeout: 120000, polling: 300 }, ch);
    },
    async jump(p, chapter, step) {
      await p.evaluate((chapter, step) => void window.__app.go('story', { chapter, step }), chapter, step);
      await sleep(1200);
      await kit.inStory(p, chapter);
    },
    async shot(p, name, opts = {}) {
      await p.screenshot({ path: `${out}/${name}.png`, ...opts }).catch((e) => console.log('  (no shot)', e.message));
      console.log(`  shot ${name}`);
    },
    /** run an interactable's action as if E had been pressed beside it */
    use: (p, id) =>
      p.evaluate((id) => {
        const it = window.__story.interact['items'].get(id);
        if (!it) return false;
        Promise.resolve().then(() => it.onInteract()).catch((e) => e?.message !== 'story:cancelled' && console.error('[test] interact', e));
        return true;
      }, id),
    tp: (p, x, z, y = null, look = null) =>
      p.evaluate((x, z, y, look) => {
        const s = window.__story, V = s.player.pos.constructor, g = s.space.groundAt(x, (y ?? s.world.heightAt(x, z)) + 1.5, z, 3) ?? y ?? 0;
        s.player.teleport(new V(x, g, z));
        if (look) s.player.faceToward(new V(look[0], g, look[1]), true);
      }, x, z, y, look),
    /** classmates who only exist as messages: n lanterns spread over the village (or wherever `at` says) */
    async crowd(n, { ch = 3, st = 'choice', at = null, press = 0, back = 0 } = {}) {
      await kit.host.evaluate(
        (n, ch, st, at, press, back) => {
          const H = window.__tgHost.host, on = (m) => (H.onUp ?? H.handle).call(H, m);
          const N = ['Maya', 'Leo', 'Zara', 'Finn', 'Iris', 'Noah', 'Priya', 'Sam', 'Tess', 'Omar', 'Lily', 'Jude', 'Nina', 'Theo', 'Ruby', 'Kai', 'Elsa', 'Max', 'Yuki', 'Remy', 'Asha', 'Cole', 'Wren', 'Ines', 'Hugo', 'Mila'];
          const B = ['violet', 'red', 'blue', 'silver'];
          clearInterval(window.__crowd);
          const rep = (i) => {
            const a = i * 2.4, r = 14 + ((i * 7) % 30), t = performance.now() / 9000 + i;
            const [x, z] = at ? [at[0] + Math.cos(a) * (2 + (i % 6)), at[1] + Math.sin(a) * (2 + (i % 5))] : [Math.cos(a + Math.sin(t) * 0.1) * r, Math.sin(a + Math.sin(t) * 0.1) * r];
            on({ t: 'rep', id: `fake${i}`, ch, st, sp: 0, x, y: at?.[2] ?? 0, z, f: '' });
          };
          for (let i = 0; i < n; i++) {
            on({ t: 'join', id: `fake${i}`, name: N[i % N.length], bloom: B[i % 4], v: 1 });
            rep(i);
            if (i < press) on({ t: 'choice', id: `fake${i}`, k: 'press_flower', v: 'press' });
            else if (i < press + back) on({ t: 'choice', id: `fake${i}`, k: 'press_flower', v: 'step_back' });
          }
          window.__crowd = setInterval(() => { for (let i = 0; i < n; i++) rep(i); }, 3000);
        },
        n, ch, st, at, press, back,
      );
    },
    async finish() {
      if (errors.length) {
        console.log('--- page errors ---');
        for (const e of [...new Set(errors)].slice(0, 30)) console.log(e);
      }
      await browser.close();
      console.log(failed ? `RESULT: ${failed} FAILED` : 'RESULT: OK');
    },
  };
  return kit;
}
