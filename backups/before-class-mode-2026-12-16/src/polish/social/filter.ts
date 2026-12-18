// Class chat filter. Runs on the student's device (instant feedback) and again on the projector (the one that counts).
// It is a classroom filter, not a perfect one: it stops the obvious things before they reach a projector — swearing and
// slurs (also spelled with symbols or spaces), links and e-mail addresses, and long numbers such as phone numbers.
// It checks word by word, so real words that merely contain a bad one ("class", "grape", "Dickens") pass.
import { MAX_CHAT, type Reject } from './protocol';

const STRIP = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/g;

/** tidy a typed line: no control or invisible characters, no stacked accents, no 20-letter stretches, one space */
export function cleanChat(raw: string): string {
  let s = String(raw ?? '').normalize('NFC').replace(STRIP, '');
  s = s.replace(/(\p{M})\p{M}+/gu, '$1'); // "zalgo" text
  s = s.replace(/(\D)\1{4,}/gu, '$1$1$1'); // "noooooooo" → "nooo" (numbers are left alone)
  s = s.replace(/\s+/g, ' ').trim();
  const cps = Array.from(s);
  if (cps.length > MAX_CHAT) s = cps.slice(0, MAX_CHAT).join('').trim();
  return s;
}

// Stems that are never part of an innocent word: matched anywhere inside a word.
const ANYWHERE = [
  'fuck', 'fuk', 'fck', 'fcuk', 'phuck', 'shit', 'cunt', 'nigg', 'nigga', 'bitch', 'btch', 'whore', 'slut', 'twat', 'wank', 'dildo',
  'jizz', 'porn', 'faggot', 'retard', 'molest', 'pedophil', 'paedo', 'rapist', 'motherf', 'bollock',
];
// Words matched only as a whole word (they hide inside ordinary words: cl-ass, sc-um, grape, therapist…)
const WHOLE = new Set([
  'ass', 'arse', 'asshole', 'arsehole', 'asses', 'cum', 'cock', 'cocks', 'dick', 'dicks', 'dickhead', 'tit', 'tits', 'titty',
  'titties', 'boob', 'boobs', 'penis', 'vagina', 'pussy', 'fag', 'fags', 'rape', 'raped', 'raping', 'pedo', 'pedos', 'kys',
  'kkk', 'nazi', 'nazis', 'hitler', 'piss', 'pissed', 'sex', 'sexy', 'horny', 'spic', 'chink', 'kike', 'homo', 'bastard',
  'hoe', 'hoes', 'thot', 'stfu', 'wtf', 'nude', 'nudes',
]);
// real words and names that contain one of the ANYWHERE stems
const ALLOW = ['scunthorpe', 'shitake', 'therapist', 'matsushita', 'snigger', 'niggle', 'niggling', 'cocktail', 'penistone'];

function fold(token: string): string {
  return token
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[0]/g, 'o')
    .replace(/[@4]/g, 'a')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't')
    .replace(/[^a-z]/g, '');
}
/** "fuuuuck" → "fuck" */
const squeeze = (s: string) => s.replace(/(.)\1+/g, '$1');

function badWord(w: string): boolean {
  if (!w) return false;
  if (WHOLE.has(w)) return true;
  let t = w;
  let sq = squeeze(w);
  for (const a of ALLOW) {
    t = t.split(a).join('');
    sq = sq.split(squeeze(a)).join('');
  }
  return ANYWHERE.some((s) => t.includes(s) || sq.includes(squeeze(s)));
}

/** why a line can't be sent, or null if it's fine */
export function chatProblem(text: string): Reject | null {
  const s = cleanChat(text);
  if (!s) return 'empty';
  if (/(?:https?:\/\/|www\.|\S+@\S+\.\S+)/i.test(s) || /\b[a-z0-9-]{2,}\s?\.\s?(?:com|net|org|io|gg|ly|co|tv|me|app|xyz|ca|uk|us|info|link|site|be)\b/i.test(s)) return 'link';
  if (/\d(?:[\s().+-]*\d){6,}/.test(s)) return 'digits';
  if (/\b(?:kill|hang)\s*(?:your|ur|u|yo)\s*sel(?:f|ves)\b|\bgo\s+die\b|\bkys\b/i.test(s)) return 'rude';
  const words = s.split(/\s+/).map(fold);
  if (words.some(badWord)) return 'rude';
  // s p e l l e d out letter by letter (or with dots between)
  let run = '';
  for (const w of [...words, '']) {
    if (w.length === 1) run += w;
    else {
      if (run.length >= 3 && (badWord(run) || ANYWHERE.some((x) => run.includes(x)) || [...WHOLE].some((x) => x.length >= 3 && run.includes(x)))) return 'rude';
      run = '';
    }
  }
  return null;
}

/** what a refused line tells its sender */
export const REJECT_TEXT: Record<Reject, string> = {
  off: 'Chat is off for this class.',
  phrases: 'Your teacher has set chat to quick phrases.',
  rude: 'Let’s keep it kind — that one wasn’t sent.',
  link: 'Links and e-mail addresses can’t be shared in class chat.',
  digits: 'Long numbers can’t be shared in class chat.',
  fast: 'Slow down a little — try again in a moment.',
  repeat: 'You just said that.',
  empty: '',
  away: 'You’re not connected to the class right now.',
};
