// Read-aloud narration (accessibility). Uses the browser's own speech synthesis, so there is nothing
// to download and nothing leaves the device. Off by default (Settings → Audio → Read aloud).
//
// It speaks from the line feed (./lines.ts), which follows the story's subtitles and dialogue box,
// so the story team never has to wire anything up.
import { audio } from '../audio';
import { bus } from '../core/events';
import { save } from '../core/save';
import { linesBus } from './lines';
import { prefs, prefsBus } from './prefs';

export const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

function rank(v: SpeechSynthesisVoice) {
  const n = v.name.toLowerCase();
  let s = 0;
  if (/natural|neural|online|premium|enhanced/.test(n)) s += 40;
  if (/google/.test(n)) s += 18;
  if (/en-gb/i.test(v.lang)) s += 6;
  if (/en-us/i.test(v.lang)) s += 4;
  if (/en-ca|en-au|en-ie/i.test(v.lang)) s += 3;
  if (v.localService) s += 1;
  if (/desktop|espeak|compact/.test(n)) s -= 20;
  return s;
}

export function voices(): SpeechSynthesisVoice[] {
  if (!ttsSupported) return [];
  const all = speechSynthesis.getVoices();
  const en = all.filter((v) => /^en/i.test(v.lang));
  return (en.length ? en : all).slice().sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name));
}

export function currentVoice(): SpeechSynthesisVoice | null {
  const list = voices();
  return list.find((v) => v.voiceURI === prefs.voiceURI) ?? list[0] ?? null;
}

export function onVoicesChanged(fn: () => void): () => void {
  if (!ttsSupported) return () => {};
  speechSynthesis.addEventListener('voiceschanged', fn);
  return () => speechSynthesis.removeEventListener('voiceschanged', fn);
}

interface Profile {
  pitch: number;
  rate: number;
}

/** Give each character a recognisable delivery with only one installed voice. */
function profileFor(speaker: string, narration: boolean): Profile {
  const n = speaker.toLowerCase();
  if (narration || !n || n === 'you' || n === 'narrator') return { pitch: 1, rate: 0.96 };
  if (/elder|grandfather|old/.test(n)) return { pitch: 0.72, rate: 0.88 };
  if (/child|girl|boy|kid|little/.test(n)) return { pitch: 1.45, rate: 1.06 };
  if (/healer|mother|gatherer|woman|aunt/.test(n)) return { pitch: 1.16, rate: 0.98 };
  if (/builder|crier|guard|man/.test(n)) return { pitch: 0.86, rate: 1.03 };
  let hsh = 0;
  for (let i = 0; i < n.length; i++) hsh = (hsh * 31 + n.charCodeAt(i)) | 0;
  return { pitch: 0.9 + ((Math.abs(hsh) % 100) / 100) * 0.24, rate: 1 };
}

/** Split long text into sentence-sized chunks (Chrome cuts off utterances longer than ~15 s). */
function chunks(text: string): string[] {
  const parts = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?…”"])\s+/);
  const out: string[] = [];
  let cur = '';
  for (const p of parts) {
    if ((cur + ' ' + p).trim().length > 200 && cur) {
      out.push(cur.trim());
      cur = p;
    } else cur = `${cur} ${p}`;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

let speaking = 0;
let gen = 0;
let ducked = false;
let lastQueued = -1e9;

/** true while a line is being read (or was queued a moment ago and is about to start) */
export function isSpeaking() {
  if (!ttsSupported) return false;
  return speaking > 0 || speechSynthesis.speaking || speechSynthesis.pending || performance.now() - lastQueued < 700;
}

function unduck() {
  if (!ducked) return;
  ducked = false;
  try {
    // the dialogue box keeps its own duck while open
    audio.duck(document.querySelector('.sx-dlg.open') ? 0.35 : 0, 0.6);
  } catch {
    /* ignore */
  }
}

export function stop() {
  if (!ttsSupported) return;
  gen++;
  speaking = 0;
  lastQueued = -1e9;
  speechSynthesis.cancel();
  unduck();
}

export interface SpeakOpts {
  speaker?: string;
  narration?: boolean;
  /** cancel what is currently being read (default true) */
  interrupt?: boolean;
  /** ignore the "read aloud" setting (used by the Test voice button) */
  force?: boolean;
}

export function speak(text: string, o: SpeakOpts = {}) {
  if (!ttsSupported || (!prefs.narrate && !o.force)) return;
  const clean = text.replace(/[▾✦❖❀⚠]/g, '').trim();
  if (!clean) return;
  if (o.interrupt !== false) stop();
  lastQueued = performance.now();
  const my = gen;
  const voice = currentVoice();
  const prof = profileFor(o.speaker ?? '', !!o.narration);
  const vol = Math.max(0, Math.min(1, prefs.voiceVolume * (save.settings.masterVolume ?? 1)));
  const list = chunks(clean);
  // tiny delay after cancel(): Chrome sometimes drops an utterance queued in the same tick
  setTimeout(() => {
    if (my !== gen) return;
    for (const c of list) {
      const u = new SpeechSynthesisUtterance(c);
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
      }
      u.pitch = prof.pitch;
      u.rate = prof.rate * prefs.voiceRate;
      u.volume = vol;
      u.onstart = () => {
        if (my !== gen) return;
        speaking++;
        if (!ducked) {
          ducked = true;
          try {
            audio.duck(0.5, 0.25);
          } catch {
            /* ignore */
          }
        }
      };
      const end = () => {
        if (my !== gen) return;
        speaking = Math.max(0, speaking - 1);
        if (speaking === 0 && !speechSynthesis.pending) unduck();
      };
      u.onend = end;
      u.onerror = end;
      speechSynthesis.speak(u);
    }
  }, 60);
}

export function testVoice() {
  speak('The morning light arrived before the sun.', { force: true, narration: true });
}

// ------------------------------------------------------------------------------------------ hooks

function hookFeed() {
  linesBus.on('line', (l) => {
    if (!prefs.narrate) return;
    if (l.kind === 'speech' && !prefs.narrateDialogue) return;
    speak(l.text, { speaker: l.speaker, narration: l.kind === 'narration' });
  });
  linesBus.on('choices', ({ options }) => {
    if (!prefs.narrate || !prefs.narrateChoices || !options.length) return;
    speak(options.map((t, i) => `Option ${i + 1}: ${t}`).join('. '), { narration: true });
  });
}

export function installNarrator() {
  if (!ttsSupported) return;
  // warm the voice list (Chrome loads it asynchronously)
  speechSynthesis.getVoices();
  hookFeed();
  bus.on('pause:toggle', ({ paused }) => {
    if (paused) stop();
  });
  bus.on('screen:changed', () => stop());
  prefsBus.on('changed', ({ key }) => {
    if ((key === 'narrate' || key === 'all') && !prefs.narrate) stop();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  });
}
