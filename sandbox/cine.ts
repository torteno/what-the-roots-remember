// Cinematic sandbox: boots engine + world, plays the opening.
//   ?t=57.1      start at a song time      ?freeze=1  pause there (screenshots)
//   ?then=story|menu|host (default story → a stub Story screen that shows the handoff pose)
//   ?autoplay=1  skip the click-to-start gate (headless)   ?q=high  quality
// Keys: K pause/resume · ←/→ ±1 s (Shift ±0.1) · [ / ] previous / next shot · R restart
// window.__cine: seek(t), pause(), resume(), t, shot, clock
import '../src/ui/styles.css';
import * as THREE from 'three';
import { app, registerScreen, type Screen } from '../src/app';
import { audio } from '../src/audio';
import { getEngine } from '../src/core/engine';
import { h } from '../src/ui/dom';

const q = new URLSearchParams(location.search);
const startAt = Number(q.get('t') ?? 0) || 0;
const freeze = q.get('freeze') === '1';
const then = q.get('then') ?? 'story';

class StubTarget implements Screen {
  constructor(private name: string) {}
  mount(root: HTMLElement, params: Record<string, any> = {}) {
    const engine = getEngine();
    const cam = engine.camera;
    const info = JSON.stringify(params, (_k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v), 1);
    // hold the handed-off pose (no pop expected)
    if (params.camera) {
      cam.position.fromArray(params.camera.position);
      cam.quaternion.fromArray(params.camera.quaternion);
      cam.fov = params.camera.fov;
      cam.updateProjectionMatrix();
    }
    root.appendChild(
      h('div.panel.cine-sandbox', { style: 'position:absolute;left:16px;top:16px;padding:14px 18px;max-width:440px;font:12px ui-monospace,monospace;white-space:pre-wrap' },
        h('div.t-title', { style: 'font-size:.8rem;color:var(--amber);margin-bottom:6px' }, `→ ${this.name}`), info,
        h('div', { style: 'margin-top:10px' }, h('button.btn', { onclick: () => app.go('opening', { then, startAt: 0 }) }, 'Replay opening'))),
    );
    void THREE;
  }
  unmount() {}
}
registerScreen('opening', () => import('../src/cinematic/OpeningScreen'));
registerScreen('story', async () => ({ default: class extends StubTarget { constructor() { super('story'); } } }));
registerScreen('menu', async () => ({ default: class extends StubTarget { constructor() { super('menu'); } } }));
registerScreen('host', async () => ({ default: class extends StubTarget { constructor() { super('host'); } } }));

function hud() {
  const time = h('span', '0.00');
  const shot = h('span', '');
  const bar = h('div', { style: 'position:relative;height:8px;margin-top:6px;background:rgba(255,255,255,.08);border-radius:4px;cursor:pointer;width:420px' });
  const head = h('div', { style: 'position:absolute;top:-3px;width:2px;height:14px;background:#ffdf9e' });
  bar.appendChild(head);
  const el = h('div.cine-sandbox', { style: 'position:fixed;left:12px;top:10px;z-index:200;font:12px ui-monospace,monospace;color:#cfe;text-shadow:0 1px 2px #000;pointer-events:auto' },
    h('div', time, ' s · ', shot), bar);
  document.body.appendChild(el);
  const END = 86;
  let built = false;
  bar.addEventListener('click', (e) => {
    const r = bar.getBoundingClientRect();
    (window as any).__cine?.seek(((e.clientX - r.left) / r.width) * END);
  });
  const tick = () => {
    const c = (window as any).__cine;
    if (c) {
      if (!built) {
        built = true;
        for (const s of c.shots) {
          const seg = h('div', { title: s.id, style: `position:absolute;top:0;height:8px;left:${(s.start / END) * 100}%;width:${((Math.min(s.end, END) - s.start) / END) * 100}%;border-left:1px solid rgba(0,0,0,.6);background:hsla(${(s.start * 37) % 360},50%,55%,.45)` });
          bar.insertBefore(seg, head);
        }
      }
      time.textContent = c.t.toFixed(2);
      shot.textContent = `${c.shot} · ${c.clock} · ${getEngine().stats.fps.toFixed(0)} fps`;
      head.style.left = `${(c.t / END) * 100}%`;
    }
    requestAnimationFrame(tick);
  };
  tick();
  window.addEventListener('keydown', (e) => {
    const c = (window as any).__cine;
    if (!c) return;
    if (e.code === 'KeyK') {
      pausedFlag = !pausedFlag;
      if (pausedFlag) c.pause();
      else c.resume();
    }
    else if (e.code === 'ArrowRight') c.seek(c.t + (e.shiftKey ? 0.1 : 1));
    else if (e.code === 'ArrowLeft') c.seek(c.t - (e.shiftKey ? 0.1 : 1));
    else if (e.code === 'BracketRight' || e.code === 'BracketLeft') {
      const list = c.shots as { start: number }[];
      const i = list.findIndex((s, k) => c.t >= s.start && (k === list.length - 1 || c.t < list[k + 1].start));
      const j = Math.max(0, Math.min(list.length - 1, i + (e.code === 'BracketRight' ? 1 : -1)));
      c.seek(list[j].start + 0.01);
    } else if (e.code === 'KeyR') c.seek(0);
  });
}
let pausedFlag = freeze;

async function main() {
  const engine = getEngine();
  engine.start();
  const status = h('div', { style: 'position:fixed;inset:0;display:grid;place-items:center;z-index:300;font:14px Inter,sans-serif;color:#cfe;background:#050806' }, 'Building world…');
  document.body.appendChild(status);
  const { createWorld } = await import('../src/world/World');
  const world = await createWorld((p, l) => (status.textContent = `Building world… ${Math.round(p * 100)}% ${l}`));
  world.attach();
  (window as any).__THREE = THREE;
  const go = async () => {
    status.remove();
    try {
      await audio.unlock();
    } catch {
      /* no audio */
    }
    hud();
    await app.go('opening', { then, startAt, freeze });
  };
  if (freeze || q.get('autoplay') === '1') return go();
  status.textContent = '';
  status.appendChild(h('button.btn.primary.big', { onclick: go }, `Play opening${startAt ? ` from ${startAt}s` : ''}`));
}
main().catch((e) => console.error(e));

// ---------------------------------------------------------------- dev: framing checker
// __cineCheck(t0, t1, step): samples the film's camera, raycasts the camera's motion and its line of
// sight to the look target against the world, and reports clipping / blocked shots per shot.
(window as any).__cineCheck = (t0 = 0, t1 = 84, step = 0.1) => {
  const c = (window as any).__cine;
  const world = (window as any).__world;
  if (!c || !world) return 'not ready';
  const rc = new THREE.Raycaster();
  const objs: THREE.Object3D[] = [];
  world.scene.traverse((o: THREE.Object3D) => {
    const m = o as THREE.Mesh;
    if ((m.isMesh || (o as any).isInstancedMesh) && o.visible && !o.name.startsWith('cine') && !/sky/i.test(o.name) && !(m.material as any)?.transparent && !(o as any).isSkinnedMesh) {
      let p: THREE.Object3D | null = o;
      let vis = true;
      while (p) { if (!p.visible) vis = false; p = p.parent; }
      const g = m.geometry as THREE.BufferGeometry | undefined;
      if (vis && g && !(g.boundingSphere && g.boundingSphere.radius > 2000)) objs.push(o);
    }
  });
  const H = (x: number, z: number) => world.heightAt(x, z);
  const trees = ((world as any).forest?.instances ?? []) as { x: number; y: number; z: number; cy: number }[];
  const out: Record<string, { n: number; clip: number; under: number; tree: number; blocked: number; first: string }> = {};
  const A = new THREE.Vector3(), B = new THREE.Vector3(), L = new THREE.Vector3(), d = new THREE.Vector3();
  let prev: THREE.Vector3 | null = null;
  let lastId = '';
  for (let t = t0; t <= t1; t += step) {
    const sh = (c.shots as any[]).filter((s) => t >= s.start).pop();
    if (!sh || sh.scene !== 'world') { prev = null; continue; }
    if (sh.id !== lastId) { prev = null; lastId = sh.id; }
    const p = c.evalPose(t);
    B.fromArray(p.pos);
    L.fromArray(p.look);
    const r = (out[sh.id] ??= { n: 0, clip: 0, under: 0, tree: 0, blocked: 0, first: '' });
    r.n++;
    const note = (s: string) => { if (!r.first) r.first = `${t.toFixed(1)}:${s}`; };
    if (B.y < H(B.x, B.z) + 0.4) { r.under++; note('under terrain'); }
    for (const tr of trees) {
      const hs = (tr.cy - tr.y) * 2;
      if (Math.hypot(B.x - tr.x, B.z - tr.z) < 0.14 * hs && B.y < tr.y + hs) { r.tree++; note(`in tree @${tr.x.toFixed(0)},${tr.z.toFixed(0)}`); break; }
    }
    if (prev && prev.distanceTo(B) > 1e-3) {
      A.copy(prev);
      d.subVectors(B, A);
      const len = d.length();
      rc.set(A, d.normalize());
      rc.far = len + 0.3;
      const hit = rc.intersectObjects(objs, false)[0];
      if (hit) { r.clip++; note(`clips ${hit.object.name || hit.object.type}`); }
    }
    d.subVectors(L, B);
    const dist = d.length();
    rc.set(B, d.normalize());
    rc.far = Math.min(dist * 0.85, 120);
    const h2 = rc.intersectObjects(objs, false)[0];
    if (h2 && h2.distance < Math.min(dist * 0.6, 60)) { r.blocked++; if (r.blocked === 1) r.first ||= `${t.toFixed(1)}:LOS ${h2.object.name || h2.object.type}@${h2.distance.toFixed(1)}`; }
    prev = B.clone();
  }
  return Object.entries(out).map(([k, v]) => `${k}: n${v.n} clip${v.clip} under${v.under} tree${v.tree} blocked${v.blocked} ${v.first}`).join('\n');
};
