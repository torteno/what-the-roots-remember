// URL / environment flags for Class Mode. Pure, no imports beyond config — safe for the phone bundle.
//
//   ?transport=local   force the BroadcastChannel transport (tabs of one browser; demos / dev / e2e).
//                      Also keeps leaderboards on this device (no Supabase writes or reads).
//   ?fast=1            speed every class-mode timer up 5x (fast=N → N*5x, e.g. fast=2 → 10x). Dev / e2e only.
//   ?mpdebug=1         small debug read-outs on host and phones.
//   ?name=Ava          prefill the join name; with &autojoin=1 joins immediately (e2e / sandbox).
//
// Automation guard: headless test browsers (navigator.webdriver) never touch the real Supabase project.
import { HAS_SUPABASE } from '../config';

const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');

export const FORCE_LOCAL =
  params.get('transport') === 'local' || params.has('offline') || (typeof navigator !== 'undefined' && !!(navigator as any).webdriver);

/** realtime transport to use for class mode */
export const USE_SUPABASE = HAS_SUPABASE && !FORCE_LOCAL;

/** multiplier applied to every class-mode duration (1 = normal; 0.2 = fast) */
export const TIME_SCALE = (() => {
  const f = params.get('fast');
  if (f === null) return 1;
  const n = Math.max(1, Number(f) || 1);
  return 1 / (5 * n);
})();

export const MP_DEBUG = params.has('mpdebug');
export const PREFILL_NAME = (params.get('name') || '').slice(0, 16);
export const AUTOJOIN = params.has('autojoin');

/** extra query string to carry dev flags into generated links (join URL / sandbox) */
export function devQuery(): string {
  const keep = ['transport', 'fast', 'mpdebug'];
  const parts: string[] = [];
  for (const k of keep) if (params.has(k)) parts.push(`${k}=${encodeURIComponent(params.get(k) || '1')}`);
  return parts.length ? '&' + parts.join('&') : '';
}
