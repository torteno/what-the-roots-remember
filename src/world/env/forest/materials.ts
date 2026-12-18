// Vegetation materials: sequoia bark and alpha-cut foliage (trees, ferns, grass) with wind sway,
// back-lit translucency, and tungsten-corruption response (silvering, thinning, dimming).
import * as THREE from 'three';
import { U } from '../../uniforms';
import { CORRUPT_GLSL, NOISE_GLSL, WIND_GLSL } from '../glsl';
import { getBarkTextures } from '../textures';

const COMMON_VERT_PARS = /* glsl */ `
uniform float uTime;
uniform float uWind;
varying vec3 vWP;
${WIND_GLSL}
`;

/** Sequoia bark: albedo + normal map, lichen/moss toward the ground, silver tungsten veins with corruption. */
export function createBarkMaterial(opts: { mossy?: number } = {}) {
  const { map, normal } = getBarkTextures();
  const mat = new THREE.MeshStandardMaterial({
    map,
    normalMap: normal,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughness: 0.92,
    metalness: 0,
  });
  const uniforms = { uTime: U.uTime, uCorruption: U.uCorruption, uMossGlow: U.uMossGlow, uDaylight: U.uDaylight, uMossy: { value: opts.mossy ?? 1 } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nvarying float vH;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 wpb = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wpb = instanceMatrix * wpb;
        #endif
        vWP = (modelMatrix * wpb).xyz;
        vH = transformed.y;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWP;
        varying float vH;
        uniform float uTime, uCorruption, uMossGlow, uDaylight, uMossy;
        ${NOISE_GLSL}
        ${CORRUPT_GLSL}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float bh = texture2D(map, vMapUv).a;
        // ground moss creeping up the buttresses (more on the north/-z side)
        float mossN = wNoise(vWP.xz * 0.35 + vH * 0.25);
        float mossH = (1.0 - smoothstep(0.5, 4.0 + mossN * 3.0, vH)) * uMossy;
        vec3 mossC = mix(vec3(0.045, 0.08, 0.025), vec3(0.09, 0.14, 0.04), mossN);
        diffuseColor.rgb = mix(diffuseColor.rgb, mossC, mossH * smoothstep(0.2, 0.7, bh) * 0.85);
        diffuseColor.rgb *= 0.55 + 0.6 * bh; // deep fissure occlusion
        // tungsten corruption: silver veins crawl up the bark
        float vn = wNoise(vec2(vMapUv.x * 14.0, vH * 0.08));
        float veinLine = smoothstep(0.035, 0.0, abs(vn - 0.5)) * step(vH, uCorruption * 70.0 + 4.0);
        float silverV = veinLine * smoothstep(0.02, 0.25, uCorruption);
        diffuseColor.rgb = wCorrupt(diffuseColor.rgb, uCorruption * 0.45);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.85, 0.95), silverV * 0.7);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // faint blue glow moss at the base of the giants
        float gm = mossH * smoothstep(0.55, 0.8, wNoise(vWP.xz * 1.3 + vH)) * (1.0 - uDaylight * 0.94);
        totalEmissiveRadiance += vec3(0.12, 0.7, 0.6) * gm * uMossGlow * (1.0 - 0.9 * uCorruption) * 0.9;
        totalEmissiveRadiance += vec3(0.6, 0.88, 1.0) * silverV * (0.5 + 0.4 * sin(uTime * 2.5 - vH * 0.3)) * 0.9;`,
      );
  };
  mat.customProgramCacheKey = () => 'wtr-bark';
  return mat;
}

export interface FoliageOpts {
  map: THREE.Texture;
  color: THREE.ColorRepresentation;
  alphaTest?: number;
  /** sway amplitude (m at the tip) */
  sway?: number;
  /** translucency strength when back-lit */
  translucency?: number;
  /** use uv.y as the sway height factor (ground cards) instead of aClump.y (tree crowns) */
  uvSway?: boolean;
  /** how strongly corruption thins (discards) the foliage */
  thinning?: number;
  /** ground plants: scale down instances near the streaming radius (uFadeRange.x..y) */
  distanceFade?: boolean;
}

export function createFoliageMaterial(o: FoliageOpts) {
  const mat = new THREE.MeshStandardMaterial({
    map: o.map,
    color: o.color,
    alphaTest: o.alphaTest ?? 0.45,
    side: THREE.DoubleSide,
    roughness: 0.85,
    metalness: 0,
  });
  const uniforms = {
    uTime: U.uTime,
    uWind: U.uWind,
    uCorruption: U.uCorruption,
    uSunDir: U.uSunDir,
    uSunColor: U.uSunColor,
    uSway: { value: o.sway ?? 0.6 },
    uTrans: { value: o.translucency ?? 0.6 },
    uThin: { value: o.thinning ?? 0.72 },
    uFadeCenter: { value: new THREE.Vector3() },
    uFadeRange: { value: new THREE.Vector2(1e6, 1e6) },
  };
  (mat.userData as any).uniforms = uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        ${COMMON_VERT_PARS}
        uniform float uSway;
        uniform vec3 uFadeCenter;
        uniform vec2 uFadeRange;
        ${o.uvSway ? '' : 'attribute vec2 aClump;'}
        varying float vClump;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 instO = vec3(0.0);
        #ifdef USE_INSTANCING
          instO = instanceMatrix[3].xyz;
        #endif
        ${o.uvSway ? 'float swayH = uv.y; vClump = fract(instO.x * 0.137 + instO.z * 0.071);' : 'float swayH = aClump.y; vClump = aClump.x;'}
        ${
          o.distanceFade
            ? `float fd = distance(instO.xz, uFadeCenter.xz);
               transformed *= 1.0 - smoothstep(uFadeRange.x, uFadeRange.y, fd);
               // plants right at the camera shrink away so they never fill the frame
               transformed *= mix(0.3, 1.0, smoothstep(0.8, 3.5, distance(instO, cameraPosition)));`
            : ''
        }
        transformed += wWind(instO + position * 0.2, swayH, uSway);`,
      )
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\nvec4 wpf = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nwpf = instanceMatrix * wpf;\n#endif\nvWP = (modelMatrix * wpf).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWP;
        varying float vClump;
        uniform float uCorruption, uTrans, uThin;
        uniform vec3 uSunDir, uSunColor;
        ${CORRUPT_GLSL}`,
      )
      .replace(
        '#include <alphatest_fragment>',
        `if (vClump < uCorruption * uThin) discard;
        ${o.distanceFade ? '// dithered near-camera fade (~1.5 m)\n        if (length(vWP - cameraPosition) < 0.9 + 0.7 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;' : ''}
        #include <alphatest_fragment>`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float dying = smoothstep(uCorruption * uThin, uCorruption * uThin + 0.25, vClump);
        diffuseColor.rgb = mix(diffuseColor.rgb * vec3(1.25, 0.95, 0.6), diffuseColor.rgb, dying);
        diffuseColor.rgb = wCorrupt(diffuseColor.rgb, uCorruption * 0.75);`,
      )
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec3 vdir = normalize(vWP - cameraPosition);
        float back = pow(max(dot(vdir, uSunDir), 0.0), 4.0);
        totalEmissiveRadiance += diffuseColor.rgb * uSunColor * back * uTrans * 1.6;`,
      );
  };
  mat.customProgramCacheKey = () => `wtr-foliage-${o.uvSway ? 1 : 0}-${o.distanceFade ? 1 : 0}`;
  return mat;
}
