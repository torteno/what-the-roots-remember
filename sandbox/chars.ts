// Characters sandbox: lineup of every kind, pose/speed controls, walking circles, ambient crowd.
// Screenshot control: window.__chars (see bottom).
import '../src/ui/styles.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { getEngine } from '../src/core/engine';
import { CollisionWorld } from '../src/world/collision';
import { ANCHORS } from '../src/world/layout';
import { U } from '../src/world/uniforms';
import type { CharacterKind, CharacterPose } from '../src/world/types';
import { createAmbientCrowd, createCharacter, type AmbientCrowd, type Rig } from '../src/world/hero/characters';

const engine = getEngine();
engine.autoQuality = false;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 600);
engine.setView(scene, camera);
engine.post.setGrade('day');
scene.background = new THREE.Color(0x9fb4b8);
scene.fog = new THREE.Fog(0x9fb4b8, 30, 160);
U.uSkyColor.value.set(0.62, 0.72, 0.85);

// lighting
scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x4a3b2a, 1.25));
const key = new THREE.DirectionalLight(0xffe4c0, 2.6);
key.position.set(6, 10, 7);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = key.shadow.camera.bottom = -14;
key.shadow.camera.right = key.shadow.camera.top = 14;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
scene.add(key, key.target);
const fill = new THREE.DirectionalLight(0x9cc8ff, 0.6);
fill.position.set(-6, 4, -5);
scene.add(fill);

// ground: soft mossy disc
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(200, 64).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x5d6b3e, roughness: 1 }),
);
ground.receiveShadow = true;
scene.add(ground);
const stage = new THREE.Mesh(new THREE.CircleGeometry(9, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x7b6a4c, roughness: 1 }));
stage.position.y = 0.005;
stage.receiveShadow = true;
scene.add(stage);

const controls = new OrbitControls(camera, engine.canvas);
controls.target.set(0, 0.9, 0);
camera.position.set(0, 1.8, 11);
controls.update();

// ---------------------------------------------------------------- characters
const KINDS: CharacterKind[] = ['protagonist', 'elder', 'villager', 'gatherer', 'healer', 'builder', 'child'];
let rigs: { rig: Rig; base: THREE.Vector3; circle?: { r: number; a: number; w: number } }[] = [];
let crowd: AmbientCrowd | null = null;
let pose: CharacterPose = 'idle';
let speed = 0;
let mode = 'lineup';
const root = new THREE.Group();
scene.add(root);

function clear() {
  stress.on = false;
  for (const r of rigs) r.rig.dispose();
  rigs = [];
  if (crowd) {
    crowd.group.removeFromParent();
    crowd = null;
  }
}

function lineup(seeds = 2) {
  clear();
  mode = 'lineup';
  KINDS.forEach((k, i) => {
    for (let s = 0; s < seeds; s++) {
      const rig = createCharacter({ kind: k, seed: s + 1 });
      const x = (i - (KINDS.length - 1) / 2) * 1.25 + (s - (seeds - 1) / 2) * 0.0;
      const z = -s * 1.6;
      rig.object.position.set(x, 0, z);
      root.add(rig.object);
      rig.setPose(pose);
      rigs.push({ rig, base: rig.object.position.clone() });
    }
  });
}

function single(kind: CharacterKind, seed = 1) {
  clear();
  mode = 'single';
  const rig = createCharacter({ kind, seed });
  root.add(rig.object);
  rig.setPose(pose);
  rigs.push({ rig, base: new THREE.Vector3() });
}

function circles() {
  clear();
  mode = 'circles';
  KINDS.forEach((k, i) => {
    const rig = createCharacter({ kind: k, seed: i + 3 });
    root.add(rig.object);
    rig.setPose(pose === 'idle' ? 'walk' : pose);
    rigs.push({ rig, base: new THREE.Vector3(), circle: { r: 2 + i * 0.9, a: i * 0.9, w: 1 } });
  });
}

function crowdDemo(count = 30) {
  clear();
  mode = 'crowd';
  const col = new CollisionWorld();
  col.terrain = () => 0;
  crowd = createAmbientCrowd({ scene, collision: col, heightAt: () => 0, quality: engine.quality, count, paths: [] });
  // markers for fire pits + Mother Tree trunk
  for (const f of ANCHORS.firePits) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 0.25, 12), new THREE.MeshStandardMaterial({ color: 0x3a2a20, emissive: 0xff7a30, emissiveIntensity: 0.6 }));
    m.position.set(f.x, 0.12, f.z);
    root.add(m);
  }
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(10, 16, 30, 32), new THREE.MeshStandardMaterial({ color: 0x6b3a26 }));
  trunk.position.y = 15;
  root.add(trunk);
  camera.position.set(0, 45, 85);
  controls.target.set(0, 0, 20);
  controls.update();
  scene.fog = new THREE.Fog(0x9fb4b8, 80, 300);
}

// ---------------------------------------------------------------- stress mode (robustness of secondary motion)
// one cloaked runner on a big circle, chase camera from behind, driven by its OWN unclamped clock (like a
// cinematic synced to music): a busy-wait stall therefore arrives as one huge dt, exactly the bug scenario.
const stress = {
  on: false,
  kind: 'protagonist' as CharacterKind,
  v: 4.5,
  r: 9,
  a: 0,
  centre: new THREE.Vector3(),
  last: 0,
  stallMs: 0,
  spike: 0,
  freezeIn: -1,
  frozen: false,
  frames: 0,
  log: [] as { f: number; dt: number; ang: number; dAng: number }[],
  prevAng: [] as number[],
};
function hemAngles(rig: Rig) {
  const out: number[] = [];
  for (let i = 0; i < 8; i++) {
    const q = (rig as any).bones[20 + i].quaternion as THREE.Quaternion;
    out.push(2 * Math.acos(Math.min(1, Math.abs(q.w))));
  }
  const tq = (rig as any).bones[28].quaternion as THREE.Quaternion;
  out.push(2 * Math.acos(Math.min(1, Math.abs(tq.w))));
  return out;
}
function stressMode(kind: CharacterKind = 'protagonist', pose: CharacterPose = 'run', v = 4.5) {
  clear();
  mode = 'stress';
  const rig = createCharacter({ kind, seed: 1 });
  root.add(rig.object);
  rig.setPose(pose);
  rigs.push({ rig, base: new THREE.Vector3() });
  Object.assign(stress, { on: true, kind, v, a: 0, last: performance.now(), stallMs: 0, spike: 0, freezeIn: -1, frozen: false, frames: 0, log: [], prevAng: [] });
  stress.centre.set(0, 0, 0);
}
function stressFrame() {
  const now = performance.now();
  let dt = (now - stress.last) / 1000;
  stress.last = now;
  if (stress.stallMs > 0) {
    // a real main-thread stall inside this frame: the NEXT frame sees the whole gap as one dt
    const until = now + stress.stallMs;
    stress.stallMs = 0;
    while (performance.now() < until) {
      /* busy wait */
    }
  }
  if (stress.spike) {
    dt = stress.spike;
    stress.spike = 0;
  }
  if (stress.frozen) return;
  const e = rigs[0];
  if (!e) return;
  stress.a += (stress.v / stress.r) * dt;
  const a = stress.a;
  e.rig.object.position.set(stress.centre.x + Math.sin(a) * stress.r, 0, stress.centre.z + Math.cos(a) * stress.r);
  e.rig.object.rotation.y = a + Math.PI / 2;
  e.rig.update(dt, stress.v);
  // chase camera, 3/4 behind
  const o = e.rig.object;
  const yaw = o.rotation.y;
  camera.position.set(o.position.x - Math.sin(yaw) * 3.2 + Math.cos(yaw) * 1.1, 1.9, o.position.z - Math.cos(yaw) * 3.2 - Math.sin(yaw) * 1.1);
  controls.target.set(o.position.x, 1.05, o.position.z);
  camera.lookAt(controls.target);
  const ang = hemAngles(e.rig);
  const dAng = stress.prevAng.length ? Math.max(...ang.map((x, i) => Math.abs(x - stress.prevAng[i]))) : 0;
  stress.prevAng = ang;
  stress.log.push({ f: stress.frames++, dt: +dt.toFixed(3), ang: +Math.max(...ang).toFixed(3), dAng: +dAng.toFixed(3) });
  if (stress.log.length > 400) stress.log.shift();
  if (stress.freezeIn >= 0 && stress.freezeIn-- === 0) stress.frozen = true;
}

engine.onUpdate((dt, t) => {
  U.uTime.value = t;
  if (stress.on) {
    stressFrame();
    return;
  }
  for (const r of rigs) {
    if (r.circle && speed + 1.4 > 0) {
      const v = pose === 'run' ? Math.max(speed, 4.5) : speed || 1.4;
      r.circle.a += (v / r.circle.r) * dt;
      const a = r.circle.a;
      r.rig.object.position.set(Math.sin(a) * r.circle.r, 0, Math.cos(a) * r.circle.r);
      r.rig.object.rotation.y = a + Math.PI / 2;
      r.rig.update(dt, v);
    } else r.rig.update(dt, speed);
  }
  crowd?.update(dt, t);
  controls.update();
});
engine.start();

// ---------------------------------------------------------------- UI
const ui = document.createElement('div');
ui.style.cssText = 'position:fixed;left:12px;top:12px;z-index:50;background:rgba(10,14,12,.72);color:#e8e2d0;padding:10px 12px;border-radius:8px;font:13px Inter,sans-serif;display:flex;flex-direction:column;gap:6px;min-width:220px';
const POSES: CharacterPose[] = ['idle', 'walk', 'run', 'sit', 'climb', 'reach', 'kneel', 'fall', 'hang', 'cheer', 'argue', 'carry'];
ui.innerHTML = `
  <b style="font-family:Cinzel,serif;letter-spacing:.08em">Characters</b>
  <label>Pose <select id="pose">${POSES.map((p) => `<option>${p}</option>`).join('')}</select></label>
  <label>Speed <input id="speed" type="range" min="0" max="8" step="0.1" value="0"> <span id="sv">0</span> m/s</label>
  <label>Glow <input id="glow" type="range" min="0" max="1" step="0.01" value="0"></label>
  <label>Corruption <input id="corr" type="range" min="0" max="1" step="0.01" value="0"></label>
  <div style="display:flex;gap:4px;flex-wrap:wrap">
    <button class="btn" id="m-lineup">Lineup</button><button class="btn" id="m-circles">Circles</button><button class="btn" id="m-crowd">Crowd</button>
  </div>
  <label>Single <select id="kind">${KINDS.map((k) => `<option>${k}</option>`).join('')}</select></label>
  <div id="stats" style="opacity:.7"></div>`;
document.body.appendChild(ui);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
$('pose').onchange = (e) => setPose((e.target as HTMLSelectElement).value as CharacterPose);
$('speed').oninput = (e) => setSpeed(+(e.target as HTMLInputElement).value);
$('glow').oninput = (e) => rigs.forEach((r) => r.rig.setGlow(+(e.target as HTMLInputElement).value));
$('corr').oninput = (e) => crowd?.setCorruption?.(+(e.target as HTMLInputElement).value);
$('m-lineup').onclick = () => lineup();
$('m-circles').onclick = () => circles();
$('m-crowd').onclick = () => crowdDemo();
$('kind').onchange = (e) => single((e.target as HTMLSelectElement).value as CharacterKind);
setInterval(() => ($('stats').textContent = `${engine.stats.fps.toFixed(0)} fps · ${engine.stats.drawCalls} calls · ${(engine.stats.triangles / 1000).toFixed(0)}k tris`), 500);

function setPose(p: CharacterPose) {
  pose = p;
  for (const r of rigs) r.rig.setPose(r.circle && p === 'idle' ? 'walk' : p);
  ($('pose') as HTMLSelectElement).value = p;
}
function setSpeed(v: number) {
  speed = v;
  $('sv').textContent = v.toFixed(1);
}

lineup();

(window as any).__chars = {
  lineup, single, circles, crowd: crowdDemo, setPose, setSpeed,
  setGlow: (v: number) => rigs.forEach((r) => r.rig.setGlow(v)),
  setCorruption: (v: number) => crowd?.setCorruption?.(v),
  cam(x: number, y: number, z: number, tx = 0, ty = 0.9, tz = 0) {
    camera.position.set(x, y, z);
    controls.target.set(tx, ty, tz);
    controls.update();
  },
  lookAt: (x: number, y: number, z: number) => rigs.forEach((r) => r.rig.lookAt(new THREE.Vector3(x, y, z))),
  hideUI: () => (ui.style.display = 'none'),
  /** foot-slip test: walk straight at v m/s; returns mean/max foot drift (m/s) while the foot is planted */
  slip(kind: CharacterKind = 'protagonist', v = 1.4, pose: CharacterPose = 'walk') {
    const rig = createCharacter({ kind, seed: 1 });
    rig.setPose(pose);
    const dt = 1 / 120;
    const fw = new THREE.Vector3();
    let prev: THREE.Vector3 | null = null, sum = 0, n = 0, max = 0, minY = 9;
    for (let i = 0; i < 1200; i++) {
      rig.object.position.z += v * dt;
      rig.update(dt, v);
      rig.object.updateMatrixWorld(true);
      rig.getBone('footL').getWorldPosition(fw);
      const cx = (rig as any).ctx;
      const lp = cx.phase % 1;
      if (i > 240) {
        minY = Math.min(minY, fw.y);
        if (prev && lp > cx.beta * 0.1 && lp < cx.beta * 0.9) {
          const s = Math.hypot(fw.x - prev.x, fw.z - prev.z) / dt;
          sum += s;
          n++;
          max = Math.max(max, s);
        }
      }
      prev = fw.clone();
    }
    rig.dispose();
    return [kind, v, +(sum / Math.max(1, n)).toFixed(2), +max.toFixed(2), +((rig as any).ctx.stride).toFixed(2)];
  },
  /**
   * live stress mode. ev(kind, arg, freezeAfter): 'stall' busy-waits arg ms inside the next frame, 'spike' feeds
   * dt=arg s once, 'tp' teleports arg m sideways; freezeAfter>=0 freezes the sim that many frames later (for shots).
   */
  stress: {
    start: stressMode,
    ev(kind: 'stall' | 'spike' | 'tp' | 'none', arg = 0, freezeAfter = -1) {
      stress.frozen = false;
      stress.last = performance.now();
      if (kind === 'stall') stress.stallMs = arg;
      if (kind === 'spike') stress.spike = arg;
      if (kind === 'tp') {
        const yaw = stress.a + Math.PI / 2;
        stress.centre.x += Math.cos(yaw) * arg;
        stress.centre.z -= Math.sin(yaw) * arg;
      }
      stress.freezeIn = freezeAfter;
      stress.log.length = 0;
    },
    resume() {
      stress.frozen = false;
      stress.last = performance.now();
    },
    log: () => stress.log,
    /** peak hem/tail angle and peak per-frame change since the last event */
    stats() {
      const L = stress.log;
      return { frames: L.length, maxDt: Math.max(0, ...L.map((x) => x.dt)), peak: Math.max(0, ...L.map((x) => x.ang)), peakStep: Math.max(0, ...L.map((x) => x.dAng)) };
    },
  },
  /**
   * offline robustness test: a runner on a circle (r 5 m) at 60 fps, then one event; returns
   * [event, steady peak angle, peak angle after, steady peak per-frame change, peak per-frame change after]
   * (radians). 'pause' reports the max bone-matrix change over 10 dt=0 frames.
   */
  robust(kind: CharacterKind = 'protagonist', pose: CharacterPose = 'run', v = 4.5) {
    const events: [string, number, number, number][] = [
      // name, frame dt, teleport metres, yaw jump
      ['stall150', 0.15, 0, 0],
      ['stall400', 0.4, 0, 0],
      ['stall1000', 1.0, 0, 0],
      ['spike3s', 3.0, 0, 0],
      ['tp0.5', 1 / 60, 0.5, 0],
      ['tp3', 1 / 60, 3, 0],
      ['tp30', 1 / 60, 30, 0],
      ['cut', 1 / 60, 4, 2.6],
      ['pause', 0, 0, 0],
    ];
    const res: (string | number)[][] = [];
    for (const [name, edt, tp, yawJ] of events) {
      const rig = createCharacter({ kind, seed: 1 });
      rig.setPose(pose);
      const R = 5;
      let a = 0, cx = 0, yawOff = 0, prev: number[] = [];
      let basePeak = 0, baseStep = 0, peak = 0, step = 0;
      const frame = (dt: number, i: number, phase: 0 | 1) => {
        a += (v / R) * dt;
        rig.object.position.set(cx + Math.sin(a) * R, 0, Math.cos(a) * R);
        rig.object.rotation.y = a + Math.PI / 2 + yawOff;
        rig.update(dt, v);
        const ang = hemAngles(rig);
        if (ang.some((x) => !isFinite(x))) peak = 99;
        const d = prev.length ? Math.max(...ang.map((x, k) => Math.abs(x - prev[k]))) : 0;
        prev = ang;
        const m = Math.max(...ang);
        if (phase === 0 && i > 60) {
          basePeak = Math.max(basePeak, m);
          baseStep = Math.max(baseStep, d);
        }
        if (phase === 1) {
          peak = Math.max(peak, m);
          step = Math.max(step, d);
        }
      };
      for (let i = 0; i < 180; i++) frame(1 / 60, i, 0);
      if (name === 'pause') {
        const before = (rig as any).bones.map((b: THREE.Bone) => b.matrix.clone());
        for (let i = 0; i < 10; i++) rig.update(0, v);
        let ch = 0;
        (rig as any).bones.forEach((b: THREE.Bone, k: number) => b.matrix.elements.forEach((x, j) => (ch = Math.max(ch, Math.abs(x - before[k].elements[j])))));
        res.push([name, +basePeak.toFixed(2), +ch.toExponential(1), +baseStep.toFixed(3), 0]);
        rig.dispose();
        continue;
      }
      cx += tp;
      yawOff += yawJ;
      frame(edt, 0, 1);
      for (let i = 1; i < 120; i++) frame(1 / 60, i, 1);
      res.push([name, +basePeak.toFixed(2), +peak.toFixed(2), +baseStep.toFixed(3), +step.toFixed(3)]);
      rig.dispose();
    }
    return res;
  },
  get rigs() {
    return rigs;
  },
  get mode() {
    return mode;
  },
};
