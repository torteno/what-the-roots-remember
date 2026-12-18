// Character material: vertex-coloured MeshStandardMaterial + soft fabric rim/sheen, silver wrist glow
// and the protagonist's violet heart glow. All character materials share ONE shader program
// (same customProgramCacheKey); each character owns a material instance for its own glow uniforms.
import * as THREE from 'three';
import { U } from '../../uniforms';

export interface CharUniforms {
  uGlow: { value: number };
  uGlowColor: { value: THREE.Color };
  uHeart: { value: number };
  uHeartColor: { value: THREE.Color };
  uRim: { value: number };
}

export function createCharacterMaterial(): { material: THREE.MeshStandardMaterial; uniforms: CharUniforms } {
  const uniforms: CharUniforms = {
    uGlow: { value: 0 },
    uGlowColor: { value: new THREE.Color(0xcfe8ff) },
    uHeart: { value: 0 },
    uHeartColor: { value: new THREE.Color(0xa98bff) },
    uRim: { value: 1 },
  };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uTime: U.uTime, uSkyColor: U.uSkyColor, uDaylight: U.uDaylight });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aEmit;\nvarying vec3 vEmit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEmit = aEmit;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vEmit;
uniform float uGlow; uniform vec3 uGlowColor; uniform float uHeart; uniform vec3 uHeartColor;
uniform float uRim; uniform float uTime; uniform vec3 uSkyColor; uniform float uDaylight;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float skinMask = clamp(vEmit.z, 0.0, 1.0) * (1.0 - step(1.5, vEmit.z));
roughnessFactor = mix(roughnessFactor, 0.62, skinMask);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  float fres = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  float rim = fres * fres * fres;
  vec3 sky = uSkyColor * (0.35 + 0.65 * uDaylight);
  // cloth: soft sky-tinted sheen; skin: warm subsurface-like lift instead of a cold rim
  totalEmissiveRadiance += diffuseColor.rgb * sky * rim * 0.5 * uRim * (1.0 - skinMask);
  totalEmissiveRadiance += diffuseColor.rgb * vec3(0.22, 0.085, 0.05) * (0.35 + 0.65 * rim) * skinMask * (0.45 + 0.55 * uDaylight);
  // self-lit eye catchlights
  totalEmissiveRadiance += diffuseColor.rgb * step(1.5, vEmit.z) * (0.6 + 0.4 * uDaylight);
  float pulse = 0.82 + 0.18 * sin(uTime * 2.6 + vEmit.x * 3.0);
  totalEmissiveRadiance += uGlowColor * (vEmit.x * uGlow * pulse * 2.4);
  float hb = 0.75 + 0.25 * pow(abs(sin(uTime * 1.25)), 6.0);
  totalEmissiveRadiance += uHeartColor * (vEmit.y * uHeart * hb * 2.2);
}`,
      );
  };
  material.customProgramCacheKey = () => 'wtr-character-v2';
  return { material, uniforms };
}
