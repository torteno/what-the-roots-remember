// IMPOSTORS: each tree variant is rendered once (orthographic, from the side) into an albedo atlas
// and a normal atlas; distant trees are drawn as camera-facing (Y-axis) billboards lit with the
// baked normals so they match the real trees' lighting and fog. One draw call for thousands.
import * as THREE from 'three';
import { U } from '../../uniforms';
import { E } from '../envUniforms';
import { fogUniforms } from '../fogPatch';
import { CORRUPT_GLSL } from '../glsl';

export interface ImpostorVariant {
  trunk: THREE.BufferGeometry;
  crown: THREE.BufferGeometry;
  trunkMat: THREE.Material; // albedo bake material
  crownMat: THREE.Material;
  width: number;
  height: number;
}

const TILE_W = 192;
const TILE_H = 384;

const normalBakeMat = (map: THREE.Texture | null, alphaTest: number) =>
  new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, uUseMap: { value: map ? 1 : 0 }, uAlphaTest: { value: alphaTest } },
    vertexShader: `varying vec3 vN; varying vec2 vUv; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D map; uniform float uUseMap; uniform float uAlphaTest; varying vec3 vN; varying vec2 vUv;
      void main(){ float a = uUseMap > 0.5 ? texture2D(map, vUv).a : 1.0; if (a < uAlphaTest) discard;
      vec3 n = normalize(vN); if (!gl_FrontFacing) n = n; gl_FragColor = vec4(n * 0.5 + 0.5, 1.0); }`,
    side: THREE.DoubleSide,
  });

export function bakeImpostorAtlas(renderer: THREE.WebGLRenderer, variants: ImpostorVariant[], foliageMap: THREE.Texture) {
  const n = variants.length;
  const W = TILE_W * n, H = TILE_H;
  const mk = () => {
    const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    rt.texture.colorSpace = THREE.NoColorSpace;
    return rt;
  };
  const albedoRT = mk();
  const normalRT = mk();
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -500, 500);
  const prevTarget = renderer.getRenderTarget();
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  const prevAuto = renderer.autoClear;
  const prevShadow = renderer.shadowMap.enabled;
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 0);
  const nrmTrunk = normalBakeMat(null, 0);
  const nrmCrown = normalBakeMat(foliageMap, 0.5);
  for (const [rt, pass] of [
    [albedoRT, 'albedo'],
    [normalRT, 'normal'],
  ] as const) {
    renderer.setRenderTarget(rt);
    renderer.clear(true, true, true);
    variants.forEach((v, i) => {
      scene.clear();
      const t = new THREE.Mesh(v.trunk, pass === 'albedo' ? v.trunkMat : nrmTrunk);
      const c = new THREE.Mesh(v.crown, pass === 'albedo' ? v.crownMat : nrmCrown);
      scene.add(t, c);
      cam.left = -v.width / 2;
      cam.right = v.width / 2;
      cam.bottom = 0;
      cam.top = v.height;
      cam.position.set(0, 0, 100);
      cam.lookAt(0, 0, 0);
      cam.updateProjectionMatrix();
      rt.viewport.set(i * TILE_W, 0, TILE_W, TILE_H);
      rt.scissor.set(i * TILE_W, 0, TILE_W, TILE_H);
      rt.scissorTest = true;
      renderer.setRenderTarget(rt);
      renderer.render(scene, cam);
    });
    rt.scissorTest = false;
    rt.viewport.set(0, 0, W, H);
  }
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevClear, prevAlpha);
  renderer.autoClear = prevAuto;
  renderer.shadowMap.enabled = prevShadow;
  nrmTrunk.dispose();
  nrmCrown.dispose();
  return { albedo: albedoRT.texture, normal: normalRT.texture, count: n };
}

/** Billboard material for the impostor InstancedBufferGeometry. */
export function createImpostorMaterial(albedo: THREE.Texture, normal: THREE.Texture, sizes: THREE.Vector2[]) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...fogUniforms(),
      tAlbedo: { value: albedo },
      tNormal: { value: normal },
      uCount: { value: sizes.length },
      uSizes: { value: sizes },
      uSunDir: U.uSunDir,
      uCorruption: U.uCorruption,
      uSunLight: E.uSunLight,
      uHemiSky: E.uHemiSky,
      uHemiGround: E.uHemiGround,
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      attribute vec3 iOffset;
      attribute vec4 iParams; // scale, variant, tint, unused
      uniform float uCount;
      uniform vec2 uSizes[${sizes.length}];
      varying vec2 vUv;
      varying vec3 vRight;
      varying vec3 vToCam;
      varying float vTint;
      void main() {
        int vi = int(iParams.y + 0.5);
        vec2 sz = uSizes[vi] * iParams.x;
        vec3 toCam = cameraPosition - iOffset;
        toCam.y = 0.0;
        toCam = normalize(toCam + vec3(1e-4, 0.0, 0.0));
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
        vec3 wp = iOffset + right * position.x * sz.x + vec3(0.0, 1.0, 0.0) * position.y * sz.y;
        vRight = right;
        vToCam = toCam;
        vTint = iParams.z;
        vUv = vec2((iParams.y + position.x + 0.5) / uCount, position.y);
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D tAlbedo;
      uniform sampler2D tNormal;
      uniform vec3 uSunDir, uSunLight, uHemiSky, uHemiGround;
      uniform float uCorruption;
      varying vec2 vUv;
      varying vec3 vRight;
      varying vec3 vToCam;
      varying float vTint;
      ${CORRUPT_GLSL}
      void main() {
        vec4 a = texture2D(tAlbedo, vUv);
        if (a.a < 0.5) discard;
        // corruption thins distant crowns too: drop foliage (green-dominant texels) in coarse patches
        vec2 cell = floor(vUv * vec2(150.0, 44.0)) + vTint * 37.0;
        float ch = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        if (a.g > a.r * 1.05 && ch < uCorruption * 0.5) discard;
        vec3 nb = texture2D(tNormal, vUv).xyz * 2.0 - 1.0;
        vec3 n = normalize(vRight * nb.x + vec3(0.0, 1.0, 0.0) * nb.y + vToCam * nb.z);
        vec3 alb = a.rgb * vTint;
        alb = wCorrupt(alb, uCorruption * 0.6);
        vec3 hemi = mix(uHemiGround, uHemiSky, n.y * 0.5 + 0.5);
        float ndl = max(dot(n, uSunDir), 0.0) * 0.75 + 0.1;
        gl_FragColor = vec4(alb * RECIPROCAL_PI * (hemi + uSunLight * ndl), 1.0);
        #include <fog_fragment>
      }`,
    fog: true,
  });
}
