// Extra lighting uniforms shared by the environment's custom (non-PBR) shaders: impostors,
// particles, water, mist. Updated every frame by World from the time-of-day state.
import * as THREE from 'three';

export const E = {
  /** key light colour × intensity (sun by day, moon by night) */
  uSunLight: { value: new THREE.Color(3, 2.8, 2.5) },
  /** hemisphere sky colour × intensity */
  uHemiSky: { value: new THREE.Color(0.6, 0.7, 0.9) },
  /** hemisphere ground colour × intensity */
  uHemiGround: { value: new THREE.Color(0.1, 0.08, 0.06) },
  /** sun-halo colour (for glints / in-scatter) */
  uGlow: { value: new THREE.Color(1, 0.8, 0.6) },
  /** sky zenith + horizon (water reflections) */
  uZenith: { value: new THREE.Color(0.2, 0.4, 0.8) },
  uHorizon: { value: new THREE.Color(0.6, 0.7, 0.8) },
};
