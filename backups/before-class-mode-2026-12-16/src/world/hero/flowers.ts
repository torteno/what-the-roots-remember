// The three blooms (+ the tungsten silver bloom).
//  - createFlower(kind): a single hand-held / potted flower with stem, leaves, shaped petals, glowing centre.
//    userData.flower exposes setOpen(v) / setWilt(v) / setGlow(v) for props.
//  - flowerField(): thousands of instanced heads (bloom, farms, baskets) with per-instance colour,
//    birth threshold (scale-in driven by a uniform) and wind sway.
import * as THREE from 'three';
import { U } from '../uniforms';
import { MeshBuilder, smoothPath } from './common/builder';
import { patchMaterial } from './common/materials';
import { GLOBAL_UNIFORMS_GLSL, SIMPLEX_GLSL } from './common/glsl';

export type FlowerKind = 'violet' | 'red' | 'blue' | 'silver';

export const FLOWER_COLORS: Record<FlowerKind, { petal: number; tip: number; centre: number; glow: number }> = {
  violet: { petal: 0x6a3fd0, tip: 0xc9b2ff, centre: 0xffe6a8, glow: 0xa88bff },
  red: { petal: 0xb8282a, tip: 0xff8a76, centre: 0xffd27a, glow: 0xff6a5a },
  blue: { petal: 0x2a5fd8, tip: 0x9fd0ff, centre: 0xe8fbff, glow: 0x6fb6ff },
  silver: { petal: 0xb8c6d4, tip: 0xf4fbff, centre: 0xe6f6ff, glow: 0xa5f3fc },
};

const PETALS: Record<FlowerKind, { n: number; len: number; w: number; cup: number; layers: number }> = {
  violet: { n: 6, len: 0.07, w: 0.034, cup: 0.55, layers: 2 },
  red: { n: 8, len: 0.06, w: 0.03, cup: 0.85, layers: 2 },
  blue: { n: 5, len: 0.075, w: 0.026, cup: 0.35, layers: 1 },
  silver: { n: 7, len: 0.08, w: 0.03, cup: 0.5, layers: 2 },
};

/**
 * Write a flower head (petals + centre) into a builder, facing +Y, centred at the origin.
 * Colours are greyscale-ish gradients (tinted by instance colour) unless `tint` is given.
 * extra attribute aGlow (1) marks emissive parts.
 */
export function writeHead(b: MeshBuilder, kind: FlowerKind, m: THREE.Matrix4, opts: { tint?: boolean; segU?: number; open?: number } = {}) {
  const P = PETALS[kind];
  const C = FLOWER_COLORS[kind];
  const segU = opts.segU ?? 4;
  const open = opts.open ?? 1;
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  const cBase = new THREE.Color(C.petal), cTip = new THREE.Color(C.tip);
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let layer = 0; layer < P.layers; layer++) {
    const lenK = layer === 0 ? 1 : 0.72;
    const rot0 = layer * (Math.PI / P.n);
    for (let k = 0; k < P.n; k++) {
      const a = rot0 + (k / P.n) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const rows: number[][] = [];
      for (let i = 0; i <= segU; i++) {
        const u = i / segU;
        const w = P.w * lenK * Math.sin(Math.PI * Math.pow(u, 0.7)) * (kind === 'blue' ? 1 - u * 0.5 : 1);
        const L = P.len * lenK;
        // petal rises (cup) then flares outward; "open" flattens the cup
        const cup = P.cup * (1 - 0.6 * open) + (layer ? 0.25 : 0);
        const r = L * u * (0.4 + 0.6 * open) + 0.006;
        const h = L * cup * Math.sin(u * Math.PI * 0.5) - L * 0.15 * u * u * open;
        const row: number[] = [];
        for (const s of [-1, 0, 1]) {
          const lat = s * w;
          const curl = Math.abs(s) * w * 0.35; // edges curl up
          v.set(ca * r - sa * lat, h + curl, sa * r + ca * lat).applyMatrix4(m);
          n.set(-ca * cup * 0.6, 1, -sa * cup * 0.6).applyMatrix3(nm).normalize();
          const t = u * (0.7 + 0.3 * (1 - Math.abs(s)));
          if (opts.tint) b.color.copy(cBase).lerp(cTip, t);
          else b.color.setScalar(0.55 + 0.45 * t);
          b.setExtra('aGlow', 0.08 + 0.25 * (1 - u));
          row.push(b.v(v.x, v.y, v.z, n.x, n.y, n.z, u, (s + 1) / 2));
        }
        rows.push(row);
      }
      for (let i = 0; i < segU; i++)
        for (let j = 0; j < 2; j++) b.quad(rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]);
    }
  }
  // glowing centre (low-poly dome)
  const cc = new THREE.Color(C.centre);
  if (opts.tint) b.color.copy(cc);
  else b.color.setRGB(1.2, 1.15, 1.0);
  b.setExtra('aGlow', 1);
  const sg = new THREE.SphereGeometry(P.len * 0.22, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.6);
  b.addGeometry(sg, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, P.len * 0.05, 0)));
  sg.dispose();
}

// ------------------------------------------------------------------ instanced field flowers
export type FieldMaterial = THREE.MeshStandardMaterial & { grow: { value: number }; glow: { value: number }; size: { value: number } };

export function createFieldMaterial(): FieldMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }) as FieldMaterial;
  mat.grow = { value: 1 };
  mat.glow = { value: 1 };
  mat.size = { value: 1 };
  patchMaterial(mat, 'heroFieldFlower', {
    uniforms: { uTime: U.uTime, uWind: U.uWind, uCorruption: U.uCorruption, uDaylight: U.uDaylight, uGrowF: mat.grow, uGlowF: mat.glow, uSizeF: mat.size },
    vertexHead: /* glsl */ `
      attribute float aGlow;
      attribute float aBirth;
      uniform float uTime, uWind, uGrowF, uSizeF;
      varying float vGlow;
    `,
    vertex: [
      [
        'begin_vertex',
        /* glsl */ `
        float hs = smoothstep(aBirth, aBirth + 0.06, uGrowF);
        hs = hs * (1.0 + 0.25 * sin(clamp((uGrowF - aBirth) / 0.06, 0.0, 1.0) * 3.14159)); // overshoot pop
        transformed *= hs * uSizeF;
        vGlow = aGlow;
        #ifdef USE_INSTANCING
          vec3 ip = instanceMatrix[3].xyz;
          transformed.xz += vec2(sin(uTime * 1.9 + ip.x * 0.7), cos(uTime * 1.6 + ip.z * 0.6)) * 0.012 * uWind * position.y * 8.0;
        #endif
      `,
      ],
    ],
    fragmentHead: `uniform float uGlowF, uCorruption, uDaylight;\nvarying float vGlow;`,
    fragment: [
      [
        'emissivemap_fragment',
        `totalEmissiveRadiance += diffuseColor.rgb * vGlow * uGlowF * mix(2.2, 0.9, uDaylight);`,
      ],
    ],
  });
  return mat;
}

let _headGeo: Partial<Record<FlowerKind, THREE.BufferGeometry>> = {};
/** Instanced head geometry (greyscale, tinted by instanceColor), includes a short stem. */
export function fieldHeadGeometry(kind: FlowerKind): THREE.BufferGeometry {
  if (_headGeo[kind]) return _headGeo[kind]!;
  const b = new MeshBuilder({ aGlow: 1 });
  const s = 2.2; // field flowers are a bit larger than the desk flower
  writeHead(b, kind, new THREE.Matrix4().makeScale(s, s, s).setPosition(0, 0.04, 0), { segU: 3 });
  // stem stub
  b.color.setRGB(0.25, 0.45, 0.2);
  b.setExtra('aGlow', 0);
  b.log(new THREE.Vector3(0, -0.12, 0), new THREE.Vector3(0, 0.05, 0), 0.008, 0.006, 4, false);
  const g = b.build();
  return (_headGeo[kind] = g);
}

export interface FieldInstance {
  pos: THREE.Vector3;
  /** surface normal (head faces along it) */
  normal?: THREE.Vector3;
  scale: number;
  color: THREE.Color;
  birth: number;
}

/** Build an instanced flower field from a list (one draw call). */
export function flowerField(kind: FlowerKind, list: FieldInstance[], mat: FieldMaterial): THREE.InstancedMesh {
  const geo = fieldHeadGeometry(kind).clone();
  const births = new Float32Array(Math.max(1, list.length));
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3();
  const spin = new THREE.Quaternion();
  list.forEach((f, i) => {
    q.setFromUnitVectors(up, (f.normal ?? up).clone().normalize());
    spin.setFromAxisAngle(up, (i * 2.399) % (Math.PI * 2));
    q.multiply(spin);
    s.setScalar(f.scale);
    m.compose(f.pos, q, s);
    im.setMatrixAt(i, m);
    im.setColorAt(i, f.color);
    births[i] = f.birth;
  });
  geo.setAttribute('aBirth', new THREE.InstancedBufferAttribute(births, 1));
  im.count = list.length;
  im.castShadow = false;
  im.receiveShadow = true;
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.computeBoundingSphere();
  return im;
}

/** slight random variation of a kind's glow colour (for instance colours) */
export function flowerTint(kind: FlowerKind, rnd: () => number): THREE.Color {
  const c = new THREE.Color(FLOWER_COLORS[kind].glow);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return c.setHSL(hsl.h + (rnd() - 0.5) * 0.04, Math.min(1, hsl.s * (0.85 + rnd() * 0.2)), hsl.l * (0.8 + rnd() * 0.35));
}

// ------------------------------------------------------------------ single flower (createFlower)
let _silverMat: THREE.MeshStandardMaterial | null = null;
function silverPetalMaterial() {
  if (_silverMat) return _silverMat;
  const m = new THREE.MeshStandardMaterial({ color: 0xdfe9f2, metalness: 0.92, roughness: 0.22, vertexColors: true, side: THREE.DoubleSide });
  patchMaterial(m, 'heroSilverPetal', {
    uniforms: { uTime: U.uTime },
    vertexHead: `varying vec3 vSPos;`,
    vertex: [['begin_vertex', `vSPos = position;`]],
    fragmentHead: `uniform float uTime;\nvarying vec3 vSPos;\n${SIMPLEX_GLSL}`,
    fragment: [
      [
        'emissivemap_fragment',
        /* glsl */ `
        {
          // iridescent cold shimmer travelling over the metal petals
          float n = hSnoise(vec3(vSPos * 60.0) + vec3(0.0, uTime * 0.6, 0.0));
          vec3 iri = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + n * 0.35 + uTime * 0.05));
          totalEmissiveRadiance += mix(vec3(0.55, 0.75, 0.85), iri, 0.35) * (0.35 + 0.3 * n);
        }
      `,
      ],
    ],
  });
  return (_silverMat = m);
}

let _liquidMat: THREE.MeshStandardMaterial | null = null;
function liquidSilverMaterial() {
  if (_liquidMat) return _liquidMat;
  const m = new THREE.MeshStandardMaterial({ color: 0xe6f2ff, metalness: 1, roughness: 0.08 });
  patchMaterial(m, 'heroLiquidSilver', {
    uniforms: { uTime: U.uTime },
    vertexHead: `uniform float uTime;\nvarying vec3 vLPos;\n${SIMPLEX_GLSL}`,
    vertex: [
      [
        'begin_vertex',
        `vLPos = position; transformed += normal * hSnoise(position * 90.0 + vec3(uTime * 1.5)) * 0.0025;`,
      ],
    ],
    fragmentHead: `uniform float uTime;\nvarying vec3 vLPos;\n${SIMPLEX_GLSL}`,
    fragment: [
      [
        'emissivemap_fragment',
        `{ float n = hSnoise(vLPos * 120.0 + vec3(0.0, 0.0, uTime * 2.0)); totalEmissiveRadiance += vec3(0.65, 0.95, 1.0) * (1.1 + 0.9 * n); }`,
      ],
    ],
  });
  return (_liquidMat = m);
}

const _single: Partial<Record<FlowerKind, THREE.MeshStandardMaterial>> = {};
function petalMaterial(kind: FlowerKind) {
  if (kind === 'silver') return silverPetalMaterial();
  if (_single[kind]) return _single[kind]!;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide, emissive: FLOWER_COLORS[kind].glow, emissiveIntensity: 0.45 });
  return (_single[kind] = m);
}
const stemMat = () => new THREE.MeshStandardMaterial({ color: 0x3f6b2e, roughness: 0.7 });

export interface FlowerHandle {
  head: THREE.Object3D;
  stem: THREE.Mesh;
  petals: THREE.Mesh;
  centre: THREE.Mesh;
  /** 0 bud → 1 fully open */
  setOpen(v: number): void;
  /** 0 fresh → 1 wilted (stem droops, petals darken) */
  setWilt(v: number): void;
  /** emissive multiplier */
  setGlow(v: number): void;
}

/**
 * A single procedural flower (~0.34 m tall). Origin = base of the stem; faces up.
 * The silver one has metallic petals, a shimmering liquid-silver centre and a silver thread in the stem.
 */
export function createFlower(kind: FlowerKind): THREE.Group {
  const g = new THREE.Group();
  g.name = 'flower-' + kind;
  // stem: gentle S-curve
  const ctrl = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.012, 0.1, 0.005), new THREE.Vector3(-0.01, 0.21, -0.004), new THREE.Vector3(0.004, 0.31, 0.0)];
  const path = smoothPath(ctrl, 14);
  const sb = new MeshBuilder();
  sb.tube(path, (t) => 0.0055 * (1 - t * 0.35), { radial: 6, capEnd: true });
  // leaves
  for (const [yy, a, l] of [[0.07, 0.4, 0.09], [0.15, 3.4, 0.075]] as const) {
    const base = new THREE.Vector3(0, yy, 0);
    const dir = new THREE.Vector3(Math.cos(a), 0.55, Math.sin(a)).normalize();
    const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    const rows: number[][] = [];
    for (let i = 0; i <= 5; i++) {
      const u = i / 5;
      const w = 0.016 * Math.sin(Math.PI * u);
      const p = base.clone().addScaledVector(dir, l * u).add(new THREE.Vector3(0, -0.03 * u * u, 0));
      const row: number[] = [];
      for (const s of [-1, 0, 1]) {
        const q = p.clone().addScaledVector(side, s * w).add(new THREE.Vector3(0, Math.abs(s) * w * 0.4, 0));
        row.push(sb.v(q.x, q.y, q.z, 0, 1, 0, u, (s + 1) / 2));
      }
      rows.push(row);
    }
    for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) sb.quad(rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]);
  }
  const sm = stemMat();
  sm.side = THREE.DoubleSide;
  const stem = new THREE.Mesh(sb.build({ colors: false }), sm);
  stem.castShadow = true;
  g.add(stem);
  if (kind === 'silver') {
    // the silver thread running up the stem
    const tb = new MeshBuilder();
    const thread = path.map((p, i) => p.clone().add(new THREE.Vector3(Math.cos(i * 1.3) * 0.0058, 0, Math.sin(i * 1.3) * 0.0058)));
    tb.tube(thread, () => 0.0016, { radial: 4 });
    const tm = new THREE.MeshStandardMaterial({ color: 0xe6f2ff, metalness: 1, roughness: 0.2, emissive: 0xa5f3fc, emissiveIntensity: 1.6 });
    g.add(new THREE.Mesh(tb.build({ colors: false }), tm));
  }
  // head
  const head = new THREE.Group();
  head.position.copy(path[path.length - 1]);
  g.add(head);
  const pb = new MeshBuilder({ aGlow: 1 });
  writeHead(pb, kind, new THREE.Matrix4(), { tint: true, segU: 5 });
  const pgeo = pb.build();
  // strip the centre from the petal mesh for silver (it gets the liquid material)
  const petals = new THREE.Mesh(pgeo, petalMaterial(kind));
  petals.castShadow = true;
  head.add(petals);
  const P = PETALS[kind];
  const centre = new THREE.Mesh(
    new THREE.SphereGeometry(P.len * 0.23, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
    kind === 'silver' ? liquidSilverMaterial() : new THREE.MeshStandardMaterial({ color: FLOWER_COLORS[kind].centre, emissive: FLOWER_COLORS[kind].centre, emissiveIntensity: 1.4, roughness: 0.4 }),
  );
  centre.position.y = P.len * 0.06;
  head.add(centre);
  let glow = 1;
  let wilt = 0;
  const baseEm = (petals.material as THREE.MeshStandardMaterial).emissiveIntensity;
  const ownPetalMat = kind === 'silver' ? null : (petals.material as THREE.MeshStandardMaterial).clone();
  if (ownPetalMat) petals.material = ownPetalMat;
  const ownCentreMat = kind === 'silver' ? null : (centre.material as THREE.MeshStandardMaterial);
  const handle: FlowerHandle = {
    head,
    stem,
    petals,
    centre,
    setOpen(v) {
      const s = 0.35 + 0.65 * v;
      petals.scale.set(s, 0.6 + 0.4 * v, s);
      centre.scale.setScalar(0.6 + 0.4 * v);
    },
    setWilt(v) {
      wilt = v;
      head.rotation.z = v * 1.45;
      head.position.x = path[path.length - 1].x + v * 0.045;
      head.position.y = path[path.length - 1].y - v * 0.05;
      stem.rotation.z = v * 0.22;
      if (ownPetalMat) {
        ownPetalMat.color.setScalar(1).lerp(new THREE.Color(0.38, 0.3, 0.32), v * 0.85);
        ownPetalMat.emissiveIntensity = baseEm * glow * (1 - v * 0.9);
      }
      if (ownCentreMat) ownCentreMat.emissiveIntensity = 1.4 * glow * (1 - v * 0.85);
      petals.scale.y = 1 - v * 0.35;
    },
    setGlow(v) {
      glow = v;
      handle.setWilt(wilt);
    },
  };
  g.userData.flower = handle;
  return g;
}
