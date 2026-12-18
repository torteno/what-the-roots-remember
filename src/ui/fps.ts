// Optional FPS / draw-call readout (Settings → Show FPS).
import { save } from '../core/save';
import { h } from './dom';

let fpsEl: HTMLElement | null = null;
let fpsTimer: number | undefined;
export function toggleFps() {
  if (save.settings.showFps && !fpsEl) {
    fpsEl = h('div.fps');
    document.body.appendChild(fpsEl);
    fpsTimer = window.setInterval(() => {
      const e = (window as any).__engine;
      if (e && fpsEl) fpsEl.textContent = `${e.stats.fps.toFixed(0)} fps · ${e.stats.drawCalls} draws · ${(e.stats.triangles / 1000).toFixed(0)}k tris · ${e.renderer.getPixelRatio().toFixed(2)}x`;
    }, 500);
  } else if (!save.settings.showFps && fpsEl) {
    fpsEl.remove();
    fpsEl = null;
    clearInterval(fpsTimer);
  }
}
