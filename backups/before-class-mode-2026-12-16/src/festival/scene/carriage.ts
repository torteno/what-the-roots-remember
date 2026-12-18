// The cultivator's carriage: a woven-branch cart on two sequoia-slice wheels, a striped canopy with a silver
// garland and lanterns, pushed along by four bearers in the 'carry' pose (two inside the front shafts leaning
// into a crossbar, two at the rear handles). It follows the festival road; the player sits on the bench.
import * as THREE from 'three';
import { Buckets } from '../../world/hero/common/buckets';
import type { HeroMaterials } from '../../world/hero/common/materials';
import type { CharacterRig, World } from '../../world/types';
import { getCameraBVH } from '../../core/bvh';
import { ball, bulb, cylinder, noClip, quad } from './kit';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const WHEEL_R = 0.62;
/** player feet on the carriage floor, in carriage space */
export const SEAT = V(0, 0.72, -0.62);
const FRONT_BEARERS = [V(-0.3, 0, 2.95), V(0.3, 0, 2.95)];
const REAR_BEARERS = [V(-0.42, 0, -2.4), V(0.42, 0, -2.4)];

export interface Carriage {
  group: THREE.Group;
  bearers: CharacterRig[];
  /** carriage-space → world */
  matrix: THREE.Matrix4;
  /** distance along the road (m) */
  s: number;
  speed: number;
  yaw: number;
  /** put the carriage at arc length s (m); dt animates bearers and wheels */
  place(s: number, dt: number): void;
  seatWorld(out?: THREE.Vector3): THREE.Vector3;
  /** bearers stand still (arrival) */
  rest(): void;
  dispose(): void;
}

function buildBody(bk: Buckets) {
  const br = bk.get('branch');
  const wd = bk.get('wood');
  const cl = bk.get('cloth');
  // floor
  wd.setColor(0.72, 0.6, 0.48);
  for (let k = 0; k < 5; k++) wd.box(new THREE.Matrix4().makeTranslation(-0.6 + k * 0.3, 0.68, -0.1), 0.28, 0.06, 2.1, 0.5);
  wd.setColor(0.5, 0.4, 0.32);
  wd.box(new THREE.Matrix4().makeTranslation(0, 0.6, -0.2), 0.5, 0.1, 1.6, 0.5); // under-beam
  // woven sides: ribs + horizontal weavers, rising into a curled bow at the front
  br.setColor(0.68, 0.58, 0.46);
  const sideH = (z: number) => 1.28 + Math.max(0, (z - 0.4) * 0.5);
  for (const sx of [-1, 1]) {
    for (let k = 0; k <= 7; k++) {
      const z = -1.05 + k * 0.28;
      br.log(V(sx * 0.74, 0.66, z), V(sx * 0.8, sideH(z), z), 0.025, 0.02, 4, false);
    }
    for (let r = 0; r < 6; r++) {
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 14; k++) {
        const z = -1.1 + k * 0.15;
        const yTop = sideH(z);
        const y = 0.72 + ((yTop - 0.72) * (r + 0.5)) / 6;
        pts.push(V(sx * (0.76 + 0.02 * ((y - 0.7) / 0.6)) + sx * 0.012 * Math.sin(k * Math.PI + r * Math.PI), y, z));
      }
      br.tube(pts, () => 0.022, { radial: 4 });
    }
    // top rail
    const rail: THREE.Vector3[] = [];
    for (let k = 0; k <= 14; k++) {
      const z = -1.1 + k * 0.15;
      rail.push(V(sx * 0.8, sideH(z) + 0.02, z));
    }
    br.tube(rail, () => 0.04, { radial: 5 });
  }
  // front: a woven curl
  const curl: THREE.Vector3[] = [];
  for (let k = 0; k <= 16; k++) {
    const t = k / 16;
    // low over the bow, rolling forward like a fern: it must not stand up in the rider's view
    const a = t * Math.PI * 1.5;
    const r = 0.2 * (1 - t * 0.55);
    curl.push(V(0, 1.2 + t * 0.06 + Math.sin(a) * r, 1.24 - Math.cos(a) * r));
  }
  br.tube(curl, (t) => 0.05 * (1 - t) + 0.016, { radial: 5 });
  for (let r = 0; r < 5; r++) {
    const y = 0.75 + r * 0.12;
    br.log(V(-0.78, y, 1.02), V(0.78, y, 1.02), 0.022, 0.022, 4, false);
  }
  // bench + tall woven backrest (a throne, really)
  wd.setColor(0.78, 0.64, 0.5);
  wd.box(new THREE.Matrix4().makeTranslation(0, 1.12, -0.72), 1.36, 0.08, 0.5, 0.5);
  wd.box(new THREE.Matrix4().makeTranslation(0, 0.9, -0.72), 1.3, 0.42, 0.06, 0.5);
  cl.setColor(0.42, 0.26, 0.66);
  quad(cl, V(-0.66, 1.17, -0.48), V(0.66, 1.17, -0.48), V(0.66, 1.17, -0.95), V(-0.66, 1.17, -0.95));
  br.setColor(0.74, 0.66, 0.56);
  for (let k = 0; k < 9; k++) {
    const a = -0.7 + (k / 8) * 1.4;
    br.log(V(Math.sin(a) * 0.3, 1.16, -0.98), V(Math.sin(a) * 0.95, 2.05 + Math.cos(a) * 0.35, -1.1), 0.026, 0.014, 4, false);
  }
  const fan: THREE.Vector3[] = [];
  for (let k = 0; k <= 16; k++) {
    const a = -0.75 + (k / 16) * 1.5;
    fan.push(V(Math.sin(a) * 0.9, 1.95 + Math.cos(a) * 0.4, -1.08));
  }
  br.tube(fan, () => 0.03, { radial: 4 });
  const sv = bk.get('glowSilver');
  sv.setColor(1.6, 2.0, 2.5);
  sv.tube(fan.map((p) => p.clone().add(V(0, -0.06, 0.02))), () => 0.014, { radial: 3 });
  // canopy posts (bowed), canopy, garland, lanterns
  br.setColor(0.62, 0.52, 0.42);
  const corners = [V(-0.76, 0, -1.02), V(0.76, 0, -1.02), V(-0.76, 0, 0.92), V(0.76, 0, 0.92)];
  for (const c of corners) {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      pts.push(V(c.x * (1 + 0.08 * Math.sin(t * Math.PI)), 0.7 + t * 2.0, c.z));
    }
    br.tube(pts, () => 0.04, { radial: 5 });
  }
  const nx = 6, nz = 6;
  const roofY = (x: number, z: number) => 2.72 + 0.32 * Math.cos((x / 0.95) * Math.PI * 0.5) * Math.cos((z / 1.25) * Math.PI * 0.5);
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const x0 = -0.95 + (1.9 * i) / nx, x1 = -0.95 + (1.9 * (i + 1)) / nx;
      const z0 = -1.25 + 0.0 + (2.5 * j) / nz - 0.05, z1 = -1.25 + (2.5 * (j + 1)) / nz - 0.05;
      cl.setColor(...((i % 2 ? [0.42, 0.26, 0.66] : [0.9, 0.86, 0.76]) as [number, number, number]));
      quad(cl, V(x0, roofY(x0, z1), z1), V(x1, roofY(x1, z1), z1), V(x1, roofY(x1, z0), z0), V(x0, roofY(x0, z0), z0));
    }
  // scalloped valance all round + silver garland
  const rim: THREE.Vector3[] = [];
  const rimPt = (t: number) => {
    // rectangle perimeter param 0..1
    const W = 1.9, D = 2.5, P = 2 * (W + D);
    let d = t * P;
    if (d < W) return V(-0.95 + d, 0, 1.2);
    d -= W;
    if (d < D) return V(0.95, 0, 1.2 - d);
    d -= D;
    if (d < W) return V(0.95 - d, 0, -1.3);
    d -= W;
    return V(-0.95, 0, -1.3 + d);
  };
  const N = 36;
  for (let i = 0; i <= N; i++) {
    const p = rimPt(i / N);
    p.y = roofY(p.x, p.z) - 0.02;
    rim.push(p);
  }
  for (let i = 0; i < N; i++) {
    const a = rim[i], b = rim[i + 1];
    const m = a.clone().lerp(b, 0.5).add(V(0, -0.24, 0));
    const n = V(m.x, 0, m.z).normalize();
    cl.setColor(...((i % 2 ? [0.9, 0.86, 0.76] : [0.42, 0.26, 0.66]) as [number, number, number]));
    const ia = cl.v(a.x, a.y, a.z, n.x, 0, n.z), ib = cl.v(b.x, b.y, b.z, n.x, 0, n.z), im = cl.v(m.x, m.y, m.z, n.x, 0, n.z);
    cl.tri(ia, im, ib);
  }
  const gar = rim.map((p, i) => p.clone().add(V(0, -0.05 - 0.06 * Math.abs(Math.sin(i * 0.9)), 0)).multiply(V(1.02, 1, 1.02)));
  sv.tube(gar, () => 0.02, { radial: 3 });
  gar.forEach((p, i) => {
    if (i % 2) return;
    for (let q = 0; q < 4; q++) {
      const a = (q / 4) * Math.PI * 2;
      ball(sv, p.clone().add(V(Math.cos(a) * 0.035, -0.02, Math.sin(a) * 0.035)), 0.03, 0.6);
    }
  });
  const am = bk.get('glowAmber');
  am.setColor(2.4, 1.45, 0.55);
  for (const x of [-0.82, 0.82]) {
    br.log(V(x, 2.62, 1.0), V(x, 2.25, 1.0), 0.01, 0.01, 3, false);
    cylinder(br, new THREE.Matrix4().makeTranslation(x, 2.22, 1.0), 0.09, 0.03, 0.06, 6);
    bulb(am, V(x, 2.12, 1.0), 0.085, 1.3);
  }
  // shafts to a front crossbar; rear handles to a rear crossbar
  br.setColor(0.58, 0.48, 0.38);
  for (const sx of [-1, 1]) {
    br.log(V(sx * 0.6, 0.92, 0.7), V(sx * 0.58, 1.18, 3.5), 0.05, 0.04, 6, true);
    br.log(V(sx * 0.6, 0.95, -1.0), V(sx * 0.6, 1.14, -2.05), 0.045, 0.04, 6, true);
  }
  br.log(V(-0.66, 1.2, 3.42), V(0.66, 1.2, 3.42), 0.045, 0.045, 6, true);
  br.log(V(-0.66, 1.14, -1.98), V(0.66, 1.14, -1.98), 0.045, 0.045, 6, true);
  // silver ribbons tied on the crossbar
  cl.setColor(0.8, 0.88, 0.98);
  for (const x of [-0.5, -0.43, 0.43, 0.5]) cl.box(new THREE.Matrix4().makeTranslation(x, 1.02 + (Math.abs(x) > 0.46 ? 0.05 : 0), 3.47).multiply(new THREE.Matrix4().makeRotationZ(x * 0.25)), 0.035, 0.34, 0.006);
  // axle
  wd.setColor(0.45, 0.36, 0.3);
  wd.box(new THREE.Matrix4().makeTranslation(0, WHEEL_R, -0.2), 2.0, 0.09, 0.09, 0.5);
}

/** a slice of an old sequoia: growth rings on both faces, bark round the rim, a hub */
function buildWheel(bk: Buckets) {
  const pl = bk.get('plain');
  const br = bk.get('branch');
  const R = WHEEL_R, T = 0.15;
  const rings = 9, seg = 28;
  for (const side of [-1, 1]) {
    const x = (side * T) / 2;
    for (let r = 0; r < rings; r++) {
      const r0 = (r / rings) * (R - 0.04), r1 = ((r + 1) / rings) * (R - 0.04);
      const tone = r % 2 ? 0.62 : 0.78;
      const warm = 0.9 + 0.1 * Math.sin(r * 2.3);
      pl.setColor(tone * warm, tone * 0.78 * warm, tone * 0.58 * warm);
      for (let s = 0; s < seg; s++) {
        const a0 = (s / seg) * Math.PI * 2, a1 = ((s + 1) / seg) * Math.PI * 2;
        const wob = (a: number, rr: number) => rr * (1 + 0.025 * Math.sin(a * 3 + r));
        const p = (a: number, rr: number) => V(x, Math.sin(a) * wob(a, rr), Math.cos(a) * wob(a, rr));
        const A = p(a0, r0), Bv = p(a1, r0), C = p(a1, r1), D = p(a0, r1);
        const i0 = pl.v(A.x, A.y, A.z, side, 0, 0), i1 = pl.v(Bv.x, Bv.y, Bv.z, side, 0, 0), i2 = pl.v(C.x, C.y, C.z, side, 0, 0), i3 = pl.v(D.x, D.y, D.z, side, 0, 0);
        if (side > 0) pl.quad(i0, i3, i2, i1);
        else pl.quad(i0, i1, i2, i3);
      }
    }
    // a crack from the heart
    pl.setColor(0.22, 0.15, 0.1);
    pl.box(new THREE.Matrix4().makeTranslation(x + side * 0.002, 0.18, 0.05).multiply(new THREE.Matrix4().makeRotationX(0.3)), 0.004, 0.32, 0.012);
  }
  br.setColor(0.42, 0.33, 0.27);
  const rim = new THREE.CylinderGeometry(R, R, T + 0.02, seg, 1, true);
  rim.rotateZ(Math.PI / 2);
  br.addGeometry(rim);
  rim.dispose();
  pl.setColor(0.35, 0.28, 0.22);
  const hub = new THREE.CylinderGeometry(0.08, 0.08, T + 0.12, 10);
  hub.rotateZ(Math.PI / 2);
  pl.addGeometry(hub);
  hub.dispose();
}

export function buildCarriage(world: World, mats: HeroMaterials, road: THREE.CatmullRomCurve3, bearerKinds: { kind: 'builder' | 'villager' | 'healer' | 'gatherer'; seed: number }[]): Carriage {
  const group = new THREE.Group();
  group.name = 'festival-carriage';
  const body = new THREE.Group();
  group.add(body);
  const bk = new Buckets();
  buildBody(bk);
  bk.flush(body, mats, { name: 'carriage' });
  const wheels: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    const w = new THREE.Group();
    const wb = new Buckets();
    buildWheel(wb);
    wb.flush(w, mats, { name: 'wheel' });
    w.position.set(sx * 0.98, WHEEL_R, -0.2);
    body.add(w);
    wheels.push(w);
  }
  noClip(group);
  world.scene.add(group);
  getCameraBVH(world.scene).skip.add(group);

  const bearers: CharacterRig[] = bearerKinds.map((b) => {
    const rig = world.createCharacter({ kind: b.kind, seed: b.seed });
    world.scene.add(rig.object);
    getCameraBVH(world.scene).skip.add(rig.object);
    rig.setPose('carry');
    rig.setGlow?.(0.6, 0xcfeaff);
    return rig;
  });
  const slots = [...FRONT_BEARERS, ...REAR_BEARERS];

  const L = road.getLength();
  const m = new THREE.Matrix4();
  const tmp = V(), tan = V(), up = V(0, 1, 0);
  let wheelA = 0;
  let resting = false;
  const c: Carriage = {
    group,
    bearers,
    matrix: m,
    s: 0,
    speed: 0,
    yaw: 0,
    place(s, dt) {
      s = THREE.MathUtils.clamp(s, 0, L);
      const prev = c.s;
      c.s = s;
      c.speed = dt > 0 ? Math.abs(s - prev) / dt : 0;
      const u = s / L;
      const p = road.getPointAt(u);
      road.getTangentAt(u, tan);
      tan.y = 0;
      tan.normalize();
      // pitch from the terrain under the front and back of the cart
      const f = p.clone().addScaledVector(tan, 1.0), b = p.clone().addScaledVector(tan, -1.2);
      const hf = world.heightAt(f.x, f.z), hb = world.heightAt(b.x, b.z);
      const pitch = Math.atan2(hf - hb, 2.2);
      p.y = world.heightAt(p.x, p.z);
      c.yaw = Math.atan2(tan.x, tan.z);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-pitch, c.yaw, 0, 'YXZ'));
      group.position.copy(p);
      group.quaternion.copy(q);
      // a little sway and bounce with the bearers' steps
      const t = performance.now() / 1000;
      const sway = Math.min(1, c.speed / 3);
      body.rotation.z = Math.sin(t * 3.1) * 0.012 * sway;
      body.position.y = Math.abs(Math.sin(t * 6.2)) * 0.02 * sway;
      group.updateMatrixWorld(true);
      m.copy(group.matrixWorld);
      wheelA += ((s - prev) / WHEEL_R) * 1;
      for (const w of wheels) w.rotation.x = wheelA;
      // bearers: rigid slots in carriage space, feet on the ground
      bearers.forEach((rig, i) => {
        tmp.copy(slots[i]).applyMatrix4(m);
        tmp.y = world.heightAt(tmp.x, tmp.z);
        rig.object.position.copy(tmp);
        rig.object.rotation.set(0, c.yaw, 0);
        rig.update(dt, resting ? 0 : c.speed);
      });
      void up;
    },
    seatWorld(out = V()) {
      return out.copy(SEAT).applyMatrix4(m);
    },
    rest() {
      resting = true;
      for (const r of bearers) r.setPose('idle');
    },
    dispose() {
      world.scene.remove(group);
      group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      getCameraBVH(world.scene).skip.delete(group);
      for (const r of bearers) {
        getCameraBVH(world.scene).skip.delete(r.object);
        r.dispose();
      }
    },
  };
  c.place(0, 0);
  return c;
}
