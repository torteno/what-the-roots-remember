// HERO CONTENT — the hand-crafted heart of the world, placed per src/world/layout.ts:
//   Mother Tree (+ full MotherTreeHandle: veins, leaves, bloom, damage, shudder, collapse, fallen state)
//   Home Tree + the protagonist's house (interior, window, desk, props)
//   lower village (huts, fire pits, farms, shrine, healers, fallen beam, clutter, ambient villagers)
//   upper village (village sequoias, platforms, branch bridges)
//   canyon (homes in the west wall, cascading bridges, rope bridges)
// World.ts calls buildHero(ctx) once and merges `anchors` + `props`.
import * as THREE from 'three';
import type { QualitySettings } from '../../core/quality';
import { getEngine } from '../../core/engine';
import type { CollisionWorld } from '../collision';
import type { CharacterOptions, CharacterRig, MotherTreeHandle, PropHandle } from '../types';
import { U } from '../uniforms';
import { createCharacter, createAmbientCrowd, type AmbientCrowd } from './characters';
import { Buckets } from './common/buckets';
import { heroMaterials } from './common/materials';
import { LightPool } from './common/lights';
import { clumpGeometry, clumpMesh, type Clump } from './trees/foliage';
import { createMotherTree } from './motherTree';
import { plugRootPockets } from './motherTree/rootPlugs';
import { buildHomeTree } from './home/homeTree';
import { buildHuts, placeHuts } from './village/huts';
import { buildClutter, buildFallenBeam, buildFarms, buildFirePits, buildHealers, buildRootProps, buildShrine } from './village/setPieces';
import { buildVillageTrees } from './village/villageTrees';
import { buildCanyon } from './canyon';
import { createFlower } from './flowers';
import { ROUTES } from './common/routes';
import { PATHS } from './heroLayout';
import { ANCHORS } from '../layout';

export interface HeroContext {
  scene: THREE.Scene;
  quality: QualitySettings;
  collision: CollisionWorld;
  /** terrain height */
  heightAt: (x: number, z: number) => number;
}

export interface HeroContent {
  motherTree: MotherTreeHandle;
  createCharacter(opts: CharacterOptions): CharacterRig;
  createFlower(kind: 'violet' | 'red' | 'blue' | 'silver'): THREE.Object3D;
  setAmbientVillagers(visible: boolean): void;
  update(dt: number, t: number): void;
  /** extra named anchors discovered while building (doors, stair tops, NPC spots...) */
  anchors: Record<string, THREE.Vector3>;
  /** animated story props (see PropHandle docs in ../types.ts) */
  props: Record<string, PropHandle>;
  /** (optional, hero extension) the static hero group, ambient crowd and debug counts */
  debug?: { crowd: AmbientCrowd | null; lights: number; drawGroups: number };
}

/** yield to the browser so the loading bar can paint between build stages */
const tick = () =>
  new Promise<void>((r) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(r, 0));
    else setTimeout(r, 0);
  });
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * Compile all materials currently in the scene with the renderer state the post chain renders with
 * (a non-XR render target → linear output, no tone mapping), so the programs match the real frames.
 * Waits (yielding frames) up to ~8 s; anything unfinished simply completes on first use.
 */
async function precompileShaders(scene: THREE.Scene, onWait: (k: number) => void) {
  let r: THREE.WebGLRenderer, cam: THREE.Camera;
  try {
    const eng = getEngine();
    r = eng.renderer;
    cam = eng.camera;
  } catch {
    return;
  }
  if (!r || !cam || typeof r.compileAsync !== 'function') return;
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  const prev = r.getRenderTarget();
  let done = false;
  try {
    r.setRenderTarget(rt);
    r.compileAsync(scene, cam).then(
      () => (done = true),
      () => (done = true),
    );
  } catch (e) {
    console.warn('[hero] shader precompile skipped', e);
    done = true;
  } finally {
    r.setRenderTarget(prev);
  }
  const t0 = now();
  while (!done && now() - t0 < 8000) {
    onWait(Math.min(1, (now() - t0) / 4000));
    await tick();
  }
  rt.dispose();
}

export async function buildHero(ctx: HeroContext, onProgress?: (p: number, label: string) => void): Promise<HeroContent> {
  const q = ctx.quality;
  const mats = heroMaterials(q.shaderDetail);
  const lightCount = q.level === 'low' ? 1 : q.level === 'medium' ? 2 : q.level === 'high' ? 4 : 5;
  const lights = new LightPool(ctx.scene, lightCount);
  const anchors: Record<string, THREE.Vector3> = {};
  const props: Record<string, PropHandle> = {};
  // incremental build: report progress + yield a frame between stages; log each stage's cost
  const times: string[] = [];
  let tStage = now();
  const stage = async (p: number, label: string) => {
    const t = now();
    times.push(`${Math.round(t - tStage)}`);
    onProgress?.(p, label);
    await tick();
    tStage = now();
  };
  const t0 = now();

  await stage(0.02, 'Raising the Mother Tree');
  const mt = createMotherTree(ctx, mats);
  Object.assign(anchors, mt.build.anchors);
  mt.build.lanterns.forEach((l, i) => {
    if (i % 3) return;
    const half = mt.build.halves[l.half];
    const local = l.pos.clone();
    const pos = new THREE.Vector3();
    lights.add({ pos, color: l.kind === 'moss' ? new THREE.Color(0.45, 1, 0.9) : new THREE.Color(1, 0.65, 0.35), intensity: 1.8, distance: 8, enabled: () => (half.updateWorldMatrix(true, false), pos.copy(local).applyMatrix4(half.matrixWorld), true) });
  });

  await stage(0.35, 'Growing the Home Tree');
  const bk = new Buckets();
  const clumps: Clump[] = [];
  const home = buildHomeTree(ctx, bk, mats, clumps, lights);
  Object.assign(anchors, home.anchors);
  Object.assign(props, home.props);

  await stage(0.48, 'Weaving the village');
  const vt = buildVillageTrees(ctx, bk, mats, clumps, lights, home.deckPoint);
  Object.assign(anchors, vt.anchors);
  await stage(0.58, 'Building the huts');
  const hutCount = q.density < 0.5 ? 28 : 36;
  const huts = placeHuts(ctx, mt.build.roots, hutCount, []);
  const hutSys = buildHuts(ctx, bk, mats, huts, lights);
  await stage(0.66, 'Kindling the fire pits');
  buildFirePits(ctx, bk, lights);
  const farms = buildFarms(ctx, bk);
  props.farmBeds = farms.prop;
  Object.assign(anchors, farms.anchors);
  const shrine = buildShrine(ctx, bk, lights);
  anchors.shrineFront = shrine.shrineFront;
  anchors.npcShrineChild = shrine.npcShrineChild;
  const healers = buildHealers(ctx, bk, lights);
  props.violetBasket = healers.prop;
  Object.assign(anchors, healers.anchors);
  const beam = buildFallenBeam(ctx, bk, mats);
  props.fallenBeam = beam.prop;
  Object.assign(anchors, beam.anchors);
  const rootProps = buildRootProps(ctx, mt.build);
  Object.assign(props, rootProps.props);
  Object.assign(anchors, rootProps.anchors);
  buildClutter(ctx, bk, huts);
  // close the dead-end wedges between the Mother Tree's roots, except where something is meant to be reached
  {
    const knots = new Buckets();
    const keep = Object.values(anchors).filter((a) => a && a.y < 4 && Math.hypot(a.x, a.z) < 30 && Math.hypot(a.x, a.z) > 12);
    plugRootPockets(knots.sink, ctx.collision, mt.build.roots, mt.build.rootBlockers, ctx.heightAt, [...keep, ANCHORS.flowerGatherers, ANCHORS.offeringShrine], 3, 'motherTreeRootPlug');
    knots.flush(mt.build.stump, mats, { barkMat: mt.build.barkMat, name: 'mt-root-knots' });
  }

  await stage(0.75, 'Carving homes into the canyon');
  const canyon = buildCanyon(ctx, bk, lights);
  Object.assign(anchors, canyon.anchors);

  // ---- flush all static hero geometry (one mesh per material) + one instanced crown for secondary trees
  await stage(0.84, 'Lighting the lanterns');
  const staticGroup = new THREE.Group();
  staticGroup.name = 'hero-static';
  bk.flush(staticGroup, mats, { name: 'hero' });
  await stage(0.93, 'Leafing the crowns');
  const crowns = clumpMesh(clumpGeometry(q.density >= 0.9 ? 28 : q.density >= 0.6 ? 22 : 16, 21), mats.foliage, clumps, q.shadows);
  crowns.name = 'hero-secondary-crowns';
  staticGroup.add(crowns);
  ctx.scene.add(staticGroup);

  // ---- impact hooks: crush huts, snap Mother-Tree bridges
  const bridges = [...home.bridges, ...vt.bridges];
  mt.onImpact.push((instant) => {
    hutSys.crush(instant);
    bridges.forEach((b) => b.snap(instant));
  });
  mt.onReset.push(() => {
    hutSys.reset();
    bridges.forEach((b) => b.reset());
  });

  // ---- ambient villagers
  let crowd: AmbientCrowd | null = null;
  try {
    const count = Math.round(14 * Math.max(0.35, Math.min(1.4, q.density)));
    const paths = PATHS.map((p) => p.map((v) => new THREE.Vector3(v.x, ctx.heightAt(v.x, v.z), v.z)));
    crowd = createAmbientCrowd({ scene: ctx.scene, collision: ctx.collision, heightAt: ctx.heightAt, quality: q, count, paths });
  } catch (e) {
    console.warn('[hero] ambient crowd failed', e);
  }

  // ---- extra anchors (story / cinematic helpers)
  anchors.npcMother = new THREE.Vector3(ANCHORS.scrapedKnee.x + 0.8, ANCHORS.scrapedKnee.y, ANCHORS.scrapedKnee.z - 0.4);
  anchors.npcChild = new THREE.Vector3(ANCHORS.scrapedKnee.x - 0.5, ANCHORS.scrapedKnee.y, ANCHORS.scrapedKnee.z + 0.3);
  anchors.crierSpot = new THREE.Vector3(26, ctx.heightAt(26, -4), -4);
  anchors.villageView = new THREE.Vector3(-58, 30, 62);
  anchors.motherTreeBaseView = new THREE.Vector3(-34, 3, 30);

  (globalThis as unknown as { __heroRoutes?: typeof ROUTES }).__heroRoutes = ROUTES;
  // compile every shader now, in parallel and without freezing the page (KHR_parallel_shader_compile),
  // instead of stalling the first rendered frame for seconds on integrated GPUs
  await stage(0.95, 'Teaching the bark to glow');
  await precompileShaders(ctx.scene, (k) => onProgress?.(0.95 + 0.045 * k, 'Teaching the bark to glow'));
  times.push(`${Math.round(now() - tStage)}`);
  console.info(`[timing] hero build ${Math.round(now() - t0)} ms (stages: ${times.slice(1).join(' / ')})`);
  onProgress?.(1, 'The roots remember');
  let corr = -1;
  return {
    motherTree: mt.handle,
    createCharacter: (opts: CharacterOptions): CharacterRig => createCharacter(opts),
    createFlower: (kind) => createFlower(kind),
    setAmbientVillagers: (v: boolean) => crowd?.setVisible(v),
    update(dt: number, t: number) {
      let cam: THREE.Camera | null = null;
      try {
        cam = getEngine().camera;
      } catch {
        cam = null;
      }
      mt.update(dt, t, cam);
      hutSys.update(dt);
      for (const b of bridges) b.update(dt);
      lights.update(t, cam);
      crowd?.update(dt, t);
      if (crowd?.setCorruption && corr !== U.uCorruption.value) {
        corr = U.uCorruption.value;
        crowd.setCorruption(corr);
      }
    },
    anchors,
    props,
    debug: { crowd, lights: lightCount, drawGroups: staticGroup.children.length },
  };
}
