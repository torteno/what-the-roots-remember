// Shared layout for full-page menu screens (settings, codex, credits...).
import { app, type ScreenId } from '../../app';
import { audio } from '../../audio';
import { h } from '../dom';

export const SHELL_CSS = /* css */ `
.page { position:absolute; inset:0; display:grid; place-items:center; background: radial-gradient(ellipse at 50% 40%, rgba(5,8,7,.55), rgba(5,8,7,.88)); animation: pageIn .7s var(--ease) both; }
@keyframes pageIn { from { opacity:0; } to { opacity:1; } }
.page-card { width: min(1080px, 94vw); height: min(780px, 90vh); display:flex; flex-direction:column; padding: 26px 30px 22px; }
.page-head { display:flex; align-items:center; justify-content:space-between; gap: 16px; border-bottom: 1px solid rgba(243,196,119,.16); padding-bottom: 14px; margin-bottom: 16px; }
.page-title { font-family: var(--font-title); letter-spacing: .3em; text-transform: uppercase; font-size: clamp(1.1rem, 2vw, 1.5rem); color: #fbf3e3; }
.page-kicker { font-family: var(--font-title); letter-spacing:.45em; font-size:.66rem; color: var(--moss); margin-bottom: 4px; }
.page-body { flex: 1; min-height: 0; }
`;

export function pageShell(opts: { title: string; kicker?: string; back?: ScreenId; backParams?: Record<string, any>; onBack?: () => void }, ...body: (Node | null)[]) {
  const back = () => {
    audio.sfx('ui_back');
    if (opts.onBack) opts.onBack();
    else app.go(opts.back ?? 'menu', opts.backParams);
  };
  const el = h('div.page',
    h('style', SHELL_CSS),
    h('div.panel.page-card',
      h('div.page-head',
        h('div', opts.kicker ? h('div.page-kicker', opts.kicker) : null, h('div.page-title', opts.title)),
        h('button.btn.ghost', { onclick: back }, '← Back'),
      ),
      h('div.page-body', ...body),
    ),
  );
  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'Escape' || e.code === 'Backspace') {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      window.removeEventListener('keydown', onKey);
      back();
    }
  };
  window.addEventListener('keydown', onKey);
  return { el, dispose: () => window.removeEventListener('keydown', onKey) };
}
