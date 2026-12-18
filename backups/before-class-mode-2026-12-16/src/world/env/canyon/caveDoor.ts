// THE SEALED CAVE ENTRANCE (outside, east canyon wall): a carved granite doorway half-swallowed by
// roots, ancestral warning pictographs on flanking panels, and stacked sealing stones that slide
// and topple as the prop 'caveDoorOutside' goes 0 (sealed) -> 1 (pried open).
// Builders here are shared with the cave interior (the other side of the same door).
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import { U } from '../../uniforms';
import type { PropHandle } from '../../types';
import type { CollisionWorld } from '../../collision';
import { getCarvingTexture, getNoiseTexture } from '../textures';
import { createBarkMaterial } from '../forest/materials';

/** Granite with triplanar noise detail (world-space), for carved stonework. */
export function createStoneMaterial(tint: THREE.ColorRepresentation = 0x8a8278) {
  const mat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.9 });
  const uniforms = { tNoise: { value: getNoiseTexture() } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSP; varying vec3 vSN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvec4 sP4 = vec4(transformed, 1.0); vec3 sN3 = objectNormal;\n#ifdef USE_INSTANCING\nsP4 = instanceMatrix * sP4; sN3 = mat3(instanceMatrix) * sN3;\n#endif\nvSP = (modelMatrix * sP4).xyz; vSN = normalize(mat3(modelMatrix) * sN3);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSP; varying vec3 vSN; uniform sampler2D tNoise;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 bw = pow(abs(vSN), vec3(4.0)); bw /= dot(bw, vec3(1.0));
        vec4 t = texture(tNoise, vSP.zy * 0.4) * bw.x + texture(tNoise, vSP.xz * 0.4) * bw.y + texture(tNoise, vSP.xy * 0.4) * bw.z;
        vec4 f = texture(tNoise, vSP.zy * 1.7) * bw.x + texture(tNoise, vSP.xz * 1.7) * bw.y + texture(tNoise, vSP.xy * 1.7) * bw.z;
        diffuseColor.rgb *= (0.55 + 0.45 * t.r) * (0.8 + 0.3 * f.a) * (1.0 - smoothstep(0.6, 0.9, t.b) * 0.45);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.09, 0.03), smoothstep(0.62, 0.8, t.g) * smoothstep(0.3, 0.8, vSN.y) * 0.8);`,
      );
  };
  mat.customProgramCacheKey = () => 'wtr-stone';
  return mat;
}

/** Stone panel showing a horizontal slice [u0,u1] of the warning carvings (incised + silver inlay). */
export function createCarvingMaterial(u0: number, u1: number) {
  const mat = createStoneMaterial(0x908880);
  const base = mat.onBeforeCompile;
  const uniforms = { tCarve: { value: getCarvingTexture() }, uRange: { value: new THREE.Vector2(u0, u1) }, uTime: U.uTime, uDaylight: U.uDaylight };
  mat.onBeforeCompile = (sh, r) => {
    base.call(mat, sh, r);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCUv; uniform sampler2D tCarve; uniform vec2 uRange; uniform float uTime, uDaylight;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 cuv = vec2(mix(uRange.x, uRange.y, vCUv.x), vCUv.y);
        vec4 cv = texture(tCarve, cuv);
        diffuseColor.rgb *= 1.0 - cv.r * 0.62 - cv.b * 0.35;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.8, 0.86), cv.g * 0.65);
        float silverInlay = cv.g;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          float hC = (cv.r + cv.b * 0.5) * -0.04;
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          float dhx = dFdx(hC), dhy = dFdy(hC);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          normal = normalize(abs(det) * normal - sign(det) * (dhx * r1 + dhy * r2));
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.55, 0.85, 1.0) * silverInlay * (0.12 + 0.35 * (1.0 - uDaylight)) * (0.8 + 0.2 * sin(uTime * 1.7 + cuv.x * 30.0));`,
      );
  };
  mat.customProgramCacheKey = () => 'wtr-carving';
  return mat;
}

/** rough block: a box with displaced vertices */
function roughBlock(w: number, h: number, d: number, seed: number) {
  const g = new THREE.BoxGeometry(w, h, d, 4, 3, 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  const rnd = mulberry32(seed);
  const off = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!off.has(k)) off.set(k, (rnd() - 0.5) * 0.12);
    const o = off.get(k)!;
    p.setXYZ(i, p.getX(i) * (1 + o), p.getY(i) * (1 + o * 0.7), p.getZ(i) * (1 + o));
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Baked shade for faces that sit inside a doorway. `low` quality has no shadow map down here, so without it the sun
 * lights the reveal and the gaps between the stones from behind. Needs `vertexColors` on the material.
 */
function bakeShade(g: THREE.BufferGeometry, shade: (x: number, y: number, z: number, nz: number) => number) {
  const p = g.attributes.position, n = g.attributes.normal;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.fill(shade(p.getX(i), p.getY(i), p.getZ(i), n.getZ(i)), i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

export interface SealDoor {
  group: THREE.Group;
  stones: THREE.Mesh[];
  set(v: number): void;
  value: number;
}

/**
 * Stacked sealing stones filling a doorway of width W, height H (local: door plane at z=0, front +Z).
 * set(v): 0 sealed -> 1 pried open (stones slide forward, topple and roll aside).
 */
export function buildSealStones(W: number, H: number, mat: THREE.Material, seed = 1): SealDoor {
  const group = new THREE.Group();
  const rnd = mulberry32(seed);
  const rows = 3;
  const stones: THREE.Mesh[] = [];
  const occ: Float32Array[] = []; // shade while sealed; each stone loses it as it rolls out into the open
  const eased: number[] = [];
  const rest: { p: THREE.Vector3; r: THREE.Euler }[] = [];
  const open: { p: THREE.Vector3; r: THREE.Euler }[] = [];
  for (let j = 0; j < rows; j++) {
    const h = H / rows;
    const n = j === 1 ? 2 : 1 + (j === 0 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const w = W / n;
      const g = bakeShade(roughBlock(w * 0.98, h * 0.97, 0.9, seed * 10 + j * 3 + i), (_x, _y, z, nz) => (nz > 0.7 ? 1 : z > 0.3 ? 0.22 : 0.05));
      occ.push((g.attributes.color.array as Float32Array).slice());
      const m = new THREE.Mesh(g, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      const p = new THREE.Vector3(-W / 2 + w * (i + 0.5), h * (j + 0.5), 0);
      rest.push({ p, r: new THREE.Euler(0, 0, (rnd() - 0.5) * 0.04) });
      const side = p.x < 0 ? -1 : 1;
      open.push({
        p: new THREE.Vector3(side * (W * 0.55 + rnd() * 1.4), h * 0.45 + j * 0.1, 1.6 + rnd() * 1.8 + j * 0.6),
        r: new THREE.Euler(-0.9 - rnd() * 0.7 * (j / 2), (rnd() - 0.5) * 1.2, side * (0.3 + rnd() * 0.6)),
      });
      stones.push(m);
      group.add(m);
    }
  }
  const q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion();
  const door: SealDoor = {
    group,
    stones,
    value: 0,
    set(v: number) {
      door.value = THREE.MathUtils.clamp(v, 0, 1);
      stones.forEach((s, i) => {
        // top stones go first; each stone has its own window of the 0..1 range
        const order = stones.length - 1 - i;
        const a = THREE.MathUtils.clamp((door.value - order * 0.12) / 0.55, 0, 1);
        const e = a * a * (3 - 2 * a);
        if (eased[i] !== e) {
          eased[i] = e;
          const col = s.geometry.attributes.color as THREE.BufferAttribute;
          for (let k = 0; k < occ[i].length; k++) col.array[k] = occ[i][k] + (1 - occ[i][k]) * e;
          col.needsUpdate = true;
        }
        s.position.lerpVectors(rest[i].p, open[i].p, e);
        // arc up slightly while sliding out
        s.position.y += Math.sin(e * Math.PI) * 0.35;
        q0.setFromEuler(rest[i].r);
        q1.setFromEuler(open[i].r);
        s.quaternion.slerpQuaternions(q0, q1, e);
      });
    },
  };
  door.set(0);
  return door;
}

/** carved arch shape (outer rough frame minus an arched opening) */
function archFrame(W: number, H: number, frame: number, depth: number) {
  const s = new THREE.Shape();
  const ow = W / 2 + frame, oh = H + frame * 1.2;
  s.moveTo(-ow - 0.3, -0.3);
  s.lineTo(ow + 0.3, -0.3);
  s.lineTo(ow + 0.1, oh * 0.7);
  s.quadraticCurveTo(ow * 0.9, oh + 0.4, 0, oh + 0.6);
  s.quadraticCurveTo(-ow * 0.9, oh + 0.4, -ow - 0.1, oh * 0.7);
  s.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-W / 2, 0);
  hole.lineTo(W / 2, 0);
  hole.lineTo(W / 2, H * 0.68);
  hole.quadraticCurveTo(W / 2, H, 0, H);
  hole.quadraticCurveTo(-W / 2, H, -W / 2, H * 0.68);
  hole.closePath();
  s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/**
 * Roots draped over the arch: they come out of the rock above it, cross the frame's front face and
 * run down its sides to the ground, staying on the frame (never across the carving panels).
 */
function rootTubes(W: number, H: number, seed: number) {
  const rnd = mulberry32(seed);
  const geos: THREE.BufferGeometry[] = [];
  const edge = W / 2 + 1.2; // outer half-width of the arch frame
  for (let i = 0; i < 7; i++) {
    const side = i % 2 ? 1 : -1;
    const pts = [
      new THREE.Vector3(side * (0.2 + rnd() * 1.4), H + 1.1 + rnd() * 0.5, -1.4), // out of the facade top
      new THREE.Vector3(side * (0.5 + rnd() * 0.9), H + 1.25 + rnd() * 0.35, 0.9),
      new THREE.Vector3(side * (edge - 0.5 + rnd() * 0.3), H * 0.6 + rnd() * 0.4, 0.95 + rnd() * 0.15),
      new THREE.Vector3(side * (edge - 0.3 + rnd() * 0.3), 0.3, 1.0 + rnd() * 0.2),
      new THREE.Vector3(side * (edge - 0.1 + rnd() * 0.4), -0.4, 1.3 + rnd() * 0.3),
    ];
    const c = new THREE.CatmullRomCurve3(pts);
    geos.push(new THREE.TubeGeometry(c, 28, 0.05 + rnd() * 0.07, 6, false));
  }
  return geos;
}

export interface CaveDoorOutside {
  group: THREE.Group;
  prop: PropHandle;
  /** in front of the door, facing it */
  front: THREE.Vector3;
  carvings: THREE.Vector3;
}

/** Build the outside entrance at `at`, facing direction `facing` (unit xz vector out of the wall). */
export function buildCaveDoorOutside(at: THREE.Vector3, facing: THREE.Vector3, collision: CollisionWorld): CaveDoorOutside {
  const W = 2.6, H = 3.4;
  const group = new THREE.Group();
  group.name = 'caveDoorOutside';
  group.position.copy(at);
  group.rotation.y = Math.atan2(facing.x, facing.z);
  const stone = createStoneMaterial(0x857d73);
  const shaded = createStoneMaterial(0x857d73);
  shaded.vertexColors = true;
  const frame = new THREE.Mesh(
    bakeShade(archFrame(W, H, 1.1, 1.4), (x, y, z, nz) =>
      nz > 0.9 || Math.abs(x) > W / 2 + 0.05 || y > H + 0.05 || y < -0.05 ? 1 : 0.06 + 0.22 * THREE.MathUtils.smoothstep(z, 0.1, 0.8)),
    shaded,
  );
  frame.castShadow = frame.receiveShadow = true;
  group.add(frame);
  // dark recess behind the door
  const recess = new THREE.Mesh(new THREE.BoxGeometry(W + 0.2, H + 0.2, 2.9), new THREE.MeshBasicMaterial({ color: 0x010202, side: THREE.BackSide }));
  recess.position.set(0, H / 2, -1.75);
  group.add(recess);
  // two inner stone ribs, each smaller and darker, so the opened doorway reads as a tunnel going in
  for (const [dw, dh, z, col] of [[0.3, 0.2, -1.2, 0x4a453f], [0.6, 0.4, -1.7, 0x26231f]] as const) {
    const rib = new THREE.Mesh(archFrame(W - dw, H - dh, 0.4, 0.3), createStoneMaterial(col));
    rib.position.z = z;
    rib.receiveShadow = true;
    group.add(rib);
  }
  // the dark itself: inside the last rib, in front of the cliff surface that would otherwise show at the tunnel's end
  const dark = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ color: 0x010202, fog: false }));
  dark.position.set(0, H / 2, -1.75);
  group.add(dark);
  // Facade: the doorway is cut into a dressed rock face at the back of an alcove in the cliff foot
  // (terrain.ts carves the alcove). Front face at z = -1.0; the arch frame stands proud of it to
  // z = +0.8 and the carving tablets sit flush beside the frame, clear of it.
  // Built as two jambs and a lintel around the opening (seams hidden behind the arch frame): one solid slab would
  // wall up the doorway once the sealing stones are pried away.
  const faceH = H + 3.2, faceHalf = (W + 12) / 2, jambX = W / 2 + 0.35, lintelY = H + 0.35, topY = faceH - 1.5;
  const addSlab = (w: number, h: number, x: number, y: number, z: number, seed: number) => {
    const m = new THREE.Mesh(roughBlock(w, h, 2.2, seed), stone);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    group.add(m);
  };
  for (const sx of [-1, 1]) addSlab(faceHalf - jambX, faceH, sx * (faceHalf + jambX) / 2, faceH / 2 - 1.5, -2.15, sx < 0 ? 77 : 78);
  addSlab(jambX * 2 + 0.8, topY - lintelY, 0, (topY + lintelY) / 2, -2.22, 79);
  const PANEL_X = W / 2 + 1.4 + 0.35 + 1.5; // frame outer edge + gap + half the panel
  for (const [sx, u0, u1] of [[-1, 0, 0.5], [1, 0.5, 1]] as const) {
    const tablet = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.9, 0.3), stone);
    tablet.position.set(sx * PANEL_X, 2.0, -0.95);
    tablet.receiveShadow = true;
    group.add(tablet);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.5), createCarvingMaterial(u0, u1));
    panel.position.set(sx * PANEL_X, 2.0, -0.79);
    panel.receiveShadow = true;
    group.add(panel);
  }
  // sealing stones
  const sealMat = createStoneMaterial(0x7a7268);
  sealMat.vertexColors = true;
  const seal = buildSealStones(W, H, sealMat, 3);
  seal.group.position.z = -0.25;
  group.add(seal.group);
  // roots
  const bark = createBarkMaterial({ mossy: 0.5 });
  bark.color.set(0x8a7a6c); // weathered, sun-starved roots: greyer than the living sequoia bark
  for (const g of rootTubes(W, H, 9)) {
    const m = new THREE.Mesh(g, bark);
    m.castShadow = true;
    group.add(m);
  }
  group.updateMatrixWorld(true);

  // collision: pillars + the seal itself
  const toW = (x: number, z: number) => new THREE.Vector3(x, 0, z).applyMatrix4(group.matrixWorld);
  const pl = toW(-W / 2 - 0.6, 0), pr = toW(W / 2 + 0.6, 0);
  collision.addBlocker({ kind: 'circle', x: pl.x, z: pl.z, r: 0.9, y0: at.y - 2, y1: at.y + 6, tag: 'caveDoorFrame' });
  collision.addBlocker({ kind: 'circle', x: pr.x, z: pr.z, r: 0.9, y0: at.y - 2, y1: at.y + 6, tag: 'caveDoorFrame' });
  const a = toW(-W / 2, 0.2), b = toW(W / 2, 0.2);
  const sealBlocker = collision.addBlocker({ kind: 'segment', ax: a.x, az: a.z, bx: b.x, bz: b.z, r: 0.5, y0: at.y - 2, y1: at.y + H, tag: 'caveDoorSeal' });

  const prop: PropHandle = {
    object: group,
    get value() {
      return seal.value;
    },
    set(v: number) {
      seal.set(v);
      sealBlocker.enabled = seal.value < 0.85;
    },
  };
  const front = toW(0, 3.2);
  front.y = at.y;
  const carvings = toW(-(W / 2 + 3.25), 2.6);
  carvings.y = at.y;
  return { group, prop, front, carvings };
}
