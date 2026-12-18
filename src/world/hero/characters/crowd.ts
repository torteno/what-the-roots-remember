// Ambient village crowd: wanderers, chatting groups, fire-pit sitters, basket carriers and children
// running in circles. Cheap per frame; animation LOD by camera distance.
import * as THREE from 'three';
import { getEngine } from '../../../core/engine';
import { Rng } from '../../../core/math';
import { ANCHORS, HOME_TREE } from '../../layout';
import type { CharacterKind } from '../../types';
import { Rig } from './rig';
import type { AmbientCrowd, AmbientCrowdContext } from './index';

type Role = 'wander' | 'chat' | 'fire' | 'carry' | 'kid';

interface Agent {
  rig: Rig;
  role: Role;
  pos: THREE.Vector3;
  heading: number;
  speed: number;
  walkSpeed: number;
  target: THREE.Vector3;
  timer: number;
  moving: boolean;
  centre: THREE.Vector3;
  angle: number;
  radius: number;
  dir: number;
  path: THREE.Vector3[] | null;
  pathI: number;
  adoptAt: number;
  glow: number;
  acc: number;
  group: Agent[] | null;
  speaker: boolean;
}

const STORY_SPOTS = [
  ANCHORS.flowerGatherers, ANCHORS.offeringShrine, ANCHORS.healersArgument, ANCHORS.healersHut,
  ANCHORS.fallenBeam, ANCHORS.scrapedKnee, ANCHORS.homeStairsBase,
];
const SILVER = new THREE.Color(0xdcefff);

export function buildAmbientCrowd(ctx: AmbientCrowdContext): AmbientCrowd {
  const group = new THREE.Group();
  group.name = 'ambientCrowd';
  ctx.scene.add(group);
  const rng = new Rng(4242);
  const agents: Agent[] = [];
  const n = Math.max(0, Math.floor(ctx.count));
  const castShadows = ctx.quality.shadows && ctx.quality.level !== 'low';
  const detail = ctx.quality.level === 'low' ? 0.7 : 0.85;

  const groundY = (x: number, y: number, z: number) => ctx.collision.groundAt(x, y + 0.3, z, 0.6) ?? ctx.heightAt(x, z);
  const okPoint = (x: number, z: number, clear = 4) => {
    const r = Math.hypot(x, z);
    if (r < 21 || r > 72) return false;
    if (Math.hypot(x - HOME_TREE.pos.x, z - HOME_TREE.pos.z) < 12) return false;
    for (const s of STORY_SPOTS) if (Math.hypot(x - s.x, z - s.z) < 6) return false;
    for (const f of ANCHORS.firePits) if (Math.hypot(x - f.x, z - f.z) < clear) return false;
    return true;
  };
  const randomPoint = (out = new THREE.Vector3()) => {
    for (let i = 0; i < 40; i++) {
      const r = 25 + rng.next() * 45, a = rng.next() * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (okPoint(x, z)) return out.set(x, ctx.heightAt(x, z), z);
    }
    return out.set(40, ctx.heightAt(40, 0), 0);
  };

  const spawn = (kind: CharacterKind, role: Role, pos: THREE.Vector3): Agent => {
    const rig = new Rig({ kind, seed: 100 + rng.int(0, 13) }, detail);
    rig.mesh.castShadow = castShadows;
    group.add(rig.object);
    const a: Agent = {
      rig, role, pos: pos.clone(), heading: rng.range(0, Math.PI * 2), speed: 0,
      walkSpeed: kind === 'elder' ? rng.range(0.8, 1.0) : rng.range(1.1, 1.45),
      target: pos.clone(), timer: rng.range(0, 4), moving: false, centre: pos.clone(), angle: 0, radius: 0, dir: 1,
      path: null, pathI: 0, adoptAt: rng.range(0.08, 0.85), glow: 0, acc: rng.next() * 0.1, group: null, speaker: false,
    };
    agents.push(a);
    return a;
  };

  // ---- roles
  let left = n;
  const take = (k: number) => {
    const t = Math.min(left, k);
    left -= t;
    return t;
  };
  // fire sitters
  const perFire = n >= 18 ? 3 : n >= 9 ? 2 : n >= 4 ? 1 : 0;
  for (const f of ANCHORS.firePits) {
    const k = take(perFire);
    const a0 = rng.range(0, Math.PI * 2);
    for (let i = 0; i < k; i++) {
      const ang = a0 + (i / Math.max(k, 3)) * Math.PI * 2 + rng.range(-0.2, 0.2);
      const p = new THREE.Vector3(f.x + Math.sin(ang) * 1.9, 0, f.z + Math.cos(ang) * 1.9);
      p.y = groundY(p.x, f.y, p.z);
      const a = spawn(rng.pick(['villager', 'villager', 'elder', 'healer', 'builder', 'gatherer'] as CharacterKind[]), 'fire', p);
      a.centre.copy(f);
      a.heading = Math.atan2(f.x - p.x, f.z - p.z);
      a.rig.setPose('sit');
      a.rig.setSitHeight(0);
    }
  }
  // chat groups
  const groups = n >= 22 ? 3 : n >= 12 ? 2 : n >= 7 ? 1 : 0;
  for (let gI = 0; gI < groups; gI++) {
    const k = take(rng.int(2, 4));
    if (k < 2) break;
    const c = randomPoint();
    const members: Agent[] = [];
    for (let i = 0; i < k; i++) {
      const ang = (i / k) * Math.PI * 2 + rng.range(-0.25, 0.25);
      const rad = rng.range(0.85, 1.1);
      const p = new THREE.Vector3(c.x + Math.sin(ang) * rad, 0, c.z + Math.cos(ang) * rad);
      p.y = groundY(p.x, c.y, p.z);
      const a = spawn(rng.pick(['villager', 'villager', 'healer', 'builder', 'gatherer', 'elder'] as CharacterKind[]), 'chat', p);
      a.centre.copy(c);
      a.heading = Math.atan2(c.x - p.x, c.z - p.z);
      a.group = members;
      members.push(a);
    }
  }
  // children playing in circles
  const kids = take(Math.round(n * 0.2));
  let playCentre = randomPoint();
  for (let i = 0; i < kids; i++) {
    if (i % 3 === 0 && i > 0) playCentre = randomPoint();
    const a = spawn('child', 'kid', playCentre);
    a.centre.copy(playCentre);
    a.radius = rng.range(2.2, 4);
    a.angle = rng.range(0, Math.PI * 2);
    a.dir = rng.chance(0.5) ? 1 : -1;
    a.walkSpeed = rng.range(2.6, 3.6);
    a.timer = rng.range(4, 12);
  }
  // basket carriers (farms ⇄ gatherers' roots)
  const carriers = take(n >= 10 ? 2 : n >= 6 ? 1 : 0);
  for (let i = 0; i < carriers; i++) {
    const p = randomPoint();
    const a = spawn('gatherer', 'carry', p);
    a.target.copy(i % 2 ? ANCHORS.farms : ANCHORS.healersHut);
    a.moving = true;
  }
  // everybody else wanders
  while (left > 0) {
    take(1);
    const p = randomPoint();
    const kind = rng.pick(['villager', 'villager', 'villager', 'gatherer', 'healer', 'builder', 'builder', 'elder'] as CharacterKind[]);
    const a = spawn(kind, 'wander', p);
    if (ctx.paths.length) {
      a.path = rng.pick(ctx.paths);
      a.pathI = rng.int(0, a.path.length - 1);
      a.pos.copy(a.path[a.pathI]);
      a.dir = rng.chance(0.5) ? 1 : -1;
    }
    a.target.copy(a.pos);
  }
  for (const a of agents) {
    a.pos.y = groundY(a.pos.x, a.pos.y, a.pos.z);
    a.rig.object.position.copy(a.pos);
    a.rig.object.rotation.y = a.heading;
  }

  // ---- behaviour
  const tmp = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  let frame = 0;
  let corruption = 0;

  const steer = (a: Agent, dt: number, tx: number, tz: number, speed: number, arrive = 0.6) => {
    const dx = tx - a.pos.x, dz = tz - a.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < arrive) return true;
    const want = Math.atan2(dx, dz);
    let dh = want - a.heading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    a.heading += Math.max(-3 * dt, Math.min(3 * dt, dh));
    const sp = speed * (Math.abs(dh) > 1.2 ? 0.4 : 1) * Math.min(1, d / 1.5 + 0.3);
    a.speed += (sp - a.speed) * (1 - Math.exp(-4 * dt));
    a.pos.x += Math.sin(a.heading) * a.speed * dt;
    a.pos.z += Math.cos(a.heading) * a.speed * dt;
    return false;
  };
  const faceTo = (a: Agent, dt: number, x: number, z: number) => {
    const want = Math.atan2(x - a.pos.x, z - a.pos.z);
    let dh = want - a.heading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    a.heading += dh * (1 - Math.exp(-3 * dt));
  };
  const brake = (a: Agent, dt: number) => {
    a.speed *= Math.exp(-6 * dt);
    if (a.speed < 0.02) a.speed = 0;
  };

  function behave(a: Agent, dt: number) {
    a.timer -= dt;
    switch (a.role) {
      case 'fire': {
        brake(a, dt);
        if (a.timer <= 0) {
          a.timer = rng.range(3, 8);
          a.rig.lookAt(rng.chance(0.5) ? tmp.copy(a.centre).setY(a.centre.y + 0.3) : null);
        }
        break;
      }
      case 'chat': {
        brake(a, dt);
        faceTo(a, dt, a.centre.x, a.centre.z);
        if (a.timer <= 0 && a.group) {
          a.timer = rng.range(2.5, 6);
          const chatty = 1 - corruption * 0.6;
          // one speaker at a time
          const g = a.group;
          if (g[0] === a) {
            const sp = rng.pick(g);
            for (const m of g) {
              m.speaker = m === sp && rng.chance(chatty);
              m.rig.setPose(m.speaker ? 'argue' : corruption > 0.5 && rng.chance(0.25) ? 'cheer' : 'idle');
            }
          }
          const sp = g.find((m) => m.speaker) ?? g[(g.indexOf(a) + 1) % g.length];
          a.rig.lookAt(sp === a ? tmp.copy(g[(g.indexOf(a) + 1) % g.length].pos).setY(sp.pos.y + 1.55) : tmp.copy(sp.pos).setY(sp.pos.y + 1.55));
        }
        break;
      }
      case 'kid': {
        if (a.timer <= 0) {
          if (a.moving) {
            a.moving = false;
            a.timer = rng.range(1.5, 3);
            a.rig.setPose(rng.chance(0.6) ? 'cheer' : 'idle');
          } else {
            a.moving = true;
            a.timer = rng.range(6, 14);
            a.rig.setPose('run');
            if (rng.chance(0.3)) a.dir *= -1;
          }
        }
        if (a.moving) {
          const w = (a.walkSpeed / a.radius) * a.dir;
          a.angle += w * dt;
          const tx = a.centre.x + Math.sin(a.angle + 0.5 * a.dir) * a.radius;
          const tz = a.centre.z + Math.cos(a.angle + 0.5 * a.dir) * a.radius;
          steer(a, dt, tx, tz, a.walkSpeed, 0.05);
        } else brake(a, dt);
        break;
      }
      case 'carry':
      case 'wander': {
        if (a.moving) {
          a.rig.setPose(a.role === 'carry' ? 'carry' : 'walk');
          if (steer(a, dt, a.target.x, a.target.z, a.walkSpeed, a.role === 'carry' ? 3 : 0.8)) {
            a.moving = false;
            a.timer = a.role === 'carry' ? rng.range(3, 6) : rng.range(2, 7);
            if (a.role !== 'carry') a.rig.setPose('idle');
          }
        } else {
          brake(a, dt);
          if (a.timer <= 0) {
            a.moving = true;
            if (a.role === 'carry') {
              const atFarm = a.pos.distanceTo(ANCHORS.farms) < 8;
              a.target.copy(atFarm ? (rng.chance(0.5) ? ANCHORS.healersHut : ANCHORS.flowerGatherers) : ANCHORS.farms);
              if (!atFarm) a.target.x += rng.range(-4, 4);
            } else if (a.path) {
              a.pathI += a.dir;
              if (a.pathI < 0 || a.pathI >= a.path.length) {
                a.dir *= -1;
                a.pathI = Math.max(0, Math.min(a.path.length - 1, a.pathI + 2 * a.dir));
              }
              a.target.copy(a.path[a.pathI]);
            } else {
              // short hops around the clearing
              for (let i = 0; i < 10; i++) {
                const ang = a.heading + rng.range(-1.6, 1.6);
                const d = rng.range(6, 18);
                const x = a.pos.x + Math.sin(ang) * d, z = a.pos.z + Math.cos(ang) * d;
                if (okPoint(x, z, 3)) {
                  a.target.set(x, 0, z);
                  break;
                }
                if (i === 9) randomPoint(a.target);
              }
            }
          }
        }
        break;
      }
    }
  }

  function update(dt: number, _t: number) {
    if (!group.visible || agents.length === 0) return;
    frame++;
    const cam = getEngine().camera;
    cam.getWorldPosition(camPos);
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      behave(a, dt);
      if (a.speed > 0.01) {
        // keep out of the Mother Tree roots and solid blockers; light separation
        const r = Math.hypot(a.pos.x, a.pos.z);
        if (r < 19) {
          a.pos.x *= 19 / r;
          a.pos.z *= 19 / r;
        }
        ctx.collision.collide(a.pos, 0.32, a.pos.y);
        for (let j = 0; j < agents.length; j++) {
          if (j === i) continue;
          const b = agents[j];
          const dx = a.pos.x - b.pos.x, dz = a.pos.z - b.pos.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < 0.55 && d2 > 1e-6) {
            const d = Math.sqrt(d2);
            a.pos.x += (dx / d) * (0.74 - d) * 0.5;
            a.pos.z += (dz / d) * (0.74 - d) * 0.5;
          }
        }
        a.pos.y = groundY(a.pos.x, a.pos.y, a.pos.z);
      }
      const o = a.rig.object;
      o.position.copy(a.pos);
      o.rotation.y = a.heading;
      // LOD
      const dist = camPos.distanceTo(a.pos);
      o.visible = dist < 230;
      a.acc += dt;
      const every = dist < 32 ? 1 : dist < 70 ? 2 : dist < 140 ? 4 : 0;
      if (every && (frame + i) % every === 0) {
        a.rig.update(a.acc, a.speed);
        a.acc = 0;
      } else if (!every) a.acc = Math.min(a.acc, 0.5);
    }
  }

  function setCorruption(c: number) {
    corruption = c;
    for (const a of agents) {
      const g = Math.max(0, Math.min(1, (c - a.adoptAt) / 0.15)) * 0.85;
      if (Math.abs(g - a.glow) > 0.005) {
        a.glow = g;
        a.rig.setGlow(g, SILVER);
      }
    }
  }

  return {
    group,
    update,
    setVisible(v: boolean) {
      group.visible = v;
    },
    setCorruption,
  };
}
