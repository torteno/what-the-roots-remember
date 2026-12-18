import { U } from '../../uniforms';
// MOTHER TREE — handle + animation (veins, leaves, bloom, damage, shudder, collapse, fallen state).
import * as THREE from 'three';
import type { MotherTreeHandle } from '../../types';
import { clamp, damp, smoothstep } from '../../../core/math';
import type { HeroMaterials } from '../common/materials';
import { FALL, HINGE, HINGE_AXIS, LEAP_DIR, SPLIT_Y, mtR } from '../heroLayout';
import { buildMotherTree, type MTBuild } from './build';
import { buildBloom } from './bloom';
import { HeroParticles } from './effects';
import { FALLEN_TAG, registerFallenCollision } from './fallenCollision';
import type { HeroContext } from '../index';
import { inArc } from '../structures/platform';

export interface MotherTreeSystem {
  handle: MotherTreeHandle;
  build: MTBuild;
  particles: HeroParticles;
  update(dt: number, t: number, camera: THREE.Camera | null): void;
  /** hooks fired at impact (crush huts, break bridges). instant = jump to end state. */
  onImpact: ((instant: boolean) => void)[];
  onReset: (() => void)[];
}

const TOP_Y = 58;
const D2R = Math.PI / 180;

export function createMotherTree(ctx: HeroContext, mats: HeroMaterials): MotherTreeSystem {
  const B = buildMotherTree(ctx, mats);
  ctx.scene.add(B.group);
  const bloom = buildBloom(ctx, B);
  const particles = new HeroParticles(ctx.heightAt, mats.wood, Math.max(0.5, ctx.quality.particles));
  ctx.scene.add(particles.group);
  const col = ctx.collision;
  const bu = B.barkMat.barkUniforms;
  const fu = B.foliageMat.foliageUniforms;

  // ---------------------------------------------------------------- final (fallen) pose
  const rButt = mtR(SPLIT_Y) + 1.0;
  const L = 150 - SPLIT_Y;
  const thetaF = Math.PI / 2 + Math.atan((rButt - 0.6) / L);
  const uB = 16.5;
  const groundB = ctx.heightAt(FALL.x * uB, FALL.z * uB);
  const Bw = new THREE.Vector3(FALL.x * uB, groundB + rButt * Math.cos(thetaF - Math.PI / 2) - 0.4, FALL.z * uB);
  const qF = new THREE.Quaternion().setFromAxisAngle(HINGE_AXIS, thetaF);
  const Bc = new THREE.Vector3(0, SPLIT_Y, 0);
  const pivotFinal = Bw.clone().sub(Bc.clone().sub(HINGE).applyQuaternion(qF));
  const topFinal = pivotFinal.clone().add(new THREE.Vector3(0, 150, 0).sub(HINGE).applyQuaternion(qF));

  // ---------------------------------------------------------------- fallen collision (disabled until the fall)
  registerFallenCollision(col, B, ctx.heightAt, { Bw, topFinal, pivotFinal, qF });

  // ---------------------------------------------------------------- dynamic top deck + walkway (during the fall)
  let dynActive = false;
  const invA = new THREE.Matrix4();
  const P0 = new THREE.Vector3(), nrm = new THREE.Vector3(), loc = new THREE.Vector3();
  const side = new THREE.Vector3(-LEAP_DIR.z, 0, LEAP_DIR.x);
  const top = B.deckInfo[2];
  col.addWalkable({
    kind: 'custom', minX: -90, maxX: 90, minZ: -90, maxZ: 90, material: 'wood', tag: 'motherTreeTop',
    heightAt: (x, z) => {
      if (!dynActive || nrm.y < 0.25) return null;
      const y = P0.y - (nrm.x * (x - P0.x) + nrm.z * (z - P0.z)) / nrm.y;
      loc.set(x, y, z).applyMatrix4(invA);
      const along = loc.x * LEAP_DIR.x + loc.z * LEAP_DIR.z;
      const lat = Math.abs(loc.x * side.x + loc.z * side.z);
      if (along > top.r1 - 1.5 && along < 28.8 && lat < 1.2) return y;
      const rr = Math.hypot(loc.x, loc.z);
      if (rr < top.r0 - 0.3 || rr > top.r1) return null;
      if (top.hole && rr < top.hole.rOut && inArc(Math.atan2(loc.z, loc.x), top.hole.a0, top.hole.a1)) return null;
      return y;
    },
  });
  const updateDyn = () => {
    B.halves[0].updateWorldMatrix(true, false);
    const M = B.halves[0].matrixWorld;
    invA.copy(M).invert();
    P0.set(0, TOP_Y, 0).applyMatrix4(M);
    nrm.set(0, 1, 0).transformDirection(M);
  };

  // ---------------------------------------------------------------- state
  let veins = 0, leaves = 1, bloomV = 0, damage = 0;
  let shake = 0;
  let phase: 'standing' | 'splitting' | 'tipping' | 'settling' | 'fallen' = 'standing';
  let cT = 0, dur = 9, theta = 0, progress = 0;
  let opts: Parameters<MotherTreeHandle['playCollapse']>[0] = {};
  let resolveFn: (() => void) | null = null;
  let leafAcc = 0;
  let firedPlanks = false;
  let chipAcc = 0;
  let dustAcc = 0;
  /** the groaning creep before the real tip (rad) */
  const CREEP = 1.1 * D2R;
  const groundPt = (x: number, z: number, dy = 1.5) => new THREE.Vector3(x, ctx.heightAt(x, z) + dy, z);
  const onImpact: ((instant: boolean) => void)[] = [];
  const onReset: (() => void)[] = [];
  const tmp = new THREE.Vector3();
  const qTmp = new THREE.Quaternion();

  const worldClumps = (n: number) => {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < n; i++) {
      const p = B.clumps[Math.floor(Math.random() * B.clumps.length)];
      const h = p.x * HINGE_AXIS.x + p.z * HINGE_AXIS.z >= 0 ? 0 : 1;
      B.halves[h].updateWorldMatrix(true, false);
      out.push(p.clone().applyMatrix4(B.halves[h].matrixWorld));
    }
    return out;
  };

  /** set the pose for a given hinge angle (radians) + split amount */
  const pose = (th: number, splay: number) => {
    const slide = smoothstep(55 * D2R, thetaF, th);
    B.pivot.position.copy(HINGE).lerp(pivotFinal, slide * slide * (3 - 2 * slide));
    B.pivot.quaternion.setFromAxisAngle(HINGE_AXIS, th);
    // halves splay apart about the fall axis through the split base
    for (let h = 0; h < 2; h++) {
      const g = B.halves[h];
      const a = (h === 0 ? 1 : -1) * splay * 1.8 * D2R;
      qTmp.setFromAxisAngle(FALL, a);
      // rotate about point (0, SPLIT_Y, 0) in upper-local space (which equals tree-local)
      g.quaternion.copy(qTmp);
      tmp.set(0, SPLIT_Y, 0);
      g.position.copy(tmp).sub(tmp.clone().applyQuaternion(qTmp));
    }
  };

  const setCollisionStanding = (standing: boolean) => {
    col.setTagEnabled('motherTree', standing);
    col.setTagEnabled(FALLEN_TAG, !standing);
  };

  const impact = (instant: boolean) => {
    for (const h of onImpact) h(instant);
    if (instant) return;
    // debris + dust along the trunk line
    const side = new THREE.Vector3(-FALL.z, 0, FALL.x);
    for (let i = 0; i < 18; i++) {
      const f = i / 17;
      const p = Bw.clone().lerp(topFinal, f * 0.95);
      p.y = ctx.heightAt(p.x, p.z) + 2;
      const sz = 16 + f * 14;
      // shock-wave: dust rolls out to both sides of the trunk and boils upward
      particles.spawnDust(p, 2, sz, 8, side.clone().multiplyScalar(8));
      particles.spawnDust(p, 2, sz, 8, side.clone().multiplyScalar(-8));
      particles.spawnDust(p, 2, sz * 1.3, 6, new THREE.Vector3(0, 3.5, 0));
      if (i % 2 === 0) particles.spawnDebris(p.clone().add(new THREE.Vector3(0, 5, 0)), 10, 10, 1.2, 8);
    }
    particles.spawnLeaves(worldClumps(80), 420, 10);
    dustAcc = 0;
  };

  const finishFall = () => {
    phase = 'fallen';
    bu.uSplitGlow.value = 0;
    theta = thetaF;
    progress = 1;
    pose(thetaF, 1);
    dynActive = false;
    setCollisionStanding(false);
    fu.uShake.value = 0;
    const r = resolveFn;
    resolveFn = null;
    r?.();
  };

  const handle: MotherTreeHandle = {
    group: B.group,
    setVeins(v) {
      veins = clamp(v);
      bu.uVeins.value = veins;
    },
    setLeaves(v) {
      const nv = clamp(v);
      if (nv < leaves - 0.01) particles.spawnLeaves(worldClumps(40), Math.round((leaves - nv) * 400), 6);
      leaves = nv;
      fu.uLeaves.value = leaves;
    },
    setBloom(v) {
      bloomV = clamp(v);
      bloom.set(bloomV);
      U.uBloom.value = bloomV; // shared: env flowers / canyon stars may key off it
    },
    setDamage(v) {
      damage = clamp(v);
      bu.uDamage.value = damage;
    },
    shudder(i) {
      shake = Math.max(shake, clamp(i));
      particles.spawnLeaves(worldClumps(30), Math.round(30 + i * 120), 6);
    },
    playCollapse(o = {}) {
      if (phase !== 'standing') handle.reset();
      opts = o;
      dur = Math.max(2, o.duration ?? 9);
      phase = 'splitting';
      cT = 0;
      firedPlanks = false;
      opts.onSplit?.();
      // bark bursting from the crack
      for (let i = 0; i < 4; i++) particles.spawnDebris(new THREE.Vector3(HINGE_AXIS.x * 9, SPLIT_Y + 2 + i * 6, HINGE_AXIS.z * 9), 4, 5, 0.6, 1.5);
      // the ground heaves on the far side as the roots start to tear
      for (let i = -1; i <= 1; i++) {
        const a = Math.atan2(-FALL.z, -FALL.x) + i * 0.5;
        particles.spawnDust(groundPt(Math.cos(a) * 14, Math.sin(a) * 14), 2, 7, 5, new THREE.Vector3(Math.cos(a), 0.4, Math.sin(a)).multiplyScalar(2));
      }
      chipAcc = 0;
      return new Promise<void>((res) => (resolveFn = res));
    },
    get collapseProgress() {
      return progress;
    },
    setCollapsed() {
      bu.uSplit.value = 1;
      bu.uSplitGlow.value = 0;
      cT = dur;
      finishFall();
      impact(true);
    },
    reset() {
      phase = 'standing';
      theta = 0;
      progress = 0;
      cT = 0;
      dynActive = false;
      bu.uSplit.value = 0;
      bu.uSplitGlow.value = 1;
      pose(0, 0);
      setCollisionStanding(true);
      particles.clear();
      for (const h of onReset) h();
      // a restored tree is a healthy tree (callers re-apply story state afterwards)
      handle.setVeins(0);
      handle.setDamage(0);
      handle.setBloom(0);
      handle.setLeaves(1);
      const r = resolveFn;
      resolveFn = null;
      r?.();
    },
    getTopPlatformMatrix(out) {
      B.halves[0].updateWorldMatrix(true, false);
      return out.copy(B.halves[0].matrixWorld).multiply(new THREE.Matrix4().makeTranslation(0, TOP_Y, 0));
    },
  };

  const update = (dt: number, t: number, camera: THREE.Camera | null) => {
    // shudder / idle
    shake = damp(shake, 0, 1.6, dt);
    if (phase === 'standing') {
      const w = shake * 0.0045;
      B.pivot.quaternion.setFromAxisAngle(HINGE_AXIS, Math.sin(t * 6.3) * w).multiply(qTmp.setFromAxisAngle(FALL, Math.sin(t * 5.1 + 1) * w * 0.7));
      fu.uShake.value = shake;
    } else if (phase !== 'fallen') {
      cT += dt;
      const tSplit = dur * 0.2, tImpact = dur * 0.86;
      if (phase === 'splitting') {
        const k = cT / tSplit;
        bu.uSplit.value = smoothstep(0, 1, k);
        fu.uShake.value = 0.55 + 0.35 * Math.sin(t * 9);
        // the groan: she creeps over by about a degree, trembling, before anything else moves
        theta = CREEP * smoothstep(0, 1, k) + Math.sin(t * 13) * 0.0022 * (1 - 0.5 * k);
        pose(theta, 0.15 * k);
        leafAcc += dt * 160;
        // bark chips spitting out of the climbing crack
        chipAcc += dt * 9;
        while (chipAcc > 1) {
          chipAcc -= 1;
          const y = SPLIT_Y + Math.random() * 70 * k;
          const sgn = Math.random() < 0.5 ? 1 : -1;
          const r = mtR(y);
          particles.spawnDebris(new THREE.Vector3(HINGE_AXIS.x * r * sgn, y, HINGE_AXIS.z * r * sgn), 2, 4, 0.5, 1);
        }
        if (cT >= tSplit) {
          phase = 'tipping';
          // mid-fall: neither the standing tree nor the lying one blocks (the dynamic top deck carries the player)
          setCollisionStanding(false);
          col.setTagEnabled(FALLEN_TAG, false);
          dynActive = true;
          opts?.onTip?.();
        }
      } else if (phase === 'tipping') {
        const u = clamp((cT - tSplit) / (tImpact - tSplit));
        theta = CREEP + (thetaF - CREEP) * Math.pow(u, 2.5);
        // the halves tear apart mid-fall, then slam back together on impact
        pose(theta, 0.15 + 0.85 * smoothstep(0, 0.5, u) + 1.3 * Math.sin(Math.PI * u));
        bu.uSplit.value = 1;
        fu.uShake.value = 0.35 + u * 0.6;
        progress = 0.05 + 0.95 * (theta / thetaF);
        leafAcc += dt * (60 + u * 300);
        if (u > 0.45 && !firedPlanks) {
          firedPlanks = true;
          for (const d of B.deckInfo) {
            const p = new THREE.Vector3(FALL.x * d.r1, d.y, FALL.z * d.r1);
            B.halves[1].updateWorldMatrix(true, false);
            particles.spawnDebris(p.applyMatrix4(B.halves[1].matrixWorld), 14, 6, 1, 6);
          }
        }
        updateDyn();
        if (u >= 1) {
          phase = 'settling';
          dynActive = false;
          setCollisionStanding(false);
          opts?.onImpact?.();
          impact(false);
        }
      } else if (phase === 'settling') {
        const tau = cT - tImpact;
        const k = clamp(tau / Math.max(0.5, dur - tImpact));
        const bounce = -2.2 * D2R * Math.exp(-5 * tau) * Math.sin(tau * 11);
        pose(thetaF + bounce, 1);
        // the crack's light dies with the tree: a dark torn edge remains
        bu.uSplitGlow.value = 1 - smoothstep(0, 1, k);
        fu.uShake.value = 0.6 * (1 - k);
        // the dust keeps billowing up along the trunk for a couple of seconds
        if (tau < 2.5) {
          dustAcc += dt * 18;
          while (dustAcc > 1) {
            dustAcc -= 1;
            const p = Bw.clone().lerp(topFinal, Math.random() * 0.9);
            particles.spawnDust(groundPt(p.x, p.z, 3), 1, 18 + Math.random() * 10, 14, new THREE.Vector3(0, 2.5, 0));
          }
        }
        progress = 1;
        if (k >= 1) finishFall();
      }
      if (leafAcc > 1) {
        const n = Math.floor(leafAcc);
        leafAcc -= n;
        particles.spawnLeaves(worldClumps(Math.min(10, n)), n, 5);
      }
    }
    particles.update(dt, t, camera);
  };

  // standing collision state on start
  setCollisionStanding(true);
  return { handle, build: B, particles, update, onImpact, onReset };
}
