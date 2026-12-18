// CLASS CHAT & EMOTES (Story Together). Started from src/polish/index.ts. Watches the screens and starts:
//   on the projector (`?host=story`, window.__tgHost while the room is open)  → HostSocial (relay + chat + bubbles)
//   on a student's device with a live Story Together session                  → StudentSocial (link + wheel + chat)
// Both load on demand, and only in a Story Together class: single player and the Grove never load them.
// If anything fails, the class carries on exactly as before. See docs/CONTRACTS.md, "Class chat & emotes".
import { app } from '../../app';
import { bus } from '../../core/events';
import './social.css';

type Session = typeof import('../../together/session');
type StudentMod = typeof import('./student');
type HostMod = typeof import('./host');

let installed = false;
let busy = false;
let sawClass = false;
let session: Session | null = null;
let studentMod: StudentMod | null = null;
let hostMod: HostMod | null = null;
let student: InstanceType<StudentMod['StudentSocial']> | null = null;
let host: InstanceType<HostMod['HostSocial']> | null = null;

export function installSocial() {
  if (installed) return;
  installed = true;
  const q = new URLSearchParams(location.search);
  sawClass = q.has('together') || q.has('host') || app.current === 'join' || app.current === 'host';
  bus.on('screen:changed', ({ to }) => {
    if (to === 'join' || to === 'host') sawClass = true;
    void tick();
  });
  window.setInterval(() => void tick(), 400);
}

async function tick() {
  if (busy || !sawClass) return;
  busy = true;
  try {
    // ---------------------------------------------------------------- the projector
    const tg = (window as any).__tgHost;
    const projecting = app.current === 'host' && !!tg?.host && typeof tg.code === 'string' && !!document.querySelector('.tg-proj');
    if (projecting && (!host || host.code !== tg.code)) {
      hostMod ??= await import('./host');
      host?.dispose();
      host = null;
      try {
        host = new hostMod.HostSocial(tg);
      } catch (e) {
        console.warn('[social] projector chat failed to start', e);
      }
    } else if (!projecting && host) {
      host.dispose();
      host = null;
    }

    // ---------------------------------------------------------------- a student
    if (app.current === 'join' || app.current === 'story' || app.current === 'opening' || app.current === 'credits' || student) {
      session ??= await import('../../together/session');
      const c = session.currentClient();
      const live = c && c.status !== 'kicked' && c.status !== 'closed' ? c : null;
      if (live && (!student || student.c !== live)) {
        studentMod ??= await import('./student');
        student?.dispose();
        student = new studentMod.StudentSocial(live);
      } else if (!live && student) {
        student.dispose();
        student = null;
      }
      student?.tick();
    }
  } catch (e) {
    console.warn('[social]', e);
  } finally {
    busy = false;
  }
}
