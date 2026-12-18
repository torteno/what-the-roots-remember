// The Engine owns the WebGL renderer, the post-processing chain and the main loop.
// There is exactly ONE engine for the whole app (see `getEngine()`).
import * as THREE from 'three';
import { PostFX } from './postfx';
import { detectQuality, getPreset, type QualityLevel, type QualitySettings } from './quality';
import { bus } from './events';

export type UpdateFn = (dt: number, t: number) => void;

interface Sub {
  fn: UpdateFn;
  priority: number;
}

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  readonly post: PostFX;
  quality: QualitySettings;
  /** seconds since start (scaled by timeScale) */
  time = 0;
  /** global time scale, e.g. 0.25 for slow motion */
  timeScale = 1;
  /** set false to stop 3D rendering (e.g. on 2D-only screens) while still ticking updates */
  renderingEnabled = true;
  /** if true, post-processing is bypassed (debug / very low-end) */
  bypassPost = false;
  autoQuality = true;

  private subs: Sub[] = [];
  private raf = 0;
  private last = 0;
  private running = false;
  private frameTimes: number[] = [];
  private adaptCooldown = 4;
  readonly stats = { fps: 60, frameMs: 16, drawCalls: 0, triangles: 0 };

  constructor(container: HTMLElement) {
    this.quality = getPreset(detectQuality());
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'gl';
    container.prepend(this.canvas);
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      stencil: false,
      depth: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping; // tone mapping happens in post
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.pixelRatio));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, this.quality.drawDistance);
    this.post = new PostFX(this.renderer, this.scene, this.camera, this.quality);

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** Switch the active scene + camera that gets rendered. */
  setView(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.scene = scene;
    this.camera = camera;
    camera.far = Math.max(camera.far, this.quality.drawDistance);
    camera.updateProjectionMatrix();
    this.post.setView(scene, camera);
    this.resize();
  }

  setQuality(level: QualityLevel, persist = true) {
    this.quality = getPreset(level);
    if (persist) localStorage.setItem('wtr_quality', level);
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.pixelRatio));
    this.post.setQuality(this.quality);
    this.resize();
    bus.emit('quality:changed', { level });
  }

  /** Register a per-frame update. Lower priority runs first. Returns an unsubscribe fn. */
  /**
   * Compile every shader and upload every texture a scene will need, BEFORE it is shown, so the first sight of a
   * material never freezes a frame (the opening's hitches, a chapter's first cutscene).
   * - Hidden objects are compiled too (they are made visible for the compile only, then restored).
   * - Pass one camera per distinct "look" (interior, village, canyon, cave...): lights/fog/shadow state is per view.
   * - With `render: true` it also draws one frame per camera into a tiny target, which compiles the shadow-depth
   *   programs and anything compile() misses (onBeforeCompile variants that depend on the frame).
   * Await it behind a loading/fade state; it yields between cameras so the page stays responsive.
   */
  async prewarm(scene: THREE.Scene, cameras: THREE.Camera[], opts: { render?: boolean } = {}) {
    const r = this.renderer;
    const hidden: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    const textures = new Set<THREE.Texture>();
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m])
        for (const v of Object.values(mat)) if (v && (v as THREE.Texture).isTexture) textures.add(v as THREE.Texture);
    });
    try {
      for (const t of textures) {
        try {
          r.initTexture(t);
        } catch {
          /* render targets / video textures */
        }
      }
      const rt = opts.render ? new THREE.WebGLRenderTarget(64, 64) : null;
      for (const cam of cameras) {
        try {
          await r.compileAsync(scene, cam);
        } catch {
          r.compile(scene, cam);
        }
        if (rt) {
          const prev = r.getRenderTarget();
          r.setRenderTarget(rt);
          r.render(scene, cam);
          r.setRenderTarget(prev);
        }
        await new Promise<void>((res) => requestAnimationFrame(() => res()));
      }
      rt?.dispose();
    } finally {
      for (const o of hidden) o.visible = false;
    }
  }

  onUpdate(fn: UpdateFn, priority = 0): () => void {
    const sub = { fn, priority };
    this.subs.push(sub);
    this.subs.sort((a, b) => a.priority - b.priority);
    return () => {
      const i = this.subs.indexOf(sub);
      if (i >= 0) this.subs.splice(i, 1);
    };
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const rawDt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      const dt = rawDt * this.timeScale;
      this.time += dt;
      // stats count every pass of the frame (scene, shadows, post), not just the last one
      this.renderer.info.reset();
      for (const s of this.subs) s.fn(dt, this.time);
      this.post.update(rawDt, this.time);
      if (this.renderingEnabled) {
        if (this.bypassPost) this.renderer.render(this.scene, this.camera);
        else this.post.render(rawDt);
      }
      this.trackPerformance(rawDt);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private trackPerformance(dt: number) {
    this.frameTimes.push(dt);
    if (this.frameTimes.length > 90) this.frameTimes.shift();
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.stats.frameMs = avg * 1000;
    this.stats.fps = 1 / avg;
    const info = this.renderer.info.render;
    this.stats.drawCalls = info.calls;
    this.stats.triangles = info.triangles;
    if (!this.autoQuality || !this.renderingEnabled || document.hidden) return;
    this.adaptCooldown -= dt;
    if (this.adaptCooldown > 0 || this.frameTimes.length < 90) return;
    // Adaptive resolution: keep the game smooth on school laptops.
    const pr = this.renderer.getPixelRatio();
    if (this.stats.fps < 32 && pr > 0.55) {
      this.renderer.setPixelRatio(Math.max(0.55, pr * 0.85));
      this.resize();
      this.adaptCooldown = 3;
    } else if (this.stats.fps > 57 && pr < Math.min(window.devicePixelRatio, this.quality.pixelRatio) - 0.01) {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.pixelRatio, pr * 1.1));
      this.resize();
      this.adaptCooldown = 5;
    }
  }
}

let _engine: Engine | null = null;
/** Lazily create the singleton engine, mounted into #app (or body). */
export function getEngine(): Engine {
  if (!_engine) {
    const host = document.getElementById('app') ?? document.body;
    _engine = new Engine(host);
    (window as any).__engine = _engine; // debug handle
  }
  return _engine;
}
