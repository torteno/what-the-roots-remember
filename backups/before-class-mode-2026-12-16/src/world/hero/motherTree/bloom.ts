// Chapter IV bloom: thousands of violet/red/blue/silver flowers bursting along the roots and trunk,
// and glowing silver vines spiralling up the trunk and racing east across the ground toward the canyon.
// One uniform (v 0..1) drives everything: per-instance birth thresholds + vine growth fronts.
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import { ANCHORS } from '../../layout';
import { U } from '../../uniforms';
import { MeshBuilder, smoothPath } from '../common/builder';
import { patchMaterial } from '../common/materials';
import { createFieldMaterial, flowerField, flowerTint, type FieldInstance, type FlowerKind } from '../flowers';
import { HALF_A_RANGE, halfOf, mtR, SPLIT_Y } from '../heroLayout';
import { trunkMeshRadius, trunkSurfaceRadius, type TrunkSpec } from '../trees/trunk';
import type { MTBuild } from './build';
import type { HeroContext } from '../index';

export interface BloomHandle {
  set(v: number): void;
}

/**
 * Growing silver-root material: needs aVine = vec4(centreline point, growth threshold) and tube uvs
 * (u 0..1 round the strand, v metres along it). Reads as dull silvered bark that light can shape: dark
 * fibre grooves and knots break up the tone, and the glow is only an accent (a thin sap line in the
 * grooves, a slow pulse running up the strand, and the tip while it is still growing).
 */
export function vineMaterial(grow: { value: number }, color = 0x93a5a6, emissive = 0x9feaf6) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.3, emissive, emissiveIntensity: 0.9 });
  patchMaterial(m, 'heroVine2', {
    uniforms: { uGrowV: grow, uTime: U.uTime },
    vertexHead: `attribute vec4 aVine; uniform float uGrowV; varying float vVineT; varying vec2 vVineUv; varying vec3 vVineP;`,
    vertex: [
      [
        'begin_vertex',
        /* glsl */ `
        float vk = smoothstep(aVine.w, aVine.w + 0.025, uGrowV);
        transformed = aVine.xyz + (transformed - aVine.xyz) * vk;
        vVineT = aVine.w;
        vVineUv = uv;
        vVineP = aVine.xyz;
      `,
      ],
    ],
    fragmentHead: `uniform float uGrowV, uTime; varying float vVineT; varying vec2 vVineUv; varying vec3 vVineP;`,
    fragment: [
      [
        'color_fragment',
        /* glsl */ `
        // fibres run along the strand with a slow twist; blotches and knots break them up
        float va = vVineUv.x * 6.2832 + vVineUv.y * 0.9;
        float vWob = sin(vVineUv.y * 3.1 + vVineP.x * 1.7) * 1.1 + sin(vVineUv.y * 7.3 + vVineP.z) * 0.4;
        float vFib = 0.5 + 0.5 * sin(va * 3.0 + vWob * 1.6);
        float vBlot = smoothstep(0.15, 0.85, 0.5 + 0.28 * sin(vVineUv.y * 1.37 + vVineP.z * 0.8) + 0.22 * sin(vVineUv.y * 4.9 + vVineP.x * 2.3 + va));
        float vKnot = smoothstep(0.86, 1.0, sin(vVineUv.y * 2.2 + vVineP.x));
        diffuseColor.rgb *= mix(0.22, 1.0, vFib * (0.35 + 0.65 * vBlot)) * (1.0 - 0.6 * vKnot);
      `,
      ],
      [
        'emissivemap_fragment',
        /* glsl */ `
        float vSap = smoothstep(0.9, 1.0, sin(va * 2.0 + vWob)) * (0.25 + 0.75 * vBlot);
        float vPulse = pow(0.5 + 0.5 * sin(vVineUv.y * 0.6 - uTime * 1.5), 8.0);
        float vFront = smoothstep(uGrowV - 0.04, uGrowV, vVineT);
        totalEmissiveRadiance *= 0.05 + 0.07 * vFib * vBlot + vSap * (0.45 + 0.9 * vPulse) + 0.1 * vPulse * vFib + 1.4 * vFront * (0.3 + 0.7 * vFib);
      `,
      ],
    ],
  });
  return m;
}

export function buildBloom(ctx: HeroContext, mt: MTBuild): BloomHandle {
  const rnd = mulberry32(404);
  const q = ctx.quality;
  const fieldMat = createFieldMaterial();
  fieldMat.grow.value = 0;
  const kinds: FlowerKind[] = ['violet', 'red', 'blue', 'silver'];
  // lists per group (0 = stump/static, 1 = half A, 2 = half B) per kind
  const lists: FieldInstance[][][] = [0, 1, 2].map(() => kinds.map(() => []));
  // the trunk tears along the jagged snap line: what grows below it stays, what grows above rides its half
  const groupOf = (p: THREE.Vector3) => (p.y < SPLIT_Y + mt.jag(Math.atan2(p.z, p.x)) ? 0 : 1 + halfOf(p.x, p.z));
  const pickKind = () => {
    const r = rnd();
    return r < 0.3 ? 0 : r < 0.52 ? 1 : r < 0.74 ? 2 : 3;
  };
  const total = Math.round(2600 * Math.min(1.3, Math.max(0.45, q.density)));
  // along the roots (top half of each tube)
  const rootN = Math.round(total * 0.42);
  for (let i = 0; i < rootN; i++) {
    const S = mt.roots[Math.floor(rnd() * mt.roots.length)];
    const k = Math.floor(rnd() * (S.length - 1));
    const t = rnd();
    const a = S[k], b = S[k + 1];
    const c = new THREE.Vector3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
    const r = a.r + (b.r - a.r) * t;
    const ang = (rnd() - 0.5) * Math.PI * 1.1;
    const along = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
    const side = new THREE.Vector3(-along.z, 0, along.x);
    const n = new THREE.Vector3(0, Math.cos(ang), 0).addScaledVector(side, Math.sin(ang)).normalize();
    const p = c.addScaledVector(n, r * 0.98);
    if (p.y < ctx.heightAt(p.x, p.z) + 0.05) continue;
    const kind = pickKind();
    const distFromTrunk = Math.hypot(p.x, p.z);
    lists[0][kind].push({ pos: p, normal: n, scale: 0.8 + rnd() * 0.7, color: flowerTint(kinds[kind], rnd), birth: Math.min(0.9, 0.04 + (1 - distFromTrunk / 45) * 0.12 + rnd() * 0.12) });
  }
  // on the ground around the roots
  for (let i = 0; i < total * 0.18; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 14 + Math.pow(rnd(), 0.7) * 22;
    const p = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
    p.y = ctx.heightAt(p.x, p.z) + 0.02;
    const kind = pickKind();
    lists[0][kind].push({ pos: p, scale: 0.9 + rnd() * 0.8, color: flowerTint(kinds[kind], rnd), birth: 0.08 + (r - 14) / 22 * 0.25 + rnd() * 0.1 });
  }
  // on the trunk (denser low), facing outward
  const trunkN = Math.round(total * 0.4);
  for (let i = 0; i < trunkN; i++) {
    const y = 0.5 + Math.pow(rnd(), 1.8) * 52;
    const a = rnd() * Math.PI * 2;
    const r = trunkSurfaceRadius(mt.trunk, a, y);
    const n = new THREE.Vector3(Math.cos(a), 0.35 + rnd() * 0.3, Math.sin(a)).normalize();
    const p = new THREE.Vector3(Math.cos(a) * (r - 0.04), y, Math.sin(a) * (r - 0.04));
    const kind = pickKind();
    lists[groupOf(p)][kind].push({ pos: p, normal: n, scale: 0.9 + rnd() * 0.9, color: flowerTint(kinds[kind], rnd), birth: Math.min(0.95, 0.12 + y / 60 * 0.55 + rnd() * 0.1) });
  }

  // ---- vines
  const grow = { value: 0 };
  const vmat = vineMaterial(grow);
  const vb = [0, 1, 2].map(() => new MeshBuilder({ aVine: 4 }));
  /**
   * One strand through `path` (pathR = radius along it, 0..1). With `split`, the strand is cut exactly where
   * it crosses the snap line or the seam between the halves: unbroken while the tree stands, and no piece
   * spans two parts that will move apart.
   */
  const writeStrand = (path: THREE.Vector3[], rad: (t: number) => number, t0: number, t1: number, radial: number, split: boolean) => {
    const n = path.length - 1;
    let run: THREE.Vector3[] = [], runT: number[] = [], g = split ? groupOf(path[0]) : 0;
    let len = 0, len0 = 0;
    const flush = () => {
      if (run.length >= 2) {
        const b = vb[g], pts = run, ts = runT, v0 = b.count;
        b.tube(pts, (_t, i) => rad(ts[i]), {
          radial,
          onVertex: (i, _a, _s, c) => b.setExtra('aVine', c.x, c.y, c.z, t0 + (t1 - t0) * ts[i]),
        });
        // keep the pattern continuous across a cut
        for (let k = v0; k < b.count; k++) b.UV[k * 2 + 1] += len0;
      }
      run = [];
      runT = [];
      len0 = len;
    };
    const push = (p: THREE.Vector3, t: number) => {
      if (run.length) len += run[run.length - 1].distanceTo(p);
      run.push(p);
      runT.push(t);
    };
    for (let i = 0; i <= n; i++) {
      const gi = split ? groupOf(path[i]) : 0;
      if (gi !== g) {
        // bisect the crossing
        let lo = 0, hi = 1;
        for (let k = 0; k < 12; k++) {
          const m = (lo + hi) / 2;
          if (groupOf(path[i - 1].clone().lerp(path[i], m)) === g) lo = m;
          else hi = m;
        }
        push(path[i - 1].clone().lerp(path[i], lo), (i - 1 + lo) / n);
        flush();
        g = gi;
        push(path[i - 1].clone().lerp(path[i], hi), (i - 1 + hi) / n);
      }
      push(path[i], i / n);
    }
    flush();
  };
  // silver roots climbing the trunk: two strands wound round each other, half sunk in the real bark, with
  // short side roots forking off low down where people stand next to them
  const step = (Math.PI * 2) / mt.trunk.radial;
  const upper: TrunkSpec = { ...mt.trunk, ...mt.upperMesh };
  const bark = (a: number, y: number, lift: number) => {
    const r = (y < SPLIT_Y ? trunkMeshRadius(mt.trunk, a, y, step) : trunkMeshRadius(upper, a, y, step, HALF_A_RANGE[0])) + lift;
    return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  };
  // they leave the ground in the open gaps between the big roots (degrees), where bark shows to the soil
  const starts = [-62, -25, 8, 48, 77, 111, 172];
  for (let v = 0; v < starts.length; v++) {
    const a0 = ((starts[v] + (rnd() - 0.5) * 8) * Math.PI) / 180;
    const top = 70 + rnd() * 40;
    const turns = (0.45 + rnd() * 0.5) * (v % 3 === 2 ? -1 : 1);
    const ph = rnd() * 6.28;
    const angle = (y: number) => {
      const t = y / top;
      return a0 + t * turns * Math.PI * 2 + (0.16 * Math.sin(y * 0.21 + ph) + 0.07 * Math.sin(y * 0.57 + ph * 2) + 0.025 * Math.sin(y * 1.5 + ph)) * Math.min(1, 0.4 + y / 12);
    };
    const R0 = 0.088, R1 = 0.055;
    const strand = (k: number, N: number, reach: number): THREE.Vector3[] => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const y = 0.2 + Math.pow(t, 1.75) * top * reach; // short steps near the ground, long ones up high
        const w = y * 1.15 * (1 - 0.45 * Math.min(1, y / 30)) + ph + k * Math.PI; // winding slows with height
        const off = (k ? 0.1 : 0.055) * Math.sin(w);
        const over = (k ? 0.075 : 0.03) * Math.max(0, Math.cos(w));
        const a = angle(y);
        pts.push(bark(a + off / mtR(y), y, (k ? R1 : R0) * 0.35 + over));
      }
      return pts;
    };
    const main = strand(0, 104, 1), second = strand(1, 72, 0.45);
    writeStrand(main, (t) => R0 * (1 - 0.7 * t), 0.12, 0.8, 4, true);
    writeStrand(second, (t) => R1 * (1 - 0.75 * t), 0.13, 0.13 + 0.68 * Math.pow(0.45, 1 / 1.75), 4, true);
    for (let f = 0; f < 7; f++) {
      const y0 = 0.9 + f * 1.5 + rnd() * 0.8;
      const sgn = f % 2 ? 1 : -1, L = 1.3 + rnd() * 1.6, rise = 0.5 + rnd() * 0.7;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 7; i++) {
        const t = i / 7, y = y0 + L * rise * t;
        pts.push(bark(angle(y0) + (sgn * L * Math.pow(t, 0.8) + 0.12 * Math.sin(t * 6 + ph)) / mtR(y), y, 0.012));
      }
      const tb = 0.12 + 0.68 * Math.pow(y0 / top, 1 / 1.75);
      writeStrand(pts, (t) => 0.036 * (1 - 0.85 * t), tb, tb + 0.06, 3, true);
    }
    // flowers along the strand
    for (let i = 12; i < main.length; i += 9) {
      const kind = pickKind();
      const p = main[i];
      const n = new THREE.Vector3(p.x, 0.3, p.z).normalize();
      lists[groupOf(p)][kind].push({ pos: p.clone().addScaledVector(n, 0.06), normal: n, scale: 1.2 + rnd() * 0.6, color: flowerTint(kinds[kind], rnd), birth: 0.12 + (i / main.length) * 0.68 + 0.03 });
    }
  }
  // ground roots racing east toward the canyon rim, half buried
  const targets = [ANCHORS.canyonOverlook, ANCHORS.cascadeTop, new THREE.Vector3(ANCHORS.canyonOverlook.x - 2, 0, 18), new THREE.Vector3(ANCHORS.cascadeTop.x - 4, 0, -52), new THREE.Vector3(ANCHORS.canyonOverlook.x - 6, 0, 4)];
  targets.forEach((tg, v) => {
    const start = new THREE.Vector3(14, 0, (rnd() - 0.5) * 16);
    const ctrl: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const p = start.clone().lerp(new THREE.Vector3(tg.x + 3, 0, tg.z), t);
      p.x += (rnd() - 0.5) * 6 * Math.sin(t * Math.PI);
      p.z += (rnd() - 0.5) * 10 * Math.sin(t * Math.PI);
      ctrl.push(p);
    }
    const path = smoothPath(ctrl, 120).map((p) => new THREE.Vector3(p.x, ctx.heightAt(p.x, p.z) + 0.03, p.z));
    writeStrand(path, (t) => 0.09 * (1 - t * 0.6), 0.25, 0.95, 4, false);
    for (let i = 6; i < path.length; i += 5) {
      const kind = pickKind();
      lists[0][kind].push({ pos: path[i].clone().add(new THREE.Vector3((rnd() - 0.5) * 0.6, 0.02, (rnd() - 0.5) * 0.6)), scale: 1 + rnd() * 0.7, color: flowerTint(kinds[kind], rnd), birth: 0.25 + (i / path.length) * 0.7 });
    }
    void v;
  });

  const groups: THREE.Object3D[] = [mt.stump, mt.halves[0], mt.halves[1]];
  const meshes: THREE.Object3D[] = [];
  lists.forEach((byKind, g) =>
    byKind.forEach((list, k) => {
      if (!list.length) return;
      const im = flowerField(kinds[k], list, fieldMat);
      im.name = `bloom-${g}-${kinds[k]}`;
      im.frustumCulled = false;
      groups[g].add(im);
      meshes.push(im);
    }),
  );
  vb.forEach((b, g) => {
    if (b.isEmpty()) return;
    const m = new THREE.Mesh(b.build({ colors: false }), vmat);
    m.name = 'bloom-vines-' + g;
    m.frustumCulled = false;
    groups[g].add(m);
    meshes.push(m);
  });
  const setVis = (v: boolean) => meshes.forEach((m) => (m.visible = v));
  setVis(false);
  return {
    set(v) {
      fieldMat.grow.value = v;
      grow.value = v * 1.02;
      setVis(v > 0.001);
    },
  };
}
