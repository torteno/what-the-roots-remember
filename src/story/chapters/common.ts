// Shared chapter helpers: per-chapter world state, named places (anchors with fallbacks), step runner
// (so any chapter step can be jumped to for testing/checkpoints), and structural fallbacks.
import * as THREE from 'three';
import type { AdaptiveScoreState, AmbienceProfile } from '../../audio';
import { getEngine } from '../../core/engine';
import type { GRADES } from '../../core/postfx';
import { fade } from '../../ui/overlay';
import { ROUTES } from '../../world/hero/common/routes';
import { HOME_TREE, MOTHER_TREE, TO_HOME } from '../../world/layout';
import type { Story } from '../runtime';
import { worldCollision } from '../spaces';
import { saveStoryState, storyState } from '../state';
import { V3 } from '../util';

export interface WorldCfg {
  time: number;
  grade?: keyof typeof GRADES;
  corruption?: number;
  stars?: number;
  dust?: number;
  moss?: number;
  tree?: 'standing' | 'fallen';
  veins?: number;
  bloom?: number;
  damage?: number;
  props?: Record<string, number>;
  villagers?: boolean;
  ambience?: AmbienceProfile;
  score?: Partial<AdaptiveScoreState> | null;
}

const DEFAULT_PROPS: Record<string, number> = {
  curtains: 1,
  windowMoss: 1,
  deskFlower: 0.25,
  deskSilverFlower: 0,
  fallenBeam: 0,
  apparatus: 0,
  blueSeed: 0,
  violetBasket: 1,
  farmBeds: 0.3,
  caveDoorOutside: 0,
};

export function setupWorld(s: Story, c: WorldCfg) {
  const w = s.world;
  const post = getEngine().post;
  s.setTime(c.time, 0);
  post.setGrade(c.grade ?? 'day');
  s.setCorruption(c.corruption ?? 0, 0);
  w.setCanyonStars(c.stars ?? 0);
  w.setDust(c.dust ?? 0);
  w.setMossGlow(c.moss ?? 1);
  const mt = w.motherTree;
  try {
    if (c.tree === 'fallen') {
      mt.setCollapsed();
      worldCollision(w)?.setTagEnabled('motherTree', false);
    } else {
      if (mt.collapseProgress > 0) mt.reset();
      worldCollision(w)?.setTagEnabled('motherTree', true);
    }
    mt.setVeins(c.veins ?? 0);
    mt.setBloom(c.bloom ?? 0);
    mt.setDamage(c.damage ?? 0);
  } catch (e) {
    console.warn('[story] mother tree setup', e);
  }
  const props = { ...DEFAULT_PROPS, ...(c.props ?? {}) };
  for (const [k, v] of Object.entries(props)) void s.prop(k, v, 0);
  w.setAmbientVillagers(c.villagers ?? true);
  if (c.ambience) s.ambience(c.ambience, 2);
  if (c.score !== undefined) s.score(c.score, 3);
  // the scene may have changed (the fallen tree, props shown or hidden): top up the camera geometry index
  void s.prepareCameraBVH();
}

/** Named places, resolved from world anchors (hero content may refine them) with layout fallbacks. */
export function places(s: Story) {
  const A = (n: string, f?: THREE.Vector3) => s.A(n, f);
  const spawn = A('playerSpawn');
  const window = A('homeWindow');
  const desk = A('homeDeskTop', s.propPos('deskFlower', A('homeDesk')));
  const towardTrunk = V3(HOME_TREE.pos.x - desk.x, 0, HOME_TREE.pos.z - desk.z).normalize();
  // the spot the narrator stands at the desk (between the desk and the trunk)
  const deskStand = A('homeDeskStand', desk.clone().addScaledVector(towardTrunk, 0.95));
  deskStand.y = HOME_TREE.homePlatformY;
  const homeDoor = A('homeDoor', V3(HOME_TREE.pos.x - TO_HOME.x * 5 + 2.6, HOME_TREE.homePlatformY, HOME_TREE.pos.z - TO_HOME.z * 5 - 1.4));
  const mtRoots = A('apparatusSpot', s.propPos('apparatus', V3(TO_HOME.x * 15.5, 0, TO_HOME.z * 15.5)));
  return {
    spawn,
    window,
    desk,
    deskStand,
    homeDoor,
    stairsBase: A('homeStairsBase'),
    stairsTop: A('homeStairsTop', V3(HOME_TREE.pos.x + 7, HOME_TREE.homePlatformY, HOME_TREE.pos.z + 2)),
    gatherers: A('flowerGatherers'),
    shrine: A('offeringShrine'),
    healers: A('healersArgument'),
    healersHut: A('healersHut'),
    beam: s.propPos('fallenBeam', A('fallenBeam')),
    knee: A('scrapedKnee'),
    farms: A('farms'),
    pathStart: A('canyonPathStart'),
    overlook: A('canyonOverlook'),
    cascadeTop: A('cascadeTop'),
    canyonFloor: A('canyonFloor'),
    caveEntrance: A('caveEntrance'),
    motherTree: A('motherTree'),
    mtRoots,
    mtStairsBase: A('motherTreeStairsBase', V3(TO_HOME.x * 18, 0, TO_HOME.z * 18)),
    homeTree: A('homeTree'),
    windowView: A('homeWindowView', window),
    windowOutside: A('homeWindowOutside', window),
    doorInside: A('homeDoorInside', homeDoor),
    bed: A('homeBed', spawn),
    elderDesk: A('npcElderDesk', deskStand),
    gatherer1: A('npcGatherer1', V3(12.4, 0.4, 10.4)),
    gatherer2: A('npcGatherer2', V3(11.7, 0.3, 13.4)),
    gatherer3: A('npcGatherer3', V3(8.6, 0.4, 13.7)),
    shrineFront: A('shrineFront', V3(-5.6, 0.5, 12.8)),
    shrineChild: A('npcShrineChild', V3(-4.8, 0.6, 13.2)),
    healerA: A('npcHealerA', V3(25.3, 0, 25.4)),
    healerB: A('npcHealerB', V3(23.1, 0, 27.6)),
    healersTable: A('healersTable', V3(24.8, 0, 27.2)),
    builder1: A('npcBuilder1', V3(49.6, 0, -25.3)),
    builder2: A('npcBuilder2', V3(45.3, 0, -26.8)),
    builder3: A('npcBuilder3', V3(44.6, 0, -18.8)),
    beamView: A('fallenBeamView', V3(49.9, 1.7, -31.2)),
    villMother: A('npcMother', V3(-19.2, 0, 39.6)),
    villChild: A('npcChild', V3(-20.5, 0, 40.3)),
    elderFarms: A('npcElderFarms', V3(-3.6, 0, -56.9)),
    farmsGather: A('farmsGather', V3(-8.2, 0, -46.8)),
    crier: A('crierSpot', V3(26, 0, -4)),
    apparatusStand: A('apparatusStand', mtRoots),
    pressRoot: A('flowerPressRoot', mtRoots),
    seedCrack: A('seedCrack', V3(-11.4, 0.5, 10.8)),
    seedKneel: A('seedKneel', V3(-12.2, 0.4, 11.5)),
    mtStairsTop: A('motherTreeStairsTop', V3(-8.5, 14, -18.7)),
    mtLowerDeck: A('motherTreeLowerDeck', V3(-5.8, 14, -12.9)),
    mtMiddleDeck: A('motherTreeMiddleDeck', V3(-7.4, 32, 10.2)),
    mtHighDeck: A('motherTreeHighestDeck', V3(-10.5, 58, 1.3)),
    mtTop: A('motherTreeTop', V3(-10.8, 58, 6.3)),
    walkwayStart: A('walkwayStart', V3(-12.1, 58, 7)),
    walkwayEnd: A('walkwayEnd', V3(-24.2, 58, 14)),
    leapLanding: A('leapLanding', V3(-29.8, 54, 17.2)),
    caveDoor: A('caveDoorFront', V3(183.3, -82.7, -61)),
    caveCarvings: A('caveCarvings', V3(185, -82.7, -64.5)),
    cascadeBottom: A('cascadeBottom', V3(157.5, -95.4, -55)),
    villageView: A('villageView', V3(-58, 30, 62)),
    mtBaseView: A('motherTreeBaseView', V3(-34, 3, 30)),
  };
}
export type Places = ReturnType<typeof places>;

/** Run chapter steps in order; when a start step is given, earlier steps only apply their end state. */
export class Steps {
  private reached: boolean;
  constructor(
    private s: Story,
    private start?: string | null,
  ) {
    this.reached = !start;
  }
  async run(id: string, fn: () => Promise<void>, endState?: () => void) {
    if (!this.reached && id === this.start) {
      this.reached = true;
      // jumped straight here: the chapter's own fade-in lives in a skipped step
      void fade.to(0, 900);
      this.s.setControl(true);
    }
    if (!this.reached) {
      endState?.();
      return;
    }
    storyState.step = id;
    saveStoryState();
    await fn();
  }
  /** true once the requested start step has been reached (for conditional set-up) */
  get live() {
    return this.reached;
  }
}

/** fade in from black (DOM fade) if currently black */
export async function fadeIn(ms = 1200) {
  await fade.to(0, ms);
}
export async function fadeOut(ms = 900) {
  await fade.to(1, ms);
}

/** ground height at a point (walkables included), fallback to terrain */
export function groundY(s: Story, p: THREE.Vector3, from = p.y + 2) {
  const g = s.space.groundAt(p.x, from, p.z, 0.5);
  return g ?? s.world.heightAt(p.x, p.z);
}

/** a point on the ground near p (y snapped) */
export function onGround(s: Story, p: THREE.Vector3) {
  const v = p.clone();
  v.y = groundY(s, v, v.y + 1.5);
  return v;
}

/** Is there any walkable route down from the Home Tree platform? (stairs built by the hero content) */
export function homeHasStairs(s: Story) {
  const c = HOME_TREE.pos;
  for (let y = 4; y < HOME_TREE.homePlatformY - 3; y += 4)
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 10)
      for (const r of [HOME_TREE.radiusAt(y) + 1.2, HOME_TREE.radiusAt(y) + 2.4, HOME_TREE.radiusAt(y) + 3.6]) {
        const x = c.x + Math.cos(a) * r,
          z = c.z + Math.sin(a) * r;
        const g = s.space.groundAt(x, y + 0.5, z, 0.8);
        if (g !== null && g > s.world.heightAt(x, z) + 1.5 && g < HOME_TREE.homePlatformY - 1) return true;
      }
  return false;
}

/** Is there a walkable route up the Mother Tree between ground and the first platform? */
export function motherHasStairs(s: Story) {
  for (let y = 3; y < MOTHER_TREE.platforms[0].y - 2; y += 3)
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 12)
      for (const dr of [1, 2.2, 3.4]) {
        const r = MOTHER_TREE.radiusAt(y) + dr;
        const x = Math.cos(a) * r,
          z = Math.sin(a) * r;
        const g = s.space.groundAt(x, y + 0.5, z, 0.8);
        if (g !== null && g > s.world.heightAt(x, z) + 1.5) return true;
      }
  return false;
}

/** yaw that faces from a to b */
export const face = (a: THREE.Vector3, b: THREE.Vector3) => Math.atan2(b.x - a.x, b.z - a.z);

/** offset a point by (dx, dz) and snap to ground */
export function near(s: Story, p: THREE.Vector3, dx: number, dz: number) {
  return onGround(s, V3(p.x + dx, p.y, p.z + dz));
}

/** is a point free of blockers (a capsule of radius r would not be pushed)? */
export function isFree(s: Story, p: THREE.Vector3, r = 0.45) {
  const q = p.clone();
  s.space.collide(q, r, q.y);
  return q.distanceToSquared(p) < 0.0025;
}

/** n reachable "farm bed" work spots: free ground right at the edge of the beds around the farms anchor,
 *  nearest to `from` first (the beds themselves are blockers, so the anchor's centre can't be stood on) */
export function farmSpots(s: Story, P: Places, n: number, from?: THREE.Vector3) {
  const c = onGround(s, P.farmsGather);
  const cands: THREE.Vector3[] = [];
  for (let ring = 2.5; ring < 13; ring += 0.75)
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 16) {
      const p = onGround(s, V3(c.x + Math.cos(a) * ring, c.y, c.z + Math.sin(a) * ring));
      if (Math.abs(p.y - c.y) > 0.8 || !isFree(s, p)) continue;
      const inward = V3(c.x - p.x, 0, c.z - p.z).normalize().multiplyScalar(1.1).add(p);
      if (isFree(s, inward)) continue; // not at a bed edge
      cands.push(p);
    }
  const ref = from ?? c;
  cands.sort((a, b) => a.distanceToSquared(ref) - b.distanceToSquared(ref));
  const out: THREE.Vector3[] = [];
  for (const p of cands) if (out.length < n && out.every((o) => o.distanceTo(p) > 3.2)) out.push(p);
  while (out.length < n) out.push(c.clone().add(V3(0, 0, 8 + out.length * 3)));
  return out;
}

/**
 * Leave the Home Tree: waypoints through the door to the top of the spiral stairs, then (no dead walking) a wide
 * shot of the Home Tree while the narrator descends; control returns at the foot of the stairs.
 */
export async function descendHomeTree(s: Story, P: Places, o: { objective: string; narration?: string; faceTo?: THREE.Vector3 }) {
  await s.goTo(P.stairsTop, { radius: 2.6, objective: o.objective, label: 'Stairs', via: levelPath(s, s.player.pos, P.stairsTop)?.slice(0, -1) ?? [P.doorInside, P.homeDoor], travel: P.stairsTop, helpAfter: 30 });
  s.objective(null);
  s.setControl(false);
  const base = onGround(s, near(s, P.stairsBase, 1.5, 1.5));
  await s.dir.cutscene(async () => {
    const ht = P.homeTree;
    const out = V3(ht.x + 18, 9, ht.z + 22);
    out.y = Math.max(out.y, s.world.heightAt(out.x, out.z) + 3);
    s.dir.cut({ pos: out, look: V3(ht.x, 14, ht.z), fov: 50 });
    s.player.teleport(base, face(base, o.faceTo ?? P.healers), false);
    void s.dir.move({ pos: out.clone().add(V3(-3, -4, 2)), look: V3(ht.x + 4, 6, ht.z + 2), fov: 46 }, 5.5, 'sine.inOut');
    if (o.narration) await s.dir.narrate(o.narration, Math.max(3.2, o.narration.length * 0.055));
    else await s.dir.wait(3);
  }, { blendBack: 1.4 });
  s.setControl(true);
}

/** A walkable route across one level (a deck, a floor) from `from` to `to`: A* over a 0.5 m grid of standable,
 *  unobstructed cells, string-pulled to a few waypoints (the goal included). null if there is no way across. */
export function levelPath(s: Story, from: THREE.Vector3, to: THREE.Vector3, pad = 10): THREE.Vector3[] | null {
  const C = 0.5,
    y = to.y;
  const x0 = Math.min(from.x, to.x) - pad,
    z0 = Math.min(from.z, to.z) - pad;
  const W = Math.ceil((Math.max(from.x, to.x) + pad - x0) / C),
    H = Math.ceil((Math.max(from.z, to.z) + pad - z0) / C);
  if (W * H > 40000) return null;
  const memo = new Int8Array(W * H); // 0 unknown, 1 ok, 2 blocked
  const gy = new Float32Array(W * H);
  const ok = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= W || j >= H) return false;
    const k = j * W + i;
    if (!memo[k]) {
      const x = x0 + i * C,
        z = z0 + j * C;
      const g = s.space.groundAt(x, y + 1, z, 1.5);
      const good = g !== null && Math.abs(g - y) < 1.2 && isFree(s, V3(x, g, z), 0.3);
      memo[k] = good ? 1 : 2;
      gy[k] = g ?? y;
    }
    return memo[k] === 1;
  };
  const cell = (p: THREE.Vector3) => [Math.round((p.x - x0) / C), Math.round((p.z - z0) / C)] as const;
  const snap = (p: THREE.Vector3) => {
    const [ci, cj] = cell(p);
    for (let r = 0; r <= 4; r++)
      for (let dj = -r; dj <= r; dj++)
        for (let di = -r; di <= r; di++) if (Math.max(Math.abs(di), Math.abs(dj)) === r && ok(ci + di, cj + dj)) return [ci + di, cj + dj] as const;
    return null;
  };
  const a = snap(from),
    b = snap(to);
  if (!a || !b) return null;
  const goal = b[1] * W + b[0];
  const gS = new Float32Array(W * H).fill(Infinity);
  const prev = new Int32Array(W * H).fill(-1);
  const h = (k: number) => Math.hypot((k % W) - b[0], Math.floor(k / W) - b[1]);
  const open: number[] = [a[1] * W + a[0]];
  gS[open[0]] = 0;
  const fS = new Map<number, number>([[open[0], h(open[0])]]);
  let found = false,
    guard = 0;
  while (open.length && guard++ < 30000) {
    let bi = 0;
    for (let q = 1; q < open.length; q++) if (fS.get(open[q])! < fS.get(open[bi])!) bi = q;
    const k = open[bi];
    open[bi] = open[open.length - 1];
    open.pop();
    if (k === goal) {
      found = true;
      break;
    }
    const i = k % W,
      j = Math.floor(k / W);
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        if (!ok(i + di, j + dj)) continue;
        if (di && dj && (!ok(i + di, j) || !ok(i, j + dj))) continue; // no corner cutting
        const n = (j + dj) * W + i + di;
        const g = gS[k] + (di && dj ? 1.4142 : 1);
        if (g < gS[n]) {
          if (gS[n] === Infinity) open.push(n);
          gS[n] = g;
          prev[n] = k;
          fS.set(n, g + h(n));
        }
      }
  }
  if (!found) return null;
  const chain: number[] = [];
  for (let k = goal; k !== -1; k = prev[k]) chain.push(k);
  chain.reverse();
  const pt = (k: number) => V3(x0 + (k % W) * C, gy[k], z0 + Math.floor(k / W) * C);
  // string-pull: keep only the corners needed to stay on walkable cells
  const clear = (ka: number, kb: number) => {
    const pa = pt(ka),
      pb = pt(kb);
    const n = Math.ceil(pa.distanceTo(pb) / 0.2);
    for (let t = 1; t < n; t++) {
      const q = pa.clone().lerp(pb, t / n);
      const [ci, cj] = cell(q);
      if (!ok(ci, cj)) return false;
    }
    return true;
  };
  const out: THREE.Vector3[] = [];
  let cur = 0;
  while (cur < chain.length - 1) {
    let nx = cur + 1;
    for (let t = chain.length - 1; t > cur + 1; t--)
      if (clear(chain[cur], chain[t])) {
        nx = t;
        break;
      }
    out.push(pt(chain[nx]));
    cur = nx;
  }
  if (out.length) out[out.length - 1] = to.clone();
  return out;
}

/** The world's own recorded walk route `name` (stairs, decks, bridges), cut from the point nearest `from` to the
 *  point nearest `to` and thinned to roughly one waypoint every `spacing` metres. null when the route isn't there. */
export function worldRoute(name: string, from: THREE.Vector3, to?: THREE.Vector3, spacing = 3): THREE.Vector3[] | null {
  const R = (ROUTES as Record<string, THREE.Vector3[] | undefined>)[name];
  if (!R || R.length < 2) return null;
  const nearest = (q: THREE.Vector3, lo = 0) => {
    let bi = lo,
      bd = Infinity;
    for (let i = lo; i < R.length; i++) {
      const d = R[i].distanceToSquared(q);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    }
    return bi;
  };
  const i0 = nearest(from);
  const i1 = to ? nearest(to, i0) : R.length - 1;
  const out: THREE.Vector3[] = [];
  let acc = 0;
  for (let i = i0 + 1; i <= i1; i++) {
    acc += R[i].distanceTo(R[i - 1]);
    if (acc >= spacing || i === i1) {
      out.push(R[i].clone());
      acc = 0;
    }
  }
  return out.length ? out : null;
}

/** A camera position looking at `look` from roughly `dir` (horizontal) at distance `dist` and height `up`, with a
 *  clear line of sight through the real geometry. Tries the authored angle first, then swings left/right and comes
 *  closer. Falls back to the authored spot (clearShot will pull it in) when nothing is clear or the BVH isn't ready. */
export function openShot(s: Story, look: THREE.Vector3, dir: THREE.Vector3, dist: number, up = 0): THREE.Vector3 {
  const d0 = V3(dir.x, 0, dir.z).normalize();
  const at = (yaw: number, r: number) => {
    const c = Math.cos(yaw),
      sn = Math.sin(yaw);
    return look.clone().add(V3(d0.x * c - d0.z * sn, 0, d0.x * sn + d0.z * c).multiplyScalar(r)).add(V3(0, up, 0));
  };
  const bvh = s.camBVH;
  if (!bvh) return at(0, dist);
  for (const r of [dist, dist * 0.8, dist * 0.62])
    for (const yaw of [0, 0.3, -0.3, 0.55, -0.55]) {
      const p = at(yaw, r);
      const ty = s.space.terrainAt(p.x, p.z);
      if (ty !== null && p.y < ty + 0.5) continue;
      const v = p.clone().sub(look);
      const len = v.length();
      if (!bvh.ray(look, v.divideScalar(len), len + 0.4, 0.3)) return p;
    }
  return at(0, dist);
}
