// VILLAGE PATH NETWORK: soft trampled-earth trails connecting the story anchors.
// Rasterised once into a mask texture sampled by the terrain shader (R = path core,
// G = wide soft influence used for moss edges, B = trampled work areas), and kept as
// world-space polylines for NPC wandering / scatter exclusion.
import * as THREE from 'three';
import { ANCHORS, heightAt, MOTHER_TREE } from '../layout';
import { mulberry32, noise2 } from '../../core/math';

export const PATH_BOUNDS = { minX: -170, minZ: -170, size: 340 };
const RES = 1024;

export interface PathNetwork {
  texture: THREE.CanvasTexture;
  /** world-space polylines (y on terrain), sampled ~1.5 m apart */
  polylines: THREE.Vector3[][];
  /** 0..1 path coverage at a world xz (CPU query) */
  pathAt(x: number, z: number): number;
  /** 0..1 trampled work-area coverage */
  areaAt(x: number, z: number): number;
}

type P = [number, number];
const v2 = (v: THREE.Vector3): P => [v.x, v.z];

function ringPoint(angleTo: P, r = 22): P {
  const a = Math.atan2(angleTo[1], angleTo[0]);
  return [Math.cos(a) * r, Math.sin(a) * r];
}

/** smooth + wobble a control polyline, return dense points */
function shape(ctrl: P[], wobble: number, seed: number): P[] {
  const rnd = mulberry32(seed);
  const pts = ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z));
  if (pts.length === 2) {
    // add a gently curving midpoint
    const m = pts[0].clone().lerp(pts[1], 0.5);
    const d = pts[1].clone().sub(pts[0]);
    const n = new THREE.Vector3(-d.z, 0, d.x).normalize();
    m.addScaledVector(n, (rnd() - 0.5) * d.length() * 0.22);
    pts.splice(1, 0, m);
  }
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const len = curve.getLength();
  const n = Math.max(4, Math.ceil(len / 1.5));
  const out: P[] = [];
  for (let i = 0; i <= n; i++) {
    const p = curve.getPoint(i / n);
    const w = wobble * noise2(p.x / 9 + seed, p.z / 9);
    const t = curve.getTangent(i / n);
    out.push([p.x - t.z * w, p.z + t.x * w]);
  }
  return out;
}

export function buildPathNetwork(): PathNetwork {
  const A = ANCHORS;
  const pits = A.firePits.map(v2);
  const routes: { pts: P[]; w: number }[] = [];
  const add = (ctrl: P[], w: number, wob = 1.2) => routes.push({ pts: shape(ctrl, wob, routes.length * 7 + 3), w });

  // ring around the Mother Tree's buttress roots
  const ringPts: P[] = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const r = MOTHER_TREE.flareRadius + 6 + 1.2 * Math.sin(a * 3);
    ringPts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  routes.push({ pts: ringPts, w: 2.8 });

  const home = v2(A.homeStairsBase);
  const knee = v2(A.scrapedKnee);
  const heal = v2(A.healersArgument);
  const hut = v2(A.healersHut);
  const beam = v2(A.fallenBeam);
  const farms = v2(A.farms);
  const cps = v2(A.canyonPathStart);
  const over = v2(A.canyonOverlook);
  const casc = v2(A.cascadeTop);

  add([ringPoint(v2(A.flowerGatherers), 21), v2(A.flowerGatherers)], 2.0, 0.4);
  add([ringPoint(v2(A.offeringShrine), 21), v2(A.offeringShrine)], 2.0, 0.4);
  add([ringPoint(home), [-24, 17], home], 2.6);
  add([home, [-27, 34], knee], 2.0);
  add([ringPoint(heal), heal, hut], 2.4);
  add([ringPoint(pits[2]), pits[2], [48, -2], cps], 2.8);
  add([[50, -6], [49, -14], beam], 2.2);
  add([ringPoint(pits[0]), pits[0], [8, -40], farms], 2.4);
  add([ringPoint(pits[1]), pits[1], [-22, -36], farms], 2.2);
  add([cps, [78, -9], [92, -12], over], 2.6);
  add([over, [100, -20], casc], 2.2);
  // outer lanes between the hut ring
  add([knee, [0, 46], [18, 44], hut], 2.0, 2.0);
  add([hut, [44, 22], pits[2]], 1.9, 2.0);
  add([home, [-44, 4], pits[1]], 1.9, 2.0);
  add([beam, [36, -36], pits[0]], 1.9, 2.0);
  // forest trails leaving the village
  add([home, [-70, 30], [-105, 18], [-150, 26]], 1.5, 3.0);
  add([farms, [-20, -80], [-40, -118], [-36, -160]], 1.5, 3.0);
  add([knee, [-16, 78], [4, 118], [-6, 160]], 1.5, 3.0);
  add([cps, [80, 18], [96, 46], [104, 80]], 1.4, 2.5);

  // ---- rasterise
  const c = document.createElement('canvas');
  c.width = c.height = RES;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, RES, RES);
  const s = RES / PATH_BOUNDS.size;
  const tx = (x: number) => (x - PATH_BOUNDS.minX) * s;
  const tz = (z: number) => (z - PATH_BOUNDS.minZ) * s;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.globalCompositeOperation = 'lighter';
  const strokeAll = (col: string, widthMul: number, blur: number) => {
    g.filter = `blur(${blur}px)`;
    for (const r of routes) {
      g.strokeStyle = col;
      g.lineWidth = r.w * widthMul * s;
      g.beginPath();
      r.pts.forEach(([x, z], i) => (i ? g.lineTo(tx(x), tz(z)) : g.moveTo(tx(x), tz(z))));
      g.stroke();
    }
  };
  strokeAll('rgb(0,90,0)', 3.4, 7); // wide influence
  strokeAll('rgb(150,0,0)', 1.0, 2.5);
  strokeAll('rgb(105,0,0)', 0.55, 1.2);
  // trampled work areas
  g.filter = 'blur(6px)';
  const disc = (p: P, r: number, a: number) => {
    g.fillStyle = `rgba(0,0,255,${a})`;
    g.beginPath();
    g.arc(tx(p[0]), tz(p[1]), r * s, 0, Math.PI * 2);
    g.fill();
  };
  pits.forEach((p) => disc(p, 4.5, 0.9));
  disc(beam, 8, 0.7);
  disc(heal, 5, 0.6);
  disc(v2(A.flowerGatherers), 5, 0.5);
  disc(v2(A.offeringShrine), 4, 0.6);
  disc(home, 4, 0.6);
  disc(over, 5, 0.6);
  g.filter = 'none';
  g.globalCompositeOperation = 'source-over';

  const data = g.getImageData(0, 0, RES, RES).data;
  const sample = (x: number, z: number, ch: number) => {
    const px = Math.floor(tx(x)), pz = Math.floor(tz(z));
    if (px < 0 || pz < 0 || px >= RES || pz >= RES) return 0;
    return data[(pz * RES + px) * 4 + ch] / 255;
  };

  const texture = new THREE.CanvasTexture(c);
  texture.flipY = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 4;

  const polylines = routes.map((r) => r.pts.map(([x, z]) => new THREE.Vector3(x, heightAt(x, z), z)));
  return {
    texture,
    polylines,
    pathAt: (x, z) => Math.min(1, sample(x, z, 0)),
    areaAt: (x, z) => sample(x, z, 2),
  };
}
