// Builds the skinned body geometry + skeleton bind layout for a CharacterSpec.
// Everything is merged into one vertex-coloured geometry (1 draw call per character).
import * as THREE from 'three';
import { Rng } from '../../../core/math';
import {
  ellipsoid, lathe, latheAt, Mesher, mixW, profile, roundedBox, shell, smooth, surface, tube, vchain,
  type BoneW, type ColorFn, type LatheRing, type RawPart,
} from './mesher';
import { B, BONE_COUNT, HEM_COUNT, type CharacterSpec } from './spec';

const TAU = Math.PI * 2;
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** bind-pose absolute positions + parent of every bone */
export function bindLayout(spec: CharacterSpec): { parent: number[]; abs: THREE.Vector3[] } {
  const P = spec.P;
  const wristY = P.shoulderY - P.upperArm - P.foreArm;
  const parent = new Array(BONE_COUNT).fill(0);
  const abs: THREE.Vector3[] = new Array(BONE_COUNT);
  const set = (b: number, par: number, p: THREE.Vector3) => {
    parent[b] = par;
    abs[b] = p;
  };
  set(B.root, -1, V3(0, 0, 0));
  set(B.hips, B.root, V3(0, P.hipY, 0));
  set(B.spine, B.hips, V3(0, P.spineY, 0));
  set(B.chest, B.spine, V3(0, P.chestY, 0));
  set(B.neck, B.chest, V3(0, P.neckY, 0));
  set(B.head, B.neck, V3(0, P.headY, 0));
  for (const s of [1, -1]) {
    const L = s > 0;
    set(L ? B.clavL : B.clavR, B.chest, V3(0.04 * s, P.shoulderY - 0.02, 0));
    set(L ? B.armL : B.armR, L ? B.clavL : B.clavR, V3(P.shoulderW * s, P.shoulderY, 0));
    set(L ? B.foreL : B.foreR, L ? B.armL : B.armR, V3(P.shoulderW * s, P.shoulderY - P.upperArm, 0));
    set(L ? B.handL : B.handR, L ? B.foreL : B.foreR, V3(P.shoulderW * s, wristY, 0));
    set(L ? B.wristL : B.wristR, L ? B.foreL : B.foreR, V3(P.shoulderW * s, wristY + 0.022, 0));
    set(L ? B.thighL : B.thighR, B.hips, V3(P.hipW * s, P.jointY, 0));
    set(L ? B.shinL : B.shinR, L ? B.thighL : B.thighR, V3(P.hipW * s, P.jointY - P.thigh, 0));
    set(L ? B.footL : B.footR, L ? B.shinL : B.shinR, V3(P.hipW * s, P.ankleH, 0));
  }
  for (let i = 0; i < HEM_COUNT; i++) set(B.hem0 + i, B.hips, V3(0, P.hipY, 0));
  set(B.tail, B.chest, V3(0, P.neckY - 0.03, -P.chestR * P.depth * 0.85));
  set(B.carry, B.chest, V3(0, P.hipY + 0.07, 0.27 * (P.chestR / 0.16)));
  set(B.cane, B.handR, V3(-P.shoulderW, wristY - 0.065, 0));
  set(B.back, B.chest, V3(0, P.chestY, -P.chestR * P.depth));
  return { parent, abs };
}

interface Layer {
  y0: number;
  y1: number;
  rx: (y: number) => number;
  rz: (y: number) => number;
  phiOpen: number; // half-angle of the front opening (0 = closed)
}

/** Build the merged skinned geometry. */
export function buildBodyGeometry(spec: CharacterSpec, detail = 1): THREE.BufferGeometry {
  const { P, O, kind } = spec;
  const r = new Rng(spec.seed * 31 + 7);
  const M = new Mesher();
  const d = (n: number) => Math.max(4, Math.round(n * detail));
  const wristY = P.shoulderY - P.upperArm - P.foreArm;
  const elbowY = P.shoulderY - P.upperArm;
  const kneeY = P.jointY - P.thigh;
  const layers: Layer[] = [];
  const tmpC = new THREE.Color();
  const dark = (c: THREE.Color, k: number) => tmpC.copy(c).multiplyScalar(k);

  /** outermost registered surface point at (y, phi) */
  const outerAt = (y: number, phi: number, out: THREE.Vector3, pad = 0.01, list: Layer[] = layers) => {
    // closed layers first, then open-fronted layers faded in smoothly from their front edge
    let best = 0;
    out.set(0, y, 0);
    const a = Math.abs(Math.atan2(Math.sin(phi), Math.cos(phi)));
    for (const pass of [0, 1])
      for (const L of list) {
        if (y < L.y0 || y > L.y1 || (L.phiOpen > 0 ? 1 : 0) !== pass) continue;
        const w = pass ? smooth(L.phiOpen - 0.02, L.phiOpen + 0.45, a) : 1;
        if (w <= 0) continue;
        let x = L.rx(y) * Math.sin(phi), z = L.rz(y) * Math.cos(phi);
        x = out.x + (x - out.x) * w;
        z = out.z + (z - out.z) * w;
        const len = Math.hypot(x, z);
        if (len > best) {
          best = len;
          out.set(x, y, z);
        }
      }
    const len = Math.hypot(out.x, out.z) || 1;
    out.x += (out.x / len) * pad;
    out.z += (out.z / len) * pad;
    return out;
  };

  const hemW = (p: THREE.Vector3): BoneW => {
    let a = Math.atan2(p.x, p.z);
    if (a < 0) a += TAU;
    const f = (a / TAU) * HEM_COUNT;
    const i0 = Math.floor(f) % HEM_COUNT;
    const fr = f - Math.floor(f);
    return [
      [B.hem0 + i0, 1 - fr],
      [B.hem0 + ((i0 + 1) % HEM_COUNT), fr],
    ];
  };
  const torsoW = (p: THREE.Vector3): BoneW => {
    const base = vchain(p.y, [B.hips, B.spine, B.chest, B.neck], [P.hipY + 0.07, P.chestY - 0.03, P.neckY], [0.06, 0.07, 0.025]);
    const ax = Math.abs(p.x);
    const wc = 0.7 * smooth(0.07, P.shoulderW * 0.9, ax) * smooth(P.chestY + 0.02, P.shoulderY, p.y);
    return mixW(base, [[p.x > 0 ? B.clavL : B.clavR, 1]], wc);
  };
  const garmentW = (top: number, bottom: number, base: (p: THREE.Vector3) => BoneW) => (p: THREE.Vector3): BoneW =>
    mixW(base(p), hemW(p), smooth(top, bottom, p.y));

  // --------------------------------------------------------------------------- torso
  const hipR = P.hipR, waistR = P.waistR, chestR = P.chestR;
  const torsoRings: LatheRing[] = [
    { y: P.hipY - 0.13, rx: 0, rz: 0 },
    { y: P.hipY - 0.11, rx: hipR * 0.7, rz: hipR * 0.7 * 0.78 },
    { y: P.hipY - 0.04, rx: hipR, rz: hipR * 0.78 },
    { y: P.hipY + 0.05, rx: hipR * 0.97, rz: hipR * 0.76 },
    { y: P.spineY + 0.04, rx: waistR, rz: waistR * 0.78 },
    { y: P.chestY, rx: chestR * 0.96, rz: chestR * P.depth * 1.02 },
    { y: P.chestY + 0.08, rx: chestR * 1.0, rz: chestR * P.depth },
    { y: P.shoulderY - 0.015, rx: P.shoulderW * 0.94, rz: chestR * P.depth * 0.9 },
    { y: P.shoulderY + 0.035, rx: P.shoulderW * 0.74, rz: chestR * P.depth * 0.78 },
    { y: P.neckY + 0.005, rx: 0.07, rz: 0.06 },
    { y: P.neckY + 0.025, rx: 0.045, rz: 0.042 },
    { y: P.neckY + 0.03, rx: 0, rz: 0 },
  ];
  const torsoProf = profile(torsoRings);
  const ringTmp: LatheRing = { y: 0, rx: 0, rz: 0 };
  // tabulate torso radius by y for layers
  const tab: { y: number; rx: number; rz: number }[] = [];
  for (let i = 0; i <= 60; i++) {
    const q = torsoProf(i / 60, ringTmp);
    tab.push({ y: q.y, rx: q.rx, rz: q.rz });
  }
  const torsoR = (y: number, key: 'rx' | 'rz') => {
    for (let i = 0; i < tab.length - 1; i++) {
      const a = tab[i], b = tab[i + 1];
      if (y >= a.y && y <= b.y) return a[key] + ((b[key] - a[key]) * (y - a.y)) / (b.y - a.y || 1);
    }
    return 0;
  };
  layers.push({ y0: tab[0].y, y1: tab[tab.length - 1].y, rx: (y) => torsoR(y, 'rx'), rz: (y) => torsoR(y, 'rz'), phiOpen: 0 });
  const torsoCol: ColorFn = (p, info, out) => {
    out.copy(O.top);
    if (p.y > P.shoulderY + 0.02 && Math.abs(p.x) < 0.09) out.copy(O.topTrim); // collar
    // subtle vertical weave shading
    out.multiplyScalar(0.94 + 0.06 * Math.sin(info.u * TAU * 9));
  };
  M.add(lathe(torsoProf, d(18), d(22)), { color: torsoCol, weights: torsoW });

  // --------------------------------------------------------------------------- legs + feet
  for (const s of [1, -1]) {
    const L = s > 0;
    const x = P.hipW * s;
    const lw = P.limb;
    const legRings: LatheRing[] = [
      { y: P.jointY + 0.08, rx: 0, rz: 0 },
      { y: P.jointY + 0.05, rx: 0.07 * lw, rz: 0.07 * lw },
      { y: P.jointY - 0.06, rx: 0.077 * lw, rz: 0.077 * lw },
      { y: P.jointY - P.thigh * 0.55, rx: 0.064 * lw, rz: 0.066 * lw },
      { y: kneeY, rx: 0.05 * lw, rz: 0.052 * lw },
      { y: kneeY - 0.09, rx: 0.052 * lw, rz: 0.056 * lw },
      { y: P.ankleH + 0.11, rx: 0.039 * lw, rz: 0.04 * lw },
      { y: P.ankleH + 0.02, rx: 0.036 * lw, rz: 0.038 * lw },
      { y: P.ankleH - 0.035, rx: 0, rz: 0 },
    ].reverse();
    const prof = profile(legRings);
    const bootTop = P.ankleH + (O.wraps ? 0.06 : 0.15);
    const wrapTop = kneeY - 0.03;
    const legCol: ColorFn = (p, info, out) => {
      if (p.y < bootTop) out.copy(O.boots);
      else if (O.wraps && p.y < wrapTop) {
        const stripe = Math.sin(p.y * 95 + info.u * TAU * 1.0 * s) > 0.2 ? 1 : 0.82;
        out.copy(O.wraps).multiplyScalar(stripe);
      } else out.copy(O.trousers);
    };
    M.add(latheAt(x, 0, prof, d(10), d(16)), {
      color: legCol,
      weights: (p) =>
        vchain(p.y, [L ? B.shinL : B.shinR, L ? B.thighL : B.thighR, B.hips], [kneeY, P.jointY + 0.03], [0.045, 0.03]),
    });
    // boot / foot
    M.add(
      ellipsoid(V3(x * 1.03, P.ankleH * 0.55, 0.045), V3(0.05 * lw, 0.05, P.footLen * 0.5), d(12), d(8), (p) => {
        if (p.z > 0) p.y *= 1 - 0.35 * (p.z / (P.footLen * 0.5)); // lower toe box
      }),
      { color: dark(O.boots, 0.85).clone(), bone: L ? B.footL : B.footR, floorY: 0.004 },
    );
  }

  // --------------------------------------------------------------------------- arms + hands
  const sleeveEnd = O.sleeves === 'rolled' ? elbowY + 0.02 : O.sleeves === 'short' ? P.shoulderY - 0.13 : wristY + 0.03;
  for (const s of [1, -1]) {
    const L = s > 0;
    const x = P.shoulderW * s;
    const lw = P.limb;
    const armW = (p: THREE.Vector3): BoneW =>
      vchain(p.y, [L ? B.foreL : B.foreR, L ? B.armL : B.armR, L ? B.clavL : B.clavR], [elbowY, P.shoulderY + 0.05], [0.04, 0.03]);
    const armRings: LatheRing[] = [
      { y: wristY - 0.012, rx: 0, rz: 0 },
      { y: wristY + 0.01, rx: 0.029 * lw, rz: 0.032 * lw },
      { y: elbowY - 0.08, rx: 0.042 * lw, rz: 0.046 * lw },
      { y: elbowY, rx: 0.04 * lw, rz: 0.043 * lw },
      { y: elbowY + 0.08, rx: 0.046 * lw, rz: 0.05 * lw },
      { y: P.shoulderY - 0.04, rx: 0.055 * lw, rz: 0.059 * lw },
      { y: P.shoulderY - 0.005, rx: 0.045 * lw, rz: 0.048 * lw },
      { y: P.shoulderY + 0.018, rx: 0, rz: 0 },
    ];
    M.add(latheAt(x, 0, profile(armRings), d(9), d(16)), { color: O.skin, weights: armW, mat: 1 });
    // sleeve: shell over the arm with an open cuff
    const bell = O.sleeves === 'bell';
    const sTop = P.shoulderY + 0.05, sBot = sleeveEnd - (bell ? 0.03 : 0);
    const sleeveProf = (v: number, out: LatheRing) => {
      const y = sTop + (sBot - sTop) * v;
      const base = profile(armRings)(Math.max(0, Math.min(1, (y - armRings[0].y) / (armRings[armRings.length - 1].y - armRings[0].y))), out);
      let rr = Math.max(base.rx, 0.035) + 0.011;
      const vt = 0.11;
      if (v < vt) rr *= Math.sqrt(Math.max(0.04, 1 - (1 - v / vt) ** 2));
      if (bell) rr += 0.045 * Math.pow(v, 2.2);
      out.y = y;
      out.rx = rr * lw;
      out.rz = rr * lw * 1.08;
      return out;
    };
    const sl = shell(latheAt(x, 0, sleeveProf, d(10), d(10)), 0.006, { v1: true });
    const cuffY = sBot + 0.03;
    M.add(sl, {
      color: (p, info, out) => {
        if (info.layer === 1) out.copy(O.top).multiplyScalar(0.55);
        else if (p.y < cuffY || info.layer === 2) out.copy(O.topTrim);
        else out.copy(O.top);
      },
      weights: armW,
    });
    if (O.sleeves === 'rolled') {
      M.add(latheAt(x, 0, profile([
        { y: elbowY - 0.005, rx: 0, rz: 0 },
        { y: elbowY, rx: 0.052 * lw, rz: 0.056 * lw },
        { y: elbowY + 0.025, rx: 0.062 * lw, rz: 0.066 * lw },
        { y: elbowY + 0.05, rx: 0.056 * lw, rz: 0.06 * lw },
        { y: elbowY + 0.055, rx: 0, rz: 0 },
      ]), d(10), 6), { color: dark(O.top, 0.88).clone(), weights: armW });
    }
    if (O.armBands) {
      const by = P.shoulderY - 0.12;
      M.add(latheAt(x, 0, profile([
        { y: by - 0.022, rx: 0, rz: 0 },
        { y: by - 0.02, rx: 0.066 * lw, rz: 0.07 * lw },
        { y: by + 0.02, rx: 0.066 * lw, rz: 0.07 * lw },
        { y: by + 0.022, rx: 0, rz: 0 },
      ]), d(10), 5), { color: O.armBands, weights: armW });
    }
    // hand mitt + thumb (palm faces the body)
    const hl = P.hand;
    const hand = ellipsoid(V3(x * 1.0, wristY - hl * 0.42, 0.006), V3(0.027 * lw, hl * 0.5, 0.045 * lw), d(10), d(8), (p) => {
      if (p.y < 0) p.z += 0.012 * (-p.y / (hl * 0.5)); // slight curl forward
    });
    const thumb = ellipsoid(V3(x - 0.01 * s, wristY - 0.04, 0.034 * lw), V3(0.015 * lw, 0.032, 0.016 * lw), 6, 5, undefined, new THREE.Euler(0.5, 0, -0.25 * s));
    M.add(hand, { color: O.skin, bone: L ? B.handL : B.handR, emit: [0.45, 0], mat: 1 });
    M.add(thumb, { color: O.skin, bone: L ? B.handL : B.handR, emit: [0.45, 0], mat: 1 });
    // silver wrist flowers (wrist bone scales from 0 when glowing)
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU;
      const cx = x + Math.sin(a) * 0.038 * lw, cz = Math.cos(a) * 0.041 * lw;
      M.add(ellipsoid(V3(cx, wristY + 0.022, cz), V3(0.016, 0.012, 0.016), 6, 4), {
        color: 0xe6f2ff,
        bone: L ? B.wristL : B.wristR,
        emit: [1, 0],
      });
    }
    M.add(latheAt(x, 0, profile([
      { y: wristY + 0.012, rx: 0, rz: 0 },
      { y: wristY + 0.014, rx: 0.036 * lw, rz: 0.039 * lw },
      { y: wristY + 0.03, rx: 0.036 * lw, rz: 0.039 * lw },
      { y: wristY + 0.032, rx: 0, rz: 0 },
    ]), 8, 4), { color: 0xcfe3f5, bone: L ? B.wristL : B.wristR, emit: [0.6, 0] });
  }

  // --------------------------------------------------------------------------- lower garment
  {
    const top = P.spineY + 0.02;
    const hemY = O.hemY;
    const hipLvl = P.hipY - 0.05;
    const flare = O.flare;
    const rTop = waistR + 0.014;
    const rHip = hipR + 0.022;
    const foldN = 7 + r.int(0, 3);
    const foldPh = r.range(0, TAU);
    const fold = O.lower === 'tunic' ? 0.05 : 0.075;
    const radAt = (y: number) => {
      if (y >= hipLvl) return rTop + (rHip - rTop) * smooth(top, hipLvl, y);
      return rHip + (flare - rHip) * Math.pow((hipLvl - y) / (hipLvl - hemY), 1.25);
    };
    const nv = d(O.lower === 'tunic' ? 9 : 14);
    const vs: number[] = [];
    // rows: uniform plus crisp band edges near the hem
    const bandYs = [hemY + 0.035, hemY + 0.036, hemY + 0.075, hemY + 0.076, hemY + 0.1, hemY + 0.101, hemY + 0.114, hemY + 0.115];
    const ys: number[] = [];
    for (let i = 0; i <= nv; i++) ys.push(top + (hemY - top) * (i / nv));
    for (const b of bandYs) if (b < top - 0.05) ys.push(b);
    ys.sort((a, b) => b - a);
    for (const y of ys) vs.push((y - top) / (hemY - top));
    const garmentProf = (v: number, out: LatheRing) => {
      out.y = top + (hemY - top) * v;
      const rr = radAt(out.y);
      out.rx = rr;
      out.rz = rr * (0.8 + 0.1 * v);
      return out;
    };
    const part = shell(
      lathe(garmentProf, d(26), vs.length - 1, {
        vs,
        deform: (p, u, v, phi) => {
          const t = Math.pow(v, 1.4);
          const k = 1 + fold * t * (0.6 * Math.sin(phi * foldN + foldPh) + 0.4 * Math.sin(phi * (foldN + 4) + foldPh * 2));
          p.x *= k;
          p.z *= k;
          // hem slightly longer at the back
          p.y -= 0.02 * v * (1 - Math.cos(phi)) * 0.5;
        },
      }),
      0.008,
      { v1: true },
    );
    const lc = O.lowerColor;
    M.add(part, {
      color: (p, info, out) => {
        if (info.layer === 1) {
          out.copy(lc).multiplyScalar(0.45);
          return;
        }
        const h = p.y - hemY;
        out.copy(lc);
        if (info.layer === 2 || h < 0.035) out.copy(O.bands[0]).multiplyScalar(0.85);
        else if (h > 0.0755 && h < 0.1) out.copy(O.bands[0]);
        else if (h > 0.1005 && h < 0.1145) out.copy(O.bands[1]);
        out.multiplyScalar(0.93 + 0.07 * Math.sin(info.u * TAU * foldN + foldPh));
      },
      weights: garmentW(P.hipY + 0.04, P.hipY - 0.28, (p) => vchain(p.y, [B.hips, B.spine], [P.hipY + 0.07], [0.05])),
    });
    layers.push({ y0: hemY, y1: top, rx: radAt, rz: (y) => radAt(y) * 0.85, phiOpen: 0 });
  }

  // --------------------------------------------------------------------------- belt / sash
  {
    const by = P.spineY + 0.0;
    const bh = O.sash ? 0.075 : 0.045;
    const pt = new THREE.Vector3();
    const beltProf = (v: number, out: LatheRing) => {
      const y = by + bh / 2 - bh * v;
      outerAt(y, Math.PI / 2, pt, 0);
      const rx = Math.abs(pt.x) + 0.009;
      outerAt(y, 0, pt, 0);
      const rz = Math.abs(pt.z) + 0.009;
      const bulge = Math.sin(v * Math.PI) * 0.004;
      out.y = y;
      out.rx = v <= 0 || v >= 1 ? rx - 0.012 : rx + bulge;
      out.rz = v <= 0 || v >= 1 ? rz - 0.012 : rz + bulge;
      return out;
    };
    const belt = O.sash ?? O.belt;
    M.add(lathe(beltProf, d(22), 5), { color: belt, weights: (p) => vchain(p.y, [B.hips, B.spine], [P.hipY + 0.07], [0.05]) });
    layers.push({ y0: by - bh / 2, y1: by + bh / 2, rx: () => torsoR(by, 'rx') + 0.02, rz: () => torsoR(by, 'rz') + 0.02, phiOpen: 0 });
    if (!O.sash) {
      outerAt(by, 0, pt, 0.012);
      M.add(roundedBox(V3(0, by, pt.z), V3(0.026, 0.022, 0.01), 0.4, 8, 6), { color: 0xb08a55, bone: B.hips });
    } else {
      // sash knot + hanging ends at the left hip
      const a = 0.9;
      outerAt(by, a, pt, 0.015);
      M.add(ellipsoid(pt.clone(), V3(0.035, 0.035, 0.025), 8, 6), { color: O.sash, bone: B.hips });
      for (const off of [-0.025, 0.02]) {
        const pts = [0, 1, 2, 3, 4].map((i) => V3(pt.x + off * 0.5 + i * 0.004, by - 0.02 - i * 0.065, pt.z + off + i * 0.006));
        M.add(tube(pts, pts.map(() => 0.022), 6, 0.3), {
          color: O.sash,
          weights: garmentW(by, by - 0.3, () => [[B.hips, 1]]),
        });
      }
    }
  }

  // --------------------------------------------------------------------------- neck + head
  const R = P.headR;
  const hc = V3(0, P.headY + R * 0.92, 0.012);
  const rad = V3(R * 0.9, R * 1.04, R * 0.98);
  M.add(latheAt(0, 0.005, profile([
    { y: P.neckY - 0.02, rx: 0, rz: 0 },
    { y: P.neckY - 0.015, rx: 0.046, rz: 0.044 },
    { y: P.headY + 0.04, rx: 0.04, rz: 0.04 },
    { y: P.headY + 0.08, rx: 0, rz: 0 },
  ]), d(9), 6), { color: O.skin, mat: 1, weights: (p) => vchain(p.y, [B.chest, B.neck, B.head], [P.neckY + 0.005, P.headY + 0.02], [0.02, 0.03]) });
  const isChild = kind === 'child';
  const headPart = ellipsoid(hc, rad, d(18), d(13), (p) => {
    const t = Math.max(0, -p.y / rad.y);
    p.x *= 1 - 0.2 * t * t;
    p.z *= 1 - 0.06 * t;
    if (p.y < 0 && p.z > 0) p.z += 0.012 * t; // chin
    if (p.z < 0 && p.y > -0.02) p.z *= 1.06; // back of the cranium
  });
  const cheekL = V3(R * 0.5, hc.y - R * 0.22, hc.z + R * 0.8), cheekR = V3(-R * 0.5, hc.y - R * 0.22, hc.z + R * 0.8);
  M.add(headPart, {
    color: (p, _i, out) => {
      out.copy(O.skin);
      const b = Math.max(0, 1 - Math.min(p.distanceTo(cheekL), p.distanceTo(cheekR)) / (R * 0.42));
      out.lerp(O.blush, b * 0.9);
    },
    bone: B.head,
    mat: 1,
  });
  const surfZ = (x: number, y: number) => {
    const t = Math.max(0, -y / rad.y);
    const sx = 1 - 0.2 * t * t;
    const q = 1 - (x / (rad.x * sx)) ** 2 - (y / rad.y) ** 2;
    let z = rad.z * Math.sqrt(Math.max(0, q)) * (1 - 0.06 * t);
    if (y < 0) z += 0.012 * t;
    return hc.z + z;
  };
  const faceRot = (x: number, y: number, zr = 0) => new THREE.Euler(-Math.asin(Math.max(-1, Math.min(1, y / rad.y))) * 0.9, Math.asin(Math.max(-1, Math.min(1, x / rad.x))) * 0.95, zr);
  const lightHair = O.hair.r + O.hair.g + O.hair.b > 1.6;
  const browCol = lightHair ? O.hair.clone() : O.hair.clone().multiplyScalar(0.62);
  const elder = kind === 'elder';
  // eyes: dark almond shapes with a catchlight, soft upper lid, readable brows
  const eyeY = isChild ? -0.1 * R : -0.02 * R;
  const eyeX = isChild ? 0.36 * R : 0.335 * R;
  const eyeR = isChild ? V3(0.135 * R, 0.17 * R, 0.07 * R) : V3(0.11 * R, 0.145 * R, 0.065 * R);
  for (const s of [1, -1]) {
    const ex = eyeX * s;
    const rot = faceRot(ex, eyeY);
    const ec = V3(ex, hc.y + eyeY, surfZ(ex, eyeY) - eyeR.z * 0.3);
    M.add(ellipsoid(ec, eyeR, 10, 8, undefined, rot), { color: 0x1d1410, bone: B.head });
    const hl = V3(R * 0.035, eyeR.y * 0.35, eyeR.z * 0.8).applyEuler(rot).add(ec);
    M.add(ellipsoid(hl, V3(R * 0.033, R * 0.033, R * 0.02), 5, 4, undefined, rot), { color: 0xfff8ee, bone: B.head, mat: 2 });
    if (!isChild) {
      const lid = V3(0, eyeR.y * (elder ? 0.62 : 0.78), eyeR.z * 0.15).applyEuler(rot).add(ec);
      M.add(ellipsoid(lid, V3(eyeR.x * 1.3, eyeR.y * (elder ? 0.55 : 0.42), eyeR.z * 1.25), 10, 6, undefined, rot), {
        color: O.skin.clone().multiplyScalar(0.86),
        bone: B.head,
        mat: 1,
      });
    }
    const by = eyeY + R * (isChild ? 0.27 : 0.27);
    const bx = ex * 1.05;
    M.add(ellipsoid(V3(bx, hc.y + by, surfZ(bx, by) - 0.003), V3(R * (elder ? 0.23 : 0.19), R * (elder ? 0.075 : 0.05), R * 0.06), 9, 5, undefined, faceRot(bx, by, (elder ? -0.22 : 0.12) * s)), {
      color: browCol,
      bone: B.head,
    });
    M.add(ellipsoid(V3(R * 0.88 * s, hc.y - R * 0.08, hc.z - R * 0.05), V3(R * 0.09, R * 0.22, R * 0.14), 6, 5), {
      color: dark(O.skin, 0.93).clone(),
      bone: B.head,
      mat: 1,
    });
  }
  const noseY = eyeY - R * (isChild ? 0.2 : 0.25);
  M.add(ellipsoid(V3(0, hc.y + noseY, surfZ(0, noseY) - 0.006), isChild ? V3(R * 0.1, R * 0.11, R * 0.11) : V3(R * 0.11, R * 0.18, R * 0.14), 7, 6, undefined, new THREE.Euler(-0.2, 0, 0)), {
    color: O.skin.clone().lerp(O.blush, 0.45),
    bone: B.head,
    mat: 1,
  });
  // mouth: a soft curved line (smile > 0)
  {
    const my = noseY - R * (isChild ? 0.21 : 0.25);
    const mw = R * (isChild ? 0.15 : 0.17);
    const pts: THREE.Vector3[] = [];
    for (let k = -2; k <= 2; k++) {
      const x = (k / 2) * mw;
      const y = my + O.smile * 0.06 * R * (k / 2) ** 2 - (k === 0 ? 0.004 * R : 0);
      pts.push(V3(x, hc.y + y, surfZ(x, y) - 0.0015));
    }
    M.add(tube(pts, [0.014 * R, 0.024 * R, 0.027 * R, 0.024 * R, 0.014 * R], 6, 0.55), {
      color: O.skin.clone().lerp(new THREE.Color(0x6a2424), 0.5),
      bone: B.head,
      mat: 1,
    });
  }

  // --------------------------------------------------------------------------- hair
  if (O.headwear !== 'hood' && O.headwear !== 'scarf') buildHair();
  else if (O.headwear === 'scarf') buildHair(true);

  function buildHair(underScarf = false) {
    const style = O.hairStyle;
    // elders: high, receding hairline swept back into a long white mane
    const front = O.elderKit ? 0.25 : style === 'crop' ? 0.3 : 0.34;
    const side = style === 'crop' ? 0.47 : 0.53;
    const back = style === 'long' ? 0.9 : style === 'crop' ? 0.62 : 0.7;
    const vol = style === 'crop' ? 1.05 : 1.09;
    const tuftN = 7 + r.int(0, 4);
    const hc2 = hc.clone();
    if (!underScarf) {
      M.add(
        surface(d(20), d(9), (u, v, out) => {
          const phi = u * TAU;
          const c = Math.cos(phi);
          const lim = (c >= 0 ? side + (front - side) * Math.pow(c, 1.4) : side + (back - side) * Math.pow(-c, 1.1)) * Math.PI;
          const th = v * lim;
          const tuft = 1 + (style === 'long' ? 0.06 : 0.035) * Math.sin(phi * tuftN + v * 3) * v;
          const k = vol * tuft + 0.04 * (1 - v) * (1 - v);
          out.set(Math.sin(th) * Math.sin(phi) * rad.x * k, Math.cos(th) * rad.y * k, Math.sin(th) * Math.cos(phi) * rad.z * k);
          if (style === 'long') {
            // a curtain of hair falling to the shoulders at the back and sides
            const back = smooth(0.35, -0.6, c);
            const hang = smooth(0.42, 0.9, th / Math.PI) * back;
            out.y -= hang * R * (1.35 + 0.18 * Math.sin(phi * 9));
            out.x *= 1 + hang * 0.22;
            out.z = out.z * (1 + hang * 0.1) - hang * R * 0.12;
          }
          out.add(hc2);
        }, { closedU: true, center: hc2 }),
        {
          color: (_p, info, out) => {
            const streak = O.elderKit ? 0.8 + 0.24 * Math.sin(info.u * TAU * tuftN * 2.3) : 0.88 + 0.18 * Math.sin(info.u * TAU * tuftN);
            out.copy(O.hair).multiplyScalar(streak);
          },
          weights: (p) => (p.y < P.headY - 0.01 ? vchain(p.y, [B.neck, B.head], [P.headY - 0.03], [0.03]) : [[B.head, 1]]),
        },
      );
    }
    const hairC = O.hair;
    if (style === 'bun') M.add(ellipsoid(V3(0, hc.y + R * 0.55, hc.z - R * 0.95), V3(R * 0.42, R * 0.4, R * 0.4), 10, 7), { color: dark(hairC, 1.05).clone(), bone: B.head });
    if (style === 'topknot') M.add(ellipsoid(V3(0, hc.y + R * 1.12, hc.z - R * 0.15), V3(R * 0.34, R * 0.32, R * 0.34), 10, 7), { color: dark(hairC, 1.05).clone(), bone: B.head });
    if (style === 'braid') {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 7; i++) pts.push(V3(0, hc.y - R * 0.35 - i * 0.055, hc.z - R * 0.95 - 0.02 - Math.min(i, 2) * 0.012));
      pts.forEach((p, i) => {
        M.add(ellipsoid(p, V3(0.03 - i * 0.002, 0.036, 0.028 - i * 0.002), 7, 5, undefined, new THREE.Euler(0, 0, (i % 2 ? 0.3 : -0.3))), {
          color: dark(hairC, i % 2 ? 0.9 : 1.05).clone(),
          weights: (q) => (i < 2 ? [[B.head, 1]] : mixW([[B.chest, 1]], [[B.tail, 1]], Math.min(1, (P.neckY - q.y) / 0.25))),
        });
      });
      M.add(ellipsoid(V3(0, pts[6].y - 0.04, pts[6].z), V3(0.022, 0.03, 0.02), 6, 4), { color: O.topTrim, weights: () => [[B.tail, 1]] });
    }
    if (style === 'pigtails') {
      for (const s of [1, -1]) {
        const base = V3(R * 0.85 * s, hc.y + R * 0.1, hc.z - R * 0.3);
        M.add(ellipsoid(base, V3(R * 0.18, R * 0.18, R * 0.18), 7, 5), { color: O.topTrim, bone: B.head });
        M.add(ellipsoid(V3(base.x * 1.18, base.y - R * 0.45, base.z), V3(R * 0.22, R * 0.45, R * 0.22), 8, 6), { color: hairC, bone: B.head });
      }
    }
    if (O.beard) {
      // beard + moustache
      const by = hc.y - R * 0.55;
      M.add(ellipsoid(V3(0, by - R * 0.35, hc.z + R * 0.55), V3(R * 0.62, R * 0.85, R * 0.45), 12, 8, (p) => {
        if (p.y < 0) {
          const t = -p.y / (R * 0.85);
          p.x *= 1 - 0.6 * t;
          p.z += 0.03 * t;
        }
      }), { color: O.hair, weights: (p) => (p.y > P.headY ? [[B.head, 1]] : mixW([[B.head, 1]], [[B.neck, 1]], 0.4)) });
      for (const s of [1, -1])
        M.add(ellipsoid(V3(R * 0.22 * s, hc.y - R * 0.43, surfZ(R * 0.2, -R * 0.43) + 0.004), V3(R * 0.26, R * 0.08, R * 0.1), 8, 5, undefined, new THREE.Euler(0, 0.3 * s, -0.35 * s)), {
          color: O.hair,
          bone: B.head,
        });
    }
  }

  // --------------------------------------------------------------------------- headwear
  if (O.headwear === 'hood') {
    const hoodC = hc.clone().add(V3(0, 0.012, -0.022));
    const part = shell(
      surface(d(22), d(14), (u, v, out) => {
        const th = v * 0.86 * Math.PI;
        const open = (0.33 * smooth(0.05, 0.42, v) - 0.08 * smooth(0.62, 0.95, v)) * Math.PI;
        const phi = open + u * (TAU - 2 * open);
        const k = 1.3 + 0.38 * smooth(0.55, 1, v) * (0.6 + 0.4 * (1 - Math.abs(Math.cos(phi))));
        out.set(Math.sin(th) * Math.sin(phi) * rad.x * k, Math.cos(th) * rad.y * 1.2, Math.sin(th) * Math.cos(phi) * rad.z * k);
        // pointed hood tip, falling back
        const dphi = Math.atan2(Math.sin(phi - Math.PI), Math.cos(phi - Math.PI));
        const tip = Math.exp(-(dphi * dphi) / 0.35 - ((v - 0.32) * (v - 0.32)) / 0.03);
        out.z -= tip * R * 0.95;
        out.y -= tip * R * 0.35;
        // lower part drapes onto the shoulders
        out.y -= smooth(0.6, 1, v) * R * 0.5;
        out.add(hoodC);
      }, { center: hoodC }),
      0.011,
      { u0: true, u1: true, v1: true },
    );
    M.add(part, {
      color: (p, info, out) => {
        if (info.layer === 1) out.copy(O.overLining);
        else if (info.layer === 2 || info.u < 0.035 || info.u > 0.965) out.copy(O.overTrim).multiplyScalar(0.8);
        else {
          out.copy(O.headwearColor).multiplyScalar(0.88 + 0.12 * Math.sin(info.u * TAU * 6));
          if (Math.abs(info.u - 0.5) < 0.03 && info.v < 0.75) out.multiplyScalar(0.72); // centre seam
        }
      },
      weights: (p) => vchain(p.y, [B.chest, B.neck, B.head], [P.neckY - 0.01, P.headY + 0.03], [0.03, 0.04]),
    });
  } else if (O.headwear === 'scarf') {
    const sc = hc.clone().add(V3(0, 0.008, -0.01));
    const part = shell(
      surface(d(20), d(10), (u, v, out) => {
        const th = v * 0.72 * Math.PI;
        const open = 0.4 * smooth(0.3, 0.75, v) * Math.PI;
        const phi = open + u * (TAU - 2 * open);
        const k = 1.12 + 0.06 * v;
        out.set(Math.sin(th) * Math.sin(phi) * rad.x * k, Math.cos(th) * rad.y * 1.1, Math.sin(th) * Math.cos(phi) * rad.z * k);
        out.add(sc);
      }, { center: sc }),
      0.008,
      { u0: true, u1: true, v1: true },
    );
    M.add(part, {
      color: (_p, info, out) => {
        if (info.layer === 1) out.copy(O.headwearColor).multiplyScalar(0.5);
        else if (info.layer === 2 || info.v < 0.06 + 0 * info.u) out.copy(O.headwearColor).multiplyScalar(0.8);
        else out.copy(O.headwearColor).multiplyScalar(0.94 + 0.06 * Math.sin(info.u * TAU * 8));
      },
      bone: B.head,
    });
    // knot + tails at the nape
    M.add(ellipsoid(V3(0, hc.y - R * 0.45, hc.z - R * 1.08), V3(0.04, 0.035, 0.03), 8, 6), { color: O.headwearColor, bone: B.head });
    for (const s of [1, -1]) {
      const pts = [0, 1, 2, 3].map((i) => V3(0.015 * s + i * 0.01 * s, hc.y - R * 0.5 - i * 0.045, hc.z - R * 1.1 - i * 0.008));
      M.add(tube(pts, [0.025, 0.026, 0.024, 0.018], 6, 0.35), {
        color: O.headwearColor,
        weights: (q) => mixW([[B.head, 1]], [[B.tail, 1]], Math.min(1, Math.max(0, (hc.y - R * 0.5 - q.y) / 0.14))),
      });
    }
  } else if (O.headwear === 'crown') {
    const cols = O.garland ?? [new THREE.Color(0xf3e7c9), new THREE.Color(0xb79cff), new THREE.Color(0xff7a6b)];
    const n = 11;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const y = hc.y + R * (0.5 - 0.12 * Math.cos(a));
      const k = 1.06;
      const p = V3(Math.sin(a) * rad.x * k * 0.92, y, hc.z + Math.cos(a) * rad.z * k * 0.9);
      M.add(ellipsoid(p, V3(0.022, 0.016, 0.022), 6, 4), { color: cols[i % cols.length], bone: B.head });
      M.add(ellipsoid(p.clone().add(V3(0, 0.012, 0)), V3(0.008, 0.006, 0.008), 4, 3), { color: 0xf3c477, bone: B.head });
    }
  }

  // --------------------------------------------------------------------------- over garments
  const shoulderTopR = P.shoulderW + 0.075;
  if (O.over === 'cloak' || O.over === 'mantle') {
    const isCloak = O.over === 'cloak';
    const topY = P.neckY + 0.01;
    const hemY = isCloak ? 0.3 : 0.2;
    const rings: LatheRing[] = [
      { y: topY, rx: 0.085, rz: 0.08 },
      { y: P.shoulderY + 0.02, rx: shoulderTopR * 0.92, rz: chestR * P.depth + 0.05 },
      { y: P.chestY, rx: shoulderTopR + 0.02, rz: chestR * P.depth + 0.08 },
      { y: P.hipY, rx: Math.max(0.29, O.flare + 0.03), rz: 0.22 },
      { y: hemY, rx: isCloak ? 0.36 : Math.max(0.33, O.flare + 0.05), rz: 0.3 },
    ];
    const prof = profile(rings);
    const foldN = 9;
    const vsN = d(16);
    const open0 = isCloak ? 0.12 : 0.16, open1 = isCloak ? 0.3 : 0.28;
    const part = shell(
      surface(d(24), vsN, (u, v, out) => {
        prof(v, ringTmp);
        const open = (open0 + (open1 - open0) * smooth(0, 1, v)) * Math.PI;
        const phi = open + u * (TAU - 2 * open);
        const t = Math.pow(v, 1.3);
        const k = 1 + 0.085 * t * Math.sin(phi * foldN + 1.3) + 0.035 * t * Math.sin(phi * 5);
        out.set(Math.sin(phi) * ringTmp.rx * k, ringTmp.y - 0.025 * v * (1 - Math.cos(phi)) * 0.5, Math.cos(phi) * ringTmp.rz * k);
      }, { center: (p) => ringTmp.y !== undefined ? new THREE.Vector3(0, p.y, 0) : p }),
      0.01,
      { u0: true, u1: true, v1: true },
    );
    const oc = O.overColor;
    M.add(part, {
      color: (p, info, out) => {
        if (info.layer === 1) {
          out.copy(O.overLining);
          return;
        }
        out.copy(oc);
        const edge = Math.min(info.u, 1 - info.u);
        const trimW = isCloak ? 0.025 : 0.045;
        if (info.layer === 2 || edge < trimW || p.y < hemY + (isCloak ? 0.05 : 0.07)) out.copy(O.overTrim).multiplyScalar(isCloak ? 0.8 : 1);
        else if (!isCloak && p.y < hemY + 0.1 && p.y > hemY + 0.085) out.copy(O.overTrim).multiplyScalar(0.85);
        out.multiplyScalar(0.84 + 0.16 * Math.sin(info.u * TAU * foldN + 1.3));
      },
      weights: (p) => {
        const top = torsoW(p);
        let w = mixW(top, hemW(p), smooth(P.spineY, P.hipY - 0.25, p.y));
        // sides follow the upper arms a little (poncho drape)
        const side = Math.abs(p.x) / (Math.hypot(p.x, p.z) || 1);
        const wa = 0.35 * Math.pow(side, 3) * smooth(P.shoulderY + 0.02, P.shoulderY - 0.12, p.y) * (1 - smooth(P.chestY - 0.05, P.hipY, p.y));
        if (wa > 0) w = mixW(w, [[p.x > 0 ? B.armL : B.armR, 1]], wa);
        return w;
      },
    });
    // tabulate the real y → radius mapping (Catmull-Rom params are not linear in y)
    const tb: { y: number; rx: number; rz: number }[] = [];
    for (let i = 0; i <= 40; i++) {
      const q = prof(i / 40, ringTmp);
      tb.push({ y: q.y, rx: q.rx * 1.04, rz: q.rz * 1.04 });
    }
    const look = (y: number, k: 'rx' | 'rz') => {
      for (let i = 0; i < tb.length - 1; i++) {
        const a = tb[i], b = tb[i + 1];
        if (y <= a.y && y >= b.y) return a[k] + ((b[k] - a[k]) * (a.y - y)) / (a.y - b.y || 1);
      }
      return tb[tb.length - 1][k];
    };
    layers.push({ y0: hemY, y1: topY, rx: (y) => look(y, 'rx'), rz: (y) => look(y, 'rz'), phiOpen: open1 * Math.PI });
    if (isCloak) {
      // clasp at the collar
      M.add(ellipsoid(V3(0, P.shoulderY + 0.02, chestR * P.depth + 0.04), V3(0.022, 0.022, 0.012), 8, 6), { color: 0xb08a55, bone: B.chest });
    }
    if (O.capelet) buildCapelet();
    if (O.elderKit) {
      // the worn blue seed on a cord (the epilogue's seed); goes on before the tippet so it hides the cord at the shoulders
      const q = new THREE.Vector3();
      const cord: THREE.Vector3[] = [];
      const py = P.chestY + 0.02;
      for (let i = 0; i <= 8; i++) {
        const a = (-0.3 + 0.6 * (i / 8)) * Math.PI;
        const y = P.neckY - 0.02 + (py - P.neckY + 0.02) * Math.cos(a * 1.6) ** 2;
        outerAt(y, a, q, 0.006);
        cord.push(q.clone());
      }
      M.add(tube(cord, cord.map(() => 0.005), 4), { color: 0x4a3324, weights: torsoW });
      outerAt(py - 0.02, 0, q, 0.012);
      M.add(ellipsoid(q.clone(), V3(0.017, 0.026, 0.012), 8, 6), { color: 0x3d6fb0, weights: torsoW });
      // a short ochre tippet over the mantle: layered, dignified silhouette from behind
      buildDrape(
        0.2 * Math.PI,
        (phi) => P.chestY + 0.02 - 0.12 * Math.pow(Math.max(0, -Math.cos(phi)), 1.3),
        O.overLining.clone().multiplyScalar(0.95),
        O.overColor.clone().multiplyScalar(0.7),
        O.overTrim,
        7,
      );
    }
    if (O.hoodDown) {
      // hood worn down: a heavy roll of cloth around the nape
      const pts: THREE.Vector3[] = [];
      const rr: number[] = [];
      for (let i = 0; i <= 10; i++) {
        const a = (0.3 + 1.4 * (i / 10)) * Math.PI;
        const back = Math.max(0, -Math.cos(a));
        pts.push(V3(Math.sin(a) * 0.125, P.neckY - 0.015 + 0.02 * back, Math.cos(a) * 0.105 - 0.02 * back));
        rr.push(0.03 + 0.035 * back);
      }
      M.add(tube(pts, rr, 8, 0.8), {
        color: (_p, info, out) => out.copy(O.overColor).multiplyScalar(0.85 + 0.2 * Math.sin(info.v * 40)),
        weights: (p) => vchain(p.y, [B.chest, B.neck], [P.neckY + 0.02], [0.03]),
      });
    }
  } else if (O.over === 'shawl') {
    buildDrape(
      0,
      (phi) => {
        const c = Math.cos(phi);
        const front = Math.pow(Math.max(0, c), 3), back = Math.pow(Math.max(0, -c), 2);
        return P.chestY + 0.07 - 0.1 * front - (P.chestY - P.spineY + 0.04) * back;
      },
      O.overColor,
      O.overColor.clone().multiplyScalar(0.5),
      O.overTrim,
      12,
    );
  } else if (O.over === 'vest') {
    const topY = P.shoulderY + 0.03, botY = P.hipY - 0.02;
    const part = shell(
      lathe((v, out) => {
        out.y = topY + (botY - topY) * v;
        out.rx = torsoR(out.y, 'rx') + 0.014 + 0.01 * v;
        out.rz = torsoR(out.y, 'rz') + 0.014 + 0.01 * v;
        return out;
      }, d(20), d(8), { phi0: 0.16 * Math.PI, phi1: 1.84 * Math.PI }),
      0.008,
      { u0: true, u1: true, v1: true },
    );
    M.add(part, {
      color: (_p, info, out) => {
        if (info.layer === 1) out.copy(O.overColor).multiplyScalar(0.5);
        else if (info.layer === 2) out.copy(O.overTrim);
        else out.copy(O.overColor);
      },
      weights: torsoW,
    });
  } else if (O.over === 'apron') {
    const topY = P.spineY + 0.06, botY = O.hemY - 0.05;
    const part = shell(
      lathe((v, out) => {
        out.y = topY + (botY - topY) * v;
        const pt = new THREE.Vector3();
        outerAt(out.y, 0, pt, 0.012);
        out.rz = Math.max(pt.z, 0.12);
        outerAt(out.y, Math.PI / 2, pt, 0.012);
        out.rx = Math.max(Math.abs(pt.x), 0.14);
        return out;
      }, d(10), d(8), { phi0: -0.34 * Math.PI, phi1: 0.34 * Math.PI }),
      0.008,
      { u0: true, u1: true, v1: true, v0: true },
    );
    M.add(part, {
      color: (_p, info, out) => {
        out.copy(O.overColor).multiplyScalar(info.layer === 1 ? 0.55 : info.layer === 2 ? 0.75 : 1);
      },
      weights: garmentW(P.hipY + 0.04, P.hipY - 0.25, () => [[B.hips, 1]]),
    });
  }

  // --------------------------------------------------------------------------- accessories
  const pt = new THREE.Vector3();
  if (O.neckScarf) {
    M.add(latheAt(0, 0.01, profile([
      { y: P.neckY - 0.035, rx: 0, rz: 0 },
      { y: P.neckY - 0.03, rx: 0.1, rz: 0.088 },
      { y: P.neckY + 0.0, rx: 0.098, rz: 0.09 },
      { y: P.neckY + 0.035, rx: 0.07, rz: 0.066 },
      { y: P.neckY + 0.045, rx: 0, rz: 0 },
    ]), d(16), 6, { deform: (p, _u, _v, phi) => { p.x *= 1 + 0.06 * Math.sin(phi * 6); p.z *= 1 + 0.06 * Math.sin(phi * 6); } }), {
      color: (_p, info, out) => out.copy(O.neckScarf!).multiplyScalar(0.9 + 0.12 * Math.sin(info.u * TAU * 6)),
      weights: (p) => vchain(p.y, [B.chest, B.neck], [P.neckY + 0.01], [0.02]),
    });
    // tails flying from the knot at the back-left
    for (const k of [0, 1]) {
      const pts = [0, 1, 2, 3, 4].map((i) => V3(0.04 + k * 0.035 + i * 0.006, P.neckY - 0.02 - i * 0.05, -0.1 - i * 0.012));
      M.add(tube(pts, [0.03, 0.032, 0.03, 0.028, 0.022], 6, 0.3), {
        color: dark(O.neckScarf, k ? 0.85 : 1).clone(),
        weights: (q) => mixW([[B.chest, 1]], [[B.tail, 1]], Math.min(1, Math.max(0, (P.neckY - 0.02 - q.y) / 0.12))),
      });
    }
  }
  if (O.garland && O.headwear !== 'crown') {
    const n = 13;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const dip = Math.max(0, Math.cos(a));
      const y = P.shoulderY + 0.03 - 0.075 * dip * dip;
      outerAt(y, a, pt, 0.012);
      const p = V3(pt.x * 0.98, y, pt.z * 0.98);
      M.add(ellipsoid(p, V3(0.022, 0.018, 0.022), 6, 4), { color: O.garland[i % O.garland.length], weights: torsoW });
      M.add(ellipsoid(p.clone().add(V3(0, 0.0, 0.0).addScaledVector(V3(Math.sin(a), 0.6, Math.cos(a)).normalize(), 0.016)), V3(0.008, 0.008, 0.008), 4, 3), { color: 0xf3c477, weights: torsoW });
    }
  }
  if (O.heart) {
    // the violet heart flower pinned over the heart (character's left chest)
    const y = P.chestY + 0.06;
    const phi = 0.42;
    outerAt(y, phi, pt, 0.006);
    const c = pt.clone();
    const nrm = V3(Math.sin(phi), 0.15, Math.cos(phi)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 0, 1), nrm);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU;
      const off = V3(Math.cos(a) * 0.026, Math.sin(a) * 0.026, 0).applyQuaternion(q);
      M.add(ellipsoid(c.clone().add(off), V3(0.019, 0.019, 0.007), 6, 4, undefined, new THREE.Euler().setFromQuaternion(q)), { color: 0xb79cff, bone: B.chest, emit: [0, 0.75] });
    }
    M.add(ellipsoid(c.clone().addScaledVector(nrm, 0.006), V3(0.011, 0.011, 0.008), 6, 4), { color: 0xf6efff, bone: B.chest, emit: [0, 1.2] });
    for (const [lx, ly] of [[-0.04, -0.03], [0.035, -0.035]] as const) {
      M.add(ellipsoid(c.clone().add(V3(lx, ly, -0.004).applyQuaternion(q)), V3(0.022, 0.01, 0.005), 5, 3, undefined, new THREE.Euler(0, 0, lx > 0 ? 0.6 : -0.6)), { color: 0x4f7a38, bone: B.chest });
    }
  }
  if (O.satchel) {
    // satchel at the left hip, strap over the right shoulder
    const sy = P.hipY - 0.04;
    outerAt(sy, 1.75, pt, 0.04);
    const sc = pt.clone();
    M.add(roundedBox(sc, V3(0.045, 0.085, 0.1), 0.3, 10, 8, new THREE.Euler(0, 0.2, 0.08)), {
      color: (p, _i, out) => {
        out.copy(O.satchel!);
        if (p.y > sc.y + 0.035) out.multiplyScalar(0.8); // flap
      },
      weights: garmentW(P.hipY, P.hipY - 0.3, () => [[B.hips, 1]]),
    });
    if (kind === 'healer') {
      for (let i = 0; i < 5; i++)
        M.add(ellipsoid(sc.clone().add(V3(0.0, 0.085, -0.06 + i * 0.03)), V3(0.018, 0.012, 0.018), 5, 3), { color: i % 2 ? 0x6fb6ff : 0x9fd0ff, bone: B.hips });
    }
    const pts: THREE.Vector3[] = [];
    const n = 16;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      // ellipse tilted around the torso: low at left hip (phi ~1.75), high over the right shoulder
      const phi = 1.75 + t * TAU;
      const hi = 0.5 - 0.5 * Math.cos(t * TAU); // 0 at hip, 1 at shoulder
      const y = sy + 0.06 + (P.shoulderY + 0.05 - sy - 0.06) * hi;
      outerAt(y, phi, pt, 0.012);
      if (hi > 0.9) pt.y += 0.02;
      pts.push(pt.clone());
    }
    M.add(tube(pts, pts.map(() => 0.021), 5, 0.32), { color: O.satchel.clone().multiplyScalar(1.25), weights: torsoW });
  }
  if (O.pouch) {
    const py = P.spineY - 0.04;
    outerAt(py, -0.65, pt, 0.03);
    M.add(ellipsoid(pt.clone(), V3(0.04, 0.05, 0.034), 8, 6), { color: O.pouch, bone: B.hips });
    if (O.heart)
      for (let i = 0; i < 4; i++)
        M.add(ellipsoid(pt.clone().add(V3(-0.02 + i * 0.013, 0.05, 0)), V3(0.012, 0.01, 0.012), 5, 3), { color: 0xb79cff, bone: B.hips, emit: [0, 0.35] });
  }
  if (O.elderKit) {
    // wooden cup at the belt (Draft 1) and a worn blue seed on a cord — the epilogue's seed
    const cy = P.spineY - 0.05;
    outerAt(cy, -1.55, pt, 0.035);
    const cc = pt.clone();
    M.add(shell(latheAt(cc.x, cc.z, profile([
      { y: cc.y - 0.035, rx: 0, rz: 0 },
      { y: cc.y - 0.034, rx: 0.026, rz: 0.026 },
      { y: cc.y + 0.0, rx: 0.033, rz: 0.033 },
      { y: cc.y + 0.03, rx: 0.038, rz: 0.038 },
    ]), 10, 5), 0.006, { v1: true }), {
      color: (_p, info, out) => out.set(info.layer === 1 ? 0x3a2a1c : 0x8a6040),
      weights: garmentW(P.hipY, P.hipY - 0.3, () => [[B.hips, 1]]),
    });
  }
  if (O.basket) {
    const bc = V3(0, P.chestY - 0.06, -(chestR * P.depth + 0.15));
    buildBasket(bc, 0.13, 0.25, B.back, true);
    for (const s of [1, -1]) {
      const pts = [
        V3(0.08 * s, bc.y + 0.1, bc.z + 0.1),
        V3(0.11 * s, P.shoulderY + 0.035, -0.05),
        V3(0.11 * s, P.shoulderY + 0.045, 0.0),
        V3(0.11 * s, P.shoulderY + 0.02, 0.07),
        V3(0.12 * s, P.chestY, chestR * P.depth + 0.015),
        V3(0.16 * s, P.chestY - 0.1, 0.03),
        V3(0.1 * s, bc.y - 0.08, bc.z + 0.12),
      ];
      M.add(tube(pts, pts.map(() => 0.012), 5, 0.45), { color: 0x8a6a45, weights: torsoW });
    }
  }
  {
    // carried basket (shown in the 'carry' pose)
    const big = O.carryBig;
    const c = V3(0, P.hipY + 0.07 - 0.02, 0.27 * (chestR / 0.16));
    buildBasket(c, big ? 0.13 : 0.1, big ? 0.15 : 0.11, B.carry, true, big ? 0.6 : 0.45);
  }
  if (O.cane) {
    const x = -P.shoulderW;
    const pts: THREE.Vector3[] = [];
    const top = wristY + 0.05;
    for (let i = 0; i <= 7; i++) {
      const t = i / 7;
      pts.push(V3(x + 0.012 * Math.sin(t * 9), top - t * (top - 0.01), 0.01 * Math.cos(t * 7)));
    }
    M.add(tube(pts, pts.map((_, i) => 0.017 - i * 0.0008), 6), { color: 0x5a3e2b, bone: B.cane });
    M.add(ellipsoid(V3(x, top + 0.01, 0), V3(0.028, 0.03, 0.028), 7, 5), { color: 0x4a3324, bone: B.cane });
  }

  function buildCapelet() {
    buildDrape(
      0.16 * Math.PI,
      (phi) => P.chestY + 0.06 - 0.13 * Math.pow(Math.max(0, -Math.cos(phi)), 1.5) + 0.012 * Math.cos(phi * 7),
      O.overColor.clone().lerp(new THREE.Color(0x8aa95a), 0.28),
      O.overLining,
      O.overTrim,
      9,
    );
    const pt = new THREE.Vector3();
    // embroidered heart flower between the shoulder blades (glows faintly with the heart)
    const ey = P.chestY + 0.035;
    outerAt(ey, Math.PI, pt, 0.004);
    const c0 = pt.clone();
    const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 0, 1), V3(0, 0.25, -1).normalize());
    const rot = new THREE.Euler().setFromQuaternion(q);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + Math.PI / 2;
      const off = V3(Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0).applyQuaternion(q);
      M.add(ellipsoid(c0.clone().add(off), V3(0.021, 0.021, 0.004), 6, 3, undefined, rot), { color: 0xa98bff, weights: torsoW, emit: [0, 0.45] });
    }
    M.add(ellipsoid(c0.clone().add(V3(0, 0, -0.004)), V3(0.012, 0.012, 0.005), 6, 3, undefined, rot), { color: 0xf0e6ff, weights: torsoW, emit: [0, 0.7] });
  }

  /** cloth drape hugging the shoulders/torso: front opening half-angle, hem height by angle */
  function buildDrape(open: number, bot: (phi: number) => number, col: THREE.Color, lining: THREE.Color, trim: THREE.Color, foldN: number) {
    const topY = P.neckY + 0.005;
    const p2 = new THREE.Vector3();
    const part = shell(
      surface(d(24), d(7), (u, v, out) => {
        const phi = open + u * (TAU - 2 * open) + (open === 0 ? Math.PI : 0);
        const y = topY + (bot(phi) - topY) * v;
        outerAt(y, phi, p2, 0.014 + 0.012 * v);
        const k = 1 + 0.03 * v * Math.sin(phi * foldN);
        out.set(p2.x * k, y, p2.z * k);
        if (v < 0.25) {
          // round the collar into the neck
          const c = v / 0.25;
          const rr = Math.hypot(out.x, out.z) || 1;
          const f = (0.088 + (rr - 0.088) * c) / rr;
          out.x *= f;
          out.z *= f;
        }
      }, { closedU: open === 0, center: (p) => new THREE.Vector3(0, p.y + 0.06, 0) }),
      0.009,
      open > 0 ? { u0: true, u1: true, v1: true } : { v1: true },
    );
    M.add(part, {
      color: (_p, info, out) => {
        if (info.layer === 1) out.copy(lining);
        else if (info.layer === 2 || info.v > 0.82) out.copy(trim);
        else out.copy(col).multiplyScalar(0.9 + 0.1 * Math.sin(info.u * TAU * foldN));
      },
      weights: torsoW,
    });
    let lo = 9;
    for (let i = 0; i < 16; i++) lo = Math.min(lo, bot((i / 16) * TAU));
    const under = layers.slice();
    const q = new THREE.Vector3();
    layers.push({
      y0: Math.max(lo, P.chestY - 0.02),
      y1: topY,
      rx: (y) => Math.abs(outerAt(y, Math.PI / 2, q, 0.022, under).x),
      rz: (y) => Math.abs(outerAt(y, Math.PI, q, 0.022, under).z),
      phiOpen: open,
    });
  }

  function buildBasket(c: THREE.Vector3, rTop: number, h: number, bone: number, flowers: boolean, squash = 0.75) {
    const bot = c.y - h * 0.5, top = c.y + h * 0.5;
    const wick = new THREE.Color(0xa07a48);
    const part = shell(
      lathe((v, out) => {
        out.y = bot + (top - bot) * v;
        const rr = rTop * (0.72 + 0.28 * Math.sqrt(v));
        out.rx = rr;
        out.rz = rr * squash;
        if (v === 0) out.rx = out.rz = 0;
        return out;
      }, 14, 7),
      0.01,
      { v1: true },
    );
    for (let i = 0; i < part.P.length; i += 3) {
      part.P[i] += c.x;
      part.P[i + 2] += c.z;
    }
    M.add(part, {
      color: (p, info, out) => {
        const w = Math.sin(info.u * TAU * 10) * Math.sin(p.y * 140) > 0 ? 1 : 0.78;
        out.copy(wick).multiplyScalar(info.layer === 1 ? 0.45 : w * (p.y > top - 0.02 ? 0.8 : 1));
      },
      bone,
    });
    if (flowers) {
      const cols = [0xb79cff, 0xff7a6b, 0x6fb6ff, 0xb79cff, 0xf3e7c9];
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4;
        const rr = rTop * 0.6 * Math.sqrt((i + 0.5) / 9);
        M.add(ellipsoid(V3(c.x + Math.sin(a) * rr, top - 0.005 + (i % 3) * 0.008, c.z + Math.cos(a) * rr * squash), V3(0.028, 0.02, 0.028), 6, 4), {
          color: cols[(i + spec.seed) % cols.length],
          bone,
        });
      }
    }
  }

  return M.build();
}

export type { RawPart };
