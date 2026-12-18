// The procession road from the village to the Lantern Grove: lantern posts on alternating sides, slogan arches
// the carriage passes under, painted placards on stakes, bunting across the way, and a petal-strewn track.
import * as THREE from 'three';
import type { FestSite } from '../site';
import { V3 } from '../site';
import { B } from '../text';
import { Frame, catenary } from './kit';
import type { MeshBuilder } from '../../world/hero/common/builder';

export interface RoadKit {
  site: FestSite;
  H: (x: number, z: number) => number;
  rnd: () => number;
  Br: () => MeshBuilder;
  Cl: () => MeshBuilder;
  lantern: (p: THREE.Vector3, kind?: 'amber' | 'violet' | 'silver' | 'moss', s?: number) => void;
  post: (f: Frame, x: number, z: number, h: number, r?: number) => void;
  hangBanner: (left: THREE.Vector3, right: THREE.Vector3, slot: number, billow?: number) => void;
  placard: (f: Frame, lx: number, ly: number, lz: number, w: number, slot: number) => void;
  bulbString: (a: THREE.Vector3, b: THREE.Vector3, sag: number, ci: number) => THREE.Vector3[];
  bunting: (pts: THREE.Vector3[], ci: number) => void;
  light: (pos: THREE.Vector3, color: [number, number, number], intensity: number, distance: number, flicker?: number) => unknown;
  circle: (p: THREE.Vector3, r: number, h?: number) => void;
}

/** returns the road fraction where the grove begins (the arch) and the arch fractions for the ride script */
export function dressRoad(k: RoadKit, endU: number) {
  const { site, H, rnd } = k;
  const road = site.road;
  const L = site.roadLength;
  const tan = (u: number) => road.getTangentAt(u).setY(0).normalize();
  const frameAt = (u: number, lateral: number, face: 'road' | 'back') => {
    const p = road.getPointAt(u);
    const t = tan(u);
    const side = V3(t.z, 0, -t.x); // right of travel
    const q = p.clone().addScaledVector(side, lateral);
    q.y = H(q.x, q.z);
    const fwd = face === 'road' ? side.clone().multiplyScalar(-Math.sign(lateral) || 1) : t.clone().negate();
    return new Frame(q, fwd);
  };
  const clear = (f: Frame, need: number) => site.index.clearance(f.o.x, f.o.z, need + 1, f.o.y) >= need;

  // ---- slogan arches (front faces the oncoming carriage)
  const archU = [0.24, 0.47, 0.7].map((x) => x * endU);
  archU.forEach((u, i) => {
    const f = frameAt(u, 0, 'back');
    for (const x of [-2.9, 2.9]) {
      k.post(f, x, 0, 4.7, 0.12);
      k.circle(f.p(x, 0, 0), 0.2, 5);
    }
    const pts: THREE.Vector3[] = [];
    for (let j = 0; j <= 14; j++) {
      const t = j / 14;
      const p = f.p(-2.9 + 5.8 * t, 4.7 + Math.sin(t * Math.PI) * 0.8, 0);
      pts.push(p);
    }
    const br = k.Br();
    br.setColor(0.62, 0.52, 0.42);
    br.tube(pts, () => 0.1, { radial: 5 });
    pts.forEach((p, j) => {
      if (j % 2 === 0 && j > 0 && j < 14) k.lantern(p.clone().add(V3(0, -0.32, 0)), j % 4 ? 'silver' : 'amber', 0.8);
    });
    k.hangBanner(f.p(-2.5, 4.55, 0.05), f.p(2.5, 4.55, 0.05), B.road[i % B.road.length], 0.05);
    k.light(f.p(0, 3.8, 0), [1, 0.72, 0.45], 14, 10);
  });

  // ---- lantern posts, alternating sides, plus placards and bunting
  const step = 11;
  let side = 1;
  let n = 0;
  let prev: { f: Frame; top: THREE.Vector3; side: number } | null = null;
  const placardSlots = B.perimeter;
  for (let s = 7; s < endU * L - 4; s += step + (rnd() - 0.5) * 2) {
    const u = s / L;
    if (archU.some((a) => Math.abs(a * L - s) < 4)) continue;
    let f = frameAt(u, 2.5 * side, 'road');
    if (!clear(f, 0.5)) f = frameAt(u, 3.1 * side, 'road');
    if (!clear(f, 0.4)) {
      side = -side;
      continue;
    }
    k.post(f, 0, 0, 2.9, 0.07);
    // hook arm out over the road with a hanging lantern
    const br = k.Br();
    br.setColor(0.55, 0.46, 0.38);
    const a0 = f.p(0, 2.75, 0), a1 = f.p(0, 2.95, 0.75);
    br.log(a0, a1, 0.035, 0.03, 5, false);
    br.log(a1, f.p(0, 2.7, 0.8), 0.01, 0.01, 3, false);
    const lp = f.p(0, 2.55, 0.8);
    k.lantern(lp, n % 2 ? 'silver' : 'amber', 1.1);
    if (n % 2 === 0) k.light(lp.clone(), n % 4 ? [0.75, 0.88, 1] : [1, 0.66, 0.36], 11, 9);
    k.circle(f.o, 0.12, 3);
    // placard on stakes a little further back, every other post
    if (n % 2 === 1) {
      const pf = frameAt(u + 3 / L, (Math.abs(f.o.distanceTo(road.getPointAt(u))) + 0.6) * side, 'road');
      if (clear(pf, 0.9)) {
        for (const x of [-0.75, 0.75]) k.post(pf, x, 0, 1.45, 0.04);
        k.placard(pf, 0, 1.25, 0.05, 1.8, placardSlots[(n >> 1) % placardSlots.length]);
      }
    }
    // bunting across the road between this post and the previous one (opposite side)
    const top = f.p(0, 2.95, 0);
    if (prev && prev.side !== side && n % 3 === 0 && prev.top.distanceTo(top) < 15) {
      const pts = k.bulbString(prev.top, top, 0.9, n);
      k.bunting(pts, n);
    }
    prev = { f, top, side };
    side = -side;
    n++;
  }
  return { archU };
}

/** a petal-strewn track ribbon along the road (alpha-feathered, conformed to the terrain) */
export function roadRibbon(site: FestSite, H: (x: number, z: number) => number, endU: number) {
  const N = 1024;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = N;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, 'rgba(86,72,56,0)');
  grad.addColorStop(0.22, 'rgba(92,78,62,0.6)');
  grad.addColorStop(0.5, 'rgba(104,88,70,0.75)');
  grad.addColorStop(0.78, 'rgba(92,78,62,0.6)');
  grad.addColorStop(1, 'rgba(86,72,56,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, N);
  let seed = 11;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // wheel ruts
  for (const x of [60, 196]) {
    g.fillStyle = 'rgba(35,25,18,0.25)';
    g.fillRect(x - 6, 0, 12, N);
  }
  const pc = ['222,232,244', '222,232,244', '206,220,238', '176,156,224', '200,118,106'];
  for (let i = 0; i < 420; i++) {
    const x = 30 + r() * 196, y = r() * N;
    g.fillStyle = `rgba(${pc[Math.floor(r() * pc.length)]},${0.4 + r() * 0.5})`;
    g.beginPath();
    g.ellipse(x, y, 1 + r() * 0.9, 2 + r() * 2.4, r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  const road = site.road;
  const L = site.roadLength * endU;
  const segs = Math.ceil(L / 0.8);
  const ACROSS = [-1, -0.6, -0.2, 0.2, 0.6, 1];
  const P: number[] = [], UV: number[] = [], I: number[] = [];
  const W = 1.8;
  for (let i = 0; i <= segs; i++) {
    const u = (i / segs) * endU;
    const p = road.getPointAt(u);
    const t = road.getTangentAt(u).setY(0).normalize();
    const sd = V3(t.z, 0, -t.x);
    for (const s of ACROSS) {
      const q = p.clone().addScaledVector(sd, s * W);
      P.push(q.x, H(q.x, q.z) + 0.045, q.z);
      UV.push((s + 1) / 2, (u * site.roadLength) / 13);
    }
  }
  for (let i = 0; i < segs; i++)
    for (let j = 0; j < ACROSS.length - 1; j++) {
      const a = i * ACROSS.length + j, b = a + 1, a2 = a + ACROSS.length, b2 = a2 + 1;
      I.push(a, a2, b, b, a2, b2);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  geo.setIndex(I);
  geo.computeVertexNormals();
  // fade in from the village end over the first 12 m
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.name = 'festival-road';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = -1;
  mesh.userData.noCameraClip = true;
  mesh.name = 'festival-road';
  return { mesh, dispose: () => (geo.dispose(), mat.dispose(), tex.dispose()) };
}

export { catenary };
