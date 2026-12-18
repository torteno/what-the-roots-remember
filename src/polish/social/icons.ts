// Line icons for the emotes and the chat buttons: drawn in code (24-unit grid, round strokes) so they share the
// game's quiet, glowing look rather than the system's emoji.
import type { EmoteId } from './protocol';

const ICON: Record<EmoteId | 'chat' | 'emotes' | 'send' | 'close', string> = {
  wave:
    '<path d="M9 11.6V5.3a1.3 1.3 0 0 1 2.6 0V11"/><path d="M11.6 10.6V4a1.3 1.3 0 0 1 2.6 0v6.6"/><path d="M14.2 10.8V5.5a1.3 1.3 0 0 1 2.6 0v6.3"/>' +
    '<path d="M16.8 11.6V8.3a1.3 1.3 0 0 1 2.6 0v5.5c0 4.2-2.9 7.2-6.9 7.2-2.6 0-4.3-1.1-5.7-3.1l-2.9-4.2a1.4 1.4 0 0 1 2.2-1.7L9 13.7v-2.1"/>' +
    '<path d="M4.4 6.6c-.7 1-.9 2.2-.6 3.4"/><path d="M6.5 3.9c-1 .7-1.6 1.6-1.9 2.6"/>',
  here: '<path d="M12 21.2s-6.2-5.6-6.2-11a6.2 6.2 0 0 1 12.4 0c0 5.4-6.2 11-6.2 11z"/><circle cx="12" cy="10.2" r="2.3"/>',
  follow: '<path d="M3.6 12h13.6"/><path d="M12.4 6.6 17.8 12l-5.4 5.4"/><path d="M20.6 7.5v9"/>',
  wait:
    '<path d="M6.8 3.5h10.4"/><path d="M6.8 20.5h10.4"/><path d="M8.2 3.5c0 4.2 3.8 5.4 3.8 8.5s-3.8 4.3-3.8 8.5"/><path d="M15.8 3.5c0 4.2-3.8 5.4-3.8 8.5s3.8 4.3 3.8 8.5"/>' +
    '<path d="M10.2 18.3h3.6" stroke-width="2.4"/>',
  thanks: '<path d="M12 20.3s-7.6-4.6-7.6-10.4A4.2 4.2 0 0 1 12 7.4a4.2 4.2 0 0 1 7.6 2.5c0 5.8-7.6 10.4-7.6 10.4z"/>',
  cheer:
    '<path d="M10.6 3.2l1.8 5.4 5.4 1.8-5.4 1.8-1.8 5.4-1.8-5.4-5.4-1.8 5.4-1.8z"/><path d="M18.4 14.6l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>' +
    '<path d="M18.2 4.2v2.4M17 5.4h2.4"/>',
  laugh:
    '<circle cx="12" cy="12" r="8.7"/><path d="M8.2 10.4q1.2-1.5 2.4 0"/><path d="M13.4 10.4q1.2-1.5 2.4 0"/><path d="M7.9 13.4h8.2a4.1 4.1 0 0 1-8.2 0z"/>',
  sad:
    '<circle cx="12" cy="12" r="8.7"/><circle cx="9.3" cy="10.2" r=".95" fill="currentColor" stroke="none"/><circle cx="14.7" cy="10.2" r=".95" fill="currentColor" stroke="none"/>' +
    '<path d="M9.2 16.6q2.8-2.3 5.6 0"/><path d="M7.4 12.6c-.8 1.2-1.2 1.9-1.2 2.4a1.2 1.2 0 0 0 2.4 0c0-.5-.4-1.2-1.2-2.4z" fill="currentColor" stroke-width="1"/>',
  chat: '<path d="M4.5 6.6A2.6 2.6 0 0 1 7.1 4h9.8a2.6 2.6 0 0 1 2.6 2.6v6.6a2.6 2.6 0 0 1-2.6 2.6H11l-4.2 3.6v-3.6h0A2.6 2.6 0 0 1 4.5 13.2z"/><path d="M8.6 9.2h6.8M8.6 12h4.2"/>',
  emotes:
    '<circle cx="12" cy="12" r="2.4"/><path d="M12 3.6c1.7 1.6 1.7 3.4 0 5.3-1.7-1.9-1.7-3.7 0-5.3zM12 20.4c-1.7-1.6-1.7-3.4 0-5.3 1.7 1.9 1.7 3.7 0 5.3zM3.6 12c1.6-1.7 3.4-1.7 5.3 0-1.9 1.7-3.7 1.7-5.3 0zM20.4 12c-1.6 1.7-3.4 1.7-5.3 0 1.9-1.7 3.7-1.7 5.3 0z"/>' +
    '<path d="M6.1 6.1c2.3.1 3.5 1.4 3.6 3.6-2.3-.1-3.5-1.4-3.6-3.6zM17.9 17.9c-2.3-.1-3.5-1.4-3.6-3.6 2.3.1 3.5 1.4 3.6 3.6zM17.9 6.1c-.1 2.3-1.4 3.5-3.6 3.6.1-2.3 1.4-3.5 3.6-3.6zM6.1 17.9c.1-2.3 1.4-3.5 3.6-3.6-.1 2.3-1.4 3.5-3.6 3.6z"/>',
  send: '<path d="M4.2 11.6 19.6 4.4l-5.2 15.4-3-6.2z"/><path d="m11.4 13.6 8.2-9.2"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
};

/** an icon as an SVG element string */
export function icon(name: keyof typeof ICON, cls = 'ws-ico'): string {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
}

/** the raw paths, for drawing inside another SVG (the wheel) */
export const iconPaths = (name: keyof typeof ICON) => ICON[name];
