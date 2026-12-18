// Room codes, player ids and the (deliberately light) name filter. No heavy imports: used on phones.

// 4 letters, no ambiguous glyphs (I/L/O/Q/U/V/0/1) when read off a projector from the back of a room.
const CODE_ALPHABET = 'ABCDEFGHJKMNPRSTWXYZ';
// a few combinations we never want on a classroom projector
const CODE_BLOCK = /^(ANAL|ANUS|ARSE|CRAP|DAMN|DICK|DYKE|FAGS|FART|FUCK|FUKK|JERK|KKKK|NAZI|PAKI|PISS|PRCK|SEXY|SHAT|SHIT|SLAG|SPAZ|TWAT|WANK|WTFX)$/;

export function makeRoomCode(rnd = Math.random): string {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_ALPHABET[Math.floor(rnd() * CODE_ALPHABET.length)];
    if (!CODE_BLOCK.test(c)) return c;
  }
}

export function normalizeCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .replace(/O/g, '') // never generated
    .slice(0, 4);
}
export const isValidCode = (c: string) => /^[A-Z]{4}$/.test(c);

export function randomId(len = 10): string {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  const buf = new Uint8Array(len);
  crypto.getRandomValues(buf);
  for (let i = 0; i < len; i++) s += a[buf[i] % a.length];
  return s;
}

// ------------------------------------------------------------------------------------------------ names
export const MAX_NAME = 16;

// Light profanity screen: lower-cased, leetspeak folded, letters only, substring match on stems.
// Not exhaustive by design — it stops the obvious projector moments without false-positiving real names.
const STEMS = [
  'fuck', 'fuk', 'fck', 'shit', 'cunt', 'bitch', 'bastard', 'dick', 'cock', 'pussy', 'penis', 'vagina', 'whore',
  'slut', 'twat', 'wank', 'nigg', 'nigga', 'fag', 'retard', 'rape', 'nazi', 'hitler', 'porn', 'boob', 'tits',
  'asshole', 'arsehole', 'jizz', 'cum', 'dildo', 'kkk', 'piss', 'kys', 'molest', 'pedo', 'spic', 'chink', 'kike',
];
// real names / words that contain a stem
const ALLOW = ['dickens', 'dickson', 'cumming', 'scunthorpe', 'hancock', 'peacock', 'cockburn', 'shitake', 'therapist', 'grape', 'drape', 'cumberbatch', 'accumulate', 'document', 'circumference', 'cucumber', 'raphael', 'fagan', 'titan', 'kumar'];

function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/[0@4]/g, (c) => (c === '0' ? 'o' : 'a'))
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't')
    .replace(/[^a-z]/g, '');
}

export function isProfane(name: string): boolean {
  let f = fold(name);
  for (const a of ALLOW) f = f.split(a).join('');
  return STEMS.some((s) => f.includes(s));
}

const FOREST_NAMES = ['Fern', 'Moss', 'Rowan', 'Briar', 'Wren', 'Sorrel', 'Linden', 'Ash', 'Hazel', 'Juniper', 'Sage', 'Alder', 'Bramble', 'Clover', 'Yarrow', 'Thistle'];
export const forestName = (rnd = Math.random) => FOREST_NAMES[Math.floor(rnd() * FOREST_NAMES.length)];

/** trims, strips control/odd characters, caps length. Returns '' if nothing usable is left. */
export function cleanName(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '')
    .replace(/[<>{}[\]\\`"]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME)
    .trim();
}

/** returns a projector-safe name: cleaned; profane names become a forest name */
export function safeName(raw: string): string {
  const c = cleanName(raw);
  if (!c) return forestName();
  if (isProfane(c)) return forestName();
  return c;
}
