// Procedural poses. Each pose writes local Euler rotations (bones 1..19), a hips offset and the
// carry-prop visibility into a flat buffer; the rig cross-fades buffers linearly.
// Conventions (bind pose = arms/legs hanging straight down, facing +Z):
//   limb "fwd" angle  > 0 swings the limb forward  → rotation.x = -fwd
//   "out" (abduction) > 0 moves the limb away from the body (mirrored per side)
//   knee bend > 0 → shin rotation.x = +knee ; spine/neck/head pitch > 0 leans forward / looks down.
import * as THREE from 'three';
import { B, P_CARRY, P_HX, P_HY, P_HZ, POSE_LEN, type KindStyle, type Proportions } from './spec';

const TAU = Math.PI * 2;
const { sin, cos, abs, max, min, atan2, acos, sqrt, hypot, PI } = Math;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface AnimCtx {
  /** character time (s) */
  t: number;
  /** time since this pose layer started */
  lt: number;
  /** local speed (m/s in unscaled character units) */
  v: number;
  /** locomotion cycle phase 0..1 (left heel strike at 0) */
  phase: number;
  run: number;
  /** stance excursion (m) and stance fraction */
  stride: number;
  beta: number;
  climbPhase: number;
  sitH: number;
  seed: number;
  P: Proportions;
  S: KindStyle;
}

export type PoseFn = (c: AnimCtx, o: Float32Array) => void;

const R = (o: Float32Array, b: number, x: number, y: number, z: number) => {
  o[b * 3] = x;
  o[b * 3 + 1] = y;
  o[b * 3 + 2] = z;
};
const addR = (o: Float32Array, b: number, x: number, y = 0, z = 0) => {
  o[b * 3] += x;
  o[b * 3 + 1] += y;
  o[b * 3 + 2] += z;
};

/** side: +1 = left (+X), -1 = right */
function arm(o: Float32Array, side: number, fwd: number, out: number, twist: number, elbow: number, hand = 0, clavUp = 0) {
  const a = side > 0 ? B.armL : B.armR;
  R(o, a, -fwd, twist * side, out * side);
  R(o, a + 1, -elbow, 0, 0);
  R(o, a + 2, -hand, 0, 0);
  R(o, side > 0 ? B.clavL : B.clavR, 0, 0, clavUp * side);
}

function legFK(o: Float32Array, side: number, fwd: number, out: number, knee: number, foot: number) {
  const t = side > 0 ? B.thighL : B.thighR;
  R(o, t, -fwd, 0, out * side);
  R(o, t + 1, knee, 0, 0);
  R(o, t + 2, foot, 0, 0);
}

// temporaries for the IK solver
const _qh = new THREE.Quaternion(), _qt = new THREE.Quaternion(), _qs = new THREE.Quaternion(), _qf = new THREE.Quaternion();
const _eh = new THREE.Euler(), _eo = new THREE.Euler();
const _t = new THREE.Vector3(), _d = new THREE.Vector3(), _h = new THREE.Vector3(), _td = new THREE.Vector3(), _z = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _X = new THREE.Vector3(1, 0, 0);

/**
 * Exact two-bone leg IK toward an ankle target given in root space. Solved in the hips' local frame
 * (so hips yaw/roll/pitch never make the planted foot slide). footPitch > 0 = toes down (root space).
 */
function legIK(o: Float32Array, c: AnimCtx, side: number, fx: number, fy: number, fz: number, footPitch: number) {
  const P = c.P;
  _eh.set(o[B.hips * 3], o[B.hips * 3 + 1], o[B.hips * 3 + 2], 'XYZ');
  _qh.setFromEuler(_eh);
  // target in hips space, relative to the hip joint
  _t.set(fx - o[P_HX], fy - (P.hipY + o[P_HY]), fz - o[P_HZ]).applyQuaternion(_qs.copy(_qh).invert());
  _d.set(_t.x - side * P.hipW, _t.y - (P.jointY - P.hipY), _t.z);
  const a = P.thigh, b = P.shin;
  let d = _d.length();
  const dn = _d.multiplyScalar(1 / (d || 1));
  d = clamp(d, abs(a - b) + 0.05, (a + b) * 0.9995);
  const A = acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
  const K = PI - acos(clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1));
  // hinge axis: closest to +X while perpendicular to the hip→ankle line
  _h.copy(_X).addScaledVector(dn, -dn.x).normalize();
  // thigh direction: rotate the hip→ankle line forward (knee forward) about the hinge
  _td.copy(dn).applyAxisAngle(_h, -A);
  // thigh frame: local -Y along the thigh, local X along the hinge
  const yAx = _td.negate();
  _z.crossVectors(_h, yAx).normalize();
  _m.makeBasis(_h, yAx, _z);
  _qt.setFromRotationMatrix(_m);
  _eo.setFromQuaternion(_qt, 'XYZ');
  const t = side > 0 ? B.thighL : B.thighR;
  R(o, t, _eo.x, _eo.y, _eo.z);
  R(o, t + 1, K, 0, 0);
  // foot: desired root-space orientation = pitch about X
  _qs.setFromAxisAngle(_X, K);
  _qf.setFromAxisAngle(_X, footPitch);
  const chain = _qh.multiply(_qt).multiply(_qs); // hips * thigh * shin
  _qf.premultiply(chain.invert());
  _eo.setFromQuaternion(_qf, 'XYZ');
  R(o, t + 2, _eo.x, _eo.y, _eo.z);
}

/** height of the ankle above the floor for a foot rolled by pitch (toe pivot / heel pivot) */
function rollH(c: AnimCtx, pitch: number) {
  return c.P.ankleH + (pitch > 0 ? c.P.footLen * 0.58 * sin(pitch) : 0.05 * sin(-pitch));
}

function posture(c: AnimCtx, o: Float32Array, w = 1) {
  const s = c.S.stoop * w;
  addR(o, B.spine, s * 0.55);
  addR(o, B.chest, s * 0.55);
  addR(o, B.neck, -s * 0.45);
  addR(o, B.head, -s * 0.35);
}

// ----------------------------------------------------------------------------------- idle

function idleStand(c: AnimCtx, o: Float32Array, armsToo = true) {
  o.fill(0);
  const t = c.t + c.seed * 40;
  const S = c.S;
  const br = sin((t * TAU) / 4.2);
  // slow weight shift: mostly resting on one leg, occasionally swapping
  const ws = Math.tanh(2.2 * sin((t * TAU) / (8 + c.seed * 5))) * 0.9;
  o[P_HX] = 0.024 * ws;
  o[P_HY] = -0.012 - 0.01 * abs(ws);
  R(o, B.hips, 0.0, 0.05 * ws, 0.045 * ws);
  R(o, B.spine, 0.012 * br, -0.03 * ws, -0.03 * ws);
  R(o, B.chest, 0.018 * br, -0.02 * ws, -0.025 * ws);
  R(o, B.neck, -0.01 * br, 0, 0.01 * ws);
  R(o, B.head, 0, 0, 0.02 * ws);
  const fo = (c.seed - 0.5) * 0.12;
  legIK(o, c, 1, c.P.hipW + 0.018, c.P.ankleH, fo, 0);
  legIK(o, c, -1, -c.P.hipW - 0.018, c.P.ankleH, -fo, 0);
  if (armsToo) idleArms(c, o, br);
  posture(c, o);
}

function idleArms(c: AnimCtx, o: Float32Array, br: number) {
  const S = c.S;
  const cu = 0.025 * br;
  switch (S.idle) {
    case 1: // hands behind the back
      arm(o, 1, -0.32, 0.12, -1.35, 1.25, 0.1, cu);
      arm(o, -1, -0.32, 0.12, -1.35, 1.3, 0.1, cu);
      break;
    case 2: // hands clasped in front
      arm(o, 1, 0.18, 0.02, -0.75, 1.05, 0.2, cu);
      arm(o, -1, 0.2, 0.02, -0.75, 1.0, 0.2, cu);
      break;
    case 3: // hands on hips
      arm(o, 1, -0.08, 0.58, -1.45, 1.55, 0.15, cu);
      arm(o, -1, -0.08, 0.58, -1.45, 1.55, 0.15, cu);
      break;
    case 4: // elder: right hand on the cane, left relaxed / behind
      arm(o, -1, 0.32, 0.1, -0.2, 0.55, 0.1, cu);
      arm(o, 1, -0.28, 0.12, -1.3, 1.2, 0.1, cu);
      break;
    default:
      arm(o, 1, 0.04 + 0.01 * br, S.armOut + 0.01 * br, 0.15, 0.17, 0.12, cu);
      arm(o, -1, 0.05 + 0.01 * br, S.armOut + 0.01 * br, 0.15, 0.2, 0.12, cu);
  }
}

// ----------------------------------------------------------------------------------- locomotion

function locomotion(c: AnimCtx, o: Float32Array, armsToo = true) {
  o.fill(0);
  const P = c.P, S = c.S;
  const v = c.v, r = c.run, ph = c.phase, beta = c.beta, E = c.stride;
  const amt = smooth(0.02, 0.6, v);
  const en = S.energy;
  const legScale = (P.thigh + P.shin) / 0.83;
  // ---- hips
  const bob = lerp(0.02, -0.04, r) * legScale * amt * cos(TAU * 2 * (ph - beta / 2));
  o[P_HY] = -lerp(0.028, 0.06 + 0.004 * min(v, 8), r) * amt * legScale + bob;
  const sway = lerp(0.02, 0.006, r) * amt * sin(TAU * (ph - 0.05));
  o[P_HX] = sway;
  const Y = lerp(0.11, 0.17, r) * amt * S.stride;
  const yaw = -Y * cos(TAU * ph);
  const roll = lerp(0.05, 0.03, r) * amt * sin(TAU * (ph - 0.05));
  const lean = (lerp(0.03, 0.09, r) + (r > 0 ? 0.01 * max(0, v - 4.5) * r : 0)) * amt;
  R(o, B.hips, lean, yaw, roll);
  const spineLean = lerp(0.02, 0.1 + 0.012 * min(v, 8), r) * amt;
  R(o, B.spine, spineLean + 0.01 * bob, Y * 0.8 * cos(TAU * ph), -roll * 0.6);
  R(o, B.chest, lerp(0.01, 0.05, r) * amt, Y * 0.8 * cos(TAU * ph), -roll * 0.3);
  const tot = lean + spineLean;
  R(o, B.neck, -tot * 0.35, -Y * 0.3 * cos(TAU * ph), 0);
  R(o, B.head, -tot * 0.35 - bob * 2, -Y * 0.3 * cos(TAU * ph), roll * 0.3);
  // ---- legs
  for (const side of [1, -1]) {
    const p = (ph + (side > 0 ? 0 : 0.5)) % 1;
    let z: number, pitch: number, lift = 0;
    const strikeP = lerp(-0.3, -0.08, r);
    const offP = lerp(0.6, 0.85, r);
    const rollAmt = min(1, E / 0.45);
    if (p < beta) {
      const s = p / beta;
      z = E * (0.5 - s);
      if (r < 0.5) pitch = s < 0.15 ? strikeP * (1 - s / 0.15) : s > 0.6 ? offP * Math.pow((s - 0.6) / 0.4, 1.5) : 0;
      else pitch = s < 0.25 ? strikeP * (1 - s / 0.25) : s > 0.45 ? offP * Math.pow((s - 0.45) / 0.55, 1.3) : 0;
      pitch *= rollAmt;
    } else {
      const s = (p - beta) / (1 - beta);
      const e = r < 0.5 ? s * s * (3 - 2 * s) : smooth(0.12, 1, s);
      z = -E / 2 + E * e;
      const walkLift = 0.085 * sin(PI * s) * legScale;
      const runLift = 0.3 * sin(PI * Math.pow(s, 0.7)) * min(1, v / 4) * legScale;
      lift = lerp(walkLift, runLift, r) * min(1, E / 0.3 + 0.15);
      pitch = lerp(offP * rollAmt, strikeP * rollAmt, smooth(0.15, 0.95, s)) + lerp(0.15, 0.45, r) * sin(PI * s) * rollAmt;
      if (r > 0.3) z -= 0.12 * r * sin(PI * min(1, s * 1.6)) * min(1, v / 4); // heel kick behind
    }
    const y = rollH(c, pitch) + lift * amt;
    const fx = side * P.hipW * lerp(1.0, 0.75, r);
    legIK(o, c, side, fx, lerp(P.ankleH, y, amt), z * amt, pitch * amt);
  }
  // ---- arms
  if (armsToo) {
    const swing = lerp(0.1 + 0.22 * min(v, 1.8) / 1.8, 0.55 + 0.035 * min(v, 8), r) * amt * en;
    for (const side of [1, -1]) {
      const s = -side * cos(TAU * ph);
      const fwd = lerp(0.03, 0.12, r) + swing * s;
      const elbow = lerp(0.18 + 0.32 * max(0, s) * min(1, v), 1.35 + 0.25 * s, r);
      arm(o, side, fwd, c.S.armOut + 0.05 * r, lerp(0.15, 0.35, r), elbow, lerp(0.1, 0.25, r), 0.03 * r);
    }
    if (c.S.idle === 4 && r < 0.5) {
      // elder keeps the cane hand forward
      arm(o, -1, 0.35 + 0.1 * cos(TAU * ph), 0.1, -0.2, 0.55, 0.1, 0);
    }
  }
  posture(c, o, 1 - r * 0.5);
}

const tmpA = new Float32Array(POSE_LEN);
const tmpB = new Float32Array(POSE_LEN);
function blendInto(a: Float32Array, b: Float32Array, t: number, out: Float32Array) {
  for (let i = 0; i < POSE_LEN; i++) out[i] = a[i] + (b[i] - a[i]) * t;
}

/** idle when standing, locomotion when moving, blended by speed */
function moving(c: AnimCtx, o: Float32Array, armsToo = true) {
  const amt = smooth(0.04, 0.5, c.v);
  if (amt <= 0) idleStand(c, o, armsToo);
  else if (amt >= 1) locomotion(c, o, armsToo);
  else {
    idleStand(c, tmpA, armsToo);
    locomotion(c, tmpB, armsToo);
    blendInto(tmpA, tmpB, amt, o);
  }
}

// ----------------------------------------------------------------------------------- poses

const idle: PoseFn = (c, o) => moving(c, o);
const walk: PoseFn = (c, o) => moving(c, o);

const sit: PoseFn = (c, o) => {
  o.fill(0);
  const P = c.P;
  const t = c.t + c.seed * 30;
  const br = sin((t * TAU) / 4.5);
  const ground = c.sitH < 0.22;
  o[P_HY] = c.sitH + 0.08 + (ground ? 0.02 : 0) - P.hipY;
  o[P_HZ] = ground ? -0.05 : -0.04;
  R(o, B.hips, ground ? -0.25 : -0.12, 0, 0);
  R(o, B.spine, (ground ? 0.28 : 0.12) + 0.012 * br, 0, 0);
  R(o, B.chest, 0.08 + 0.018 * br, 0, 0);
  R(o, B.neck, ground ? -0.1 : -0.02, 0, 0);
  R(o, B.head, ground ? -0.12 : -0.03, 0, 0);
  const spread = ground ? 0.07 : 0.03;
  const fz = ground ? P.thigh * 0.95 : P.thigh * 0.95 + 0.04;
  legIK(o, c, 1, P.hipW + spread, P.ankleH, fz, ground ? 0.15 : 0);
  legIK(o, c, -1, -P.hipW - spread, P.ankleH, fz - 0.02, ground ? 0.15 : 0);
  // a slow, occasional hand gesture (chatting by the fire)
  const g = Math.pow(max(0, sin(t * 0.55)), 3);
  if (ground) {
    arm(o, 1, 0.85, 0.1, -0.35, 0.75, 0.1, 0.02 * br);
    arm(o, -1, 0.85 + 0.35 * g, 0.1 + 0.1 * g, -0.35, 0.75 + 0.5 * g, 0.1 - 0.3 * g, 0.02 * br);
  } else {
    arm(o, 1, 0.5, 0.06, -0.15, 0.75, 0.1, 0.02 * br);
    arm(o, -1, 0.5 + 0.3 * g, 0.06, -0.15, 0.75 + 0.5 * g, 0.1 - 0.3 * g, 0.02 * br);
  }
  posture(c, o, 0.6);
};

const climb: PoseFn = (c, o) => {
  o.fill(0);
  const s = sin(TAU * c.climbPhase);
  const k = cos(TAU * c.climbPhase);
  o[P_HY] = -0.06 + 0.02 * k;
  o[P_HX] = 0.02 * s;
  R(o, B.hips, 0.12, 0.05 * s, 0.03 * s);
  R(o, B.spine, 0.08, -0.04 * s, 0);
  R(o, B.chest, 0.04, -0.04 * s, 0);
  R(o, B.neck, -0.2, 0, 0);
  R(o, B.head, -0.25, 0.05 * s, 0);
  arm(o, 1, 2.55 + 0.32 * s, 0.22, 0.2, 0.45 - 0.3 * s, 0.2, 0.12 + 0.06 * s);
  arm(o, -1, 2.55 - 0.32 * s, 0.22, 0.2, 0.45 + 0.3 * s, 0.2, 0.12 - 0.06 * s);
  legFK(o, 1, 0.8 - 0.55 * s, 0.12, 1.25 - 0.45 * s, 0.25);
  legFK(o, -1, 0.8 + 0.55 * s, 0.12, 1.25 + 0.45 * s, 0.25);
};

const reach: PoseFn = (c, o) => {
  o.fill(0);
  const t = c.t;
  const P = c.P;
  o[P_HY] = 0.03;
  o[P_HZ] = 0.03;
  R(o, B.hips, 0.04, -0.08, 0);
  R(o, B.spine, 0.06, -0.08, 0.03);
  R(o, B.chest, 0.05, -0.1, 0.04);
  R(o, B.neck, -0.15, -0.05, 0);
  R(o, B.head, -0.22, -0.08, 0);
  const tip = 0.32;
  legIK(o, c, 1, P.hipW + 0.02, rollH(c, tip), -0.05, tip);
  legIK(o, c, -1, -P.hipW - 0.02, rollH(c, tip), 0.06, tip);
  const g = 0.06 * sin(t * 3.1);
  arm(o, -1, 2.15 + g, 0.06, 0.2, 0.12 - g, -0.25 + g * 2, 0.12);
  arm(o, 1, -0.12, 0.25, 0.1, 0.3, 0.05, 0);
  posture(c, o, 0.4);
};

const kneel: PoseFn = (c, o) => {
  o.fill(0);
  const P = c.P;
  const t = c.t;
  const breath = sin(t * TAU * 1.25);
  const kneeY = 0.055;
  const thighLean = 0.12;
  const jointY = kneeY + P.thigh * cos(thighLean);
  o[P_HY] = jointY + (P.hipY - P.jointY) - P.hipY - 0.01;
  o[P_HZ] = -0.02;
  R(o, B.hips, 0.22, 0.08, 0);
  R(o, B.spine, 0.28 + 0.02 * breath, 0, 0);
  R(o, B.chest, 0.3 + 0.045 * breath, 0, 0);
  R(o, B.neck, 0.16, 0, 0);
  R(o, B.head, 0.3 + 0.02 * breath, 0.12, 0.06);
  // right knee on the ground, shin flat behind; left foot planted forward
  legFK(o, -1, thighLean + 0.12, 0.06, PI / 2 + thighLean + 0.12, -0.55);
  legIK(o, c, 1, P.hipW + 0.06, P.ankleH, P.thigh * 0.95, 0);
  // right hand pressed over the heart (left chest), left hand braced on the knee
  arm(o, -1, 0.22, -0.32, -0.75, 1.78, 0.3, 0.06 + 0.03 * breath);
  arm(o, 1, 0.55, 0.05, -0.25, 0.35, 0.25, 0.03 * breath);
};

const fall: PoseFn = (c, o) => {
  o.fill(0);
  const t = c.t * 1.3;
  R(o, B.hips, -0.2 + 0.08 * sin(t * 3.7), 0.1 * sin(t * 2.3), 0.06 * sin(t * 2.9));
  R(o, B.spine, -0.1, 0, 0);
  R(o, B.chest, -0.12, 0.08 * sin(t * 3.1), 0);
  R(o, B.neck, -0.15, 0, 0);
  R(o, B.head, -0.2, 0.1 * sin(t * 2.2), 0);
  arm(o, 1, 1.9 + 0.5 * sin(t * 7.1), 0.95 + 0.3 * sin(t * 5.3), 0.2, 0.5 + 0.3 * sin(t * 6.3), 0.3, 0.2);
  arm(o, -1, 1.7 + 0.5 * sin(t * 6.4 + 1.3), 1.0 + 0.3 * sin(t * 4.7 + 0.7), 0.2, 0.55 + 0.3 * sin(t * 5.9 + 2), 0.3, 0.2);
  legFK(o, 1, 0.55 + 0.4 * sin(t * 5.2), 0.15, 0.95 + 0.4 * sin(t * 6.1 + 1), 0.4);
  legFK(o, -1, 0.25 - 0.4 * sin(t * 5.2), 0.15, 1.15 + 0.35 * sin(t * 5.7), 0.4);
};

const hang: PoseFn = (c, o) => {
  o.fill(0);
  const t = c.t;
  const sw = sin(t * 1.7);
  const sh = sin(TAU * c.climbPhase);
  const hp = 0.07 * sw;
  R(o, B.hips, hp, 0.04 * sh, 0.03 * sh);
  R(o, B.spine, 0.02, 0, 0);
  R(o, B.chest, -0.02, 0, 0);
  R(o, B.neck, -0.12, 0, 0);
  R(o, B.head, -0.18, 0, 0);
  const comp = hp; // keep the arms vertical while the body swings
  arm(o, 1, 2.98 - comp + 0.15 * sh, 0.15, 0.0, 0.08 + 0.1 * max(0, sh), -0.3, 0.3);
  arm(o, -1, 2.98 - comp - 0.15 * sh, 0.15, 0.0, 0.08 + 0.1 * max(0, -sh), -0.3, 0.3);
  legFK(o, 1, 0.16 + 0.12 * sin(t * 1.7 + 0.6), 0.05, 0.32 + 0.14 * sin(t * 1.7 + 1.1), 0.45);
  legFK(o, -1, 0.1 + 0.12 * sin(t * 1.7 + 0.9), 0.05, 0.4 + 0.14 * sin(t * 1.7 + 1.4), 0.45);
};

const cheer: PoseFn = (c, o) => {
  o.fill(0);
  const P = c.P;
  const f = 1.6 * c.S.energy;
  const t = c.t + c.seed * 3;
  const pump = sin(TAU * f * t);
  const hop = Math.pow(abs(sin(PI * f * t)), 1.5) * 0.06 * c.S.energy;
  o[P_HY] = hop - 0.02;
  R(o, B.hips, -0.02, 0, 0);
  R(o, B.spine, -0.05, 0.05 * pump, 0);
  R(o, B.chest, -0.08, 0, 0);
  R(o, B.neck, -0.08, 0, 0);
  R(o, B.head, -0.2 + 0.05 * pump, 0, 0);
  const fy = P.ankleH + max(0, hop - 0.015) * 0.9;
  legIK(o, c, 1, P.hipW + 0.03, fy, 0, max(0, hop - 0.015) * 4);
  legIK(o, c, -1, -P.hipW - 0.03, fy, 0, max(0, hop - 0.015) * 4);
  arm(o, 1, 2.5 + 0.22 * pump, 0.55, 0.3, 0.28 + 0.2 * (1 - pump) * 0.5, -0.2, 0.15);
  arm(o, -1, 2.5 + 0.22 * pump, 0.55, 0.3, 0.28 + 0.2 * (1 - pump) * 0.5, -0.2, 0.15);
};

const argue: PoseFn = (c, o) => {
  idleStand(c, o, false);
  const t = c.t * (0.9 + c.seed * 0.3) + c.seed * 20;
  const en = c.S.energy;
  const g1 = sin(t * 2.1) * 0.6 + sin(t * 3.7) * 0.4;
  const g2 = sin(t * 1.7 + 1) * 0.6 + sin(t * 2.9) * 0.4;
  const g3 = sin(t * 2.6 + 2);
  const beat = Math.pow(max(0, sin(t * PI * 1.35)), 4) * en;
  addR(o, B.spine, 0.07 + 0.04 * beat, 0.06 * g2, 0);
  addR(o, B.chest, 0.02 + 0.02 * beat, 0.08 * sin(t * 0.9), 0);
  const shake = Math.pow(max(0, sin(t * 0.7)), 2);
  addR(o, B.head, 0.12 * beat - 0.05, 0.14 * sin(t * 7) * shake, 0.04 * g1);
  arm(o, -1, 0.75 + 0.35 * g1 * en - 0.3 * beat, 0.25 + 0.15 * g2, -0.45, 1.15 + 0.35 * g3, -0.35, 0.05 + 0.05 * beat);
  if (c.seed > 0.5) arm(o, 1, -0.08, 0.58, -1.45, 1.55, 0.15, 0.02); // hand on hip
  else {
    const h1 = sin(t * 1.6 + 2.5), h2 = sin(t * 2.3 + 0.4);
    arm(o, 1, 0.55 + 0.3 * h1 * en, 0.2 + 0.12 * h2, -0.45, 1.25 + 0.3 * h2, -0.35, 0.03);
  }
};

const carry: PoseFn = (c, o) => {
  moving(c, o, true);
  const t = c.t;
  const b = 0.02 * sin(t * 2.1);
  addR(o, B.spine, -0.05, 0, 0);
  addR(o, B.chest, -0.03, 0, 0);
  const bob = c.v > 0.1 ? 0.04 * sin(TAU * c.phase * 2) * smooth(0, 1, c.v) : b;
  arm(o, 1, 0.32 + bob, 0.04, -0.55, 1.42, 0.15, 0.03);
  arm(o, -1, 0.32 + bob, 0.04, -0.55, 1.42, 0.15, 0.03);
  o[P_CARRY] = 1;
};

export const POSES: Record<string, PoseFn> = {
  idle,
  walk,
  run: walk,
  sit,
  climb,
  reach,
  kneel,
  fall,
  hang,
  cheer,
  argue,
  carry,
};
