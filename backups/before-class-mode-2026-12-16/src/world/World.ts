// WORLD ASSEMBLY — environment (terrain, sky & time of day, atmosphere, shadows, forest,
// undergrowth, canyon water, cave entrance, canyon stars, particles, shake) + hero content.
// Keeps `createWorld()` and the World interface (types.ts) stable.
import * as THREE from 'three';
import { getEngine } from '../core/engine';
import { bus } from '../core/events';
import { clamp, damp } from '../core/math';
import { CollisionWorld } from './collision';
import { ANCHORS, heightAt } from './layout';
import { U } from './uniforms';
import { buildHero, type HeroContent } from './hero';
import type { CaveWorld, PropHandle, World } from './types';
import { installFogPatch, setFogLayers, setFogSun } from './env/fogPatch';
import { createSkyState, evaluateSky, type SkyState } from './env/timeOfDay';
import { Sky } from './env/sky';
import { buildPathNetwork, type PathNetwork } from './env/paths';
import { buildTerrain, CAVE_DOOR, groundHeight } from './env/terrain';
import { ShadowRig } from './env/shadows';
import { Forest } from './env/forest/forest';
import { Undergrowth } from './env/forest/undergrowth';
import { buildRiverRocks, CanyonWater } from './env/water';
import { buildCaveDoorOutside } from './env/canyon/caveDoor';
import { buildCanyonStars } from './env/canyon/canyonStars';
import { AmbientParticles, BurstPool, type BurstKind } from './env/particles';
import { CameraShake } from './env/shake';
import { E } from './env/envUniforms';
import { EnvCaveWorld } from './cave/CaveWorld';
import { buildHeroFallback } from './env/heroFallback';
import { sanitizeNormals } from './env/sanitize';

// Must run before any fogged material compiles (every world material shares this atmosphere).
installFogPatch();

/** global light calibration (AgX tone mapping in post) */
const SUN_SCALE = 1.0;
// corruption tints (applied in applySky)
const COLD_LIGHT = new THREE.Color(0xdde8ff);
const COLD_SKY = new THREE.Color(0.31, 0.33, 0.36);
const COLD_FOG = new THREE.Color(0x9aa6b4);
const HEMI_SCALE = 1.15;
const DUST_COLOR = new THREE.Color(0x8a7d6c);



class EnvWorld implements World {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(55, 1, 0.1, 3000);
  sun = new THREE.DirectionalLight(0xffe2b8, 2.2);
  hemi = new THREE.HemisphereLight(0xbcd4ff, 0x2a2018, 0.9);
  collision = new CollisionWorld();
  anchors: Record<string, THREE.Vector3> = { ...ANCHORS } as any;
  props: Record<string, PropHandle> = {};
  cave: CaveWorld = new EnvCaveWorld();
  /** village path polylines (for NPC wandering / cinematics) */
  paths!: PathNetwork;
  /** the canyon river + waterfall: disturb / heightAt / flowAt / depthAt / track (see env/water) */
  water!: CanyonWater;

  private hero!: HeroContent;
  private sky!: Sky;
  private skyState: SkyState = createSkyState();
  private shadows!: ShadowRig;
  private forest!: Forest;
  private undergrowth!: Undergrowth;
  private ambient!: AmbientParticles;
  private bursts!: BurstPool;
  private stars!: ReturnType<typeof buildCanyonStars>;
  private shaker = new CameraShake();
  private hour = 7;
  private timeAnim: { from: number; to: number; t: number; dur: number } | null = null;
  private fogMult = 1;
  private fogAnim: { from: number; to: number; t: number; dur: number } | null = null;
  private fogTmp = new THREE.Color();
  private tmpV = new THREE.Vector3();

  get timeOfDay() {
    return ((this.hour % 24) + 24) % 24;
  }
  get motherTree() {
    return this.hero.motherTree;
  }

  async build(onProgress?: (p: number, label: string) => void) {
    const engine = getEngine();
    const q = engine.quality;
    const yieldFrame = () => new Promise((r) => setTimeout(r, 0));
    this.camera.far = Math.max(q.drawDistance, 1600);
    this.camera.position.set(40, 30, 70);
    this.camera.lookAt(0, 20, 0);
    // walkable ground = the rendered terrain (river channel floored for wading); equals heightAt
    // everywhere except the canyon floor's river channel and banks
    this.collision.terrain = groundHeight;

    // ---- lights + sky
    this.scene.fog = new THREE.FogExp2(0x8fa9c4, 0.0025);
    this.scene.add(this.hemi);
    this.sun.name = 'sun';
    this.scene.add(this.sun, this.sun.target);
    this.shadows = new ShadowRig(this.sun, q);
    this.sky = new Sky();
    this.scene.add(this.sky.dome, this.sky.sun);
    engine.post.setGodRaysSource(this.sky.sun);

    onProgress?.(0.04, 'Tracing the old paths');
    await yieldFrame();
    this.paths = buildPathNetwork();
    this.collision.terrainMaterial = (x, z, y) => {
      if (y < -8) return 'stone';
      if (this.paths.pathAt(x, z) > 0.3) return 'dirt';
      return Math.hypot(x, z) > 70 ? 'moss' : 'dirt';
    };

    onProgress?.(0.08, 'Shaping the canyon');
    await yieldFrame();
    const terrain = buildTerrain(q, this.paths);
    this.scene.add(terrain.group);

    onProgress?.(0.22, 'Raising the Mother Tree');
    await yieldFrame();
    // hero content samples the real ground (identical to heightAt except on the canyon floor)
    const heroCtx = { scene: this.scene, quality: q, collision: this.collision, heightAt: groundHeight };
    const skipHero = new URLSearchParams(location.search).has('nohero');
    try {
      this.hero = skipHero ? buildHeroFallback(heroCtx) : await buildHero(heroCtx, (p, l) => onProgress?.(0.22 + p * 0.33, l));
    } catch (err) {
      // never let a hero-content failure stop the game from booting
      console.error('[world] hero content failed to build; using fallback', err);
      this.hero = buildHeroFallback(heroCtx);
    }
    // zero-length normals in any hero mesh would NaN the bloom chain and black out the frame
    const repaired = sanitizeNormals(this.scene);
    if (repaired.length) console.warn('[world] repaired zero/NaN normals in:', repaired.join(', '));
    Object.assign(this.anchors, this.hero.anchors);

    onProgress?.(0.56, 'Growing the giant sequoias');
    await yieldFrame();
    this.forest = new Forest(q, this.collision, this.paths);
    this.forest.build(engine.renderer);
    this.forest.registerCollision();
    this.scene.add(this.forest.group);

    onProgress?.(0.72, 'Unfurling ferns and moss');
    await yieldFrame();
    this.undergrowth = new Undergrowth(q, this.collision, this.paths);
    this.undergrowth.build();
    this.scene.add(this.undergrowth.group);

    onProgress?.(0.84, 'Filling the river');
    await yieldFrame();
    this.water = new CanyonWater(q, engine.renderer);
    this.scene.add(this.water.group);
    this.anchors.waterfallBase = this.water.waterfallBase;
    this.anchors.waterfallTop = this.water.waterfallTop;

    // the sealed cave entrance at the foot of the east wall (faces west, out of the wall)
    // (CAVE_DOOR: at the cliff foot; replaces the layout point, which sits ~13 m up the wall face)
    const ce = CAVE_DOOR.pos.clone();
    this.anchors.caveEntrance = ce;
    const door = buildCaveDoorOutside(ce, CAVE_DOOR.facing, this.collision);
    this.scene.add(door.group);
    this.anchors.caveDoorFront = door.front;
    this.anchors.caveCarvings = door.carvings;
    // the ford's stepping stones by the cave + boulders down the river (also obstacles in the flow)
    this.scene.add(buildRiverRocks(this.collision, q));

    onProgress?.(0.92, 'Waking the canyon stars');
    await yieldFrame();
    this.stars = buildCanyonStars(q);
    this.scene.add(this.stars.group);
    this.ambient = new AmbientParticles(q);
    this.bursts = new BurstPool(q);
    this.scene.add(this.ambient.points, this.bursts.points);

    this.props = { ...this.hero.props, caveDoorOutside: door.prop };

    bus.on('quality:changed', () => {
      const nq = getEngine().quality;
      this.shadows.setQuality(nq);
      this.forest.setShadows(nq.shadows);
      this.water.setQuality(nq);
    });
    this.setTimeOfDay(this.hour);
    this.applySky(0);
    onProgress?.(1, 'Ready');
  }




  // ------------------------------------------------------------------ per frame
  update(dt: number, t: number) {
    U.uTime.value = t;
    const eng = getEngine();
    const active = eng.scene === this.scene;
    const cam = active ? eng.camera : this.camera;

    if (this.timeAnim) {
      const a = this.timeAnim;
      a.t += dt;
      const k = clamp(a.t / a.dur);
      const e = k * k * (3 - 2 * k);
      this.hour = a.from + (a.to - a.from) * e;
      if (k >= 1) {
        this.hour = ((a.to % 24) + 24) % 24;
        this.timeAnim = null;
      }
    }
    if (this.fogAnim) {
      const a = this.fogAnim;
      a.t += dt;
      const k = clamp(a.t / a.dur);
      this.fogMult = a.from + (a.to - a.from) * k * k * (3 - 2 * k);
      if (k >= 1) this.fogAnim = null;
    }
    this.applySky(dt);

    cam.updateMatrixWorld();
    const cp = cam.getWorldPosition(this.tmpV);
    this.sky.follow(cp, this.skyState.sunDir);
    if (active) {
      this.applyFogLayers();
      eng.post.setGodRaysStrength(this.skyState.godRays * 0.55, 0.4);
    }
    if (this.sun.castShadow) {
      this.shadows.update(cam, this.skyState.lightDir);
      this.sun.shadow.updateMatrices(this.sun);
    } else {
      this.sun.position.copy(cp).addScaledVector(this.skyState.lightDir, 400);
      this.sun.target.position.copy(cp);
      this.sun.target.updateMatrixWorld();
    }
    this.forest.update(cam as THREE.PerspectiveCamera, this.sun.castShadow ? this.sun.shadow.camera : null);
    this.undergrowth.update(cam as THREE.PerspectiveCamera);
    const vh = eng.renderer.domElement.height;
    this.ambient.update(cam, vh, U.uCorruption.value);
    this.bursts.setViewportHeight(vh);
    this.stars.setViewportHeight(vh);
    if (active) this.water.update(dt, cam, vh);
    this.hero?.update(dt, t);
    if (active) this.shaker.apply(cam, dt);
  }

  private applySky(dt: number) {
    const s = evaluateSky(this.hour, this.skyState);
    // tungsten corruption drains the warmth out of the light: colder, paler, flatter
    const c = U.uCorruption.value;
    if (c > 0) {
      s.lightColor.lerp(COLD_LIGHT, c * 0.55);
      s.lightIntensity *= 1 - 0.22 * c;
      s.hemiSky.lerp(COLD_SKY.clone().multiplyScalar(s.hemiSky.r + s.hemiSky.g + s.hemiSky.b), c * 0.45);
      s.fogColor.lerp(COLD_FOG.clone().multiplyScalar(0.2 + 0.8 * s.daylight), c * 0.4);
    }
    this.sky.apply(s);
    this.sun.color.copy(s.lightColor);
    this.sun.intensity = s.lightIntensity * SUN_SCALE;
    this.hemi.color.copy(s.hemiSky);
    this.hemi.groundColor.copy(s.hemiGround);
    this.hemi.intensity = s.hemiIntensity * HEMI_SCALE;
    const dust = U.uDust.value;
    const fog = this.scene.fog as THREE.FogExp2;
    this.fogTmp.copy(s.fogColor).lerp(DUST_COLOR.clone().multiplyScalar(0.3 + 0.7 * s.daylight), dust * 0.65);
    fog.color.copy(this.fogTmp);
    fog.density = s.fogDensity * this.fogMult * (1 + dust * 2.2);
    U.uSunDir.value.copy(s.lightDir);
    U.uSunColor.value.copy(s.lightColor).multiplyScalar(s.lightIntensity / 3);
    U.uSkyColor.value.copy(s.hemiSky);
    U.uFogColor.value.copy(fog.color);
    U.uFogDensity.value = fog.density;
    U.uDaylight.value = s.daylight;
    E.uSunLight.value.copy(s.lightColor).multiplyScalar(s.lightIntensity * SUN_SCALE);
    E.uHemiSky.value.copy(s.hemiSky).multiplyScalar(s.hemiIntensity * HEMI_SCALE);
    E.uHemiGround.value.copy(s.hemiGround).multiplyScalar(s.hemiIntensity * HEMI_SCALE);
    E.uGlow.value.copy(s.glow);
    E.uZenith.value.copy(s.zenith);
    E.uHorizon.value.copy(s.horizon);
    void dt;
  }

  private applyFogLayers() {
    const s = this.skyState;
    setFogLayers({
      heightFalloff: 0.018,
      baseY: 0,
      mistDensity: 0.0015 * s.mist * this.fogMult,
      mistFalloff: 0.08,
      mistBaseY: -95,
      nearClear: 6,
      maxOpacity: 1,
      floorY: -28,
    });
    setFogSun(s.sunDir, s.glow, 0.75 * Math.max(0.15, 1 - s.stars), 9);
  }

  attach() {
    const engine = getEngine();
    engine.setView(this.scene, this.camera);
    const offA = engine.onUpdate(() => this.shaker.restore(), -1000);
    const offB = engine.onUpdate((dt, t) => this.update(dt, t), 50);
    return () => {
      offA();
      offB();
      this.shaker.restore();
    };
  }

  // ------------------------------------------------------------------ time & atmosphere
  setTimeOfDay(hours: number, seconds = 0) {
    const cur = this.timeOfDay;
    if (!seconds || seconds <= 0) {
      this.timeAnim = null;
      this.hour = ((hours % 24) + 24) % 24;
      return;
    }
    // move forward in time (wrapping through midnight); small rewinds go backward
    let delta = (((hours - cur) % 24) + 24) % 24;
    if (delta > 18) delta -= 24;
    this.timeAnim = { from: cur, to: cur + delta, t: 0, dur: seconds };
  }
  setFog(mult: number, seconds = 0) {
    if (!seconds) {
      this.fogMult = mult;
      this.fogAnim = null;
    } else this.fogAnim = { from: this.fogMult, to: mult, t: 0, dur: seconds };
  }

  // ------------------------------------------------------------------ queries
  heightAt(x: number, z: number) {
    return groundHeight(x, z);
  }
  groundAt(x: number, y: number, z: number, stepUp?: number) {
    return this.collision.groundAt(x, y, z, stepUp);
  }
  collide(p: THREE.Vector3, r: number, y?: number) {
    this.collision.collide(p, r, y);
  }

  // ------------------------------------------------------------------ hero passthrough
  createCharacter(o: Parameters<HeroContent['createCharacter']>[0]) {
    const rig = this.hero.createCharacter(o);
    this.water?.track(rig.object); // wading wakes for everyone who walks into the river
    return rig;
  }
  createFlower(kind: 'violet' | 'red' | 'blue' | 'silver') {
    return this.hero.createFlower(kind);
  }
  setAmbientVillagers(v: boolean) {
    this.hero.setAmbientVillagers(v);
  }

  // ------------------------------------------------------------------ effects
  setCorruption(c: number) {
    U.uCorruption.value = clamp(c);
    this.sky?.setCorruption(U.uCorruption.value);
  }
  setCanyonStars(s: number) {
    U.uCanyonStars.value = clamp(s);
  }
  setMossGlow(g: number) {
    U.uMossGlow.value = Math.max(0, g);
  }
  setDust(d: number) {
    U.uDust.value = clamp(d);
  }
  burst(kind: BurstKind, at: THREE.Vector3, count = 40, color?: THREE.ColorRepresentation) {
    this.bursts?.burst(kind, at, count, color);
  }
  shake(intensity: number, duration = 0.6) {
    this.shaker.shake(intensity, duration);
  }
}

// keep `damp` import used for future smoothing helpers
void damp;

let _world: World | null = null;
let _building: Promise<World> | null = null;
/** Build (once) and return the shared world. */
export function createWorld(onProgress?: (p: number, label: string) => void): Promise<World> {
  if (_world) return Promise.resolve(_world);
  if (_building) return _building;
  _building = (async () => {
    const w = new EnvWorld();
    await w.build(onProgress);
    _world = w;
    (window as any).__world = w;
    return w;
  })();
  return _building;
}
