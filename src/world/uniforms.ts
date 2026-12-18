// Global shader uniforms shared by EVERY world material (terrain, trees, moss, water, flowers...).
// Reference these objects directly in ShaderMaterial uniforms / onBeforeCompile so that one
// assignment (e.g. U.uCorruption.value = 0.6) updates the whole world.
import * as THREE from 'three';

export const U = {
  uTime: { value: 0 },
  /** 0..1 tungsten corruption (silver veins, moss dimming, desaturation of foliage) */
  uCorruption: { value: 0 },
  /** blue moss bioluminescence multiplier */
  uMossGlow: { value: 1 },
  /** wind strength multiplier for foliage sway */
  uWind: { value: 1 },
  /** 0..1 silver "stars" on canyon walls */
  uCanyonStars: { value: 0 },
  /** 0..1 chapter-IV overbloom (flowers/vines everywhere) */
  uBloom: { value: 0 },
  /** 0..1 post-collapse dust */
  uDust: { value: 0 },
  /** normalised direction TOWARD the sun */
  uSunDir: { value: new THREE.Vector3(0.3, 0.5, -0.8).normalize() },
  uSunColor: { value: new THREE.Color(1, 0.9, 0.75) },
  uSkyColor: { value: new THREE.Color(0.5, 0.65, 0.85) },
  uFogColor: { value: new THREE.Color(0.55, 0.62, 0.7) },
  uFogDensity: { value: 0.0022 },
  /** 0 = night, 1 = full day (for emissive balancing) */
  uDaylight: { value: 1 },
};

export type GlobalUniforms = typeof U;
