// Post-processing pipeline (pmndrs/postprocessing). One instance lives on the Engine.
// Call the setters from gameplay / cinematics; everything is damped toward targets each frame
// so you can just "set and forget".
import * as THREE from 'three';
import {
  BlendFunction,
  BloomEffect,
  ChromaticAberrationEffect,
  DepthOfFieldEffect,
  Effect,
  EffectComposer,
  EffectPass,
  GodRaysEffect,
  KernelSize,
  NoiseEffect,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import type { QualitySettings } from './quality';
import { damp } from './math';

const gradeFrag = /* glsl */ `
uniform float exposure;
uniform float saturation;
uniform float contrast;
uniform vec3 tint;
uniform vec3 lift;
uniform float stress;
uniform float pulse;
uniform float fade;
uniform vec3 fadeColor;
uniform float silver;
uniform float time;

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = inputColor.rgb * exposure;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, saturation);
  // contrast: S-curve in perceptual (gamma) space that keeps 0 → 0 and 1 → 1, so shadows never crush to pure black
  // (this runs after tone mapping on linear values; a linear pivot at 0.5 clipped everything below ~0.05 to zero)
  vec3 g = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  vec3 lo = 0.5 * pow(2.0 * g, vec3(contrast));
  vec3 hi = 1.0 - 0.5 * pow(max(2.0 - 2.0 * g, 0.0), vec3(contrast));
  g = mix(lo, hi, step(0.5, g));
  c = pow(g, vec3(2.2)) + max(c - 1.0, 0.0);
  c = c * tint + lift;
  // "silver" grade: cold, metallic desaturation as tungsten corrupts the world
  float sl = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 silverCol = vec3(sl) * vec3(0.92, 0.98, 1.06) + vec3(0.0, 0.01, 0.025);
  c = mix(c, silverCol, silver * 0.55);
  // heart stress: pulsing red-dark vignette + desaturation + slight tunnel vision
  vec2 d = uv - 0.5;
  float r = length(d * vec2(1.0, 0.8));
  float v = smoothstep(0.18, 0.78, r) * stress * (0.55 + 0.45 * pulse);
  c = mix(c, c * vec3(0.42, 0.04, 0.07), clamp(v, 0.0, 1.0));
  float sl2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, vec3(sl2), stress * 0.4);
  // fade to colour (transitions)
  c = mix(c, fadeColor, clamp(fade, 0.0, 1.0));
  outputColor = vec4(max(c, 0.0), inputColor.a);
}
`;

export class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', gradeFrag, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, THREE.Uniform>([
        ['exposure', new THREE.Uniform(1)],
        ['saturation', new THREE.Uniform(1)],
        ['contrast', new THREE.Uniform(1)],
        ['tint', new THREE.Uniform(new THREE.Color(1, 1, 1))],
        ['lift', new THREE.Uniform(new THREE.Color(0, 0, 0))],
        ['stress', new THREE.Uniform(0)],
        ['pulse', new THREE.Uniform(0)],
        ['fade', new THREE.Uniform(0)],
        ['fadeColor', new THREE.Uniform(new THREE.Color(0, 0, 0))],
        ['silver', new THREE.Uniform(0)],
        ['time', new THREE.Uniform(0)],
      ]),
    });
  }
  u(name: string) {
    return this.uniforms.get(name)!;
  }
}

export interface GradeSettings {
  exposure: number;
  saturation: number;
  contrast: number;
  tint: THREE.ColorRepresentation;
  lift: THREE.ColorRepresentation;
}

export const GRADES: Record<string, GradeSettings> = {
  neutral: { exposure: 1, saturation: 1, contrast: 1, tint: 0xffffff, lift: 0x000000 },
  dawn: { exposure: 1.05, saturation: 1.08, contrast: 1.04, tint: 0xfff1e0, lift: 0x02040a },
  day: { exposure: 1.0, saturation: 1.12, contrast: 1.05, tint: 0xfffaf2, lift: 0x000000 },
  dusk: { exposure: 1.0, saturation: 1.15, contrast: 1.08, tint: 0xffe2c8, lift: 0x06020a },
  night: { exposure: 1.1, saturation: 0.9, contrast: 1.1, tint: 0xd8e6ff, lift: 0x01030a },
  cave: { exposure: 1.15, saturation: 0.85, contrast: 1.15, tint: 0xd9fff4, lift: 0x000304 },
  silver: { exposure: 1.05, saturation: 0.75, contrast: 1.12, tint: 0xe8f4ff, lift: 0x02040a },
  memory: { exposure: 1.1, saturation: 0.55, contrast: 0.95, tint: 0xffe8c8, lift: 0x0a0604 },
  ruin: { exposure: 0.95, saturation: 0.7, contrast: 1.12, tint: 0xe6eef8, lift: 0x030405 },
};

export class PostFX {
  composer: EffectComposer;
  renderPass: RenderPass;
  grade = new GradeEffect();
  bloom: BloomEffect;
  vignette: VignetteEffect;
  noise: NoiseEffect;
  tone: ToneMappingEffect;
  chroma: ChromaticAberrationEffect;
  smaa: SMAAEffect;
  dof: DepthOfFieldEffect | null = null;
  godRays: GodRaysEffect | null = null;
  private godRaySource: THREE.Mesh | THREE.Points | null = null;

  /** damped targets */
  target = {
    exposure: 1, saturation: 1, contrast: 1, tint: new THREE.Color(1, 1, 1), lift: new THREE.Color(0, 0, 0),
    stress: 0, fade: 0, silver: 0, bloom: 1.1, chroma: 0, vignette: 0.45, dofBokeh: 0,
  };
  private cur = { stress: 0, silver: 0, bloom: 1.1, chroma: 0, vignette: 0.45, dofBokeh: 0 };
  private fadeSpeed = 3;
  private flashT = 0;
  private flashColor = new THREE.Color(1, 1, 1);
  /** damped base lift (the uniform gets base + flash each frame, so flashes never accumulate) */
  private baseLift = new THREE.Color(0, 0, 0);
  private pulsePhase = 0;
  heartBpm = 70;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    private quality: QualitySettings,
  ) {
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.renderPass = new RenderPass(scene, camera);
    this.bloom = new BloomEffect({
      intensity: 1.1,
      luminanceThreshold: 0.72,
      luminanceSmoothing: 0.22,
      mipmapBlur: true,
      radius: 0.78,
      kernelSize: KernelSize.LARGE,
    });
    this.vignette = new VignetteEffect({ offset: 0.32, darkness: 0.45 });
    this.noise = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
    this.noise.blendMode.opacity.value = 0.06;
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    this.chroma = new ChromaticAberrationEffect({ offset: new THREE.Vector2(0, 0), radialModulation: true, modulationOffset: 0.25 });
    this.smaa = new SMAAEffect({ preset: SMAAPreset.MEDIUM });
    this.rebuild();
  }

  /** Rebuild the pass chain (after quality change or adding god rays / dof). */
  rebuild() {
    this.composer.removeAllPasses();
    this.composer.addPass(this.renderPass);
    const q = this.quality;
    if (q.dof) {
      if (!this.dof) this.dof = new DepthOfFieldEffect(this.camera, { focusDistance: 12, focusRange: 8, bokehScale: 0 });
      this.composer.addPass(new EffectPass(this.camera, this.dof));
    }
    const main: Effect[] = [];
    if (q.godRays && this.godRaySource) {
      if (!this.godRays) {
        this.godRays = new GodRaysEffect(this.camera, this.godRaySource, {
          samples: 48, density: 0.94, decay: 0.93, weight: 0.38, exposure: 0.42, clampMax: 1, blur: true,
          kernelSize: KernelSize.SMALL, resolutionScale: 0.5,
        });
      }
      main.push(this.godRays);
    }
    if (q.bloom) main.push(this.bloom);
    main.push(this.tone, this.grade, this.vignette, this.noise);
    this.composer.addPass(new EffectPass(this.camera, ...main));
    if (q.chromatic) this.composer.addPass(new EffectPass(this.camera, this.chroma));
    if (q.smaa) this.composer.addPass(new EffectPass(this.camera, this.smaa));
  }

  setView(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const camChanged = camera !== this.camera;
    this.scene = scene;
    this.camera = camera;
    this.composer.setMainScene(scene);
    this.composer.setMainCamera(camera);
    if (camChanged) {
      // effects bound to a camera must be recreated
      this.dof?.dispose();
      this.dof = null;
      this.godRays?.dispose();
      this.godRays = null;
      this.rebuild();
    }
  }

  setQuality(q: QualitySettings) {
    this.quality = q;
    this.rebuild();
  }

  /** Provide a bright sun disc mesh (transparent, depthWrite=false) to enable god rays. null disables. */
  setGodRaysSource(mesh: THREE.Mesh | THREE.Points | null) {
    this.godRaySource = mesh;
    this.godRays?.dispose();
    this.godRays = null;
    this.rebuild();
  }
  setGodRaysStrength(weight: number, exposure = 0.42) {
    if (!this.godRays) return;
    const m: any = (this.godRays as any).godRaysMaterial;
    if (m?.uniforms) {
      m.uniforms.weight.value = weight;
      m.uniforms.exposure.value = exposure;
    }
  }

  /** Smoothly move to a named grade (see GRADES) or custom settings. */
  setGrade(g: keyof typeof GRADES | Partial<GradeSettings>) {
    const s = typeof g === 'string' ? GRADES[g] : { ...GRADES.neutral, ...g };
    this.target.exposure = s.exposure;
    this.target.saturation = s.saturation;
    this.target.contrast = s.contrast;
    this.target.tint.set(s.tint);
    this.target.lift.set(s.lift);
  }
  /** 0..1 heartbeat stress overlay. bpm drives the pulse rate. */
  setStress(v: number, bpm = this.heartBpm) {
    this.target.stress = v;
    this.heartBpm = bpm;
  }
  /** 0..1 tungsten "silver" grade. */
  setSilver(v: number) {
    this.target.silver = v;
  }
  setBloom(intensity: number) {
    this.target.bloom = intensity;
  }
  setChromatic(amount: number) {
    this.target.chroma = amount;
  }
  setVignette(darkness: number) {
    this.target.vignette = darkness;
  }
  /** Depth of field. bokeh 0 disables blur. Only active on high+ quality. */
  setDOF(focusDistance: number, focusRange = 8, bokeh = 2.5) {
    this.target.dofBokeh = bokeh;
    if (this.dof) {
      (this.dof.cocMaterial as any).focusDistance = focusDistance;
      (this.dof.cocMaterial as any).focusRange = focusRange;
    }
  }
  /** Fade the whole frame to a colour. value 1 = fully covered. */
  fadeTo(value: number, color: THREE.ColorRepresentation = 0x000000, speed = 3) {
    this.target.fade = value;
    this.fadeSpeed = speed;
    this.grade.u('fadeColor').value.set(color);
  }
  /** Instantly set fade (no damping). */
  setFade(value: number, color: THREE.ColorRepresentation = 0x000000) {
    this.target.fade = value;
    this.grade.u('fade').value = value;
    this.grade.u('fadeColor').value.set(color);
  }
  /** Brief additive flash (e.g. title hit, lightning, impact). */
  flash(color: THREE.ColorRepresentation = 0xffffff, strength = 1) {
    this.flashColor.set(color);
    this.flashT = strength;
  }

  /** Jump every damped value to its target immediately (hard cuts in cinematics). Fade and flash are left alone. */
  snap() {
    const g = this.grade;
    const T = this.target;
    g.u('exposure').value = T.exposure;
    g.u('saturation').value = T.saturation;
    g.u('contrast').value = T.contrast;
    (g.u('tint').value as THREE.Color).copy(T.tint);
    this.baseLift.copy(T.lift);
    (g.u('lift').value as THREE.Color).copy(T.lift);
    this.cur.stress = T.stress;
    this.cur.silver = T.silver;
    this.cur.bloom = T.bloom;
    this.cur.chroma = T.chroma;
    this.cur.vignette = T.vignette;
    this.cur.dofBokeh = T.dofBokeh;
    this.update(0, this.grade.u('time').value as number);
  }

  update(dt: number, t: number) {
    const g = this.grade;
    const T = this.target;
    g.u('exposure').value = damp(g.u('exposure').value, T.exposure, 2.5, dt);
    g.u('saturation').value = damp(g.u('saturation').value, T.saturation, 2.5, dt);
    g.u('contrast').value = damp(g.u('contrast').value, T.contrast, 2.5, dt);
    (g.u('tint').value as THREE.Color).lerp(T.tint, 1 - Math.exp(-2.5 * dt));
    this.baseLift.lerp(T.lift, 1 - Math.exp(-2.5 * dt));
    this.cur.stress = damp(this.cur.stress, T.stress, 3, dt);
    this.cur.silver = damp(this.cur.silver, T.silver, 1.5, dt);
    this.cur.bloom = damp(this.cur.bloom, T.bloom, 4, dt);
    this.cur.chroma = damp(this.cur.chroma, T.chroma, 6, dt);
    this.cur.vignette = damp(this.cur.vignette, T.vignette, 3, dt);
    this.cur.dofBokeh = damp(this.cur.dofBokeh, T.dofBokeh, 3, dt);
    g.u('stress').value = this.cur.stress;
    g.u('silver').value = this.cur.silver;
    g.u('time').value = t;
    g.u('fade').value = damp(g.u('fade').value, T.fade, this.fadeSpeed, dt);

    // heartbeat pulse: "lub-dub" shape at bpm
    this.pulsePhase += (dt * this.heartBpm) / 60;
    const p = this.pulsePhase % 1;
    const lub = Math.exp(-Math.pow((p - 0.05) / 0.05, 2));
    const dub = 0.7 * Math.exp(-Math.pow((p - 0.25) / 0.05, 2));
    g.u('pulse').value = Math.min(1, lub + dub);

    // flash: fast exponential decay, added on top of the damped base lift (never accumulates)
    const lift = g.u('lift').value as THREE.Color;
    lift.copy(this.baseLift);
    if (this.flashT > 0.001) {
      this.flashT *= Math.exp(-6 * dt);
      lift.r += this.flashColor.r * this.flashT;
      lift.g += this.flashColor.g * this.flashT;
      lift.b += this.flashColor.b * this.flashT;
    } else this.flashT = 0;

    this.bloom.intensity = this.cur.bloom;
    const ca = this.cur.chroma + this.cur.stress * 0.0025;
    this.chroma.offset.set(ca, ca * 0.6);
    this.vignette.darkness = this.cur.vignette + this.cur.stress * 0.3;
    if (this.dof) (this.dof as any).bokehScale = this.cur.dofBokeh;
  }

  setSize(w: number, h: number) {
    this.composer.setSize(w, h);
  }

  render(dt: number) {
    this.composer.render(dt);
  }
}
