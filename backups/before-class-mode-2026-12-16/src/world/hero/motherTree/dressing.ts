// Life on the Mother Tree's decks: little cob rooms grown against the trunk, market stalls under
// cloth awnings, flower planters along the rails, benches, and ribbon bunting radiating from the bark.
// Everything lands in the correct tree half via the sink (so it rides the collapse), and gets
// 'motherTree'-tagged blockers so the player walks around it.
import * as THREE from 'three';
import type { CollisionWorld } from '../../collision';
import { frameMatrix, smoothPath } from '../common/builder';
import type { Sink } from '../common/buckets';
import { buildLantern, inArc } from '../structures/platform';
import { MT_DECK } from '../heroLayout';
import { writeHut, type Hut } from '../village/huts';

const FLOWER_RGB = [0xb79cff, 0xff7a6b, 0x6fb6ff, 0xf3c477];

export function dressDecks(sink: Sink, col: CollisionWorld, rnd: () => number, busy: [number, number][][], trunkR: (y: number) => number) {
  const tag = 'motherTree';
  MT_DECK.forEach((deck, d) => {
    const y = deck.y;
    const tr = trunkR(y);
    const r1 = deck.r1;
    const arcs = busy[d] ?? [];
    const taken: [number, number][] = [];
    const free = (a: number, hw: number) => {
      for (let k = -2; k <= 2; k++) {
        const s = a + (k / 2) * hw;
        if (arcs.some(([a0, a1]) => inArc(s, a0, a1)) || taken.some(([a0, a1]) => inArc(s, a0, a1))) return false;
      }
      return true;
    };
    const claim = (a: number, hw: number) => taken.push([a - hw, a + hw]);
    const pick = (hw: number, tries = 60) => {
      for (let i = 0; i < tries; i++) {
        const a = rnd() * Math.PI * 2;
        if (free(a, hw)) return a;
      }
      return null;
    };
    const P = (a: number, r: number, dy = 0) => new THREE.Vector3(Math.cos(a) * r, y + dy, Math.sin(a) * r);

    // --- rooms grown against the trunk (round amber doors facing out)
    const pods = [4, 3, 2][d];
    for (let i = 0; i < pods; i++) {
      const R = d === 2 ? 1.4 + rnd() * 0.25 : 1.5 + rnd() * 0.45;
      const br = R * 1.05 + 0.15; // blocker radius
      // set well into the bark, so the walk round the deck (and the climb route) stays wide
      const rc = tr + Math.min(R * 0.6, 2.7 - br);
      const hw = (R + 0.7) / (tr + R * 0.78);
      const a = pick(hw);
      if (a === null) continue;
      claim(a, hw);
      const hut: Hut = { pos: P(a, rc), R, wallH: 2.85 + rnd() * 0.3, face: a, style: Math.floor(rnd() * 3) as 0 | 1 | 2, doomed: false };
      writeHut(sink, hut, rnd, undefined, { deck: true });
      // clear of the bulging wall and its door and window frames (the eaves hang above head height)
      col.addBlocker({ kind: 'circle', x: hut.pos.x, z: hut.pos.z, r: br, y0: y - 0.2, y1: y + hut.wallH + 1, tag });
    }

    // --- market stalls by the rail (lower two decks)
    const stalls = [3, 2, 0][d];
    for (let i = 0; i < stalls; i++) {
      const rc = r1 - 1.7;
      const hw = 1.5 / rc;
      const a = pick(hw);
      if (a === null) continue;
      claim(a, hw);
      const c = P(a, rc);
      const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const tan = new THREE.Vector3(-out.z, 0, out.x);
      const wd = sink('wood', c);
      wd.setColor(0.78, 0.66, 0.54);
      // counter facing the trunk (vendors stand at the rail side)
      wd.box(frameMatrix(c.clone().add(new THREE.Vector3(0, 0.45, 0)), out), 1.9, 0.9, 0.8, 0.5);
      const br = sink('branch', c);
      br.setColor(0.72, 0.62, 0.52);
      const back = c.clone().addScaledVector(out, 0.75);
      for (const s of [-1, 1]) {
        const p = back.clone().addScaledVector(tan, s * 1.0);
        br.log(p, p.clone().add(new THREE.Vector3(0, 2.6, 0)), 0.06, 0.05, 5, true);
        col.addBlocker({ kind: 'circle', x: p.x, z: p.z, r: 0.14, y0: y - 0.2, y1: y + 2.6, tag });
      }
      // slanted cloth awning
      const cl = sink('cloth', c);
      cl.setColor([0x9a6fb0, 0xc06a55, 0x5f86b8, 0xb09a5a][Math.floor(rnd() * 4)]);
      const aw = c.clone().addScaledVector(out, 0.1).add(new THREE.Vector3(0, 2.35, 0));
      const m = frameMatrix(aw, out);
      m.multiply(new THREE.Matrix4().makeRotationX(-0.35));
      cl.box(m, 2.3, 0.03, 1.8, 1);
      // wares: jars and bundled flowers
      const pl = sink('plain', c);
      for (let k = 0; k < 7; k++) {
        const p = c.clone().addScaledVector(tan, (k / 6 - 0.5) * 1.6).addScaledVector(out, (rnd() - 0.5) * 0.3).add(new THREE.Vector3(0, 0.95, 0));
        pl.setColor(k % 2 ? FLOWER_RGB[Math.floor(rnd() * 4)] : 0x8a5a3a);
        const g = k % 2 ? new THREE.SphereGeometry(0.09 + rnd() * 0.05, 6, 4) : new THREE.CylinderGeometry(0.08, 0.1, 0.22, 7);
        pl.addGeometry(g, new THREE.Matrix4().makeTranslation(p.x, p.y + 0.08, p.z));
        g.dispose();
      }
      col.addBlocker({ kind: 'box', cx: c.x, cz: c.z, hw: 0.95, hd: 0.45, rot: -a + Math.PI / 2, y0: y - 0.2, y1: y + 1.2, tag });
    }

    // --- flower planters along the rail
    for (let a = rnd(); a < Math.PI * 2 + rnd(); a += 0.42 + rnd() * 0.2) {
      const rc = r1 - 0.55;
      if (!free(a, 0.5 / rc)) continue;
      const c = P(a, rc);
      const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const wd = sink('wood', c);
      wd.setColor(0.7, 0.58, 0.46);
      wd.box(frameMatrix(c.clone().add(new THREE.Vector3(0, 0.2, 0)), out), 0.9, 0.4, 0.4, 0.5);
      const pl = sink('plain', c);
      const tan = new THREE.Vector3(-out.z, 0, out.x);
      const hue = FLOWER_RGB[Math.floor(rnd() * 3)];
      for (let k = 0; k < 5; k++) {
        const p = c.clone().addScaledVector(tan, (k / 4 - 0.5) * 0.7).add(new THREE.Vector3(0, 0.48 + rnd() * 0.12, 0));
        pl.setColor(k % 2 ? 0x3f6a32 : hue);
        const g = new THREE.SphereGeometry(0.08 + rnd() * 0.04, 6, 4);
        pl.addGeometry(g, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z));
        g.dispose();
      }
      col.addBlocker({ kind: 'circle', x: c.x, z: c.z, r: 0.45, y0: y - 0.2, y1: y + 0.5, tag });
    }

    // --- benches against the trunk
    for (let i = 0; i < 2; i++) {
      const rc = tr + 0.75;
      const hw = 1.3 / rc;
      const a = pick(hw);
      if (a === null) continue;
      claim(a, hw);
      const tan = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      const c = P(a, rc, 0.42);
      const br = sink('branch', c);
      br.setColor(0.7, 0.6, 0.5);
      br.log(c.clone().addScaledVector(tan, -1.0), c.clone().addScaledVector(tan, 1.0), 0.2, 0.2, 7, true);
      for (const s of [-0.7, 0.7]) br.log(c.clone().addScaledVector(tan, s).add(new THREE.Vector3(0, -0.42, 0)), c.clone().addScaledVector(tan, s).add(new THREE.Vector3(0, -0.15, 0)), 0.12, 0.12, 5, false);
      col.addBlocker({ kind: 'box', cx: c.x, cz: c.z, hw: 1.05, hd: 0.25, rot: -a + Math.PI / 2, y0: y - 0.2, y1: y + 0.55, tag });
    }

    // --- ribbon bunting radiating from the bark to the rail (festive, reads from afar)
    const nb = [9, 8, 6][d];
    for (let i = 0; i < nb; i++) {
      const a = (i / nb) * Math.PI * 2 + d * 0.3;
      if (arcs.some(([a0, a1]) => inArc(a, a0 - 0.1, a1 + 0.1))) continue;
      const A = P(a, tr + 0.15, 6.2), B = P(a, r1 - 0.2, 1.25);
      const mid = A.clone().lerp(B, 0.5).add(new THREE.Vector3(0, -0.9, 0));
      const path = smoothPath([A, mid, B], 14);
      const cl = sink('cloth', mid);
      cl.setColor(0.85, 0.78, 0.62);
      cl.tube(path, () => 0.025, { radial: 3 });
      for (let k = 1; k < path.length - 1; k++) {
        cl.setColor(FLOWER_RGB[(k + i) % 4]);
        const dir = new THREE.Vector3().subVectors(path[k + 1], path[k - 1]).normalize();
        const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
        cl.box(frameMatrix(path[k].clone().add(new THREE.Vector3(0, -0.17, 0)), side), 0.22, 0.3, 0.01, 1);
      }
      if (i % 3 === 0) buildLantern(sink, mid.clone().add(new THREE.Vector3(0, -0.35, 0)), d === 1 ? 'amber' : 'moss', rnd, 0.8);
    }
  });
}
