// THE EASTERN CAVES (Chapter II interior): a separate scene. Entry tunnel behind the sealed door
// with ancestral carvings, a winding descending passage, a grotto with a bubbling sulphur pool,
// stalactites/stalagmites, bioluminescent fungi, dripping water, and a chamber of cold silver
// tungsten veins that can be mined. Collision: custom walkable floor + wall segment blockers.
// The story adds its own lantern PointLight.
import * as THREE from 'three';
import { getEngine } from '../../core/engine';
import { mulberry32 } from '../../core/math';
import { CollisionWorld } from '../collision';
import type { CaveWorld } from '../types';
import { U } from '../uniforms';
import { setFogLayers, setFogSun } from '../env/fogPatch';
import { getNoiseTexture, getSoftSprite } from '../env/textures';
import { buildSealStones, createCarvingMaterial, createStoneMaterial, type SealDoor } from '../env/canyon/caveDoor';
import { buildCaveMesh, caveFloorAt, sampleCave, type CaveSample } from './caveGeometry';

const NO_FOG_LAYERS = { heightFalloff: 0, baseY: 0, mistDensity: 0, mistFalloff: 0, mistBaseY: 0, nearClear: 0, maxOpacity: 1 };
const UP = new THREE.Vector3(0, 1, 0);
const BLACK = new THREE.Color(0, 0, 0);

function caveRockMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.FrontSide });
  const uniforms = { tNoise: { value: getNoiseTexture() }, uTime: U.uTime };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFloor; varying float vFloor; varying vec3 vCP; varying vec3 vCN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvFloor = aFloor; vCP = (modelMatrix * vec4(transformed,1.0)).xyz; vCN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFloor; varying vec3 vCP; varying vec3 vCN; uniform sampler2D tNoise; uniform float uTime;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 bw = pow(abs(vCN), vec3(4.0)); bw /= dot(bw, vec3(1.0));
        vec4 t = texture(tNoise, vCP.zy * 0.22) * bw.x + texture(tNoise, vCP.xz * 0.22) * bw.y + texture(tNoise, vCP.xy * 0.22) * bw.z;
        vec4 f = texture(tNoise, vCP.zy * 0.9) * bw.x + texture(tNoise, vCP.xz * 0.9) * bw.y + texture(tNoise, vCP.xy * 0.9) * bw.z;
        float band = texture(tNoise, vec2(vCP.y * 0.09 + t.r * 0.3, 0.3)).g;
        vec3 rc = mix(vec3(0.12, 0.11, 0.1), vec3(0.26, 0.24, 0.21), band);
        rc = mix(rc, vec3(0.3, 0.27, 0.18), smoothstep(0.65, 0.85, t.g) * 0.5); // sulphur staining
        rc *= 0.65 + 0.5 * f.a;
        rc *= 1.0 - smoothstep(0.6, 0.9, t.b) * 0.5 * smoothstep(0.4, 0.62, t.g); // fissures, not paving
        float puddle = vFloor * smoothstep(0.55, 0.7, t.r);
        rc = mix(rc, rc * 0.45, puddle);
        diffuseColor.rgb = rc;
        float caveRough = mix(0.88, 0.25, max(puddle, vFloor * 0.3 + smoothstep(0.7, 0.9, f.g) * 0.4));`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = caveRough;');
  };
  mat.customProgramCacheKey = () => 'wtr-caverock';
  return mat;
}

function crystalMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xcfe6f5, roughness: 0.18, metalness: 0.85, emissive: 0x000000 });
  const uniforms = { uTime: U.uTime, uMined: { value: 0 } };
  (mat.userData as any).uniforms = uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vXP;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvec4 xp = vec4(transformed,1.0);\n#ifdef USE_INSTANCING\nxp = instanceMatrix * xp;\n#endif\nvXP = (modelMatrix * xp).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vXP; uniform float uTime, uMined;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float sh1 = 0.55 + 0.45 * sin(uTime * 2.3 + vXP.y * 3.0 + vXP.x * 2.0);
        float sh2 = pow(max(0.0, sin(uTime * 0.9 + dot(vXP, vec3(1.7, 2.3, 1.1)))), 12.0);
        totalEmissiveRadiance += vec3(0.55, 0.85, 1.0) * (0.9 * sh1 + 2.5 * sh2) * (1.0 - uMined);`,
      );
  };
  mat.customProgramCacheKey = () => 'wtr-crystal';
  return mat;
}

/** elongated crystal shard (hexagonal bipyramid) */
function shardGeometry() {
  const g = new THREE.CylinderGeometry(0.0, 0.12, 0.7, 6, 1);
  g.translate(0, 0.35, 0);
  const b = new THREE.CylinderGeometry(0.12, 0.05, 0.18, 6, 1);
  b.translate(0, -0.09, 0);
  const pos = [...(g.toNonIndexed().attributes.position.array as Float32Array), ...(b.toNonIndexed().attributes.position.array as Float32Array)];
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.computeVertexNormals();
  return out;
}

interface Vein {
  position: THREE.Vector3;
  mined: boolean;
  mesh: THREE.Object3D;
  light: THREE.PointLight | null;
  mat: THREE.MeshStandardMaterial;
  fade: number;
  target: number;
}

export class EnvCaveWorld implements CaveWorld {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.05, 400);
  collision = new CollisionWorld();
  anchors: Record<string, THREE.Vector3> = {};
  veins: Vein[] = [];
  private built = false;
  private samples: CaveSample[] = [];
  private door: SealDoor | null = null;
  private doorBlocker: ReturnType<CollisionWorld['addBlocker']> | null = null;
  private poolLights: THREE.PointLight[] = [];
  private poolMat: THREE.ShaderMaterial | null = null;

  async build() {
    if (this.built) return;
    this.built = true;
    const q = getEngine().quality;
    const scene = this.scene;
    scene.fog = new THREE.FogExp2(0x060d0e, 0.032);
    scene.background = new THREE.Color(0x010203);
    // faint cold fill so the rock always reads, even far from the glowing things
    scene.add(new THREE.HemisphereLight(0x5f8a92, 0x2a2018, 2.0));
    this.samples = sampleCave(150);
    const S = this.samples;
    const rock = caveRockMaterial();
    const tunnel = new THREE.Mesh(buildCaveMesh(S, q.level === 'low' ? 20 : 30), rock);
    tunnel.receiveShadow = true;
    tunnel.name = 'caveTunnel';
    scene.add(tunnel);

    // ---- collision: custom floor + wall segments
    this.collision.terrain = null;
    this.collision.addWalkable({ kind: 'custom', minX: -40, maxX: 40, minZ: -100, maxZ: 6, material: 'stone', heightAt: (x, z) => caveFloorAt(S, x, z) });
    for (let i = 0; i < S.length - 1; i += 2) {
      const a = S[i], b = S[Math.min(S.length - 1, i + 2)];
      for (const sgn of [-1, 1]) {
        const wa = a.p.clone().addScaledVector(a.side, sgn * (a.rx * 0.8 - 0.1));
        const wb = b.p.clone().addScaledVector(b.side, sgn * (b.rx * 0.8 - 0.1));
        this.collision.addBlocker({ kind: 'segment', ax: wa.x, az: wa.z, bx: wb.x, bz: wb.z, r: 0.25, y0: -60, y1: 20 });
      }
    }
    const end = S[S.length - 3];
    this.collision.addBlocker({ kind: 'segment', ax: end.p.x - end.side.x * end.rx, az: end.p.z - end.side.z * end.rx, bx: end.p.x + end.side.x * end.rx, bz: end.p.z + end.side.z * end.rx, r: 0.4, y0: -60, y1: 20 });
    const floorP = (s: number, lat = 0) => {
      const i = Math.round(s * (S.length - 1));
      const sm = S[i];
      return sm.p.clone().addScaledVector(sm.side, lat).setY(sm.p.y - sm.floor);
    };

    // ---- the sealed door (inside face) + carvings in the entry tunnel
    const stone = createStoneMaterial(0x8a847c);
    const W = 2.6, H = 3.4;
    const doorGroup = new THREE.Group();
    const d0 = floorP(0.012);
    doorGroup.position.copy(d0);
    doorGroup.rotation.y = Math.PI; // front faces -z (into the cave)
    this.door = buildSealStones(W, H, stone, 4);
    doorGroup.add(this.door.group);
    // light leaking through the cracks around the seal (warm canyon daylight)
    const leak = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.3, H + 0.3), new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.0 }));
    leak.position.set(0, H / 2, 0.6);
    leak.name = 'daylight';
    doorGroup.add(leak);
    scene.add(doorGroup);
    this.doorBlocker = this.collision.addBlocker({ kind: 'segment', ax: d0.x - 2, az: d0.z, bx: d0.x + 2, bz: d0.z, r: 0.5, y0: -5, y1: 5, tag: 'caveSeal' });
    // carvings on the left wall of the entry tunnel
    const cs = S[Math.round(0.08 * (S.length - 1))];
    const carv = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.05), createCarvingMaterial(0, 1));
    carv.position.copy(cs.p).addScaledVector(cs.side, -(cs.rx * 0.78)).setY(cs.p.y - cs.floor + 1.6);
    carv.lookAt(carv.position.clone().add(cs.side));
    scene.add(carv);
    const carvLight = new THREE.PointLight(0x9fdcff, 1.6, 8, 2);
    carvLight.position.copy(carv.position).addScaledVector(cs.side, 1.2);
    scene.add(carvLight);

    // ---- stalactites / stalagmites
    const rnd = mulberry32(42);
    const cone = new THREE.ConeGeometry(0.35, 1, 6, 3);
    const cp = cone.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cp.count; i++) cp.setX(i, cp.getX(i) * (1 + Math.sin(cp.getY(i) * 9) * 0.15));
    cone.computeVertexNormals();
    const mats: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4();
    const up = new THREE.Vector3();
    for (let i = 0; i < 260; i++) {
      const s = 0.03 + rnd() * 0.94;
      const sm = S[Math.round(s * (S.length - 1))];
      up.crossVectors(sm.side, sm.t).normalize();
      if (up.y < 0) up.negate();
      const lat = (rnd() - 0.5) * 1.6 * sm.rx;
      const hang = rnd() < 0.62;
      const len = 0.4 + Math.pow(rnd(), 2) * (sm.ry > 4 ? 4 : 1.6);
      const ceilY = sm.ry * Math.sqrt(Math.max(0, 1 - (lat / sm.rx) ** 2)) * 0.9;
      const p = sm.p.clone().addScaledVector(sm.side, lat);
      if (hang) {
        p.addScaledVector(up, ceilY);
        m.compose(p.addScaledVector(up, -len / 2 + 0.1), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI), new THREE.Vector3(0.5 + len * 0.25, len, 0.5 + len * 0.25));
      } else {
        if (Math.abs(lat) < sm.rx * 0.5) continue; // keep the walkway clear
        p.y = sm.p.y - sm.floor;
        m.compose(p.setY(p.y + len / 2 - 0.05), new THREE.Quaternion(), new THREE.Vector3(0.6 + len * 0.3, len, 0.6 + len * 0.3));
      }
      mats.push(m.clone());
    }
    const stal = new THREE.InstancedMesh(cone, rock, mats.length);
    mats.forEach((mm, i) => stal.setMatrixAt(i, mm));
    stal.receiveShadow = true;
    // stalactites have no aFloor attribute; give them one
    cone.setAttribute('aFloor', new THREE.Float32BufferAttribute(new Float32Array(cp.count), 1));
    scene.add(stal);

    // ---- bioluminescent fungi clusters along the walls
    const capG = new THREE.SphereGeometry(0.1, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    capG.scale(1, 0.5, 1);
    const fungMat = new THREE.MeshStandardMaterial({ color: 0x9ff0e0, emissive: 0x2fbfae, emissiveIntensity: 0.75, roughness: 0.5 });
    const fungi: THREE.Matrix4[] = [];
    let s = 0.5;
    for (let i = 0; i < 420; i++) {
      // clusters: a new site every ~6 caps, the rest crowd around it
      if (i % 6 === 0) s = 0.04 + rnd() * 0.93;
      else s = Math.min(0.97, Math.max(0.04, s + (rnd() - 0.5) * 0.004));
      const sm = S[Math.round(s * (S.length - 1))];
      const sgn = rnd() < 0.5 ? -1 : 1;
      const lat = sgn * sm.rx * (0.72 + rnd() * 0.08);
      const p = sm.p.clone().addScaledVector(sm.side, lat).setY(sm.p.y - sm.floor + rnd() * 1.6);
      const sc = 0.35 + rnd() * rnd() * 1.3;
      m.compose(p, new THREE.Quaternion().setFromAxisAngle(sm.t, -sgn * (0.6 + rnd() * 0.6)), new THREE.Vector3(sc, sc, sc));
      fungi.push(m.clone());
    }
    const fung = new THREE.InstancedMesh(capG, fungMat, fungi.length);
    fungi.forEach((mm, i) => fung.setMatrixAt(i, mm));
    scene.add(fung);
    for (const s of [0.22, 0.38, 0.66]) {
      const l = new THREE.PointLight(0x3ce0c8, 3.5, 11, 2);
      l.position.copy(floorP(s, 1.2)).add(new THREE.Vector3(0, 1.2, 0));
      scene.add(l);
    }

    // ---- sulphur pools (grotto + chamber)
    this.poolMat = new THREE.ShaderMaterial({
      uniforms: { tNoise: { value: getNoiseTexture() }, uTime: U.uTime },
      vertexShader: `varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vP,1.0);} `,
      fragmentShader: `uniform sampler2D tNoise; uniform float uTime; varying vec2 vUv; varying vec3 vP;
        void main(){ vec2 p = vUv*2.0-1.0; float r = length(p); if (r>1.0) discard;
          float n = texture2D(tNoise, vP.xz*0.35 + vec2(uTime*0.03, uTime*0.02)).r;
          float n2 = texture2D(tNoise, vP.xz*0.9 - vec2(uTime*0.05, 0.0)).a;
          float bub = smoothstep(0.86, 0.95, texture2D(tNoise, vP.xz*1.6 + vec2(0.0, uTime*0.12)).b);
          vec3 c = mix(vec3(0.9,0.62,0.06), vec3(1.0,0.9,0.35), n*0.6+n2*0.4) * (1.4 + bub*2.5);
          float edge = smoothstep(1.0, 0.75, r);
          gl_FragColor = vec4(mix(vec3(0.18,0.12,0.02), c, edge), 1.0); }`,
    });
    const pools = [floorP(0.5, 2.2), floorP(0.9, -3.5)];
    pools.forEach((pp, i) => {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(i === 0 ? 2.4 : 3.2, 32), this.poolMat!);
      disc.rotation.x = -Math.PI / 2;
      disc.position.copy(pp).add(new THREE.Vector3(0, 0.04, 0));
      scene.add(disc);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(i === 0 ? 2.45 : 3.25, 0.25, 6, 32), rock);
      rim.geometry.setAttribute('aFloor', new THREE.Float32BufferAttribute(new Float32Array(rim.geometry.attributes.position.count).fill(1), 1));
      rim.rotation.x = -Math.PI / 2;
      rim.position.copy(disc.position);
      scene.add(rim);
      const l = new THREE.PointLight(0xffb030, 3.2, 14, 2);
      l.position.copy(pp).add(new THREE.Vector3(0, 1.1, 0));
      scene.add(l);
      this.poolLights.push(l);
      this.collision.addBlocker({ kind: 'circle', x: pp.x, z: pp.z, r: i === 0 ? 2.2 : 3.0, y0: -60, y1: 20, tag: 'sulfur' });
    });
    scene.add(this.steam(pools, q.particles));
    scene.add(this.drips(S, q.particles));

    // ---- tungsten veins (4 in the chamber, 1 in the grotto)
    const shard = shardGeometry();
    const veinSpots: [number, number, number][] = [
      [0.47, -1, 1.2],
      [0.86, 1, 1.0],
      [0.9, -1, 1.6],
      [0.93, 1, 2.2],
      [0.955, -1, 1.1],
    ];
    veinSpots.forEach(([s, sgn, hgt], vi) => {
      const sm = S[Math.round(s * (S.length - 1))];
      const g = new THREE.Group();
      const mat = crystalMaterial();
      const base = sm.p.clone().addScaledVector(sm.side, sgn * sm.rx * 0.74).setY(sm.p.y - sm.floor + hgt);
      g.position.copy(base);
      const n = 14;
      const im = new THREE.InstancedMesh(shard, mat, n);
      const r2 = mulberry32(100 + vi);
      const out = sm.side.clone().multiplyScalar(-sgn);
      for (let k = 0; k < n; k++) {
        const dir = out.clone().add(new THREE.Vector3((r2() - 0.5) * 1.4, (r2() - 0.3) * 1.2, (r2() - 0.5) * 1.4)).normalize();
        const off = new THREE.Vector3((r2() - 0.5) * 1.6, (r2() - 0.5) * 1.4, (r2() - 0.5) * 1.6);
        const sc = 0.6 + r2() * 1.4;
        m.compose(off, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir), new THREE.Vector3(sc, sc * (1 + r2()), sc));
        im.setMatrixAt(k, m);
      }
      g.add(im);
      // glowing vein streaks running through the rock around the cluster
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k < 6; k++) pts.push(new THREE.Vector3((r2() - 0.5) * 0.6, (k - 2.5) * 0.9, (r2() - 0.5) * 0.6).addScaledVector(out, -0.25));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.05, 4), mat);
      tube.lookAt(out);
      g.add(tube);
      scene.add(g);
      const light = q.level === 'low' ? null : new THREE.PointLight(0xa5e8ff, 1.6, 8, 2);
      if (light) {
        light.position.copy(base).addScaledVector(out, 1.2);
        scene.add(light);
      }
      this.veins.push({ position: base.clone(), mined: false, mesh: g, light, mat, fade: 0, target: 0 });
    });
    // a cold key light over the chamber
    const chamberLight = new THREE.PointLight(0x8fd8ff, 4, 30, 1.6);
    chamberLight.position.copy(floorP(0.9)).add(new THREE.Vector3(0, 6, 0));
    scene.add(chamberLight);

    // ---- anchors
    this.anchors.entrance = floorP(0.04);
    this.anchors.sealDoor = d0.clone();
    this.anchors.carvings = carv.position.clone().addScaledVector(cs.side, 1.6).setY(cs.p.y - cs.floor);
    this.anchors.sulfurPool = pools[0].clone().addScaledVector(S[Math.round(0.5 * (S.length - 1))].side, -3);
    this.anchors.veinChamber = floorP(0.9);
    this.anchors.exit = floorP(0.04);
    this.camera.position.copy(this.anchors.entrance).add(new THREE.Vector3(0, 1.6, 0));
    this.camera.lookAt(floorP(0.12).add(new THREE.Vector3(0, 1.4, 0)));
  }

  private steam(pools: THREE.Vector3[], k: number) {
    const n = Math.floor(220 * Math.max(0.4, k));
    const g = new THREE.BufferGeometry();
    const seed = new Float32Array(n * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uA: { value: pools[0] }, uB: { value: pools[1] }, tSprite: { value: getSoftSprite() } },
      vertexShader: `attribute vec4 aSeed; uniform float uTime; uniform vec3 uA, uB; varying float vA;
        void main(){ float life = fract(uTime*(0.08+aSeed.w*0.08)+aSeed.x); vec3 c = aSeed.z < 0.4 ? uA : uB;
          vec3 p = c + vec3((aSeed.y-0.5)*3.5 + sin(life*6.0+aSeed.w*9.0)*0.4, life*4.5, (aSeed.z-0.5)*3.5);
          vA = sin(life*3.14159)*0.35; vec4 mv = viewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv;
          gl_PointSize = clamp((1.2+life*2.5)*700.0 / -mv.z, 1.0, 300.0); }`,
      fragmentShader: `uniform sampler2D tSprite; varying float vA; void main(){ float a = texture2D(tSprite, gl_PointCoord).a*vA; gl_FragColor = vec4(vec3(0.9,0.75,0.4)*a*0.8, a*0.7); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const p = new THREE.Points(g, mat);
    p.frustumCulled = false;
    return p;
  }

  private drips(S: CaveSample[], k: number) {
    const n = Math.floor(70 * Math.max(0.5, k));
    const g = new THREE.BufferGeometry();
    const tops = new Float32Array(n * 4);
    const rnd = mulberry32(9);
    for (let i = 0; i < n; i++) {
      const sm = S[Math.round((0.05 + rnd() * 0.9) * (S.length - 1))];
      const lat = (rnd() - 0.5) * sm.rx;
      const p = sm.p.clone().addScaledVector(sm.side, lat);
      tops[i * 4] = p.x;
      tops[i * 4 + 1] = p.y + sm.ry * 0.75;
      tops[i * 4 + 2] = p.z;
      tops[i * 4 + 3] = sm.ry * 0.75 + sm.floor; // fall height
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aTop', new THREE.BufferAttribute(tops, 4));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime },
      vertexShader: `attribute vec4 aTop; uniform float uTime; varying float vA;
        void main(){ float ph = fract(uTime*0.35 + fract(aTop.x*0.71+aTop.z*0.37)); float fall = clamp((ph-0.6)/0.4, 0.0, 1.0);
          vec3 p = vec3(aTop.x, aTop.y - fall*fall*aTop.w, aTop.z); vA = ph > 0.6 ? 1.0 : smoothstep(0.0, 0.6, ph)*0.6;
          vec4 mv = viewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = clamp(60.0 / -mv.z, 1.0, 8.0); }`,
      fragmentShader: `varying float vA; void main(){ vec2 c = gl_PointCoord*2.0-1.0; float a = smoothstep(1.0,0.2,length(c*vec2(1.6,0.8)))*vA; gl_FragColor = vec4(vec3(0.6,0.85,0.9)*a*1.2, 0.0); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const p = new THREE.Points(g, mat);
    p.frustumCulled = false;
    return p;
  }

  update(dt: number, t: number) {
    U.uTime.value = t;
    for (const v of this.veins) {
      v.fade += (v.target - v.fade) * Math.min(1, dt * 2.5);
      (v.mat.userData as any).uniforms.uMined.value = v.fade;
      if (v.light) v.light.intensity = 1.6 * (1 - v.fade) * (0.8 + 0.2 * Math.sin(t * 2.3));
      const s = 1 - v.fade * 0.85;
      v.mesh.scale.setScalar(Math.max(0.15, s));
    }
    this.poolLights.forEach((l, i) => (l.intensity = 3.2 * (0.85 + 0.15 * Math.sin(t * 3.1 + i * 2) + 0.05 * Math.sin(t * 13 + i))));
    const engine = getEngine();
    if (engine.scene === this.scene) {
      // plain exp2 fog underground, no sun in-scatter, and no sun-mesh god rays
      setFogLayers(NO_FOG_LAYERS);
      setFogSun(UP, BLACK, 0);
      engine.post.setGodRaysStrength(0, 0);
    }
  }

  attach() {
    if (!this.built) void this.build();
    const engine = getEngine();
    engine.setView(this.scene, this.camera);
    return engine.onUpdate((dt, t) => this.update(dt, t), 50);
  }

  groundAt(x: number, y: number, z: number, stepUp?: number) {
    return this.collision.groundAt(x, y, z, stepUp);
  }
  collide(pos: THREE.Vector3, radius: number, y?: number) {
    this.collision.collide(pos, radius, y);
  }
  mineVein(index: number) {
    const v = this.veins[index];
    if (!v || v.mined) return;
    v.mined = true;
    v.target = 1;
  }
  setDoorOpen(v: number) {
    this.door?.set(v);
    if (this.doorBlocker) this.doorBlocker.enabled = v < 0.85;
    const leak = this.scene.getObjectByName('daylight') as THREE.Mesh | undefined;
    if (leak) (leak.material as THREE.MeshBasicMaterial).opacity = 0;
  }
}
