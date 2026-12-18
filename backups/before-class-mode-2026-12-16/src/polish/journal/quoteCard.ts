// Quote cards: one line from the story, set as an image for slides, essays and posters.
// Drawn on a canvas in the game's own type (Cinzel + Lora) over a faint cross-section of a tree, so
// a card looks like it belongs to the game. The same quote always draws the same rings.

export type CardSize = 'wide' | 'square';
export type CardStyle = 'dawn' | 'moss' | 'silver' | 'paper';

export interface QuoteSpec {
  text: string;
  /** shown as "— speaker" (omitted for narration) */
  speaker?: string;
  /** e.g. "Chapter III · Three Weeks" */
  source?: string;
}

interface Palette {
  bg0: string;
  bg1: string;
  glow: string;
  ring: string;
  ink: string;
  dim: string;
  accent: string;
  grain: number;
}

const PALETTES: Record<CardStyle, Palette> = {
  dawn: { bg0: '#2b1b10', bg1: '#08070a', glow: 'rgba(243,196,119,0.30)', ring: '243,196,119', ink: '#fbf1de', dim: 'rgba(239,232,219,0.62)', accent: '#f3c477', grain: 0.07 },
  moss: { bg0: '#06231f', bg1: '#020807', glow: 'rgba(127,240,220,0.22)', ring: '127,240,220', ink: '#e9fbf6', dim: 'rgba(214,240,233,0.6)', accent: '#7ff0dc', grain: 0.07 },
  silver: { bg0: '#1c222b', bg1: '#06080b', glow: 'rgba(200,214,232,0.2)', ring: '206,218,235', ink: '#f2f5fa', dim: 'rgba(222,229,240,0.6)', accent: '#cfdcec', grain: 0.06 },
  paper: { bg0: '#f3ead7', bg1: '#e2d3b6', glow: 'rgba(255,255,255,0.5)', ring: '92,64,36', ink: '#2a2118', dim: 'rgba(42,33,24,0.62)', accent: '#8a5a2b', grain: 0.05 },
};

export const CARD_STYLES: { id: CardStyle; label: string }[] = [
  { id: 'dawn', label: 'Dawn' },
  { id: 'moss', label: 'Moss' },
  { id: 'silver', label: 'Silver' },
  { id: 'paper', label: 'Paper' },
];

const DIMS: Record<CardSize, [number, number]> = { wide: [1920, 1080], square: [1080, 1080] };

function hash(s: string) {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
  return x >>> 0;
}

function rng(seed: number) {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let fontsReady: Promise<unknown> | null = null;
function ensureFonts() {
  if (!fontsReady) {
    const f = document.fonts;
    fontsReady = f
      ? Promise.all([f.load('italic 400 48px Lora'), f.load('400 48px Lora'), f.load('700 32px Cinzel')]).catch(() => {})
      : Promise.resolve();
  }
  return fontsReady;
}

function setSpacing(ctx: CanvasRenderingContext2D, px: number) {
  if ('letterSpacing' in ctx) (ctx as any).letterSpacing = `${px}px`;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width <= maxW || !cur) cur = next;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function drawRings(ctx: CanvasRenderingContext2D, w: number, hgt: number, p: Palette, seed: number, size: CardSize) {
  const rand = rng(seed);
  const cx = size === 'wide' ? w * 0.86 : w * 0.82;
  const cy = size === 'wide' ? hgt * 0.62 : hgt * 0.86;
  const maxR = Math.hypot(w, hgt) * 0.62;
  const n = 26 + Math.floor(rand() * 8);
  const phase = [rand() * 6.28, rand() * 6.28, rand() * 6.28];
  const amp = [0.018 + rand() * 0.02, 0.01 + rand() * 0.012, 0.006 + rand() * 0.006];
  ctx.save();
  ctx.lineWidth = 1.4;
  let r = maxR * 0.025;
  for (let i = 0; i < n; i++) {
    r += (maxR / n) * (0.55 + rand() * 0.9);
    const a = (0.05 + 0.08 * Math.pow(1 - i / n, 0.6)) * (p === PALETTES.paper ? 1.3 : 1);
    ctx.strokeStyle = `rgba(${p.ring},${a.toFixed(3)})`;
    ctx.beginPath();
    for (let k = 0; k <= 180; k++) {
      const t = (k / 180) * Math.PI * 2;
      const wob = 1 + amp[0] * Math.sin(2 * t + phase[0] + i * 0.05) + amp[1] * Math.sin(5 * t + phase[1]) + amp[2] * Math.sin(11 * t + phase[2] + i * 0.3);
      const x = cx + Math.cos(t) * r * wob;
      const y = cy + Math.sin(t) * r * wob * 0.96;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // medullary rays
  ctx.strokeStyle = `rgba(${p.ring},0.035)`;
  ctx.lineWidth = 1;
  for (let i = 0; i < 40; i++) {
    const t = rand() * Math.PI * 2;
    const r0 = maxR * (0.05 + rand() * 0.3);
    const r1 = r0 + maxR * (0.1 + rand() * 0.4);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(t) * r0, cy + Math.sin(t) * r0);
    ctx.lineTo(cx + Math.cos(t) * r1, cy + Math.sin(t) * r1);
    ctx.stroke();
  }
  ctx.restore();
}

function drawGrain(ctx: CanvasRenderingContext2D, w: number, hgt: number, amount: number, seed: number) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 192;
  const tc = tile.getContext('2d')!;
  const img = tc.createImageData(192, 192);
  const rand = rng(seed ^ 0x9e3779b9);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(rand() * 255);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  tc.putImageData(img, 0, 0);
  ctx.save();
  ctx.globalAlpha = amount;
  ctx.globalCompositeOperation = 'overlay';
  ctx.fillStyle = ctx.createPattern(tile, 'repeat')!;
  ctx.fillRect(0, 0, w, hgt);
  ctx.restore();
}

/** Draw the card. Returns the canvas (full resolution). */
export async function renderQuoteCard(q: QuoteSpec, size: CardSize, style: CardStyle, target?: HTMLCanvasElement): Promise<HTMLCanvasElement> {
  await ensureFonts();
  const [w, hgt] = DIMS[size];
  const cv = target ?? document.createElement('canvas');
  cv.width = w;
  cv.height = hgt;
  const ctx = cv.getContext('2d')!;
  const p = PALETTES[style];
  const seed = hash(q.text);

  // background: two-stop gradient + a soft glow behind the text
  const bg = ctx.createLinearGradient(0, 0, w * 0.4, hgt);
  bg.addColorStop(0, p.bg0);
  bg.addColorStop(1, p.bg1);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, hgt);
  const glow = ctx.createRadialGradient(w * 0.32, hgt * 0.42, 0, w * 0.32, hgt * 0.42, Math.max(w, hgt) * 0.6);
  glow.addColorStop(0, p.glow);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, hgt);
  drawRings(ctx, w, hgt, p, seed, size);
  if (style !== 'paper') {
    const vig = ctx.createRadialGradient(w / 2, hgt / 2, Math.min(w, hgt) * 0.35, w / 2, hgt / 2, Math.hypot(w, hgt) * 0.6);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, hgt);
  }

  // layout box
  const padX = size === 'wide' ? w * 0.1 : w * 0.11;
  const top = size === 'wide' ? hgt * 0.2 : hgt * 0.19;
  const boxW = size === 'wide' ? w * 0.62 : w - padX * 2;
  const boxH = size === 'wide' ? hgt * 0.5 : hgt * 0.5;

  // big opening mark
  ctx.fillStyle = p.accent;
  ctx.globalAlpha = 0.9;
  ctx.font = `700 ${Math.round(hgt * (size === 'wide' ? 0.16 : 0.15))}px Cinzel, Georgia, serif`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('“', padX - hgt * 0.012, top + hgt * 0.035);
  ctx.globalAlpha = 1;

  // the quote: largest size that fits the box (at most 6 lines)
  const text = q.text.trim().replace(/^[“"]|[”"]$/g, '');
  let fs = Math.round(hgt * (size === 'wide' ? 0.075 : 0.068));
  let lines: string[] = [];
  for (; fs > 22; fs -= 2) {
    ctx.font = `italic 400 ${fs}px Lora, Georgia, serif`;
    lines = wrap(ctx, text, boxW);
    if (lines.length * fs * 1.36 <= boxH && lines.length <= 6) break;
  }
  ctx.fillStyle = p.ink;
  ctx.shadowColor = style === 'paper' ? 'rgba(0,0,0,0)' : 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 18;
  const lh = fs * 1.36;
  let y = top + hgt * 0.07 + fs;
  for (const line of lines) {
    ctx.fillText(line, padX, y);
    y += lh;
  }
  ctx.shadowBlur = 0;

  // attribution
  y += fs * 0.25;
  ctx.fillStyle = p.accent;
  ctx.fillRect(padX, y - fs * 0.32, Math.round(w * 0.035), Math.max(2, Math.round(hgt * 0.002)));
  const attrX = padX + w * 0.035 + hgt * 0.018;
  if (q.speaker) {
    ctx.font = `700 ${Math.round(hgt * 0.026)}px Cinzel, Georgia, serif`;
    setSpacing(ctx, Math.round(hgt * 0.006));
    ctx.fillStyle = p.ink;
    ctx.fillText(q.speaker.toUpperCase(), attrX, y);
    setSpacing(ctx, 0);
    if (q.source) {
      ctx.font = `italic 400 ${Math.round(hgt * 0.022)}px Lora, Georgia, serif`;
      ctx.fillStyle = p.dim;
      ctx.fillText(q.source, attrX, y + hgt * 0.038);
    }
  } else if (q.source) {
    ctx.font = `italic 400 ${Math.round(hgt * 0.026)}px Lora, Georgia, serif`;
    ctx.fillStyle = p.dim;
    ctx.fillText(q.source, attrX, y);
  }

  // footer: the game's title, like a book's running head
  const fy = hgt - hgt * (size === 'wide' ? 0.085 : 0.075);
  ctx.font = `700 ${Math.round(hgt * 0.022)}px Cinzel, Georgia, serif`;
  setSpacing(ctx, Math.round(hgt * 0.009));
  ctx.fillStyle = p.ink;
  ctx.globalAlpha = 0.85;
  ctx.fillText('WHAT THE ROOTS REMEMBER', padX, fy);
  setSpacing(ctx, 0);
  ctx.globalAlpha = 1;
  ctx.font = `italic 400 ${Math.round(hgt * 0.019)}px Lora, Georgia, serif`;
  ctx.fillStyle = p.dim;
  ctx.fillText('a story by Owen MacDonald', padX, fy + hgt * 0.032);

  drawGrain(ctx, w, hgt, p.grain, seed);
  return cv;
}

export function cardBlob(cv: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((res) => cv.toBlob((b) => res(b), 'image/png'));
}

export function cardFileName(q: QuoteSpec) {
  const slug = q.text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .split('-')
    .filter(Boolean)
    .slice(0, 6)
    .join('-');
  return `roots-quote-${slug || 'card'}.png`;
}
