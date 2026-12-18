// GPU tier detection + quality presets. Every system that spawns geometry/effects should read
// `quality` (or subscribe to bus 'quality:changed') and scale itself.

export type QualityLevel = 'low' | 'medium' | 'high' | 'ultra';

export interface QualitySettings {
  level: QualityLevel;
  /** cap for renderer pixel ratio */
  pixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  bloom: boolean;
  godRays: boolean;
  dof: boolean;
  smaa: boolean;
  chromatic: boolean;
  /** multiplier for instanced foliage / props / trees (0.25..1.5) */
  density: number;
  /** multiplier for particle counts (0.25..1.5) */
  particles: number;
  /** camera far plane & fog distance in meters */
  drawDistance: number;
  /** 0..1 shader detail (bark normal octaves, fog steps, etc.) */
  shaderDetail: number;
}

export const PRESETS: Record<QualityLevel, QualitySettings> = {
  low: {
    level: 'low', pixelRatio: 0.85, shadows: false, shadowMapSize: 1024, bloom: true, godRays: false,
    dof: false, smaa: false, chromatic: false, density: 0.35, particles: 0.35, drawDistance: 900, shaderDetail: 0.3,
  },
  medium: {
    level: 'medium', pixelRatio: 1, shadows: true, shadowMapSize: 1024, bloom: true, godRays: false,
    dof: false, smaa: true, chromatic: true, density: 0.65, particles: 0.65, drawDistance: 1400, shaderDetail: 0.6,
  },
  high: {
    level: 'high', pixelRatio: 1.5, shadows: true, shadowMapSize: 2048, bloom: true, godRays: true,
    dof: true, smaa: true, chromatic: true, density: 1, particles: 1, drawDistance: 2200, shaderDetail: 1,
  },
  ultra: {
    level: 'ultra', pixelRatio: 2, shadows: true, shadowMapSize: 4096, bloom: true, godRays: true,
    dof: true, smaa: true, chromatic: true, density: 1.4, particles: 1.4, drawDistance: 3000, shaderDetail: 1,
  },
};

export interface GpuInfo {
  renderer: string;
  vendor: string;
  isMobile: boolean;
  maxTextureSize: number;
}

export function probeGpu(): GpuInfo {
  const isMobile = /Android|iPhone|iPad|iPod|Mobile|CrOS/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  let renderer = 'unknown';
  let vendor = 'unknown';
  let maxTextureSize = 4096;
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      vendor = String(ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR));
      maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      (gl.getExtension('WEBGL_lose_context') as any)?.loseContext?.();
    }
  } catch {
    /* ignore */
  }
  return { renderer, vendor, isMobile, maxTextureSize };
}

export function detectQuality(): QualityLevel {
  const url = new URLSearchParams(location.search).get('q') as QualityLevel | null;
  if (url && url in PRESETS) return url;
  const saved = localStorage.getItem('wtr_quality') as QualityLevel | null;
  if (saved && saved in PRESETS) return saved;
  const g = probeGpu();
  const r = g.renderer.toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(r)) return 'low';
  if (g.isMobile) return /apple gpu|adreno \(tm\) (7|8)|mali-g7|mali-g9|immortalis/.test(r) ? 'medium' : 'low';
  if (/rtx|radeon rx (6|7|9)|rx 6|rx 7|rx 9|apple m[2-9]|arc a7/.test(r)) return 'high';
  if (/nvidia|geforce|radeon|apple m1|apple gpu|arc/.test(r)) return 'high';
  if (/intel.*(iris|xe)/.test(r)) return 'medium';
  if (/intel|uhd|hd graphics|mali|adreno|powervr/.test(r)) return 'low';
  return 'medium';
}

export function getPreset(level: QualityLevel): QualitySettings {
  return { ...PRESETS[level] };
}
