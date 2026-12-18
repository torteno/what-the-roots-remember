// PHOTO MODE. Freeze the story (or the menu vista), fly a free camera, dress the shot with lens,
// colour and framing controls, and save a full-resolution PNG.
// Entry: story pause menu → "Photo Mode" (injected by storyHooks.ts), or the main menu corner link.
// Everything it touches (camera, post grade, depth of field, time of day, time scale) is snapshotted
// on entry and restored on exit, so the story continues exactly where it was paused.
import * as THREE from 'three';
import { app } from '../../app';
import { audio } from '../../audio';
import { getEngine, type Engine } from '../../core/engine';
import { save } from '../../core/save';
import { h } from '../../ui/dom';
import { toast } from '../../ui/overlay';
import { applyGraphics } from '../graphics';
import { prefs, setPref } from '../prefs';
import { rings } from '../rings/rings';
import { getStory, overStory } from '../storyHooks';
import { segmented, slider, toggle, type Control } from '../ui/kit';
import { openLayer, type Layer } from '../ui/layer';

type Look = 'natural' | 'golden' | 'moss' | 'silver' | 'memory' | 'noir' | 'dream';
type Aspect = 'free' | '16:9' | '2.39:1' | '1:1' | '4:5' | '9:16';

interface LookDef {
  label: string;
  exposure?: number;
  saturation?: number;
  contrast?: number;
  tint?: number;
  lift?: number;
  vignette?: number;
  bloom?: number;
}

const LOOKS: Record<Look, LookDef> = {
  natural: { label: 'Natural' },
  golden: { label: 'Golden', saturation: 1.16, contrast: 1.06, tint: 0xffe2bc, lift: 0x0a0502, vignette: 0.5 },
  moss: { label: 'Moss', saturation: 1.04, contrast: 1.06, tint: 0xd6fff1, lift: 0x000a08, vignette: 0.5 },
  silver: { label: 'Silver', saturation: 0.5, contrast: 1.16, tint: 0xe2f0ff, lift: 0x02060c, vignette: 0.55 },
  memory: { label: 'Memory', exposure: 1.08, saturation: 0.42, contrast: 0.9, tint: 0xffe6c4, lift: 0x140b04, vignette: 0.7 },
  noir: { label: 'Noir', saturation: 0, contrast: 1.38, tint: 0xffffff, lift: 0x000000, vignette: 0.75 },
  dream: { label: 'Dream', exposure: 1.1, saturation: 0.88, contrast: 0.9, tint: 0xfff0f6, lift: 0x0a0610, bloom: 1.9, vignette: 0.4 },
};

const ASPECTS: Record<Aspect, number | null> = { free: null, '16:9': 16 / 9, '2.39:1': 2.39, '1:1': 1, '4:5': 4 / 5, '9:16': 9 / 16 };

interface PostSnap {
  exposure: number;
  saturation: number;
  contrast: number;
  tint: THREE.Color;
  lift: THREE.Color;
  stress: number;
  bloom: number;
  vignette: number;
  chroma: number;
  dofBokeh: number;
  grain: number;
  dofFocus: number | null;
  dofRange: number | null;
}

let active: PhotoMode | null = null;

export function photoModeActive() {
  return !!active;
}

export async function openPhotoMode() {
  if (active) return;
  if (app.current !== 'story' && app.current !== 'menu') return;
  const s = getStory();
  if (s?.minigameActive) return;
  await overStory(async () => {
    const { createWorld } = await import('../../world/World');
    const world = await createWorld();
    const pm = new PhotoMode(getEngine(), world, !!s);
    active = pm;
    try {
      await pm.run();
    } finally {
      active = null;
    }
  });
}

class PhotoMode {
  private layer!: Layer;
  private cam: THREE.PerspectiveCamera;
  private snapCam: { pos: THREE.Vector3; quat: THREE.Quaternion; fov: number; up: THREE.Vector3 };
  private snapPost!: PostSnap;
  private snapQuality: Engine['quality'];
  private snapTimeScale: number;
  private snapHour: number;
  private origin: THREE.Vector3;
  private radius: number;
  private inWorldScene: boolean;
  private yaw = 0;
  private pitch = 0;
  private roll = 0;
  private fov = 55;
  private vel = new THREE.Vector3();
  private keys = new Set<string>();
  private dragging = false;
  private dragLast = new THREE.Vector2();
  private lookAcc = new THREE.Vector2();
  private pinch: { id1: number; id2: number; d: number } | null = null;
  private touches = new Map<number, THREE.Vector2>();
  private off: (() => void) | null = null;
  private uiHidden = false;
  private gridOn = false;
  private look: Look = 'natural';
  private adj = { exposure: 0, contrast: 1, saturation: 1, vignette: -1, bloom: 1 };
  private dofOn = true;
  private focus = 12;
  private aperture = 1.4; // a gentle default; the slider goes up to a very shallow 7
  private aspect: Aspect = 'free';
  private freeze = true;
  private hour = 12;
  private gallery: { url: string; name: string }[] = [];
  private frameEl!: HTMLElement;
  private masks!: HTMLElement[];
  private gridEl!: HTMLElement;
  private wmEl!: HTMLElement;
  private flashEl!: HTMLElement;
  private reticle!: HTMLElement;
  private galleryEl!: HTMLElement;
  private controls: Control[] = [];
  private boundsHint!: HTMLElement;
  private boundsT = 0;
  private padPrev: boolean[] = [];
  private resolveRun: (() => void) | null = null;
  private exiting = false;

  constructor(
    private engine: Engine,
    private world: any,
    private fromStory: boolean,
  ) {
    const e = engine;
    this.cam = e.camera;
    this.snapCam = { pos: this.cam.position.clone(), quat: this.cam.quaternion.clone(), fov: this.cam.fov, up: this.cam.up.clone() };
    this.snapQuality = e.quality;
    this.snapTimeScale = e.timeScale;
    this.inWorldScene = e.scene === world.scene;
    this.snapHour = typeof world.timeOfDay === 'number' ? world.timeOfDay : 12;
    this.hour = this.snapHour;
    this.origin = this.cam.position.clone();
    this.radius = this.inWorldScene ? (fromStory ? 60 : 140) : 16;
    const eu = new THREE.Euler().setFromQuaternion(this.cam.quaternion, 'YXZ');
    this.yaw = eu.y;
    this.pitch = eu.x;
    this.roll = 0;
    this.fov = this.cam.fov;
    this.freeze = fromStory;
    this.snapshotPost();
  }

  // ------------------------------------------------------------------------------- lifecycle

  run() {
    const e = this.engine;
    document.body.classList.add('wtr-photo');
    // depth of field is available on every quality tier inside photo mode
    if (!e.quality.dof) {
      e.quality = { ...e.quality, dof: true };
      e.post.setQuality(e.quality);
    }
    e.timeScale = this.freeze ? 0 : 1;
    e.post.target.stress = 0;
    this.focus = this.estimateFocus();
    this.buildUi();
    this.applyLook();
    this.off = e.onUpdate((_dt) => this.update(), 45);
    audio.sfx('shimmer', { volume: 0.35 });
    return new Promise<void>((res) => (this.resolveRun = res));
  }

  private exit() {
    if (this.exiting) return;
    this.exiting = true;
    const e = this.engine;
    this.off?.();
    // camera
    this.cam.position.copy(this.snapCam.pos);
    this.cam.quaternion.copy(this.snapCam.quat);
    this.cam.up.copy(this.snapCam.up);
    this.cam.fov = this.snapCam.fov;
    this.cam.updateProjectionMatrix();
    // world + time
    if (this.inWorldScene && Math.abs(this.hour - this.snapHour) > 0.001) this.world.setTimeOfDay(this.snapHour, 0);
    e.timeScale = this.snapTimeScale;
    // post + quality
    this.restorePost();
    e.quality = this.snapQuality;
    applyGraphics(true);
    this.restoreDofParams();
    document.body.classList.remove('wtr-photo');
    for (const g of this.gallery) setTimeout(() => URL.revokeObjectURL(g.url), 60000);
    audio.sfx('ui_back', { volume: 0.6 });
    this.layer.close();
    this.resolveRun?.();
  }

  // ------------------------------------------------------------------------------- post snapshot

  private snapshotPost() {
    const p = this.engine.post;
    const T = p.target;
    const coc: any = p.dof?.cocMaterial;
    this.snapPost = {
      exposure: T.exposure,
      saturation: T.saturation,
      contrast: T.contrast,
      tint: T.tint.clone(),
      lift: T.lift.clone(),
      stress: T.stress,
      bloom: T.bloom,
      vignette: T.vignette,
      chroma: T.chroma,
      dofBokeh: T.dofBokeh,
      grain: p.noise.blendMode.opacity.value,
      dofFocus: coc ? coc.focusDistance : null,
      dofRange: coc ? coc.focusRange : null,
    };
  }

  private restorePost() {
    const p = this.engine.post;
    const T = p.target;
    const s = this.snapPost;
    T.exposure = s.exposure;
    T.saturation = s.saturation;
    T.contrast = s.contrast;
    T.tint.copy(s.tint);
    T.lift.copy(s.lift);
    T.stress = s.stress;
    T.bloom = s.bloom;
    T.vignette = s.vignette;
    T.chroma = s.chroma;
    T.dofBokeh = s.dofBokeh;
    p.noise.blendMode.opacity.value = s.grain;
    p.snap();
  }

  private restoreDofParams() {
    const coc: any = this.engine.post.dof?.cocMaterial;
    if (coc && this.snapPost.dofFocus !== null) {
      coc.focusDistance = this.snapPost.dofFocus;
      coc.focusRange = this.snapPost.dofRange;
    }
  }

  private applyLook() {
    const p = this.engine.post;
    const T = p.target;
    const s = this.snapPost;
    const L = LOOKS[this.look];
    const baseExp = L.exposure ?? s.exposure;
    T.exposure = baseExp * Math.pow(2, this.adj.exposure);
    T.saturation = (L.saturation ?? s.saturation) * this.adj.saturation;
    T.contrast = (L.contrast ?? s.contrast) * this.adj.contrast;
    T.tint.set(L.tint ?? s.tint.getHex());
    if (L.tint === undefined) T.tint.copy(s.tint);
    if (L.lift !== undefined) T.lift.set(L.lift);
    else T.lift.copy(s.lift);
    const vig = this.adj.vignette >= 0 ? this.adj.vignette : L.vignette ?? s.vignette;
    T.vignette = vig;
    T.bloom = (L.bloom ?? 1) * s.bloom * this.adj.bloom;
    T.chroma = 0;
    T.stress = 0;
    T.dofBokeh = this.dofOn ? this.aperture : 0;
    const coc: any = p.dof?.cocMaterial;
    if (coc) {
      coc.focusDistance = this.focus;
      coc.focusRange = Math.max(0.6, this.focus * 0.35);
    }
    p.noise.blendMode.opacity.value = prefs.filmGrain ? s.grain || 0.06 : 0;
    p.snap();
  }

  // ------------------------------------------------------------------------------- per frame

  private update() {
    const dt = Math.min(0.05, this.engine.stats.frameMs / 1000 || 1 / 60);
    const k = this.keys;
    const pad = this.readPad();
    // look
    const zoomK = this.fov / 55;
    let lx = this.lookAcc.x * 0.0032 * zoomK;
    let ly = this.lookAcc.y * 0.0032 * zoomK;
    this.lookAcc.set(0, 0);
    lx += pad.rx * dt * 2.4 * zoomK;
    ly += pad.ry * dt * 2.4 * zoomK;
    const invert = save.settings.invertY ? -1 : 1;
    this.yaw -= lx;
    this.pitch = THREE.MathUtils.clamp(this.pitch - ly * invert, -1.5, 1.5);
    if (k.has('KeyZ')) this.roll += dt * 0.6;
    if (k.has('KeyC')) this.roll -= dt * 0.6;
    if (pad.lb) this.fov = THREE.MathUtils.clamp(this.fov + dt * 30, 12, 100);
    if (pad.rb) this.fov = THREE.MathUtils.clamp(this.fov - dt * 30, 12, 100);

    // move
    const fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - pad.ly;
    const str = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) + pad.lx;
    const up = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0) + pad.rt - pad.lt;
    const fast = k.has('ShiftLeft') || k.has('ShiftRight') || pad.l3 ? 4 : 1;
    const slow = k.has('AltLeft') || k.has('ControlLeft') ? 0.25 : 1;
    const speed = 7 * fast * slow * (this.inWorldScene ? 1 : 0.4);
    const cp = Math.cos(this.pitch);
    const f = new THREE.Vector3(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    const r = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const want = new THREE.Vector3().addScaledVector(f, fwd).addScaledVector(r, str).addScaledVector(new THREE.Vector3(0, 1, 0), up);
    if (want.lengthSq() > 1) want.normalize();
    want.multiplyScalar(speed);
    this.vel.lerp(want, 1 - Math.exp(-8 * dt));
    const pos = this.cam.position.clone().addScaledVector(this.vel, dt);

    // bounds: a sphere around where the shot started, and never below the ground
    const d = pos.clone().sub(this.origin);
    if (d.length() > this.radius) {
      pos.copy(this.origin).addScaledVector(d.normalize(), this.radius);
      this.boundsT = 1.2;
    }
    const g = this.groundUnder(pos);
    if (g !== null && pos.y < g + 0.35) pos.y = g + 0.35;
    this.cam.position.copy(pos);
    this.cam.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, this.roll, 'YXZ'));
    if (Math.abs(this.cam.fov - this.fov) > 0.001) {
      this.cam.fov = this.fov;
      this.cam.updateProjectionMatrix();
    }
    if (this.boundsT > 0) this.boundsT -= dt;
    this.boundsHint.classList.toggle('show', this.boundsT > 0);

    // gamepad buttons (edge-triggered)
    if (pad.pressed(0)) void this.capture();
    if (pad.pressed(1)) this.exit();
    if (pad.pressed(3)) this.setUiHidden(!this.uiHidden);
  }

  private groundUnder(p: THREE.Vector3): number | null {
    try {
      if (this.inWorldScene) {
        const t = this.world.heightAt(p.x, p.z);
        const s = this.world.groundAt(p.x, p.y + 0.3, p.z, 0);
        return Math.max(t, s ?? -Infinity);
      }
      const cave = this.world.cave;
      if (cave && this.engine.scene === cave.scene) return cave.groundAt(p.x, p.y + 0.3, p.z, 0);
    } catch {
      /* ignore */
    }
    return null;
  }

  private readPad() {
    const pads = (navigator.getGamepads?.() ?? []).filter((x): x is Gamepad => !!x);
    const p = pads[0];
    const dz = (v: number) => (Math.abs(v) < 0.16 ? 0 : v);
    const cur = p ? p.buttons.map((b) => b.pressed) : [];
    const prev = this.padPrev;
    this.padPrev = cur;
    return {
      lx: p ? dz(p.axes[0] ?? 0) : 0,
      ly: p ? dz(p.axes[1] ?? 0) : 0,
      rx: p ? dz(p.axes[2] ?? 0) : 0,
      ry: p ? dz(p.axes[3] ?? 0) : 0,
      lt: p ? p.buttons[6]?.value ?? 0 : 0,
      rt: p ? p.buttons[7]?.value ?? 0 : 0,
      lb: !!cur[4],
      rb: !!cur[5],
      l3: !!cur[10],
      pressed: (i: number) => !!cur[i] && !prev[i],
    };
  }

  /** Focus distance estimate: ray from the screen centre (scene raycast, then terrain march). */
  private estimateFocus(): number {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(0, 0), this.cam);
    ray.far = 600;
    let best = Infinity;
    try {
      const t0 = performance.now();
      const hits = ray.intersectObjects(this.engine.scene.children, true);
      for (const hit of hits) {
        const o: any = hit.object;
        if (!o.visible || o.isPoints || o.isSprite || o.isLine) continue;
        const m = Array.isArray(o.material) ? o.material[0] : o.material;
        if (m && (m.transparent && m.opacity < 0.5 || m.depthWrite === false)) continue;
        best = hit.distance;
        break;
      }
      if (performance.now() - t0 > 120) console.info('[photo] raycast took', (performance.now() - t0).toFixed(0), 'ms');
    } catch {
      /* ignore */
    }
    if (!Number.isFinite(best) && this.inWorldScene) {
      const o = ray.ray.origin.clone();
      const dir = ray.ray.direction;
      for (let t = 1; t < 600; t *= 1.08) {
        const p = o.clone().addScaledVector(dir, t);
        if (p.y < this.world.heightAt(p.x, p.z)) {
          best = t;
          break;
        }
      }
    }
    return Number.isFinite(best) ? THREE.MathUtils.clamp(best, 0.5, 400) : 30;
  }

  // ------------------------------------------------------------------------------- capture

  private async capture() {
    const e = this.engine;
    this.flashEl.classList.remove('go');
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('go');
    shutter();
    const pr0 = e.renderer.getPixelRatio();
    let pr = pr0;
    if (prefs.photoSuperRes) {
      pr = Math.min(pr0 * 2, 4096 / window.innerWidth, 3);
      if (pr > pr0 * 1.05) {
        e.renderer.setPixelRatio(pr);
        e.resize();
      } else pr = pr0;
    }
    let out: HTMLCanvasElement;
    try {
      e.post.render(0);
      const src = e.canvas;
      const W = src.width;
      const H = src.height;
      const a = ASPECTS[this.aspect];
      let sw = W;
      let sh = H;
      if (a) {
        if (W / H > a) sw = Math.round(H * a);
        else sh = Math.round(W / a);
      }
      const sx = Math.round((W - sw) / 2);
      const sy = Math.round((H - sh) / 2);
      out = document.createElement('canvas');
      out.width = sw;
      out.height = sh;
      const ctx = out.getContext('2d')!;
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
    } finally {
      if (pr !== pr0) {
        e.renderer.setPixelRatio(pr0);
        e.resize();
      }
    }
    if (prefs.photoWatermark) await drawWatermark(out);
    const blob = await new Promise<Blob | null>((res) => out.toBlob(res, 'image/png'));
    if (!blob) {
      toast('Could not save the photo', 'warn');
      return;
    }
    const stamp = new Date();
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const name = `what-the-roots-remember-${stamp.getFullYear()}${pad2(stamp.getMonth() + 1)}${pad2(stamp.getDate())}-${pad2(stamp.getHours())}${pad2(stamp.getMinutes())}${pad2(stamp.getSeconds())}.png`;
    const url = URL.createObjectURL(blob);
    download(url, name);
    this.gallery.unshift({ url, name });
    this.renderGallery(out);
    rings.award('shutter');
    toast(`Photo saved · ${out.width}×${out.height}`, 'good', '◉', 2600);
  }

  private renderGallery(latest: HTMLCanvasElement) {
    const thumb = document.createElement('canvas');
    const tw = 132;
    thumb.width = tw * 2;
    thumb.height = Math.round((tw * 2 * latest.height) / latest.width);
    thumb.getContext('2d')!.drawImage(latest, 0, 0, thumb.width, thumb.height);
    const g = this.gallery[0];
    const item = h('button.wp-ph-thumb', { type: 'button', title: `Download again: ${g.name}`, onclick: () => download(g.url, g.name) }, thumb);
    this.galleryEl.prepend(item);
    while (this.galleryEl.childElementCount > 4) this.galleryEl.lastElementChild?.remove();
  }

  // ------------------------------------------------------------------------------- UI

  private setUiHidden(v: boolean) {
    this.uiHidden = v;
    this.layer.el.classList.toggle('ui-hidden', v);
  }

  private buildUi() {
    this.layer = openLayer({
      className: 'wp-photo',
      z: 90,
      onKey: (e) => this.onKey(e),
      onKeyUp: (e) => this.keys.delete(e.code),
      onClose: () => this.exit(),
    });
    const L = this.layer.el;

    // viewfinder: aspect masks, thirds grid, watermark preview, flash, focus reticle
    this.masks = [h('div.wp-ph-mask'), h('div.wp-ph-mask'), h('div.wp-ph-mask'), h('div.wp-ph-mask')];
    this.gridEl = h('div.wp-ph-grid', h('i'), h('i'), h('i'), h('i'));
    this.wmEl = h('div.wp-ph-wm', h('b', 'What the Roots Remember'), h('span', 'a story by Owen MacDonald'));
    this.frameEl = h('div.wp-ph-frame', this.gridEl, this.wmEl);
    this.flashEl = h('div.wp-ph-flash');
    this.reticle = h('div.wp-ph-reticle');
    this.boundsHint = h('div.wp-ph-bounds', 'Camera range limit');
    const viewport = h('div.wp-ph-view', ...this.masks, this.frameEl, this.reticle, this.boundsHint);

    // panel
    const sec = (title: string, ...rows: (HTMLElement | null)[]) => h('div.wp-ph-sec', h('div.wp-ph-sec-h', title), ...rows);
    const row = (label: string, c: Control) => {
      this.controls.push(c);
      return h('div.wp-ph-row', h('span', label), c.el);
    };
    const lookBtns = h('div.wp-ph-looks', ...(Object.keys(LOOKS) as Look[]).map((k) => {
      const b = h(`button.wp-ph-look${k === this.look ? '.on' : ''}`, { type: 'button', 'data-look': k }, h('i', { class: `sw-${k}` }), LOOKS[k].label);
      b.addEventListener('click', () => {
        this.look = k;
        this.adj.vignette = -1;
        lookBtns.querySelectorAll('.wp-ph-look').forEach((x) => x.classList.toggle('on', (x as HTMLElement).dataset.look === k));
        audio.sfx('ui_click', { volume: 0.5 });
        this.applyLook();
        this.controls.forEach((c) => c.refresh?.());
      });
      return b;
    }));
    const hourFmt = (v: number) => {
      const hh = Math.floor(v) % 24;
      const mm = Math.floor((v - Math.floor(v)) * 60);
      const ampm = hh < 12 ? 'am' : 'pm';
      return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${ampm}`;
    };
    const logFocus = { min: 0.5, max: 400 };
    const toSlider = (d: number) => Math.log(d / logFocus.min) / Math.log(logFocus.max / logFocus.min);
    const fromSlider = (s: number) => logFocus.min * Math.pow(logFocus.max / logFocus.min, s);
    const focusCtl = slider({ min: 0, max: 1, step: 0.005, get: () => toSlider(this.focus), set: (v) => { this.focus = fromSlider(v); this.applyLook(); }, format: () => (this.focus < 10 ? `${this.focus.toFixed(1)} m` : `${Math.round(this.focus)} m`) });

    const panel = h('div.wp-ph-panel.panel',
      h('div.wp-ph-head', h('div', h('div.wp-kicker', 'Photo Mode'), h('div.wp-ph-title', this.fromStory ? 'The story is paused' : 'The village at dawn')), h('button.btn.ghost.wp-mini', { type: 'button', onclick: () => this.exit() }, 'Exit')),
      h('div.wp-ph-scroll',
        sec('Look', lookBtns,
          row('Exposure', slider({ min: -1.5, max: 1.5, step: 0.05, get: () => this.adj.exposure, set: (v) => { this.adj.exposure = v; this.applyLook(); }, format: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} EV` })),
          row('Contrast', slider({ min: 0.6, max: 1.5, step: 0.02, get: () => this.adj.contrast, set: (v) => { this.adj.contrast = v; this.applyLook(); }, format: (v) => `${Math.round(v * 100)}%` })),
          row('Saturation', slider({ min: 0, max: 1.8, step: 0.02, get: () => this.adj.saturation, set: (v) => { this.adj.saturation = v; this.applyLook(); }, format: (v) => `${Math.round(v * 100)}%` })),
          row('Vignette', slider({ min: 0, max: 1, step: 0.02, get: () => (this.adj.vignette >= 0 ? this.adj.vignette : LOOKS[this.look].vignette ?? this.snapPost.vignette), set: (v) => { this.adj.vignette = v; this.applyLook(); }, format: (v) => `${Math.round(v * 100)}%` })),
          row('Glow', slider({ min: 0, max: 2.5, step: 0.05, get: () => this.adj.bloom, set: (v) => { this.adj.bloom = v; this.applyLook(); }, format: (v) => `${Math.round(v * 100)}%` })),
          row('Film grain', toggle(() => prefs.filmGrain, (v) => { setPref('filmGrain', v); this.applyLook(); })),
        ),
        sec('Lens',
          row('Field of view', slider({ min: 12, max: 100, step: 1, get: () => this.fov, set: (v) => (this.fov = v), format: (v) => `${Math.round(v)}°` })),
          row('Roll', slider({ min: -40, max: 40, step: 1, get: () => THREE.MathUtils.radToDeg(this.roll), set: (v) => (this.roll = THREE.MathUtils.degToRad(v)), format: (v) => `${Math.round(v)}°` })),
          row('Depth of field', toggle(() => this.dofOn, (v) => { this.dofOn = v; this.applyLook(); })),
          row('Focus', focusCtl),
          row('Blur', slider({ min: 0.5, max: 7, step: 0.1, get: () => this.aperture, set: (v) => { this.aperture = v; this.applyLook(); }, format: (v) => v.toFixed(1) })),
          h('div.wp-ph-btnrow', h('button.btn.ghost.wp-mini', { type: 'button', onclick: () => this.autofocus(focusCtl) }, 'Autofocus  ·  F'), h('button.btn.ghost.wp-mini', { type: 'button', onclick: () => this.resetCamera() }, 'Reset camera')),
        ),
        this.inWorldScene ? sec('World',
          row('Time of day', slider({ min: 0, max: 23.95, step: 0.05, get: () => this.hour, set: (v) => { this.hour = v; this.world.setTimeOfDay(v, 0); }, format: hourFmt })),
          row('Freeze time', toggle(() => this.freeze, (v) => { this.freeze = v; this.engine.timeScale = v ? 0 : 1; })),
        ) : null,
        sec('Frame',
          row('Aspect', segmented((Object.keys(ASPECTS) as Aspect[]).map((a) => ({ value: a, label: a === 'free' ? 'Screen' : a })), () => this.aspect, (v) => { this.aspect = v as Aspect; this.layoutFrame(); })),
          row('Thirds grid', toggle(() => this.gridOn, (v) => { this.gridOn = v; this.gridEl.classList.toggle('on', v); })),
          row('Title watermark', toggle(() => prefs.photoWatermark, (v) => { setPref('photoWatermark', v); this.wmEl.classList.toggle('on', v); })),
          row('Double resolution', toggle(() => prefs.photoSuperRes, (v) => setPref('photoSuperRes', v))),
        ),
      ),
    );

    this.galleryEl = h('div.wp-ph-gallery');
    const shutterBtn = h('button.wp-ph-shutter', { type: 'button', 'aria-label': 'Take photo', onclick: () => void this.capture() }, h('i'));
    const hints = h('div.wp-ph-hints',
      hint(['Drag'], 'look'), hint(['W', 'A', 'S', 'D'], 'move'), hint(['Q', 'E'], 'down / up'), hint(['Shift'], 'faster'),
      hint(['Scroll'], 'zoom'), hint(['Z', 'C'], 'roll'), hint(['Space'], 'capture'), hint(['H'], 'hide UI'), hint(['Esc'], 'exit'),
    );
    L.append(viewport, this.flashEl, panel, h('div.wp-ph-bottom', this.galleryEl, hints, shutterBtn), h('div.wp-ph-hiddenhint', 'Press H to show the controls'));
    this.wmEl.classList.toggle('on', prefs.photoWatermark);
    this.layoutFrame();
    window.addEventListener('resize', this.layoutFrame);
    this.layer.closed.then(() => window.removeEventListener('resize', this.layoutFrame));

    // pointer look / zoom
    viewport.addEventListener('pointerdown', (e) => {
      this.touches.set(e.pointerId, new THREE.Vector2(e.clientX, e.clientY));
      if (this.touches.size === 2) {
        const [a, b] = [...this.touches.entries()];
        this.pinch = { id1: a[0], id2: b[0], d: a[1].distanceTo(b[1]) };
        this.dragging = false;
      } else {
        this.dragging = true;
        this.dragLast.set(e.clientX, e.clientY);
      }
      viewport.setPointerCapture(e.pointerId);
      viewport.classList.add('grab');
    });
    viewport.addEventListener('pointermove', (e) => {
      const t = this.touches.get(e.pointerId);
      if (t) t.set(e.clientX, e.clientY);
      if (this.pinch) {
        const a = this.touches.get(this.pinch.id1);
        const b = this.touches.get(this.pinch.id2);
        if (a && b) {
          const d = a.distanceTo(b);
          this.fov = THREE.MathUtils.clamp(this.fov * (this.pinch.d / Math.max(1, d)), 12, 100);
          this.pinch.d = d;
          this.controls.forEach((c) => c.refresh?.());
        }
        return;
      }
      if (!this.dragging) return;
      this.lookAcc.x += e.clientX - this.dragLast.x;
      this.lookAcc.y += e.clientY - this.dragLast.y;
      this.dragLast.set(e.clientX, e.clientY);
    });
    const end = (e: PointerEvent) => {
      this.touches.delete(e.pointerId);
      if (this.touches.size < 2) this.pinch = null;
      if (this.touches.size === 0) {
        this.dragging = false;
        viewport.classList.remove('grab');
      }
    };
    viewport.addEventListener('pointerup', end);
    viewport.addEventListener('pointercancel', end);
    viewport.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.fov = THREE.MathUtils.clamp(this.fov * Math.pow(1.0012, e.deltaY), 12, 100);
      this.controls.forEach((c) => c.refresh?.());
    }, { passive: false });
    viewport.addEventListener('contextmenu', (e) => e.preventDefault());
    // keep clicks away from the story's dialogue / input listeners underneath
    L.addEventListener('pointerdown', (e) => e.stopPropagation());
    L.addEventListener('mousedown', (e) => e.stopPropagation());
  }

  private layoutFrame = () => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const a = ASPECTS[this.aspect];
    let fw = W;
    let fh = H;
    if (a) {
      if (W / H > a) fw = H * a;
      else fh = W / a;
    }
    const x = (W - fw) / 2;
    const y = (H - fh) / 2;
    Object.assign(this.frameEl.style, { left: `${x}px`, top: `${y}px`, width: `${fw}px`, height: `${fh}px` });
    const [t, b, l, r] = this.masks;
    Object.assign(t.style, { left: '0', top: '0', width: '100%', height: `${y}px` });
    Object.assign(b.style, { left: '0', bottom: '0', width: '100%', height: `${y}px` });
    Object.assign(l.style, { left: '0', top: `${y}px`, width: `${x}px`, height: `${fh}px` });
    Object.assign(r.style, { right: '0', top: `${y}px`, width: `${x}px`, height: `${fh}px` });
  };

  private autofocus(ctl?: Control) {
    this.focus = this.estimateFocus();
    this.applyLook();
    ctl?.refresh?.();
    this.controls.forEach((c) => c.refresh?.());
    this.reticle.classList.remove('go');
    void this.reticle.offsetWidth;
    this.reticle.classList.add('go');
    audio.sfx('ui_hover', { volume: 0.5, pitch: 1.6 });
  }

  private resetCamera() {
    this.cam.position.copy(this.snapCam.pos);
    const eu = new THREE.Euler().setFromQuaternion(this.snapCam.quat, 'YXZ');
    this.yaw = eu.y;
    this.pitch = eu.x;
    this.roll = 0;
    this.fov = this.snapCam.fov;
    this.vel.set(0, 0, 0);
    this.controls.forEach((c) => c.refresh?.());
    audio.sfx('ui_back', { volume: 0.5 });
  }

  private onKey(e: KeyboardEvent): boolean {
    const c = e.code;
    if (c === 'Escape') {
      this.exit();
      return true;
    }
    if (c === 'Space' || c === 'Enter' || c === 'NumpadEnter') {
      if (!e.repeat) void this.capture();
      return true;
    }
    if (c === 'KeyH') {
      if (!e.repeat) this.setUiHidden(!this.uiHidden);
      return true;
    }
    if (c === 'KeyG') {
      this.gridOn = !this.gridOn;
      this.gridEl.classList.toggle('on', this.gridOn);
      this.controls.forEach((x) => x.refresh?.());
      return true;
    }
    if (c === 'KeyF') {
      this.autofocus();
      return true;
    }
    if (c === 'KeyR' && !e.repeat) {
      this.resetCamera();
      return true;
    }
    this.keys.add(c);
    return /^(Key[WASDQEZC]|Arrow|Shift|Alt|Control)/.test(c);
  }
}

// --------------------------------------------------------------------------------- helpers

function hint(keys: string[], label: string) {
  return h('span.wp-ph-hint', ...keys.map((k) => h('span.key', k)), h('span', label));
}

function download(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function drawWatermark(c: HTMLCanvasElement) {
  const ctx = c.getContext('2d')!;
  const s = c.height / 1080;
  try {
    await Promise.all([document.fonts.load(`700 ${Math.round(26 * s)}px Cinzel`), document.fonts.load(`italic 400 ${Math.round(18 * s)}px Lora`)]);
  } catch {
    /* fall back to system fonts */
  }
  const pad = 46 * s;
  ctx.save();
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(0,0,0,0.75)';
  ctx.shadowBlur = 18 * s;
  const title = 'WHAT THE ROOTS REMEMBER';
  ctx.font = `700 ${Math.round(24 * s)}px Cinzel, Georgia, serif`;
  ctx.fillStyle = 'rgba(251,244,230,0.92)';
  // manual letter-spacing (canvas letterSpacing is not everywhere yet)
  const spacing = 6 * s;
  let x = c.width - pad;
  const y = c.height - pad - 26 * s;
  for (let i = title.length - 1; i >= 0; i--) {
    const ch = title[i];
    ctx.fillText(ch, x, y);
    x -= ctx.measureText(ch).width + spacing;
  }
  ctx.font = `italic 400 ${Math.round(17 * s)}px Lora, Georgia, serif`;
  ctx.fillStyle = 'rgba(243,196,119,0.9)';
  ctx.fillText('a story by Owen MacDonald', c.width - pad, c.height - pad);
  // a tiny ring glyph, the game's seed mark
  ctx.shadowBlur = 0;
  const gx = x - 18 * s;
  const gy = y - 8 * s;
  ctx.strokeStyle = 'rgba(243,196,119,0.85)';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.arc(gx, gy, 9 * s, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(127,240,220,0.95)';
  ctx.beginPath();
  ctx.arc(gx, gy, 3.6 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Mechanical double-click shutter, synthesised (no assets). */
function shutter() {
  const ctx = audio.ctx;
  if (!ctx) {
    audio.sfx('ui_confirm');
    return;
  }
  const vol = (save.settings.masterVolume ?? 1) * (save.settings.sfxVolume ?? 1) * 0.55;
  if (vol <= 0) return;
  const now = ctx.currentTime + 0.005;
  const noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.05), ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  const click = (t: number, freq: number, g: number) => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 1.4;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(g * vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    src.connect(bp).connect(gain).connect(ctx.destination);
    src.start(t);
    src.stop(t + 0.06);
  };
  click(now, 3400, 1);
  click(now + 0.085, 2100, 0.8);
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(140, now);
  o.frequency.exponentialRampToValueAtTime(60, now + 0.07);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.35 * vol, now);
  og.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
  o.connect(og).connect(ctx.destination);
  o.start(now);
  o.stop(now + 0.1);
}
