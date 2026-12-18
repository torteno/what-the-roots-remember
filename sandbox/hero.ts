// HERO SANDBOX — boots the engine + the real world (createWorld) and exposes controls for the
// Mother Tree handle and all hero props. URL params:
//   ?view=base|top|house|window|village|cascade|aerial|fallen   preset camera
//   ?t=6.5   time of day      ?q=low|medium|high   quality
//   ?veins=0.5&leaves=1&bloom=1&damage=0.3&collapse=1 (play) | fallen=1 (setCollapsed)
//   ?props=curtains:1,windowMoss:1,...   ?ui=0 hide panel
import '../src/ui/styles.css';
import * as THREE from 'three';
import { getEngine } from '../src/core/engine';
import { createWorld } from '../src/world/World';
import { ANCHORS, HOME_TREE, LEAP, MOTHER_TREE } from '../src/world/layout';
import type { World } from '../src/world/types';

const params = new URLSearchParams(location.search);
const engine = getEngine();
engine.start();

const views: Record<string, () => [THREE.Vector3, THREE.Vector3]> = {
  base: () => [new THREE.Vector3(-34, 3.2, 34), new THREE.Vector3(0, 22, 0)],
  // close to the roots, as in the shrine shot / chapters III-IV
  roots: () => [new THREE.Vector3(ANCHORS.offeringShrine.x - 3, -999, ANCHORS.offeringShrine.z + 5), new THREE.Vector3(-2, 4, 4)],
  roots2: () => [new THREE.Vector3(Math.cos(2.4) * 19, -999, Math.sin(2.4) * 19), new THREE.Vector3(0, 6, 0)],
  // hut roofs from above
  roofs: () => [new THREE.Vector3(62, 24, 62), new THREE.Vector3(44, 0, 40)],
  // the main menu orbit (MenuScreen: r 150, y 42, looking 0.9 rad ahead at r 25, y 58)
  menu: () => [new THREE.Vector3(Math.cos(2.2) * 150, 42, Math.sin(2.2) * 150), new THREE.Vector3(Math.cos(3.1) * 25, 58, Math.sin(3.1) * 25)],
  menu2: () => [new THREE.Vector3(Math.cos(4.0) * 160, 50, Math.sin(4.0) * 160), new THREE.Vector3(Math.cos(4.9) * 25, 58, Math.sin(4.9) * 25)],
  // y < -500 → placed 1.7 m above the walkable ground at (x, z)
  ground: () => [new THREE.Vector3(Math.cos(-1.75) * 33, -999, Math.sin(-1.75) * 33), new THREE.Vector3(0, 62, 0)],
  ground2: () => [new THREE.Vector3(Math.cos(2.6) * 40, -999, Math.sin(2.6) * 40), new THREE.Vector3(0, 40, 0)],
  pods: () => [new THREE.Vector3(Math.cos(0.6) * 30, 22, Math.sin(0.6) * 30), new THREE.Vector3(0, 16, 0)],
  // standing on the Home Tree deck, looking across at the Mother Tree
  deck: () => [new THREE.Vector3(HOME_TREE.pos.x * 0.74, 25.7, HOME_TREE.pos.z * 0.74), new THREE.Vector3(0, 52, 0)],
  aerial: () => [new THREE.Vector3(-150, 95, 150), new THREE.Vector3(10, 30, -10)],
  top: () => [LEAP.branchStart.clone().add(new THREE.Vector3(2, 2.4, -6)), LEAP.branchEnd.clone().add(new THREE.Vector3(0, -2, 0))],
  house: () => [ANCHORS.playerSpawn.clone().add(new THREE.Vector3(-2.6, 1.7, 2.4)), ANCHORS.homeDesk.clone().add(new THREE.Vector3(0.5, 0.6, -0.6))],
  window: () => [ANCHORS.playerSpawn.clone().add(new THREE.Vector3(-0.6, 1.65, 0.35)), new THREE.Vector3(0, 30, 0)],
  village: () => [new THREE.Vector3(70, 22, 70), new THREE.Vector3(0, 6, 0)],
  cascade: () => [new THREE.Vector3(ANCHORS.cascadeTop.x + 60, -30, -10), new THREE.Vector3(ANCHORS.cascadeTop.x + 4, -55, -42)],
  // side-on to the fall line (fallDir 0.866,0,-0.5): watch the whole collapse
  side: () => [new THREE.Vector3(114, 50, 108), new THREE.Vector3(39, 45, -22)],
  fallen: () => [new THREE.Vector3(-60, 40, 60), new THREE.Vector3(50, 0, -30)],
  // straight down on the fallen trunk (collision proxies line up with it)
  fallenTop: () => [new THREE.Vector3(66, 210, -24), new THREE.Vector3(64, 0, -40)],
  // Epilogue: from the grand stair foot toward the torn root plate / seed crack; and a 3 m bark close-up
  epilogue: () => [new THREE.Vector3(-24, -999, 12), new THREE.Vector3(-4, 5, 2)],
  // beside the lying trunk (fallen=1), ~8 m from the bark
  trunkSide: () => [new THREE.Vector3(34, -999, -1.1), new THREE.Vector3(30, 9, -17)],
  barkNear: () => [new THREE.Vector3(Math.cos(2.0) * 14.5, 6, Math.sin(2.0) * 14.5), new THREE.Vector3(Math.cos(2.0) * 10, 6.5, Math.sin(2.0) * 10)],
  hometree: () => [new THREE.Vector3(HOME_TREE.pos.x + 40, 30, HOME_TREE.pos.z + 30), new THREE.Vector3(HOME_TREE.pos.x, 26, HOME_TREE.pos.z)],
};

let W: World | null = null;
function fixView([p, l]: [THREE.Vector3, THREE.Vector3]): [THREE.Vector3, THREE.Vector3] {
  if (p.y < -500) p.y = (W?.groundAt(p.x, 300, p.z) ?? 0) + 1.7;
  return [p, l];
}

// ------------------------------------------------------------------ orbit / fly camera
class OrbitFly {
  target = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  dist = 60;
  keys = new Set<string>();
  constructor(private cam: THREE.PerspectiveCamera, dom: HTMLElement) {
    let drag = false, lx = 0, ly = 0;
    dom.addEventListener('pointerdown', (e) => ((drag = true), (lx = e.clientX), (ly = e.clientY)));
    window.addEventListener('pointerup', () => (drag = false));
    window.addEventListener('pointermove', (e) => {
      if (!drag) return;
      this.yaw -= (e.clientX - lx) * 0.005;
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - (e.clientY - ly) * 0.005));
      lx = e.clientX;
      ly = e.clientY;
    });
    dom.addEventListener('wheel', (e) => (this.dist = Math.max(0.5, this.dist * (1 + Math.sign(e.deltaY) * 0.1))), { passive: true });
    window.addEventListener('keydown', (e) => this.keys.add(e.code));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
  }
  set(pos: THREE.Vector3, look: THREE.Vector3) {
    this.target.copy(look);
    const d = pos.clone().sub(look);
    this.dist = d.length();
    this.yaw = Math.atan2(d.x, d.z);
    this.pitch = Math.asin(d.y / this.dist);
  }
  update(dt: number) {
    const f = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const r = new THREE.Vector3(-f.z, 0, f.x);
    const sp = (this.keys.has('ShiftLeft') ? 40 : 10) * dt;
    if (this.keys.has('KeyW')) this.target.addScaledVector(f, sp);
    if (this.keys.has('KeyS')) this.target.addScaledVector(f, -sp);
    if (this.keys.has('KeyD')) this.target.addScaledVector(r, sp);
    if (this.keys.has('KeyA')) this.target.addScaledVector(r, -sp);
    if (this.keys.has('KeyE')) this.target.y += sp;
    if (this.keys.has('KeyQ')) this.target.y -= sp;
    const off = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch)).multiplyScalar(this.dist);
    this.cam.position.copy(this.target).add(off);
    this.cam.lookAt(this.target);
  }
}

function panel(world: World, ctl: OrbitFly) {
  const el = document.createElement('div');
  el.className = 'panel';
  el.style.cssText = 'position:fixed;top:10px;right:10px;width:260px;max-height:94vh;overflow:auto;padding:10px;font:12px Inter,sans-serif;z-index:50;color:#efe8db';
  const mt = world.motherTree;
  const slider = (label: string, v: number, fn: (v: number) => void) => {
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;gap:6px;align-items:center;margin:3px 0';
    row.textContent = label;
    const inp = document.createElement('input');
    inp.type = 'range';
    inp.min = '0';
    inp.max = '1';
    inp.step = '0.01';
    inp.value = String(v);
    inp.style.flex = '1';
    inp.oninput = () => fn(+inp.value);
    row.appendChild(inp);
    el.appendChild(row);
  };
  const btn = (label: string, fn: () => void) => {
    const b = document.createElement('button');
    b.className = 'btn';
    b.style.cssText = 'margin:2px;padding:4px 8px;font-size:11px';
    b.textContent = label;
    b.onclick = fn;
    el.appendChild(b);
  };
  const h = (t: string) => {
    const d = document.createElement('div');
    d.style.cssText = 'margin:8px 0 2px;font-weight:600;color:#f3c477';
    d.textContent = t;
    el.appendChild(d);
  };
  h('Mother Tree');
  slider('veins', 0, (v) => mt.setVeins(v));
  slider('leaves', 1, (v) => mt.setLeaves(v));
  slider('bloom', 0, (v) => mt.setBloom(v));
  slider('damage', 0, (v) => mt.setDamage(v));
  btn('shudder', () => mt.shudder(1));
  btn('collapse', () => mt.playCollapse({ duration: 9, onSplit: () => world.shake(0.4, 1), onImpact: () => world.shake(2, 2) }));
  btn('setCollapsed', () => mt.setCollapsed());
  btn('reset', () => mt.reset());
  h('World');
  slider('time (0-24)', 7 / 24, (v) => world.setTimeOfDay(v * 24));
  slider('corruption', 0, (v) => world.setCorruption(v));
  slider('moss glow', 1, (v) => world.setMossGlow(v));
  h('Props');
  for (const [k, p] of Object.entries(world.props)) slider(k, p.value, (v) => p.set(v));
  h('Views');
  for (const k of Object.keys(views)) btn(k, () => ctl.set(...fixView(views[k]())));
  document.body.appendChild(el);
}

/** debug: outline every enabled blocker with the given tag ('*' = all) at knee height, in red */
function drawBlockers(world: World, tag: string) {
  const pts: number[] = [];
  const g = (x: number, z: number) => world.heightAt(x, z) + 1;
  const loop = (P: [number, number][]) => {
    for (let i = 0; i < P.length; i++) {
      const [ax, az] = P[i], [bx, bz] = P[(i + 1) % P.length];
      pts.push(ax, g(ax, az), az, bx, g(bx, bz), bz);
    }
  };
  for (const b of (world.collision as any).block as any[]) {
    if (!b.enabled || (tag !== '*' && b.tag !== tag)) continue;
    if (b.kind === 'circle') loop(Array.from({ length: 16 }, (_, i) => [b.x + Math.cos(i / 2.546) * b.r, b.z + Math.sin(i / 2.546) * b.r]));
    else if (b.kind === 'segment') {
      const dx = b.bx - b.ax, dz = b.bz - b.az, l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * b.r, nz = (dx / l) * b.r;
      loop([[b.ax + nx, b.az + nz], [b.bx + nx, b.bz + nz], [b.bx - nx, b.bz - nz], [b.ax - nx, b.az - nz]]);
    } else {
      const c = Math.cos(b.rot), s = Math.sin(b.rot);
      loop([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [b.cx + u * b.hw * c - v * b.hd * s, b.cz + u * b.hw * s + v * b.hd * c] as [number, number]));
    }
  }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xff2020, depthTest: false }));
  lines.renderOrder = 999;
  world.scene.add(lines);
}

async function main() {
  const world = await createWorld((p, l) => console.log(`[build] ${Math.round(p * 100)}% ${l}`));
  world.attach();
  (window as any).__world = world;
  const cam = world.camera;
  const ctl = new OrbitFly(cam, engine.canvas);
  W = world;
  // ?cam=x,y,z,lookX,lookY,lookZ (y < -500: 1.7 m above the ground) overrides ?view=
  const cp = params.get('cam')?.split(',').map(Number);
  ctl.set(...fixView(cp?.length === 6 ? [new THREE.Vector3(cp[0], cp[1], cp[2]), new THREE.Vector3(cp[3], cp[4], cp[5])] : views[params.get('view') ?? 'base']()));
  engine.onUpdate((dt) => ctl.update(dt), 100);
  world.setTimeOfDay(+(params.get('t') ?? 7));
  const mt = world.motherTree;
  if (params.has('veins')) mt.setVeins(+params.get('veins')!);
  if (params.has('leaves')) mt.setLeaves(+params.get('leaves')!);
  if (params.has('bloom')) mt.setBloom(+params.get('bloom')!);
  if (params.has('damage')) mt.setDamage(+params.get('damage')!);
  if (params.has('corruption')) world.setCorruption(+params.get('corruption')!);
  if (params.get('fallen') === '1') mt.setCollapsed();
  if (params.get('collapse') === '1') mt.playCollapse({ duration: +(params.get('dur') ?? 9) });
  for (const kv of (params.get('props') ?? '').split(',').filter(Boolean)) {
    const [k, v] = kv.split(':');
    world.props[k]?.set(+v);
  }
  if (params.has('col')) drawBlockers(world, params.get('col')!);
  if (params.get('ui') !== '0') panel(world, ctl);
  console.log('[hero] ready; draw calls', engine.stats.drawCalls, 'anchors', Object.keys(world.anchors).length, 'props', Object.keys(world.props).join(','));
  void MOTHER_TREE;
}
main().catch((e) => console.error(e));
