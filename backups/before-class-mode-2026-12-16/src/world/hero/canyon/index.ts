// Canyon side: homes dug into the west granite wall (round amber doors/windows, little cantilevered
// terraces), the cascading bridges zig-zagging from the rim (ANCHORS.cascadeTop) to the canyon floor
// (ANCHORS.canyonFloor), a rope bridge over the river toward the sealed caves and a high rope bridge
// spanning the canyon.
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import { ANCHORS, RIVER_Y, canyonCenterX, canyonWallX, normalAt } from '../../layout';
import { frameMatrix } from '../common/builder';
import type { Buckets } from '../common/buckets';
import type { LightPool } from '../common/lights';
import { buildBridge } from '../structures/bridge';
import { buildLantern } from '../structures/platform';
import { addRoute } from '../common/routes';
import type { HeroContext } from '../index';

export function buildCanyon(ctx: HeroContext, bk: Buckets, lights: LightPool) {
  const rnd = mulberry32(950);
  const col = ctx.collision;
  const anchors: Record<string, THREE.Vector3> = {};
  const H = ctx.heightAt;

  // ---------------------------------------------------------------- cascading bridges
  const top = ANCHORS.cascadeTop.clone();
  top.y = H(top.x, top.z);
  const floor = ANCHORS.canyonFloor.clone();
  const drop = top.y - floor.y;
  const flights = Math.max(6, Math.round(drop / 8.5));
  const zA = -28, zB = -52;
  const landings: THREE.Vector3[] = [top];
  for (let i = 1; i < flights; i++) {
    const y = top.y - (drop * i) / flights;
    const z = i % 2 ? zB : zA;
    const x = canyonWallX(z, y, 'west') + 3.6;
    landings.push(new THREE.Vector3(x, y, z));
  }
  landings.push(floor);
  // push landings out until every flight clears the rock
  for (let iter = 0; iter < 10; iter++) {
    let ok = true;
    for (let i = 0; i < landings.length - 1; i++) {
      const a = landings[i], b = landings[i + 1];
      for (let k = 1; k < 12; k++) {
        const t = k / 12;
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t;
        if (H(x, z) > y - 0.9) {
          ok = false;
          if (i > 0) a.x += 0.8;
          if (i + 1 < landings.length - 1) b.x += 0.8;
          break;
        }
      }
    }
    if (ok) break;
  }
  const m = new THREE.Matrix4();
  landings.forEach((p, i) => {
    if (i === 0 || i === landings.length - 1) return;
    // landing deck cantilevered from the wall + support struts into the rock
    const wd = bk.get('wood');
    wd.setColor(0.8, 0.72, 0.62);
    m.makeTranslation(p.x, p.y - 0.08, p.z);
    wd.box(m, 3.6, 0.16, 3.6, 0.5);
    col.addWalkable({ kind: 'rect', cx: p.x, cz: p.z, y: p.y, hw: 1.8, hd: 1.8, rot: 0, material: 'wood', tag: 'canyon' });
    const br = bk.get('branch');
    br.setColor(0.75, 0.68, 0.6);
    const wallX = canyonWallX(p.z, p.y - 4, 'west');
    br.log(new THREE.Vector3(p.x + 1.4, p.y - 0.2, p.z), new THREE.Vector3(wallX - 0.5, p.y - 4.2, p.z), 0.16, 0.14, 6, true);
    br.log(new THREE.Vector3(p.x - 1.6, p.y - 0.2, p.z - 1.4), new THREE.Vector3(canyonWallX(p.z, p.y, 'west') - 1.5, p.y - 0.2, p.z - 1.4), 0.14, 0.12, 6, true);
    br.log(new THREE.Vector3(p.x - 1.6, p.y - 0.2, p.z + 1.4), new THREE.Vector3(canyonWallX(p.z, p.y, 'west') - 1.5, p.y - 0.2, p.z + 1.4), 0.14, 0.12, 6, true);
    // railing on the open sides of the landing (not the wall side, not where the flights attach)
    const dirs = [landings[i - 1], landings[i + 1]].map((q) => new THREE.Vector3(q.x - p.x, 0, q.z - p.z).normalize());
    const sides: [THREE.Vector3, THREE.Vector3][] = [
      [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)],
      [new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)],
      [new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0)],
    ];
    for (const [nrm, tan] of sides) {
      if (dirs.some((d) => d.dot(nrm) > 0.45)) continue;
      const c = new THREE.Vector3(p.x, p.y, p.z).addScaledVector(nrm, 1.72);
      const a = c.clone().addScaledVector(tan, -1.7), b = c.clone().addScaledVector(tan, 1.7);
      for (const q of [a, b]) br.log(new THREE.Vector3(q.x, p.y - 0.1, q.z), new THREE.Vector3(q.x, p.y + 1.05, q.z), 0.06, 0.05, 5, true);
      br.log(new THREE.Vector3(a.x, p.y + 1.0, a.z), new THREE.Vector3(b.x, p.y + 1.0, b.z), 0.05, 0.05, 5, false);
      col.addBlocker({ kind: 'segment', ax: a.x, az: a.z, bx: b.x, bz: b.z, r: 0.12, y0: p.y - 0.3, y1: p.y + 1.1, tag: 'canyon' });
    }
    buildLantern(bk.sink, new THREE.Vector3(p.x + 1.95, p.y + 0.8, p.z + 1.4), 'moss', rnd);
    if (i % 3 === 0) lights.add({ pos: new THREE.Vector3(p.x + 1, p.y + 1.5, p.z), color: new THREE.Color(0.5, 1, 0.9), intensity: 2, distance: 9 });
  });
  // Switchbacks: both flights of a middle landing leave the same edge, so they attach side by side
  // (the one heading to the nearer-the-wall neighbour on the wall side) instead of overlapping.
  const attach = (i: number, toward: number) => {
    const L = landings[i];
    const n = landings[toward];
    const d = new THREE.Vector3(n.x - L.x, 0, n.z - L.z).normalize();
    const p = L.clone().addScaledVector(d, 1.7);
    const other = landings[toward === i + 1 ? i - 1 : i + 1];
    if (other && Math.sign(other.z - L.z) === Math.sign(n.z - L.z)) p.x = L.x + (n.x <= other.x ? -0.85 : 0.85);
    else p.x = THREE.MathUtils.clamp(p.x, L.x - 0.85, L.x + 0.85);
    p.z = L.z + Math.sign(n.z - L.z) * 1.7;
    return p;
  };
  const route: THREE.Vector3[] = [];
  for (let i = 0; i < landings.length - 1; i++) {
    const a = i > 0 ? attach(i, i + 1) : landings[i].clone();
    const b = i + 1 < landings.length - 1 ? attach(i + 1, i) : landings[i + 1].clone();
    buildBridge(bk.sink, { points: [a, b], width: 1.6, sag: 0.15, rng: rnd, tag: 'canyon', glow: i % 2 === 0 }, col);
    // walk route: step 1.3 m onto each landing before turning to the next flight
    const d = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
    if (i > 0) route.push(a.clone().addScaledVector(d, -1.3));
    route.push(a, b, b.clone().addScaledVector(d, 1.3));
  }
  landings.forEach((p, i) => (anchors[`cascadeLanding${i}`] = p.clone()));
  addRoute('cascade', route);
  anchors.cascadeBottom = floor.clone();

  // ---------------------------------------------------------------- homes in the west wall
  const homeSpots: [number, number][] = [
    [-8, -18], [6, -30], [18, -22], [-70, -26], [-84, -40], [-64, -60], [24, -48], [-14, -66], [36, -36], [-40, -14], [-100, -30], [10, -78],
  ];
  for (const [z, y] of homeSpots) {
    const xw = canyonWallX(z, y, 'west');
    const n = normalAt(xw, z);
    const out = new THREE.Vector3(n.x, 0, n.z);
    if (out.lengthSq() < 0.01) out.set(1, 0, 0);
    out.normalize();
    const g = H(xw, z);
    const base = new THREE.Vector3(xw, g, z);
    // carve: dark recessed disc behind the glowing door, a stone frame, two round windows
    const gl = bk.get('glowAmber');
    const doorC = base.clone().add(new THREE.Vector3(0, 1.15, 0)).addScaledVector(out, -0.35);
    gl.setColor(2.1, 1.2, 0.45);
    const disc = new THREE.CircleGeometry(0.95, 20);
    gl.addGeometry(disc, frameMatrix(doorC, out));
    disc.dispose();
    for (const s of [-1, 1]) {
      const side = new THREE.Vector3(-out.z, 0, out.x);
      const wc = base.clone().add(new THREE.Vector3(0, 1.7, 0)).addScaledVector(side, s * 2.1).addScaledVector(out, -0.3);
      gl.setColor(1.8, 1.0, 0.4);
      const wd = new THREE.CircleGeometry(0.35, 14);
      gl.addGeometry(wd, frameMatrix(wc, out));
      wd.dispose();
      const st = bk.get('stone');
      st.setColor(0.85, 0.82, 0.78);
      const ring = new THREE.TorusGeometry(0.42, 0.1, 5, 14);
      st.addGeometry(ring, frameMatrix(wc.clone().addScaledVector(out, 0.08), out));
      ring.dispose();
    }
    const st = bk.get('stone');
    st.setColor(0.9, 0.86, 0.8);
    const fr = new THREE.TorusGeometry(1.05, 0.16, 6, 22);
    st.addGeometry(fr, frameMatrix(doorC.clone().addScaledVector(out, 0.1), out));
    fr.dispose();
    // terrace: deck jutting out at the door's foot
    const tc = base.clone().addScaledVector(out, 1.7);
    tc.y = g + 0.05;
    const wd = bk.get('wood');
    wd.setColor(0.78, 0.7, 0.6);
    wd.box(frameMatrix(tc.clone().add(new THREE.Vector3(0, -0.08, 0)), out), 3.6, 0.16, 2.6, 0.5);
    col.addWalkable({ kind: 'rect', cx: tc.x, cz: tc.z, y: tc.y, hw: 1.3, hd: 1.8, rot: -Math.atan2(out.z, out.x), material: 'wood', tag: 'canyon' });
    const br = bk.get('branch');
    br.setColor(0.72, 0.64, 0.55);
    const side = new THREE.Vector3(-out.z, 0, out.x);
    const edge = tc.clone().addScaledVector(out, 1.25);
    for (const s of [-1, 0, 1]) br.log(edge.clone().addScaledVector(side, s * 1.7).add(new THREE.Vector3(0, -1.2, 0)), edge.clone().addScaledVector(side, s * 1.7).add(new THREE.Vector3(0, 1.0, 0)), 0.07, 0.06, 5, true);
    br.log(edge.clone().addScaledVector(side, -1.7).add(new THREE.Vector3(0, 0.95, 0)), edge.clone().addScaledVector(side, 1.7).add(new THREE.Vector3(0, 0.95, 0)), 0.05, 0.05, 5, false);
    // strut into the rock
    br.log(edge.clone().add(new THREE.Vector3(0, -0.2, 0)), base.clone().add(new THREE.Vector3(0, -2.2, 0)).addScaledVector(out, -0.4), 0.13, 0.12, 6, false);
    // planter + lantern
    const pl = bk.get('plain');
    pl.setColor(0.55, 0.35, 0.25);
    pl.box(frameMatrix(tc.clone().addScaledVector(side, 1.2).add(new THREE.Vector3(0, 0.2, 0)), out), 0.5, 0.35, 0.5, 1);
    buildLantern(bk.sink, edge.clone().addScaledVector(side, 1.75).add(new THREE.Vector3(0, 0.75, 0)), 'amber', rnd);
    lights.add({ pos: doorC.clone().addScaledVector(out, 1.5), color: new THREE.Color(1, 0.62, 0.3), intensity: 3, distance: 9 });
    anchors[`canyonHome_${z}_${y}`] = tc.clone();
  }

  // ---------------------------------------------------------------- rope bridge over the river (toward the caves)
  {
    const z0 = -57, z1 = -59;
    const cx0 = canyonCenterX(z0), cx1 = canyonCenterX(z1);
    const a = new THREE.Vector3(cx0 - 9, 0, z0), b = new THREE.Vector3(cx1 + 9, 0, z1);
    a.y = H(a.x, a.z) + 0.25;
    b.y = H(b.x, b.z) + 0.25;
    const mid = a.clone().lerp(b, 0.5);
    mid.y = Math.max(RIVER_Y + 1.8, (a.y + b.y) / 2 + 0.6);
    buildBridge(bk.sink, { points: [a, mid, b], width: 1.5, sag: 0.6, rng: rnd, tag: 'canyon', style: 'rope' }, col);
    addRoute('riverBridge', [ANCHORS.canyonFloor, a], [a, mid, b], [ANCHORS.caveEntrance]);
    anchors.riverBridgeWest = a.clone();
    anchors.riverBridgeEast = b.clone();
  }
  // ---------------------------------------------------------------- high rope bridge spanning the canyon
  {
    const z = 22, y = -38;
    const a = new THREE.Vector3(canyonWallX(z, y, 'west') + 0.6, y, z), b = new THREE.Vector3(canyonWallX(z + 3, y, 'east') - 0.6, y, z + 3);
    buildBridge(bk.sink, { points: [a, b], width: 1.4, sag: 4, rng: rnd, tag: 'canyon', style: 'rope' }, col);
    for (const p of [a, b]) {
      const wd = bk.get('wood');
      wd.setColor(0.75, 0.68, 0.6);
      wd.box(new THREE.Matrix4().makeTranslation(p.x, p.y - 0.08, p.z), 2.6, 0.16, 2.6, 0.5);
      col.addWalkable({ kind: 'rect', cx: p.x, cz: p.z, y: p.y, hw: 1.3, hd: 1.3, rot: 0, material: 'wood', tag: 'canyon' });
      buildLantern(bk.sink, p.clone().add(new THREE.Vector3(0, 1.4, 1.2)), 'moss', rnd);
    }
    addRoute('highBridge', [a, b]);
    anchors.highBridgeWest = a.clone();
    anchors.highBridgeEast = b.clone();
  }
  return { anchors };
}
