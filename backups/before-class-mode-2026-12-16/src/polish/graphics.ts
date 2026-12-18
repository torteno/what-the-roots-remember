// Custom graphics options layered on top of the engine's quality presets (src/core/quality.ts).
// The engine keeps owning presets; we only patch engine.quality after every preset change:
//   individual effect toggles, render scale, adaptive resolution, film grain.
// World systems that care (shadows) are told through the existing 'quality:changed' event.
import { bus } from '../core/events';
import type { Engine } from '../core/engine';
import { detectQuality, getPreset, probeGpu, type QualityLevel, type QualitySettings } from '../core/quality';
import { prefs, prefsBus, type GfxKey } from './prefs';

export const GFX_KEYS: GfxKey[] = ['shadows', 'bloom', 'godRays', 'dof', 'smaa', 'chromatic'];

let applying = false;

export function engineOrNull(): Engine | null {
  return ((window as any).__engine as Engine | undefined) ?? null;
}

/** The preset as shipped (before our overrides). */
export function basePreset(level?: QualityLevel): QualitySettings {
  const e = engineOrNull();
  return getPreset(level ?? e?.quality.level ?? 'medium');
}

/** Effective value of an effect toggle (override if set, else the preset's value). */
export function effective(key: GfxKey): boolean {
  const o = prefs.gfx[key];
  return o ?? (basePreset()[key] as boolean);
}

export function hasOverrides() {
  return Object.keys(prefs.gfx).length > 0 || Math.abs(prefs.renderScale - 1) > 0.001;
}

/** Re-apply our overrides to the live engine. Safe to call any time (no-op before the engine exists). */
export function applyGraphics(forceNotify = false) {
  const e = engineOrNull();
  if (!e) return;
  const base = getPreset(e.quality.level);
  const prev = e.quality;
  const q: QualitySettings = { ...base };
  for (const k of GFX_KEYS) {
    const o = prefs.gfx[k];
    if (o !== undefined) (q as any)[k] = o;
  }
  q.pixelRatio = Math.max(0.5, base.pixelRatio * prefs.renderScale);
  e.quality = q;
  e.autoQuality = prefs.adaptiveRes;
  e.renderer.shadowMap.enabled = q.shadows;
  e.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
  const passesChanged = GFX_KEYS.some((k) => k !== 'shadows' && (prev as any)[k] !== (q as any)[k]);
  if (passesChanged || forceNotify) e.post.setQuality(q);
  try {
    e.post.noise.blendMode.opacity.value = prefs.filmGrain ? 0.06 : 0;
  } catch {
    /* ignore */
  }
  e.resize();
  if (prev.shadows !== q.shadows || forceNotify) {
    applying = true;
    try {
      bus.emit('quality:changed', { level: q.level });
    } finally {
      applying = false;
    }
  }
}

/** Recommended preset for this GPU, ignoring the player's saved choice. */
export function recommendedQuality(): QualityLevel {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem('wtr_quality');
    localStorage.removeItem('wtr_quality');
    return detectQuality();
  } catch {
    return 'medium';
  } finally {
    if (saved) localStorage.setItem('wtr_quality', saved);
  }
}

let gpuName: string | null = null;
export function gpuLabel(): string {
  if (gpuName) return gpuName;
  const g = probeGpu();
  let r = g.renderer.replace(/^ANGLE \(/, '').replace(/\)$/, '');
  // "Intel, Intel(R) Iris(R) Xe Graphics (0x...) Direct3D11 vs_5_0 ps_5_0, D3D11" → "Intel Iris Xe Graphics"
  r = r.split(',').slice(-2, -1)[0] ?? r;
  r = r.replace(/\(R\)|\(TM\)|\(0x[0-9a-f]+\)|Direct3D.*$|OpenGL.*$|vs_\d_\d|ps_\d_\d/gi, '').replace(/\s+/g, ' ').trim();
  gpuName = r || g.renderer || 'Unknown GPU';
  return gpuName;
}

export function installGraphics() {
  bus.on('quality:changed', () => {
    if (!applying) applyGraphics();
  });
  prefsBus.on('changed', ({ key }) => {
    if (key === 'all' || key === 'gfx' || key === 'renderScale' || key === 'adaptiveRes' || key === 'filmGrain') applyGraphics();
  });
  // The engine is created lazily during boot; apply once it exists.
  const t0 = performance.now();
  const poll = () => {
    if (engineOrNull()) {
      applyGraphics(hasOverrides());
      return;
    }
    if (performance.now() - t0 < 120000) setTimeout(poll, 250);
  };
  poll();
}
