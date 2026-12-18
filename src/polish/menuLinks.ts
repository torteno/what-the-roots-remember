// A small cluster of links in the top-right corner of the main menu: Chapters, Rings, Journal, Photo, Help.
// The menu list itself is owned by the Lead and already fills the screen, so these sit beside it
// rather than inside it. Help also answers to F1 everywhere (help.ts). No letter shortcuts here: in
// the story C opens the Codex and P pauses, and the same keys meaning something else would confuse.
import { app } from '../app';
import { audio } from '../audio';
import { bus } from '../core/events';
import { h } from '../ui/dom';
import { anyLayerOpen } from './ui/layer';
import { rings, ringsBus } from './rings/rings';

const ICONS = {
  chapters: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="7" height="14" rx="1.5"/><rect x="14" y="5" width="7" height="14" rx="1.5"/><path d="M10 9h4M10 15h4"/></svg>',
  rings: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12.5" cy="11.6" r="6"/><circle cx="12.8" cy="11.4" r="3"/><circle cx="13" cy="11.3" r=".6"/></svg>',
  journal: '<svg viewBox="0 0 24 24"><path d="M5 4.5h11.5a2 2 0 0 1 2 2V20H7a2 2 0 0 1-2-2z"/><path d="M5 18a2 2 0 0 1 2-2h11.5M9 8.5h6M9 11.5h4"/></svg>',
  photo: '<svg viewBox="0 0 24 24"><path d="M4 8h3l1.6-2.4h6.8L17 8h3v11H4z"/><circle cx="12" cy="13.2" r="3.6"/></svg>',
  help: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.4 9.3a2.7 2.7 0 1 1 3.8 2.5c-.8.4-1.2 1-1.2 1.8v.6"/><circle cx="12" cy="17" r=".5"/></svg>',
};

interface Link {
  key: string;
  code: string;
  label: string;
  icon: string;
  run: () => Promise<unknown>;
}

const LINKS: Link[] = [
  { key: 'C', code: 'KeyC', label: 'Chapters', icon: ICONS.chapters, run: () => import('./chapters/ChapterSelect').then((m) => m.openChapterSelect()) },
  { key: 'R', code: 'KeyR', label: 'Rings', icon: ICONS.rings, run: () => import('./rings/RingsScreen').then((m) => m.openRings()) },
  { key: 'J', code: 'KeyJ', label: 'Journal', icon: ICONS.journal, run: () => import('./journal/JournalScreen').then((m) => m.openJournal()) },
  { key: 'P', code: 'KeyP', label: 'Photo', icon: ICONS.photo, run: () => import('./photo/PhotoMode').then((m) => m.openPhotoMode()) },
  { key: 'F1', code: 'F1', label: 'Help', icon: ICONS.help, run: () => import('./help').then((m) => m.openHelp()) },
];

let cluster: HTMLElement | null = null;
let busy = false;

async function trigger(l: Link) {
  if (busy || anyLayerOpen() || app.current !== 'menu') return;
  if (document.querySelector('.screen-menu .join-modal')) return;
  busy = true;
  audio.sfx('ui_confirm', { volume: 0.7 });
  try {
    await l.run();
  } catch (e) {
    console.warn('[polish] menu link failed', e);
  } finally {
    busy = false;
    refreshCount();
  }
}

function refreshCount() {
  const el = cluster?.querySelector('.wp-ml-count');
  if (el) el.textContent = `${rings.count()}/${rings.total()}`;
}

function inject() {
  const host = document.querySelector('.screen-menu');
  if (!host) return false;
  if (host.querySelector('.wp-menu-links')) return true;
  cluster = h('nav.wp-menu-links', { 'aria-label': 'More' },
    ...LINKS.map((l) =>
      h('button.wp-ml', {
        type: 'button',
        title: l.code === 'F1' ? `${l.label} (F1)` : l.label,
        onclick: () => void trigger(l),
        onmouseenter: () => audio.sfx('ui_hover', { volume: 0.35 }),
      },
        h('span.wp-ml-ico', { html: l.icon }),
        h('span.wp-ml-lbl', l.label, l.label === 'Rings' ? h('span.wp-ml-count') : null),
        l.code === 'F1' ? h('span.wp-ml-key', 'F1') : null,
      )),
  );
  host.appendChild(cluster);
  refreshCount();
  return true;
}

export function installMenuLinks() {
  const tryInject = (tries = 0) => {
    if (app.current !== 'menu') return;
    if (!inject() && tries < 40) setTimeout(() => tryInject(tries + 1), 100);
  };
  bus.on('screen:changed', ({ to }) => {
    if (to === 'menu') tryInject();
    else cluster = null;
  });
  if (app.current === 'menu') tryInject();
  ringsBus.on('earned', () => refreshCount());
}
