// The protagonist's house on the Home Tree platform: a cosy hut wrapped around the trunk on the side
// facing the Mother Tree. Curved cob wall with a round window (curtains, blue moss on the sill), round
// doorway onto the deck, bark-shingle roof, and a lived-in interior: bed, shelves of jars and dried
// flowers, the cultivation desk with potted flowers and tools, a fungus lamp.
import * as THREE from 'three';
import { ANCHORS, HOME_TREE } from '../../layout';
import { mulberry32, noise2 } from '../../../core/math';
import type { PropHandle } from '../../types';
import { frameMatrix } from '../common/builder';
import type { Buckets } from '../common/buckets';
import { createGlowMaterial, type HeroMaterials } from '../common/materials';
import type { LightPool } from '../common/lights';
import { createFlower, type FlowerHandle } from '../flowers';
import { HOUSE, HOME_FACE } from '../heroLayout';
import { makeProp } from '../props';
import type { HeroContext } from '../index';
import { clothTexture } from '../common/textures';

const H = HOME_TREE.pos;
const FY = HOME_TREE.homePlatformY;
const hr = HOME_TREE.radiusAt;
const P = (a: number, r: number, y: number) => new THREE.Vector3(H.x + Math.cos(a) * r, y, H.z + Math.sin(a) * r);
const radial = (a: number) => new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
const tangent = (a: number) => new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));

export interface HouseResult {
  props: Record<string, PropHandle>;
  anchors: Record<string, THREE.Vector3>;
  doorAngle: number;
}

export function buildHouse(ctx: HeroContext, bk: Buckets, mats: HeroMaterials, lights: LightPool): HouseResult {
  const rnd = mulberry32(2424);
  const col = ctx.collision;
  const group = new THREE.Group();
  group.name = 'HomeHouse';
  ctx.scene.add(group);
  const rt = hr(FY);
  const rIn = rt * 0.92;
  const rw = HOUSE.r1;
  const wallH = HOUSE.wallH;
  const { a0, a1 } = HOUSE;
  const rRoof = rw + 0.6;
  const roofLine = (r: number) => THREE.MathUtils.lerp(FY + 7.2, FY + wallH - 0.15, THREE.MathUtils.clamp((r - rt) / (rRoof - rt), 0, 1));
  const win = { a: HOME_FACE, y: FY + 1.6, r: 0.64 };
  const anchors: Record<string, THREE.Vector3> = {};

  // ---------------------------------------------------------------- curved outer wall with a round window
  {
    const b = bk.get('wall');
    const nA = Math.ceil((a1 - a0) / 0.025), nY = Math.ceil(wallH / 0.16);
    const wallCol = (a: number, y: number) => 0.85 + 0.25 * noise2(a * 9, y * 0.8) - 0.18 * Math.max(0, 1 - (y - FY) / 0.6);
    for (const side of [1, -1]) {
      const r = side > 0 ? rw : rw - 0.24;
      const grid: (number | null)[][] = [];
      for (let i = 0; i <= nA; i++) {
        const row: (number | null)[] = [];
        for (let j = 0; j <= nY; j++) {
          const a = a0 + ((a1 - a0) * i) / nA;
          const y = FY - 0.1 + ((wallH + 0.1) * j) / nY;
          const bulge = 0.06 * Math.sin(((y - FY) / wallH) * Math.PI);
          const p = P(a, r + bulge * side, y);
          const n = radial(a).multiplyScalar(side);
          const c = wallCol(a, y);
          b.setColor(c, c * 0.95, c * 0.9);
          row.push(b.v(p.x, p.y, p.z, n.x, n.y, n.z, (a * rw) / 2, (y - FY) / 2));
        }
        grid.push(row);
      }
      for (let i = 0; i < nA; i++)
        for (let j = 0; j < nY; j++) {
          const am = a0 + ((a1 - a0) * (i + 0.5)) / nA;
          const ym = FY - 0.1 + ((wallH + 0.1) * (j + 0.5)) / nY;
          const dx = (am - win.a) * rw, dy = ym - win.y;
          if (dx * dx + dy * dy < win.r * win.r) continue;
          const A = grid[i][j]!, B2 = grid[i + 1][j]!, C = grid[i + 1][j + 1]!, D = grid[i][j + 1]!;
          if (side > 0) b.quad(A, D, C, B2);
          else b.quad(A, B2, C, D);
        }
    }
    // timber posts on the outside
    const wb = bk.get('branch');
    for (let a = a0; a <= a1 + 1e-3; a += 0.17) wb.log(P(a, rw + 0.08, FY - 0.15), P(a, rw + 0.08, FY + wallH + 0.05), 0.11, 0.1, 6, true);
    // window frame + sills
    const fr = new THREE.TorusGeometry(win.r + 0.05, 0.09, 6, 28);
    const wm = frameMatrix(P(win.a, rw - 0.12, win.y), radial(win.a));
    wb.setColor(0.75, 0.65, 0.55);
    wb.addGeometry(fr, wm);
    fr.dispose();
    const wd = bk.get('wood');
    wd.setColor(0.9, 0.85, 0.78);
    const sillY = win.y - win.r - 0.02;
    wd.box(frameMatrix(P(win.a, rw - 0.32, sillY), tangent(win.a)), 0.42, 0.08, 1.6, 0.5);
    wd.box(frameMatrix(P(win.a, rw + 0.2, sillY - 0.04), tangent(win.a)), 0.36, 0.08, 1.5, 0.5);
    // wall collision (arc)
    for (let a = a0; a < a1 - 1e-3; a += 0.1) {
      const pa = P(a, rw - 0.1, 0), pb = P(Math.min(a1, a + 0.1), rw - 0.1, 0);
      col.addBlocker({ kind: 'segment', ax: pa.x, az: pa.z, bx: pb.x, bz: pb.z, r: 0.22, y0: FY - 0.3, y1: FY + wallH, tag: 'home' });
    }
  }

  // ---------------------------------------------------------------- end walls (door in the a1 wall)
  const door = { r: 6.5, y: FY + 1.15, w: 0.82 };
  for (const [ae, hasDoor] of [[a0, false], [a1, true]] as const) {
    const b = bk.get('wall');
    const t = tangent(ae);
    const nR = 30, nY = 30;
    const yTop = FY + 7.3;
    for (const sgn of [1, -1]) {
      const off = t.clone().multiplyScalar(0.12 * sgn);
      const n = t.clone().multiplyScalar(sgn * (ae === a1 ? 1 : -1));
      const grid: number[][] = [];
      for (let i = 0; i <= nR; i++) {
        const row: number[] = [];
        const r = rIn + ((rw - rIn) * i) / nR;
        const top = roofLine(r);
        for (let j = 0; j <= nY; j++) {
          const y = FY - 0.1 + ((top + 0.1 - FY + 0.1) * j) / nY;
          const p = P(ae, r, Math.min(y, top)).add(off);
          const c = 0.85 + 0.2 * noise2(r * 0.9, y * 0.8);
          b.setColor(c, c * 0.95, c * 0.9);
          row.push(b.v(p.x, p.y, p.z, n.x, 0, n.z, r / 2, (y - FY) / 2));
        }
        grid.push(row);
      }
      void yTop;
      for (let i = 0; i < nR; i++)
        for (let j = 0; j < nY; j++) {
          const r = rIn + ((rw - rIn) * (i + 0.5)) / nR;
          const top = roofLine(r);
          const y = FY - 0.1 + ((top + 0.2 - FY) * (j + 0.5)) / nY;
          if (hasDoor && Math.abs(r - door.r) < door.w && (y < door.y || Math.hypot(r - door.r, y - door.y) < door.w)) continue;
          const A = grid[i][j], B2 = grid[i + 1][j], C = grid[i + 1][j + 1], D = grid[i][j + 1];
          const flip = (sgn > 0) !== (ae === a1);
          if (flip) b.quad(A, D, C, B2);
          else b.quad(A, B2, C, D);
        }
    }
    // collision
    const segs: [number, number][] = hasDoor ? [[rIn, door.r - door.w], [door.r + door.w, rw]] : [[rIn, rw]];
    for (const [r0, r1] of segs) {
      const pa = P(ae, r0, 0), pb = P(ae, r1, 0);
      col.addBlocker({ kind: 'segment', ax: pa.x, az: pa.z, bx: pb.x, bz: pb.z, r: 0.2, y0: FY - 0.3, y1: FY + wallH, tag: 'home' });
    }
    if (hasDoor) {
      // round door frame + the door leaf standing open against the wall
      const wb = bk.get('branch');
      wb.setColor(0.7, 0.6, 0.5);
      const arch = new THREE.TorusGeometry(door.w + 0.06, 0.1, 6, 20, Math.PI);
      const m = frameMatrix(P(ae, door.r, door.y).addScaledVector(t, 0.13), t);
      wb.addGeometry(arch, m);
      arch.dispose();
      for (const s of [-1, 1]) wb.log(P(ae, door.r + s * (door.w + 0.06), FY).addScaledVector(t, 0.13), P(ae, door.r + s * (door.w + 0.06), door.y).addScaledVector(t, 0.13), 0.1, 0.1, 6, false);
      const wd = bk.get('wood');
      wd.setColor(0.65, 0.5, 0.38);
      const leafPos = P(ae, door.r + door.w + 0.55, FY + 1.0).addScaledVector(t, 0.75);
      wd.box(frameMatrix(leafPos, radial(ae)), 1.55, 2.05, 0.09, 0.5);
      // warm doorway glow strip (threshold lamp)
      const g = bk.get('glowAmber');
      g.setColor(2.2, 1.3, 0.5);
      const sg = new THREE.SphereGeometry(0.12, 8, 6);
      g.addGeometry(sg, new THREE.Matrix4().makeTranslation(P(ae, door.r, door.y + door.w + 0.35).addScaledVector(t, 0.3)));
      sg.dispose();
      anchors.homeDoor = P(ae + 0.16, door.r, FY);
      anchors.homeDoorInside = P(ae - 0.14, door.r, FY);
    }
  }

  // ---------------------------------------------------------------- roof (bark shingles + moss) and rafters
  {
    const b = bk.get('roof');
    const nA = 46, nR = 10;
    const ra0 = a0 - 0.06, ra1 = a1 + 0.06;
    const grid: number[][] = [];
    const roofY = (a: number, r: number) => roofLine(r) + 0.18 + 0.06 * noise2(a * 6, r * 0.8) - 0.1 * Math.sin(((r - rt) / (rRoof - rt)) * Math.PI);
    for (let i = 0; i <= nA; i++) {
      const row: number[] = [];
      const a = ra0 + ((ra1 - ra0) * i) / nA;
      for (let j = 0; j <= nR; j++) {
        const r = rt * 0.85 + ((rRoof - rt * 0.85) * j) / nR;
        const y = roofY(a, r);
        const p = P(a, r, y);
        const dr = (roofY(a, r + 0.1) - roofY(a, r - 0.1)) / 0.2;
        const n = radial(a).multiplyScalar(-dr).add(new THREE.Vector3(0, 1, 0)).normalize();
        const c = 0.8 + 0.3 * noise2(a * 4, r * 0.5);
        b.setColor(c, c, c);
        row.push(b.v(p.x, p.y, p.z, n.x, n.y, n.z, (a * r) / 2.5, (rRoof - r) / 2.2));
      }
      grid.push(row);
    }
    for (let i = 0; i < nA; i++) for (let j = 0; j < nR; j++) b.quad(grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]);
    // underside (wood)
    const u = bk.get('wood');
    u.setColor(0.5, 0.42, 0.35);
    const ug: number[][] = [];
    for (let i = 0; i <= nA; i++) {
      const row: number[] = [];
      const a = ra0 + ((ra1 - ra0) * i) / nA;
      for (let j = 0; j <= nR; j++) {
        const r = rt * 0.85 + ((rRoof - rt * 0.85) * j) / nR;
        const p = P(a, r, roofY(a, r) - 0.12);
        row.push(u.v(p.x, p.y, p.z, 0, -1, 0, (a * r) / 2, r / 2));
      }
      ug.push(row);
    }
    for (let i = 0; i < nA; i++) for (let j = 0; j < nR; j++) u.quad(ug[i][j], ug[i + 1][j], ug[i + 1][j + 1], ug[i][j + 1]);
    // thick eave edge log
    const eave: THREE.Vector3[] = [];
    for (let i = 0; i <= nA; i++) {
      const a = ra0 + ((ra1 - ra0) * i) / nA;
      eave.push(P(a, rRoof, roofY(a, rRoof) - 0.05));
    }
    const wb = bk.get('branch');
    wb.setColor(0.6, 0.55, 0.45);
    wb.tube(eave, () => 0.12, { radial: 6 });
    // rafters inside
    for (let a = a0 + 0.12; a < a1; a += 0.26) wb.log(P(a, rt + 0.1, roofLine(rt + 0.1) - 0.25), P(a, rw - 0.1, roofLine(rw) - 0.3), 0.09, 0.08, 5, false);
    // dried flower bundles hanging from the rafters
    const pl = bk.get('plain');
    const bundleCols = [0x8a6fc0, 0xc06a5a, 0x6a8ac0, 0xc9b27a, 0x8aa070];
    for (let k = 0; k < 14; k++) {
      const a = a0 + 0.2 + rnd() * (a1 - a0 - 0.4);
      const r = 5 + rnd() * 3;
      const y = roofLine(r) - 0.45;
      pl.setColor(bundleCols[k % bundleCols.length]);
      const cone = new THREE.ConeGeometry(0.1, 0.42, 6, 1, true);
      pl.addGeometry(cone, new THREE.Matrix4().makeRotationX(Math.PI).setPosition(P(a, r, y - 0.2)));
      cone.dispose();
      pl.setColor(0.5, 0.4, 0.3);
      pl.log(P(a, r, y + 0.25), P(a, r, y), 0.008, 0.008, 3, false);
    }
  }

  // ---------------------------------------------------------------- interior
  const wood = bk.get('wood');
  const cloth = bk.get('cloth');
  const plain = bk.get('plain');
  const box = (k: 'wood' | 'cloth' | 'plain', pos: THREE.Vector3, fwd: THREE.Vector3, sx: number, sy: number, sz: number, c: THREE.ColorRepresentation) => {
    const b = k === 'wood' ? wood : k === 'cloth' ? cloth : plain;
    b.setColor(c);
    b.box(frameMatrix(pos, fwd), sx, sy, sz, 0.5);
  };
  // rug
  {
    const a = HOME_FACE - 0.18;
    cloth.setColor(0.75, 0.42, 0.32);
    const disc = new THREE.CircleGeometry(1.6, 28);
    cloth.addGeometry(disc, new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(P(a, 6.2, FY + 0.012)));
    disc.dispose();
  }
  // bed along the outer wall
  {
    const a = a0 + 0.34;
    const c = P(a, rw - 0.85, FY);
    const t = tangent(a);
    box('wood', c.clone().setY(FY + 0.22), t, 1.12, 0.44, 2.2, 0x9a7a5c);
    box('cloth', c.clone().setY(FY + 0.5), t, 1.02, 0.18, 2.06, 0xe8dcc4);
    box('cloth', c.clone().setY(FY + 0.62).addScaledVector(t, -0.25), t, 1.1, 0.08, 1.5, 0x8a3b2e);
    box('cloth', c.clone().setY(FY + 0.66).addScaledVector(t, 0.78), t, 0.7, 0.14, 0.4, 0xf2ead8);
    box('wood', c.clone().setY(FY + 0.55).addScaledVector(t, 1.12), t, 1.12, 1.1, 0.1, 0x8a6a4c);
    col.addBlocker({ kind: 'box', cx: c.x, cz: c.z, hw: 0.56, hd: 1.1, rot: -Math.atan2(t.z, t.x) + Math.PI / 2, y0: FY - 0.2, y1: FY + 0.6, tag: 'home' });
    anchors.homeBed = c.clone();
  }
  // shelves on the trunk side with jars + dried flowers
  {
    const jarCols = [0xc9a060, 0x7fa070, 0x9a80c8, 0xd0d8c0, 0xb07050];
    for (const da of [-0.55, 0.0, 0.55]) {
      const a = HOME_FACE + da;
      const t = tangent(a);
      for (const y of [FY + 0.9, FY + 1.55, FY + 2.2]) {
        const c = P(a, rt + 0.35, y);
        box('wood', c, t, 0.38, 0.05, 1.3, 0xa0805e);
        for (let k = 0; k < 4; k++) {
          const jp = c.clone().addScaledVector(t, -0.48 + k * 0.32 + (rnd() - 0.5) * 0.08).add(new THREE.Vector3(0, 0.13, 0));
          const glowing = rnd() < 0.25;
          const jb = glowing ? bk.get(rnd() < 0.5 ? 'glowMoss' : 'glowViolet') : plain;
          if (glowing) jb.setColor(0.8, 1.6, 1.4);
          else jb.setColor(jarCols[Math.floor(rnd() * jarCols.length)]);
          const h = 0.16 + rnd() * 0.1;
          const cyl = new THREE.CylinderGeometry(0.06, 0.07, h, 8);
          jb.addGeometry(cyl, new THREE.Matrix4().makeTranslation(jp.x, y + 0.03 + h / 2, jp.z));
          cyl.dispose();
          plain.setColor(0.45, 0.32, 0.22);
          const lid = new THREE.CylinderGeometry(0.05, 0.05, 0.03, 8);
          plain.addGeometry(lid, new THREE.Matrix4().makeTranslation(jp.x, y + 0.045 + h, jp.z));
          lid.dispose();
        }
      }
    }
  }
  // the cultivation desk at ANCHORS.homeDesk
  const deskA = Math.atan2(ANCHORS.homeDesk.z - H.z, ANCHORS.homeDesk.x - H.x);
  const deskR = Math.hypot(ANCHORS.homeDesk.x - H.x, ANCHORS.homeDesk.z - H.z);
  const deskTopY = FY + 0.8;
  const deskC = P(deskA, deskR, FY);
  const dt = tangent(deskA), dr = radial(deskA);
  {
    box('wood', deskC.clone().setY(deskTopY - 0.035), dt, 0.7, 0.07, 1.4, 0xa58462);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box('wood', deskC.clone().addScaledVector(dt, sx * 0.62).addScaledVector(dr, sz * 0.28).setY(FY + 0.38), dt, 0.07, 0.76, 0.07, 0x8a6a4c);
    // stool
    const st = deskC.clone().addScaledVector(dr, -0.75);
    box('wood', st.clone().setY(FY + 0.45), dt, 0.4, 0.06, 0.4, 0xa0805e);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box('wood', st.clone().addScaledVector(dt, sx * 0.15).addScaledVector(dr, sz * 0.15).setY(FY + 0.22), dt, 0.05, 0.44, 0.05, 0x8a6a4c);
    // tools: mortar + pestle, knife, notebook, cup, bowl of silver dust
    const top = (u: number, v: number) => deskC.clone().addScaledVector(dt, u).addScaledVector(dr, v).setY(deskTopY);
    plain.setColor(0x8a8278);
    const mortar = new THREE.CylinderGeometry(0.08, 0.06, 0.09, 10);
    plain.addGeometry(mortar, new THREE.Matrix4().makeTranslation(top(0.45, 0.05).add(new THREE.Vector3(0, 0.045, 0))));
    mortar.dispose();
    plain.setColor(0x6a6258);
    plain.log(top(0.45, 0.05).add(new THREE.Vector3(0, 0.05, 0)), top(0.52, 0.1).add(new THREE.Vector3(0, 0.2, 0)), 0.014, 0.018, 5, true);
    box('cloth', top(-0.05, 0.12).add(new THREE.Vector3(0, 0.015, 0)), dt.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.2), 0.22, 0.03, 0.3, 0x6b4a32);
    box('cloth', top(-0.05, 0.12).add(new THREE.Vector3(0, 0.032, 0)), dt.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.2), 0.2, 0.006, 0.28, 0xeee4cc);
    box('plain', top(0.2, -0.18).add(new THREE.Vector3(0, 0.006, 0)), dt.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.6), 0.02, 0.012, 0.2, 0x9aa0a8);
    plain.setColor(0x9a6a48);
    const cup = new THREE.CylinderGeometry(0.04, 0.035, 0.08, 10);
    plain.addGeometry(cup, new THREE.Matrix4().makeTranslation(top(0.6, -0.15).add(new THREE.Vector3(0, 0.04, 0))));
    cup.dispose();
    const gs = bk.get('glowSilver');
    gs.setColor(1.2, 1.5, 1.6);
    const dust = new THREE.SphereGeometry(0.05, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);
    gs.addGeometry(dust, new THREE.Matrix4().makeScale(1, 0.4, 1).setPosition(top(0.3, -0.12).add(new THREE.Vector3(0, 0.01, 0))));
    dust.dispose();
    // fungus lamp
    const ga = bk.get('glowAmber');
    ga.setColor(2.4, 1.5, 0.6);
    const lamp = new THREE.SphereGeometry(0.09, 10, 8);
    ga.addGeometry(lamp, new THREE.Matrix4().makeScale(1, 1.3, 1).setPosition(top(-0.55, 0.18).add(new THREE.Vector3(0, 0.14, 0))));
    lamp.dispose();
    plain.setColor(0x5a4030);
    plain.log(top(-0.55, 0.18), top(-0.55, 0.18).add(new THREE.Vector3(0, 0.06, 0)), 0.06, 0.05, 8, true);
    col.addBlocker({ kind: 'box', cx: deskC.x, cz: deskC.z, hw: 0.7, hd: 0.35, rot: -deskA, y0: FY - 0.2, y1: FY + 0.8, tag: 'home' });
    lights.add({ pos: top(-0.55, 0.18).add(new THREE.Vector3(0, 0.6, 0)), color: new THREE.Color(1, 0.72, 0.42), intensity: 6, distance: 9, flicker: 0.05 });
    lights.add({ pos: P(HOME_FACE + 0.6, 6, FY + 2.4), color: new THREE.Color(1, 0.75, 0.5), intensity: 4, distance: 10, flicker: 0.02 });
    anchors.homeDeskTop = top(0, 0);
    anchors.homeDeskStand = deskC.clone().addScaledVector(dr, -0.85);
    anchors.npcElderDesk = deskC.clone().addScaledVector(dr, -1.3).addScaledVector(dt, 1.1);
    anchors.homeWindowView = P(win.a, 6.4, win.y + 0.05);
    anchors.homeWindowOutside = P(win.a, rw + 1.5, win.y);
  }

  // ---------------------------------------------------------------- props
  const props: Record<string, PropHandle> = {};
  // curtains (two cloth panels on a rod inside the window)
  {
    const cg = new THREE.Group();
    group.add(cg);
    const mat = new THREE.MeshStandardMaterial({ map: clothTexture(), color: 0xc9b496, side: THREE.DoubleSide, roughness: 0.95 });
    const rodC = P(win.a, rw - 0.42, win.y + win.r + 0.18);
    const t = tangent(win.a);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.9, 6), new THREE.MeshStandardMaterial({ color: 0x6b4a32 }));
    rod.position.copy(rodC);
    rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), t);
    cg.add(rod);
    const panels: THREE.Mesh[] = [];
    for (const s of [-1, 1]) {
      const w = 0.78, h = 1.6;
      const geo = new THREE.PlaneGeometry(w, h, 24, 6);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + w / 2; // 0..w from the outer edge
        pos.setX(i, x * -s); // grows inward from the outer edge
        pos.setZ(i, Math.sin(x * 22) * 0.035);
        pos.setY(i, pos.getY(i) - h / 2);
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      const pivot = new THREE.Group();
      pivot.position.copy(rodC).addScaledVector(t, s * 0.86);
      pivot.lookAt(pivot.position.clone().add(radial(win.a)));
      pivot.add(m);
      m.rotation.y = Math.PI;
      cg.add(pivot);
      panels.push(m);
    }
    props.curtains = makeProp(
      cg,
      (v) => panels.forEach((p) => {
        p.scale.x = 1 - v * 0.72;
        p.scale.z = 1 + v * 1.6;
      }),
      0,
    );
  }
  // blue moss on the sill
  {
    const mg = new THREE.Group();
    group.add(mg);
    const gm = createGlowMaterial('moss');
    const sillY = win.y - win.r + 0.03;
    const t = tangent(win.a);
    const geo = new THREE.SphereGeometry(1, 8, 6);
    for (let k = 0; k < 26; k++) {
      const s = 0.03 + rnd() * 0.06;
      const m = new THREE.Mesh(geo, gm);
      m.scale.set(s * 1.6, s * 0.6, s * 1.3);
      m.position.copy(P(win.a, rw - 0.3 + (rnd() - 0.5) * 0.3, sillY)).addScaledVector(t, (rnd() - 0.5) * 1.35);
      mg.add(m);
    }
    // moss mat (dark green, low)
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 1.4), new THREE.MeshStandardMaterial({ color: 0x2f4a2a, roughness: 1 }));
    pad.position.copy(P(win.a, rw - 0.32, sillY - 0.01));
    pad.lookAt(pad.position.clone().add(t));
    mg.add(pad);
    (geo as THREE.BufferGeometry).setAttribute('color', new THREE.Float32BufferAttribute(new Array((geo.attributes.position as THREE.BufferAttribute).count * 3).fill(0).map((_, i) => [0.5, 1.6, 1.4][i % 3]), 3));
    props.windowMoss = makeProp(mg, (v) => (gm.intensity.value = 0.12 + v * 1.4), 0.3);
  }
  // potted violet (wilting) and the silver flower pot
  const pot = (pos: THREE.Vector3) => {
    const g = new THREE.Group();
    const pm = new THREE.MeshStandardMaterial({ color: 0x9a5a3a, roughness: 0.85 });
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.055, 0.12, 14), pm);
    p.position.y = 0.06;
    p.castShadow = true;
    const soil = new THREE.Mesh(new THREE.CircleGeometry(0.068, 14), new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: 1 }));
    soil.rotation.x = -Math.PI / 2;
    soil.position.y = 0.11;
    g.add(p, soil);
    g.position.copy(pos);
    group.add(g);
    return g;
  };
  {
    const vp = pot(deskC.clone().addScaledVector(dt, -0.25).addScaledVector(dr, 0.12).setY(deskTopY));
    const vf = createFlower('violet');
    vf.position.y = 0.1;
    vf.scale.setScalar(1.1);
    vp.add(vf);
    const fh = vf.userData.flower as FlowerHandle;
    props.deskFlower = makeProp(vp, (v) => fh.setWilt(1 - v), 0.35);
    const sp = pot(deskC.clone().addScaledVector(dt, 0.12).addScaledVector(dr, 0.1).setY(deskTopY));
    const sf = createFlower('silver');
    sf.position.y = 0.1;
    sf.scale.setScalar(1.15);
    sp.add(sf);
    const sh = sf.userData.flower as FlowerHandle;
    props.deskSilverFlower = makeProp(
      sp,
      (v) => {
        sp.visible = v > 0.001;
        sf.scale.set(1.15, 1.15 * (0.25 + 0.75 * Math.min(1, v * 1.4)), 1.15);
        sh.setOpen(THREE.MathUtils.smoothstep(v, 0.45, 1));
        sh.head.scale.setScalar(0.4 + 0.6 * Math.min(1, v * 1.2));
      },
      0,
    );
  }
  return { props, anchors, doorAngle: a1 };
}
