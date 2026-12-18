// Hero material library. Everything is MeshStandardMaterial / MeshBasicMaterial patched through
// onBeforeCompile, so three's lighting, shadows and the World-Env agent's global fog patch keep working.
// All world-reactive effects read the global uniforms in ../../uniforms.ts (U).
import * as THREE from 'three';
import { U } from '../../uniforms';
import { GLOBAL_UNIFORMS_GLSL, PERTURB_GLSL, SIMPLEX_GLSL } from './glsl';
import { branchBarkTexture, clothTexture, foliageTexture, roofTexture, stoneTexture, wallTexture, woodTexture } from './textures';

type Shader = THREE.WebGLProgramParametersWithUniforms;

export interface PatchSpec {
  uniforms?: Record<string, { value: unknown }>;
  vertexHead?: string;
  fragmentHead?: string;
  /** [includeName, code, mode] — code is inserted after (default) or replaces the include */
  vertex?: [string, string, ('after' | 'replace' | 'before')?][];
  fragment?: [string, string, ('after' | 'replace' | 'before')?][];
  defines?: Record<string, string | number>;
}

function applyChunks(src: string, list: PatchSpec['vertex']) {
  for (const [inc, code, mode = 'after'] of list ?? []) {
    const tag = `#include <${inc}>`;
    if (!src.includes(tag)) {
      console.warn('[hero] shader include not found:', inc);
      continue;
    }
    src = src.replace(tag, mode === 'replace' ? code : mode === 'before' ? `${code}\n${tag}` : `${tag}\n${code}`);
  }
  return src;
}

/** Patch a built-in material's shader. `key` must be unique per distinct patch. */
export function patchMaterial<M extends THREE.Material>(mat: M, key: string, spec: PatchSpec): M {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader: Shader, r) => {
    prev?.call(mat, shader, r);
    Object.assign(shader.uniforms, spec.uniforms ?? {});
    if (spec.defines) shader.defines = { ...(shader.defines ?? {}), ...spec.defines };
    shader.vertexShader = (spec.vertexHead ?? '') + '\n' + applyChunks(shader.vertexShader, spec.vertex);
    shader.fragmentShader = (spec.fragmentHead ?? '') + '\n' + applyChunks(shader.fragmentShader, spec.fragment);
  };
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => prevKey() + '|' + key;
  return mat;
}

const globals = () => ({
  uTime: U.uTime,
  uCorruption: U.uCorruption,
  uMossGlow: U.uMossGlow,
  uWind: U.uWind,
  uDaylight: U.uDaylight,
  uSunDir: U.uSunDir,
  uSunColor: U.uSunColor,
});

const lin = (hex: number) => new THREE.Color(hex);

// ------------------------------------------------------------------------------------------- bark
export interface BarkUniforms {
  uVeins: { value: number };
  uDamage: { value: number };
  /** 0..1 progress of the central split crack (Mother Tree collapse) */
  uSplit: { value: number };
  /** glow of the split crack (1 while it tears open; fades to a dark torn edge once the tree lies still) */
  uSplitGlow: { value: number };
  uSplitY: { value: number };
  uSplitH: { value: number };
  /** lateral axis (xz, object space) normal to the split plane */
  uSplitAxis: { value: THREE.Vector2 };
  /** how much corruption alone grows silver veins near the roots (0 = none) */
  uCorrVeins: { value: number };
  uMossAmt: { value: number };
  uBump: { value: number };
  uGroundY: { value: number };
  /** living bioluminescent sap glowing in the fissures (Mother Tree only; fades with corruption) */
  uLife: { value: number };
}

export type BarkMaterial = THREE.MeshStandardMaterial & { barkUniforms: BarkUniforms };

/**
 * Giant-sequoia bark. Requires geometry attributes:
 *  aFiber (vec3): "bark space" position whose local Y runs along the wood fibres (seamless around tubes)
 *  aBark  (vec4): x = vein distance from the roots (m), y = extra moss bias, z = heartwood (cut face) flag, w = baked AO
 */
export function createBarkMaterial(detail: number, name = 'bark'): BarkMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 }) as BarkMaterial;
  mat.name = name;
  const bu: BarkUniforms = {
    uVeins: { value: 0 },
    uDamage: { value: 0 },
    uSplit: { value: 0 },
    uSplitGlow: { value: 1 },
    uSplitY: { value: 9 },
    uSplitH: { value: 60 },
    uSplitAxis: { value: new THREE.Vector2(1, 0) },
    uCorrVeins: { value: 0.12 },
    uMossAmt: { value: 1 },
    uBump: { value: 1 },
    uGroundY: { value: 0 },
    uLife: { value: 0 },
  };
  mat.barkUniforms = bu;
  const level = detail >= 0.85 ? 2 : detail >= 0.5 ? 1 : 0;
  patchMaterial(mat, 'heroBark' + level, {
    defines: { BARK_DETAIL: level },
    uniforms: {
      ...globals(),
      ...bu,
      uBarkA: { value: lin(0x5a2a17) },
      uBarkB: { value: lin(0x9a4f2e) },
      uBarkGrey: { value: lin(0x7a6c62) },
      uBarkDeep: { value: lin(0x1c0f09) },
      uMossA: { value: lin(0x2f4520) },
      uMossB: { value: lin(0x4f6a2c) },
      uHeart: { value: lin(0xc0704a) },
      uBlueMoss: { value: new THREE.Color(0.25, 0.95, 0.85) },
      uVeinColor: { value: new THREE.Color(0.72, 0.95, 1.0) },
    },
    vertexHead: /* glsl */ `
      attribute vec3 aFiber;
      attribute vec4 aBark;
      varying vec3 vFiber;
      varying vec4 vBark;
      varying vec3 vHWPos;
      varying vec3 vHWNor;
      varying vec3 vHOPos;
    `,
    vertex: [
      [
        'project_vertex',
        /* glsl */ `
        vec4 hWP = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          hWP = instanceMatrix * hWP;
        #endif
        hWP = modelMatrix * hWP;
        vHWPos = hWP.xyz;
        vHWNor = normalize(mat3(modelMatrix) * objectNormal);
        vFiber = aFiber;
        vBark = aBark;
        vHOPos = position;
      `,
      ],
    ],
    fragmentHead: /* glsl */ `
      ${GLOBAL_UNIFORMS_GLSL}
      uniform float uVeins, uDamage, uSplit, uSplitGlow, uSplitY, uSplitH, uCorrVeins, uMossAmt, uBump, uGroundY, uLife;
      uniform vec2 uSplitAxis;
      uniform vec3 uBarkA, uBarkB, uBarkGrey, uBarkDeep, uMossA, uMossB, uHeart, uBlueMoss, uVeinColor;
      varying vec3 vFiber;
      varying vec4 vBark;
      varying vec3 vHWPos;
      varying vec3 vHWNor;
      varying vec3 vHOPos;
      ${SIMPLEX_GLSL}
      ${PERTURB_GLSL}
    `,
    fragment: [
      [
        'map_fragment',
        /* glsl */ `
        float hLod = clamp(length(vViewPosition) / 110.0, 0.0, 1.0);
        vec3 F = vFiber;
        // --- furrowed fibrous bark: two networks of long vertical fissures
        float n1 = hSnoise(F * vec3(0.8, 0.07, 0.8));
        float n2 = hSnoise(F * vec3(1.7, 0.15, 1.7) + 11.7);
        float fiss = max(1.0 - smoothstep(0.0, 0.2, abs(n1)), (1.0 - smoothstep(0.0, 0.12, abs(n2))) * 0.8);
        float fib = 0.0;
        #if BARK_DETAIL > 0
          fib = hSnoise(F * vec3(5.5, 0.38, 5.5) + 3.1) * (1.0 - hLod);
        #endif
        float fine = 0.0;
        #if BARK_DETAIL > 1
          fine = hSnoise(F * vec3(16.0, 1.1, 16.0)) * (1.0 - hLod);
        #endif
        float macro = hSnoise(F * vec3(0.11, 0.025, 0.11) + 5.0) * 0.5 + 0.5;
        float weather = smoothstep(0.5, 0.85, hSnoise(F * vec3(0.25, 0.045, 0.25) + 21.0) * 0.5 + 0.5);
        float barkH = (1.0 - fiss) * 0.2 + fib * 0.035 * (1.0 - fiss) + fine * 0.01;
        vec3 col = mix(uBarkA, uBarkB, macro);
        col *= 0.8 + 0.28 * fib + 0.06 * fine;
        col = mix(col, uBarkGrey, weather * 0.4 * (1.0 - fiss));
        col = mix(col, uBarkDeep, fiss * 0.9);
        float ao = vBark.w * (1.0 - fiss * 0.35);
        vec3 hEmis = vec3(0.0);
        float hMetal = 0.0;

        // --- heartwood on split faces (growth rings, splinters)
        if (vBark.z > 0.5) {
          float rr = length(vHOPos.xz);
          float rings = sin(rr * 9.0 + hSnoise(vHOPos * vec3(0.5, 0.05, 0.5)) * 3.0) * 0.5 + 0.5;
          float spl = hSnoise(vHOPos * vec3(3.0, 0.15, 3.0));
          col = mix(uHeart * 0.75, uHeart * 1.15, rings) * (0.85 + 0.2 * spl);
          barkH = spl * 0.04 + rings * 0.01;
          fiss = 0.0;
          ao = 1.0;
        }

        // --- moss: north faces, up faces and the base; plus bioluminescent blue moss
        float north = clamp(-vHWNor.z, 0.0, 1.0);
        float upF = clamp(vHWNor.y, 0.0, 1.0);
        float mn = hSnoise(F * vec3(0.38, 0.1, 0.38) + 7.0) * 0.5 + 0.5;
        float low = 1.0 - smoothstep(0.5, 8.0, vHWPos.y - uGroundY);
        // patchy, not a blanket: big roots and buttresses must still read as dark furrowed bark
        float mossM = smoothstep(0.6, 0.95, north * 0.4 + upF * 0.3 + low * 0.25 + vBark.y * 0.25 + mn * 0.9 - 0.55) * uMossAmt * (1.0 - vBark.z);
        mossM *= 1.0 - 0.6 * uCorruption;
        col = mix(col, mix(uMossA, uMossB, mn) * (0.85 + 0.15 * fib), mossM * (0.6 + 0.4 * fiss));
        barkH += mossM * 0.04;
        // bioluminescent blue moss: never flat patches — thin glowing threads that live down in the
        // fissures (where the moss zone is), plus a few soft round spore dots. Reads up close (2-10 m)
        // as dark furrowed bark with fine blue lines; fades to a faint shimmer with distance.
        float bz = clamp(max(low, vBark.y), 0.0, 1.0) * (1.0 - vBark.z);
        float bn = hSnoise(F * vec3(0.3, 0.12, 0.3) + 17.0) * 0.5 + 0.5;
        float zoneB = smoothstep(0.56, 0.78, bn) * bz;
        float thread = 1.0 - smoothstep(0.0, mix(0.045, 0.11, hLod), abs(n2));
        float thread2 = 1.0 - smoothstep(0.0, mix(0.03, 0.09, hLod), abs(hSnoise(F * vec3(2.6, 0.32, 2.6) + 29.0)));
        float sp = hSnoise(F * vec3(4.2, 1.6, 4.2) + 3.0);
        float spore = smoothstep(0.78, 0.9, sp) * (1.0 - hLod);
        float blue = clamp(thread * 0.85 + thread2 * 0.45 * (1.0 - hLod), 0.0, 1.0) * zoneB;
        float glowK = uMossGlow * (1.0 - 0.92 * uCorruption) * mix(0.9, 0.18, uDaylight);
        col = mix(col, vec3(0.03, 0.07, 0.08), blue * 0.6);
        hEmis += uBlueMoss * (blue * 0.65 + spore * zoneB * 0.9) * glowK;

        // --- the tree is alive: blue sap light pulsing up through the deepest fissures, from the roots
        //     toward the crown (fades as corruption takes hold; brighter at night)
        if (uLife > 0.001 && vBark.z < 0.5) {
          float lw = mix(0.035, 0.12, hLod);
          float lline = 1.0 - smoothstep(0.0, lw, abs(n1));
          float lnet = smoothstep(0.6, 0.85, hSnoise(F * vec3(0.07, 0.011, 0.07) + 60.0) * 0.5 + 0.5);
          float lreach = 1.0 - smoothstep(25.0, 95.0, vBark.x);
          float lpulse = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(vBark.x * 0.16 - uTime * 0.9), 3.0);
          float lk = uLife * uMossGlow * (1.0 - smoothstep(0.15, 0.7, uCorruption)) * mix(0.6, 0.12, uDaylight) * mix(1.0, 0.7, hLod);
          hEmis += vec3(0.28, 0.82, 1.0) * lline * lnet * lreach * lpulse * lk;
        }

        // --- silver tungsten infection creeping up from the roots. It lives IN the bark's own fissures
        //     (the main n1 network above), so it follows the grain instead of swirling over it: thin,
        //     broken metallic threads with a dark bruise around them, only some fissure runs taken at
        //     first, more as it spreads. Dim: a cold glint by day, a faint pulse by night, never brighter
        //     than the sky. The front itself (where it is still advancing) glows a little more.
        float effV = max(uVeins, smoothstep(0.45, 1.0, uCorruption) * uCorrVeins);
        float vein = 0.0;
        if (effV > 0.001 && vBark.z < 0.5) {
          float front = effV * 175.0;
          float vd = vBark.x + hSnoise(F * 0.15) * 3.0;
          float reach = 1.0 - smoothstep(front - 5.0, front, vd);
          // which fissure runs are infected: long grain-aligned patches, coverage grows with the spread
          float cov = mix(0.3, 0.62, smoothstep(0.0, 1.0, effV));
          float inf = smoothstep(1.0 - cov, 1.18 - cov, hSnoise(F * vec3(0.16, 0.018, 0.16) + 41.0) * 0.5 + 0.5);
          // threads are broken into beaded runs along the grain, not continuous strokes
          float bead = smoothstep(0.34, 0.6, hSnoise(F * vec3(1.1, 0.34, 1.1) + 73.0) * 0.5 + 0.5);
          float w1 = mix(0.022, 0.06, hLod);
          // keep only the fissure runs that lie along the grain (the n1 iso-line is grain-aligned where
          // n1 barely changes along the fibre but changes fast around it): no sideways kinks or swirls.
          // Bark space wraps every surface round its own Y axis, so "around" is the tangent of F.xz.
          vec3 S1 = vec3(0.8, 0.07, 0.8);
          vec3 Tan = vec3(-F.z, 0.0, F.x) / max(length(F.xz), 1e-3);
          float gAlong = abs(hSnoise((F + vec3(0.0, 0.8, 0.0)) * S1) - n1) / 0.8;
          float gAcross = abs(hSnoise((F + Tan * 0.08) * S1) - n1) / 0.08;
          float along = 1.0 - smoothstep(0.1, 0.24, gAlong / (gAcross + 1e-3));
          float core1 = (1.0 - smoothstep(0.0, w1, abs(n1))) * along;
          float halo = (1.0 - smoothstep(0.0, w1 * 5.0, abs(n1))) * along;
          float m = inf * reach;
          vein = core1 * mix(0.3, 1.0, bead) * m * mix(1.0, 0.5, hLod);
          float bruise = halo * m * 0.45;
          float pulse = 0.5 + 0.5 * sin(vd * 0.3 - uTime * 2.2);
          float frontGlow = smoothstep(front - 10.0, front, vd) * reach;
          col *= 1.0 - bruise;                                  // dark infected wood around each thread
          col = mix(col, vec3(0.55, 0.6, 0.64), vein * 0.75);    // dull tungsten, not white
          float nightK = mix(1.0, 0.25, uDaylight);
          hEmis += uVeinColor * vein * (0.08 + 0.16 * pulse + 0.3 * frontGlow) * nightK;
          hMetal = vein * 0.85;
          barkH += vein * 0.015 - bruise * 0.02;
        }

        // --- damage cracks (class-mode integrity loss): dark gashes with a faint silver glow
        if (uDamage > 0.001) {
          float cn = hSnoise(F * vec3(0.22, 0.028, 0.22) + 91.0);
          float cm = smoothstep(1.0 - uDamage * 1.1, 1.05 - uDamage, hSnoise(F * vec3(0.05, 0.02, 0.05) + 5.0) * 0.5 + 0.5);
          float w = 0.02 + 0.06 * uDamage;
          float crack = (1.0 - smoothstep(0.0, w, abs(cn))) * cm;
          float core = (1.0 - smoothstep(0.0, w * 0.35, abs(cn))) * cm;
          col = mix(col, vec3(0.015, 0.01, 0.01), crack);
          hEmis += uVeinColor * core * 0.9 * (0.6 + 0.4 * sin(uTime * 2.0 + F.y * 0.2));
          barkH -= crack * 0.25;
          ao *= 1.0 - crack * 0.5;
        }

        // --- the central split (collapse): a jagged crack climbing from the snap height
        if (uSplit > 0.001 && vBark.z < 0.5) {
          float lat = dot(vHOPos.xz, uSplitAxis);
          float jag = hSnoise(vec3(vHOPos.y * 0.3, 1.0, 2.0)) * 0.45 + hSnoise(vec3(vHOPos.y * 1.6, 4.0, 1.0)) * 0.15;
          float dd = abs(lat - jag);
          float top = uSplitY + uSplit * uSplitH;
          float inY = step(uSplitY - 0.8, vHOPos.y) * (1.0 - smoothstep(top - 3.0, top, vHOPos.y));
          float line = (1.0 - smoothstep(0.05, 0.14 + 0.5 * uSplit, dd)) * inY;
          float core = (1.0 - smoothstep(0.0, 0.07, dd)) * inY;
          float ang = atan(vHOPos.z, vHOPos.x);
          float ringY = uSplitY + hSnoise(vec3(ang * 2.0, 0.0, 7.0)) * 0.6;
          float ring = (1.0 - smoothstep(0.04, 0.12 + 0.25 * uSplit, abs(vHOPos.y - ringY))) * smoothstep(0.0, 0.3, uSplit);
          float all_ = max(line, ring);
          col = mix(col, vec3(0.015), all_);
          hEmis += uVeinColor * (core * 3.5 + all_ * 0.35) * uSplitGlow;
          barkH -= all_ * 0.3;
        }

        diffuseColor.rgb = col * ao;
      `,
        'replace',
      ],
      [
        'roughnessmap_fragment',
        `roughnessFactor = clamp(0.9 + fiss * 0.08 - mossM * 0.1 - hMetal * 0.55, 0.25, 1.0);`,
      ],
      ['metalnessmap_fragment', `metalnessFactor = hMetal * 0.6;`],
      ['normal_fragment_maps', `normal = hPerturb(-vViewPosition, normal, vec2(dFdx(barkH), dFdy(barkH)) * uBump, faceDirection);`],
      ['emissivemap_fragment', `totalEmissiveRadiance += hEmis;`],
    ],
  });
  return mat;
}

// ------------------------------------------------------------------------------------------- foliage
export interface FoliageUniforms {
  uLeaves: { value: number };
  /** how strongly corruption thins this foliage (0..1) */
  uThin: { value: number };
  uShake: { value: number };
}
export type FoliageMaterial = THREE.MeshStandardMaterial & { foliageUniforms: FoliageUniforms; depthMat: THREE.MeshDepthMaterial };

const FOLIAGE_VERTEX = /* glsl */ `
  float hEff = uLeaves * (1.0 - uThin * smoothstep(0.2, 1.0, uCorruption));
  float hKeep = smoothstep(aCard.w - 0.07, aCard.w + 0.01, hEff);
  transformed = aCard.xyz + (transformed - aCard.xyz) * hKeep;
`;

/** Foliage clump cards (needs aCard = vec4(card centre, random) and spherical normals). */
export function createFoliageMaterial(name = 'foliage'): FoliageMaterial {
  const map = foliageTexture();
  const mat = new THREE.MeshStandardMaterial({
    map,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.85,
    metalness: 0,
  }) as FoliageMaterial;
  mat.name = name;
  const fu: FoliageUniforms = { uLeaves: { value: 1 }, uThin: { value: 0.5 }, uShake: { value: 0 } };
  mat.foliageUniforms = fu;
  const vertexHead = /* glsl */ `
    attribute vec4 aCard;
    uniform float uLeaves, uThin, uShake, uTime, uWind, uCorruption;
    varying vec3 vFWPos;
  `;
  patchMaterial(mat, 'heroFoliage', {
    uniforms: { ...globals(), ...fu },
    vertexHead,
    vertex: [
      [
        'begin_vertex',
        FOLIAGE_VERTEX +
          /* glsl */ `
        vec3 hIP = vec3(0.0);
        #ifdef USE_INSTANCING
          hIP = instanceMatrix[3].xyz;
        #endif
        float hPh = uTime * 0.8 + dot(hIP, vec3(0.031, 0.017, 0.023));
        float hTip = 0.3 + 0.1 * length(transformed);
        vec3 hSway = vec3(sin(hPh) + 0.4 * sin(hPh * 2.3 + aCard.w * 6.0), 0.15 * sin(hPh * 1.7), cos(hPh * 0.87) * 0.8) * 0.2 * uWind * hTip;
        hSway += vec3(sin(uTime * 31.0 + aCard.w * 40.0), sin(uTime * 27.0 + aCard.w * 17.0), cos(uTime * 29.0 + aCard.w * 23.0)) * uShake * 0.6 * hTip;
        transformed += hSway;
      `,
      ],
      [
        'project_vertex',
        /* glsl */ `
        vec4 hW = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          hW = instanceMatrix * hW;
        #endif
        vFWPos = (modelMatrix * hW).xyz;
      `,
      ],
    ],
    fragmentHead: /* glsl */ `
      ${GLOBAL_UNIFORMS_GLSL}
      varying vec3 vFWPos;
    `,
    fragment: [
      [
        'color_fragment',
        /* glsl */ `
        {
          float l = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
          vec3 dead = vec3(l) * vec3(1.15, 1.05, 0.8) + vec3(0.02, 0.018, 0.01);
          diffuseColor.rgb = mix(diffuseColor.rgb, dead, smoothstep(0.15, 1.0, uCorruption) * 0.7);
        }
      `,
      ],
      ['normal_fragment_begin', `normal = normalize(vNormal);`],
      [
        'emissivemap_fragment',
        /* glsl */ `
        {
          vec3 hV = normalize(vFWPos - cameraPosition);
          float hBack = pow(max(dot(hV, uSunDir), 0.0), 5.0);
          totalEmissiveRadiance += diffuseColor.rgb * uSunColor * (hBack * 0.7 + 0.04) * uDaylight;
        }
      `,
      ],
    ],
  });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.42 });
  patchMaterial(depth, 'heroFoliageDepth', {
    uniforms: { uLeaves: fu.uLeaves, uThin: fu.uThin, uCorruption: U.uCorruption },
    vertexHead: `attribute vec4 aCard; uniform float uLeaves, uThin, uCorruption;`,
    vertex: [['begin_vertex', FOLIAGE_VERTEX]],
  });
  mat.depthMat = depth;
  return mat;
}

// ------------------------------------------------------------------------------------------- glow
export type GlowKind = 'moss' | 'amber' | 'silver' | 'violet';
export type GlowMaterial = THREE.MeshBasicMaterial & { intensity: { value: number } };

/**
 * Self-lit fungus / moss / ember / tungsten material (HDR vertex colours drive bloom).
 *  moss   — scales with uMossGlow, dims with corruption, brighter at night
 *  amber  — warm hearth light, brighter at night
 *  silver — tungsten glow (intensity uniform only)
 */
export function createGlowMaterial(kind: GlowKind, opts: { transparent?: boolean; side?: THREE.Side } = {}): GlowMaterial {
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
    transparent: opts.transparent ?? false,
    side: opts.side ?? THREE.FrontSide,
    depthWrite: !opts.transparent,
  }) as GlowMaterial;
  mat.name = 'glow-' + kind;
  mat.intensity = { value: 1 };
  const k =
    kind === 'moss'
      ? 'uMossGlow * (1.0 - 0.9 * uCorruption) * mix(1.6, 0.75, uDaylight)'
      : kind === 'amber'
        ? 'mix(1.45, 0.6, uDaylight)'
        : kind === 'violet'
          ? 'mix(1.3, 0.8, uDaylight)'
          : '1.0';
  patchMaterial(mat, 'heroGlow-' + kind, {
    uniforms: { ...globals(), uIntensity: mat.intensity },
    vertexHead: `varying float vGlowPh;`,
    vertex: [['begin_vertex', `vGlowPh = dot(position, vec3(0.7, 1.3, 0.9));`]],
    fragmentHead: `${GLOBAL_UNIFORMS_GLSL}\nuniform float uIntensity;\nvarying float vGlowPh;`,
    fragment: [['color_fragment', `diffuseColor.rgb *= (${k}) * uIntensity * (0.86 + 0.14 * sin(uTime * 1.3 + vGlowPh));`]],
  });
  return mat;
}

// ------------------------------------------------------------------------------------------- simple textured
function texMat(map: THREE.Texture, rough: number, name: string, extra: THREE.MeshStandardMaterialParameters = {}) {
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: rough, metalness: 0, ...extra });
  m.name = name;
  return m;
}

export interface HeroMaterials {
  bark: BarkMaterial; // secondary trees, roots of huts etc.
  wood: THREE.MeshStandardMaterial; // planks / beams (uv in metres * 0.5)
  branch: THREE.MeshStandardMaterial; // woven branches, posts, rails
  roof: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
  plain: THREE.MeshStandardMaterial; // vertex-coloured, untextured (pottery, jars, soil)
  foliage: FoliageMaterial; // secondary trees
  glowMoss: GlowMaterial;
  glowAmber: GlowMaterial;
  glowSilver: GlowMaterial;
  glowViolet: GlowMaterial;
}

let _mats: HeroMaterials | null = null;
/** Shared materials for all secondary hero content (created once). */
export function heroMaterials(detail: number): HeroMaterials {
  if (_mats) return _mats;
  const roof = texMat(roofTexture(), 1.0, 'roof');
  // roofs: a touch of bioluminescent moss in the shingle gaps
  patchMaterial(roof, 'heroRoof', {
    uniforms: { ...globals() },
    vertexHead: `varying vec3 vRWPos;`,
    vertex: [['project_vertex', `vRWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`]],
    fragmentHead: `${GLOBAL_UNIFORMS_GLSL}\nvarying vec3 vRWPos;\n${SIMPLEX_GLSL}`,
    fragment: [
      [
        'emissivemap_fragment',
        /* glsl */ `
        {
          // small specks of blue moss in the darkest shingle gaps; only really visible after dusk
          float n = hSnoise(vRWPos * 1.6) * 0.5 + 0.5;
          float g = smoothstep(0.8, 0.9, n) * smoothstep(0.2, 0.08, dot(diffuseColor.rgb, vec3(0.33)));
          totalEmissiveRadiance += vec3(0.25, 0.8, 0.95) * g * 0.6 * uMossGlow * (1.0 - 0.9 * uCorruption) * mix(1.0, 0.04, uDaylight);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.33))) * vec3(0.95, 1.0, 1.05), uCorruption * 0.4);
        }
      `,
      ],
    ],
  });
  _mats = {
    bark: createBarkMaterial(detail * 0.8, 'bark-secondary'),
    wood: texMat(woodTexture(), 0.85, 'wood'),
    branch: texMat(branchBarkTexture(), 0.95, 'branch'),
    roof,
    wall: texMat(wallTexture(), 0.95, 'wall'),
    stone: texMat(stoneTexture(), 0.9, 'stone'),
    cloth: texMat(clothTexture(), 0.95, 'cloth', { side: THREE.DoubleSide }),
    plain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, name: 'plain' }),
    foliage: createFoliageMaterial('foliage-secondary'),
    glowMoss: createGlowMaterial('moss'),
    glowAmber: createGlowMaterial('amber'),
    glowSilver: createGlowMaterial('silver'),
    glowViolet: createGlowMaterial('violet'),
  };
  _mats.foliage.foliageUniforms.uThin.value = 0.75;
  return _mats;
}

/** Make a mesh from a builder-produced geometry with sensible shadow flags. */
export function meshOf(geo: THREE.BufferGeometry, mat: THREE.Material, cast = true, receive = true, name = ''): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  m.name = name;
  return m;
}
