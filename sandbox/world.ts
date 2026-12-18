// WORLD SANDBOX: free-fly camera + controls for time of day, corruption, canyon stars, moss glow,
// dust, fog, quality, preset views; FPS + draw calls. URL params for screenshots:
//   ?view=village|home|overlook|vista|cavedoor|cave &t=6.8 &c=0.5 &stars=1 &moss=1 &dust=0 &q=low
// window.__world / window.__sandbox are exposed for --eval.
import '../src/ui/styles.css';
import * as THREE from 'three';
import { getEngine } from '../src/core/engine';
import { createWorld } from '../src/world/World';
import { RIVER_Y, ANCHORS, canyonCenterX, MOTHER_TREE } from '../src/world/layout';
import type { World } from '../src/world/types';
import type { QualityLevel } from '../src/core/quality';
import { sunDirection } from '../src/world/env/timeOfDay';
import { RIVER_SURFACE as RS, WATERFALL_Z } from '../src/world/env/terrain';

const params = new URLSearchParams(location.search);
const engine = getEngine();
engine.start();

const panel = document.createElement('div');
panel.style.cssText =
  'position:fixed;top:10px;left:10px;z-index:50;background:rgba(10,14,12,.78);color:#efe8db;font:12px Inter,system-ui;padding:10px 12px;border-radius:10px;border:1px solid rgba(243,196,119,.35);width:250px;user-select:none';
panel.innerHTML = '<b style="font-family:Cinzel;letter-spacing:.15em">WORLD SANDBOX</b><div id="sb-load">loading…</div>';
document.body.appendChild(panel);
const stats = document.createElement('div');
stats.style.cssText = 'position:fixed;top:10px;right:10px;z-index:50;background:rgba(10,14,12,.7);color:#7ff0dc;font:12px ui-monospace,monospace;padding:6px 10px;border-radius:8px';
document.body.appendChild(stats);

let world: World;
let caveDetach: (() => void) | null = null;
let worldDetach: (() => void) | null = null;

// ---------------------------------------------------------------- free-fly camera
const keys = new Set<string>();
let yaw = 0, pitch = 0, dragging = false;
addEventListener('keydown', (e) => keys.add(e.code));
addEventListener('keyup', (e) => keys.delete(e.code));
engine.canvas.addEventListener('mousedown', () => (dragging = true));
addEventListener('mouseup', () => (dragging = false));
addEventListener('mousemove', (e) => {
  if (!dragging) return;
  yaw -= e.movementX * 0.003;
  pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.003, -1.5, 1.5);
});
function syncAngles(cam: THREE.Camera) {
  const d = cam.getWorldDirection(new THREE.Vector3());
  yaw = Math.atan2(-d.x, -d.z);
  pitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
}
engine.onUpdate((dt) => {
  const cam = engine.camera;
  if (!cam) return;
  cam.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  const sp = (keys.has('ShiftLeft') ? 60 : 12) * dt;
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
  const r = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
  if (keys.has('KeyW')) cam.position.addScaledVector(f, sp);
  if (keys.has('KeyS')) cam.position.addScaledVector(f, -sp);
  if (keys.has('KeyD')) cam.position.addScaledVector(r, sp);
  if (keys.has('KeyA')) cam.position.addScaledVector(r, -sp);
  if (keys.has('KeyE')) cam.position.y += sp;
  if (keys.has('KeyQ')) cam.position.y -= sp;
}, 0);

// ---------------------------------------------------------------- views
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function doorShot(ang: number, dist: number, h: number): [THREE.Vector3, THREE.Vector3] {
  const a = (window as any).__world.anchors;
  const base: THREE.Vector3 = a.caveEntrance, front: THREE.Vector3 = a.caveDoorFront;
  const f = front.clone().sub(base).setY(0).normalize();
  const dir = f.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
  return [base.clone().addScaledVector(dir, dist).add(new THREE.Vector3(0, h, 0)), base.clone().add(new THREE.Vector3(0, 2, 0))];
}

const views: Record<string, () => [THREE.Vector3, THREE.Vector3]> = {
  village: () => [V(34, 58, 58), V(-6, 18, -8)],
  // main menu backdrop orbit (MenuScreen: r 150, y 42, angle 2.2)
  menu: () => [V(Math.cos(2.2) * 150, 42, Math.sin(2.2) * 150), V(Math.cos(3.1) * 25, 58, Math.sin(3.1) * 25)],
  // opening title: opposite the sun at D~236, looking at the Mother Tree crown
  title: () => {
    const s = sunDirection(6.8);
    const az = Math.atan2(s.z, s.x);
    return [V(-Math.cos(az) * 236, 62, -Math.sin(az) * 236), V(0, 107, 0)];
  },
  // opening blue-hour canopy glide
  canopy: () => [V(-232, 115, 101), V(-80, 102, 30)],
  // eye level in the village near the Mother Tree roots, and a low overview (corruption checks)
  ground: () => [V(26, 1.8, 30), V(0, 1.5, 0)],
  lowview: () => [V(46, 9, 52), V(0, 0, 0)],
  // cave door review shots (computed from the live anchors: door base + facing)
  doorFront: () => doorShot(0, 8, 2.2),
  doorL: () => doorShot(-0.75, 8, 2.2),
  doorR: () => doorShot(0.75, 8, 2.2),
  doorHigh: () => doorShot(0.2, 11, 9),
  home: () => [ANCHORS.homeWindow.clone().add(V(0, 0.1, 0)), V(0, 38, 0)],
  overlook: () => [ANCHORS.canyonOverlook.clone().add(V(-2, 2.2, 0)), V(canyonCenterX(15) + 30, -40, 25)],
  vista: () => [ANCHORS.eastVista.clone().add(V(0, 4, 0)), V(0, 30, 0)],
  cavedoor: () => [ANCHORS.caveEntrance.clone().add(V(-11, 3, 3)), ANCHORS.caveEntrance.clone().add(V(0, 2, 0))],
  forest: () => [V(-140, 3, 30), V(-170, 14, -10)],
  // Chapter II start: on the west shore looking across the river at the cave door
  ch2: () => [V(157.5, -93.6, -54), V(184, -94, -60)],
  // from a cascade landing high on the west wall, looking down the canyon floor
  cascade: () => [V(152, -68, -38), V(176, -95.5, -60)],
  // river review shots
  wade: () => [V(canyonCenterX(-20) - 2, RS + 1.75, -20), V(canyonCenterX(-36), RS + 0.2, -36)],
  riverBridge: () => [V(167, RS + 3.6, -58.5), V(canyonCenterX(-25), RS - 0.5, -25)],
  waterfall: () => [V(canyonCenterX(WATERFALL_Z) - 2, RS + 3, WATERFALL_Z - 16), V(canyonCenterX(WATERFALL_Z) + 16, RS + 9, WATERFALL_Z)],
  rapids: () => [V(canyonCenterX(168) + 4, RS + 3, 168), V(canyonCenterX(135), RS, 135)],
  canyonHigh: () => [V(canyonCenterX(-120) - 25, RS + 55, -120), V(canyonCenterX(-50), RS, -50)],
  canyonfloor: () => [V(canyonCenterX(-25) - 8, RIVER_Y + 3.5, -25), V(canyonCenterX(-80), -82, -90)],
};
function setView(name: string) {
  if (name === 'cave') {
    if (!caveDetach) {
      worldDetach?.();
      worldDetach = null;
      caveDetach = world.cave.attach();
      engine.post.setGrade('cave');
    }
    syncAngles(world.cave.camera);
    return;
  }
  if (caveDetach) {
    caveDetach();
    caveDetach = null;
    worldDetach = world.attach();
  }
  const v = views[name] ?? views.village;
  const [p, look] = v();
  world.camera.position.copy(p);
  world.camera.lookAt(look);
  syncAngles(world.camera);
}

function gradeFor(h: number) {
  if (h < 5 || h > 20.3) return 'night';
  if (h < 7.6) return 'dawn';
  if (h < 17) return 'day';
  return 'dusk';
}

// ---------------------------------------------------------------- boot
createWorld((p, l) => ((document.getElementById('sb-load')!.textContent = `${Math.round(p * 100)}% ${l}`))).then(async (w) => {
  world = w;
  worldDetach = w.attach();
  await w.cave.build();
  const num = (k: string, d: number) => (params.has(k) ? parseFloat(params.get(k)!) : d);
  const st = { t: num('t', 6.8), c: num('c', 0), stars: num('stars', 0), moss: num('moss', 1), dust: num('dust', 0), fog: num('fog', 1), autoGrade: true };
  const apply = () => {
    w.setTimeOfDay(st.t);
    w.setCorruption(st.c);
    w.setCanyonStars(st.stars);
    w.setMossGlow(st.moss);
    w.setDust(st.dust);
    w.setFog(st.fog);
    if (st.autoGrade && !caveDetach) engine.post.setGrade(gradeFor(st.t) as any);
    if (st.autoGrade) engine.post.setSilver(st.c * 0.8);
  };
  apply();
  setView(params.get('view') ?? 'village');

  const load = document.getElementById('sb-load')!;
  load.remove();
  const slider = (label: string, key: keyof typeof st, min: number, max: number, step: number) => {
    const row = document.createElement('label');
    row.style.cssText = 'display:block;margin-top:6px';
    const val = document.createElement('span');
    val.style.float = 'right';
    const inp = document.createElement('input');
    inp.type = 'range';
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.value = String(st[key]);
    inp.style.width = '100%';
    const upd = () => {
      (st as any)[key] = parseFloat(inp.value);
      val.textContent = inp.value;
      apply();
    };
    inp.oninput = upd;
    row.append(label, val, inp);
    val.textContent = inp.value;
    panel.appendChild(row);
  };
  slider('Time of day', 't', 0, 24, 0.05);
  slider('Corruption', 'c', 0, 1, 0.01);
  slider('Canyon stars', 'stars', 0, 1, 0.01);
  slider('Moss glow', 'moss', 0, 2, 0.01);
  slider('Dust', 'dust', 0, 1, 0.01);
  slider('Fog', 'fog', 0.2, 3, 0.05);
  const qs = document.createElement('select');
  for (const l of ['low', 'medium', 'high', 'ultra']) qs.add(new Option(l, l, false, l === engine.quality.level));
  qs.onchange = () => {
    const u = new URL(location.href);
    u.searchParams.set('q', qs.value as QualityLevel);
    location.href = u.toString();
  };
  const qrow = document.createElement('div');
  qrow.style.marginTop = '8px';
  qrow.append('Quality ', qs);
  panel.appendChild(qrow);
  const vrow = document.createElement('div');
  vrow.style.cssText = 'margin-top:8px;display:flex;flex-wrap:wrap;gap:4px';
  for (const n of [...Object.keys(views), 'cave']) {
    const b = document.createElement('button');
    b.textContent = n;
    b.style.cssText = 'font-size:11px;padding:3px 6px;border-radius:6px;border:1px solid #555;background:#1b1512;cursor:pointer';
    b.onclick = () => setView(n);
    vrow.appendChild(b);
  }
  panel.appendChild(vrow);
  const fx = document.createElement('div');
  fx.style.cssText = 'margin-top:8px;display:flex;flex-wrap:wrap;gap:4px';
  for (const k of ['petals', 'silver', 'dust', 'leaves', 'embers', 'pollen'] as const) {
    const b = document.createElement('button');
    b.textContent = k;
    b.style.cssText = 'font-size:11px;padding:3px 6px;border-radius:6px;border:1px solid #555;background:#12201c;cursor:pointer';
    b.onclick = () => {
      const c = engine.camera;
      const at = c.position.clone().add(c.getWorldDirection(new THREE.Vector3()).multiplyScalar(6));
      w.burst(k, at, 80);
    };
    fx.appendChild(b);
  }
  const sh = document.createElement('button');
  sh.textContent = 'shake';
  sh.style.cssText = 'font-size:11px;padding:3px 6px;border-radius:6px;border:1px solid #555;background:#2a1612;cursor:pointer';
  sh.onclick = () => w.shake(0.8, 1.2);
  fx.appendChild(sh);
  panel.appendChild(fx);
  const help = document.createElement('div');
  help.style.cssText = 'margin-top:8px;color:#a39b8d';
  help.textContent = 'Drag to look · WASD/QE fly · Shift fast';
  panel.appendChild(help);
  (window as any).__sandbox = { setView, apply, st, MOTHER_TREE };
  (window as any).__THREE = THREE; // for probe scripts (raycasts)
  if (params.has('hideui')) panel.style.display = stats.style.display = 'none';
});

setInterval(() => {
  const s = engine.stats;
  const p = engine.camera?.position;
  stats.textContent = `${s.fps.toFixed(0)} fps · ${s.frameMs.toFixed(1)} ms · ${s.drawCalls} calls · ${(s.triangles / 1000).toFixed(0)}k tris · ${engine.quality.level}` + (p ? ` · (${p.x.toFixed(0)}, ${p.y.toFixed(0)}, ${p.z.toFixed(0)})` : '');
}, 500);
