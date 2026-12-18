// GLOBAL ATMOSPHERE PATCH
// Replaces three.js' fog chunks so EVERY material that uses fog (ours, the hero agent's, the
// characters') gets the same physically-inspired atmosphere:
//   * exponential height fog (denser in the valleys, thinner on the peaks) -> layered mountains
//   * a second, low "valley mist" layer that pools in the canyon
//   * sun in-scattering (fog glows warm toward the sun at dawn / dusk)
// The extra parameters live in shared Float32Arrays that are injected into every ShaderLib uniform
// set (cloneUniforms copies typed arrays BY REFERENCE), so one write per frame updates every
// material. Materials whose uniforms lack these entries fall back to plain FogExp2 behaviour.
import * as THREE from 'three';

/** [heightFalloff, baseY, mistDensity, mistFalloff] */
export const FOG_A = new Float32Array([0, 0, 0, 0]);
/** [mistBaseY, nearClear (m), maxOpacity, _] */
export const FOG_B = new Float32Array([-95, 0, 1, -1e4]);
/** sun in-scatter colour (linear) + strength */
export const FOG_SUN = new Float32Array([1, 0.8, 0.6, 0]);
/** direction toward the sun + glow exponent */
export const FOG_SUN_DIR = new Float32Array([0, 1, 0, 8]);

const parsVertex = /* glsl */ `
#ifdef USE_FOG
	varying float vFogDepth;
	varying vec3 vFogWorldPos;
#endif
`;

const vertex = /* glsl */ `
#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
	// view -> world without a matrix inverse (view matrix is rigid)
	vFogWorldPos = cameraPosition + transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
#endif
`;

const parsFragment = /* glsl */ `
#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	varying vec3 vFogWorldPos;
	uniform vec4 wFogA;
	uniform vec4 wFogB;
	uniform vec4 wFogSun;
	uniform vec4 wFogSunDir;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif

	// optical depth of an exponential height layer along a ray (analytic integral)
	float wtrFogLayer( float density, float falloff, float baseY, float camY, float dirY, float dist ) {
		float k = falloff * dirY * dist;
		float base = density * exp( -falloff * ( camY - baseY ) );
		float f = abs( k ) > 1e-3 ? ( 1.0 - exp( -k ) ) / k : 1.0 - 0.5 * k;
		return base * dist * f;
	}

	// same layer, but the density stops growing below floorY (keeps the 95 m deep canyon from
	// filling with fog that is 5x thicker than at the rim)
	float wtrFogCapped( float density, float falloff, float baseY, float floorY, float camY, float dirY, float dist ) {
		float dCap = density * exp( -falloff * ( floorY - baseY ) );
		if ( abs( dirY ) < 1e-4 ) return camY > floorY ? wtrFogLayer( density, falloff, baseY, camY, dirY, dist ) : dCap * dist;
		float tF = ( floorY - camY ) / dirY;
		if ( camY >= floorY ) {
			if ( dirY >= 0.0 || tF >= dist ) return wtrFogLayer( density, falloff, baseY, camY, dirY, dist );
			return wtrFogLayer( density, falloff, baseY, camY, dirY, tF ) + dCap * ( dist - tF );
		}
		if ( dirY <= 0.0 || tF >= dist ) return dCap * dist;
		return dCap * tF + wtrFogLayer( density, falloff, baseY, floorY, dirY, dist - tF );
	}

	vec3 wtrFogColor( vec3 dir ) {
		float s = pow( max( dot( dir, wFogSunDir.xyz ), 0.0 ), wFogSunDir.w );
		float s2 = pow( max( dot( dir, wFogSunDir.xyz ), 0.0 ), 3.0 ) * 0.07;
		return mix( fogColor, wFogSun.rgb, clamp( ( s + s2 ) * wFogSun.a, 0.0, 1.0 ) );
	}
#endif
`;

const fragment = /* glsl */ `
#ifdef USE_FOG
	{
		vec3 fRay = vFogWorldPos - cameraPosition;
		float fDist = length( fRay );
		vec3 fDir = fRay / max( fDist, 1e-4 );
		float fogFactor;
		#ifdef FOG_EXP2
			if ( wFogA.x > 0.0 ) {
				float d = max( fDist - wFogB.y, 0.0 );
				float od = wtrFogCapped( fogDensity, wFogA.x, wFogA.y, wFogB.w, cameraPosition.y, fDir.y, d );
				od += wtrFogLayer( wFogA.z, wFogA.w, wFogB.x, cameraPosition.y, fDir.y, d );
				fogFactor = min( 1.0 - exp( -od ), wFogB.z );
			} else {
				fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
			}
		#else
			fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
		#endif
		gl_FragColor.rgb = mix( gl_FragColor.rgb, wtrFogColor( fDir ), fogFactor );
	}
#endif
`;

let patched = false;

/** Install the patch. Must run before any fogged material compiles (World.ts calls it at import). */
export function installFogPatch() {
  if (patched) return;
  patched = true;
  THREE.ShaderChunk.fog_pars_vertex = parsVertex;
  THREE.ShaderChunk.fog_vertex = vertex;
  THREE.ShaderChunk.fog_pars_fragment = parsFragment;
  THREE.ShaderChunk.fog_fragment = fragment;
  const extra = {
    wFogA: { value: FOG_A },
    wFogB: { value: FOG_B },
    wFogSun: { value: FOG_SUN },
    wFogSunDir: { value: FOG_SUN_DIR },
  };
  Object.assign(THREE.UniformsLib.fog, extra);
  for (const k of Object.keys(THREE.ShaderLib)) {
    const lib = (THREE.ShaderLib as any)[k];
    if (lib?.uniforms?.fogColor) Object.assign(lib.uniforms, extra);
  }
}

/** Uniform entries to spread into custom ShaderMaterials that use `fog: true`. */
export function fogUniforms() {
  return THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
}

export interface FogLayerParams {
  heightFalloff: number;
  baseY: number;
  mistDensity: number;
  mistFalloff: number;
  mistBaseY: number;
  nearClear: number;
  maxOpacity: number;
  /** height below which the main fog layer stops thickening (default: no cap) */
  floorY?: number;
}

export function setFogLayers(p: FogLayerParams) {
  FOG_A[0] = p.heightFalloff;
  FOG_A[1] = p.baseY;
  FOG_A[2] = p.mistDensity;
  FOG_A[3] = p.mistFalloff;
  FOG_B[0] = p.mistBaseY;
  FOG_B[1] = p.nearClear;
  FOG_B[2] = p.maxOpacity;
  FOG_B[3] = p.floorY ?? -1e4;
}

export function setFogSun(dir: THREE.Vector3, color: THREE.Color, strength: number, power = 8) {
  FOG_SUN_DIR[0] = dir.x;
  FOG_SUN_DIR[1] = dir.y;
  FOG_SUN_DIR[2] = dir.z;
  FOG_SUN_DIR[3] = power;
  FOG_SUN[0] = color.r;
  FOG_SUN[1] = color.g;
  FOG_SUN[2] = color.b;
  FOG_SUN[3] = strength;
}

/** GLSL for custom (non-three-chunk) shaders that want the identical fog. Needs uniforms from fogUniforms(). */
export const FOG_GLSL = parsFragment;
