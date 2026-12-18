// Canvas-painted textures for the festival: cloth banners carrying the Council's slogans (silver ink that glows
// at night), carved stall signs, and the trampled, petal-strewn festival floor. Everything is procedural.
import * as THREE from 'three';
import { BANNERS, SIGNS } from '../text';

const BW = 1024, BH = 200, BCOLS = 2, BROWS = 10;
const SW = 512, SH = 128, SCOLS = 2, SROWS = 8;

export interface Atlas {
  map: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
  /** uv rectangle [u0, v0, u1, v1] of slot i (v up) */
  uv(i: number): [number, number, number, number];
}

const CLOTH = ['#1c1736', '#2b1840', '#0e2a2f', '#3b1519', '#1d2a1a', '#2a2238'];

function rnd(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** make sure the title font is ready before painting text into textures */
export async function fontsReady() {
  try {
    await Promise.race([
      Promise.all([document.fonts.load('700 64px Cinzel'), document.fonts.load('italic 400 40px Lora')]),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  } catch {
    /* fall back to serif */
  }
}

function fitFont(g: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight = 700, family = 'Cinzel, serif', spacing = 0.08) {
  let s = size;
  for (; s > 18; s -= 2) {
    g.font = `${weight} ${s}px ${family}`;
    (g as unknown as { letterSpacing: string }).letterSpacing = `${Math.round(s * spacing)}px`;
    if (g.measureText(text).width <= maxW) break;
  }
  return s;
}

function tex(c: HTMLCanvasElement, srgb: boolean) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

// ------------------------------------------------------------------------------------------ banners
export function bannerAtlas(): Atlas {
  const W = BW * BCOLS, H = 2048;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const e = document.createElement('canvas');
  e.width = W;
  e.height = H;
  const g = c.getContext('2d')!;
  const ge = e.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  ge.fillStyle = '#000';
  ge.fillRect(0, 0, W, H);
  BANNERS.forEach((text, i) => {
    if (i >= BCOLS * BROWS) return;
    const x = (i % BCOLS) * BW, y = Math.floor(i / BCOLS) * BH;
    paintBanner(g, ge, x, y, text, i);
  });
  return {
    map: tex(c, true),
    emissive: tex(e, true),
    uv(i) {
      const x = (i % BCOLS) * BW, y = Math.floor(i / BCOLS) * BH;
      return [x / W, 1 - (y + BH) / H, (x + BW) / W, 1 - y / H];
    },
  };
}

function paintBanner(g: CanvasRenderingContext2D, ge: CanvasRenderingContext2D, x: number, y: number, text: string, i: number) {
  const r = rnd(1000 + i * 31);
  const cloth = CLOTH[i % CLOTH.length];
  const hem = 18;
  const fringeH = 26;
  const body = BH - fringeH;
  g.save();
  g.translate(x, y);
  ge.save();
  ge.translate(x, y);
  // cloth with soft folds
  g.fillStyle = cloth;
  g.fillRect(0, 0, BW, body);
  for (let k = 0; k < BW; k += 2) {
    const f = Math.sin(k / 61 + i) * 0.5 + Math.sin(k / 23 + i * 2) * 0.25;
    g.fillStyle = f > 0 ? `rgba(255,255,255,${f * 0.05})` : `rgba(0,0,0,${-f * 0.18})`;
    g.fillRect(k, 0, 2, body);
  }
  // weave speckle
  for (let k = 0; k < 2600; k++) {
    g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.12)';
    g.fillRect(r() * BW, r() * body, 1 + r() * 2, 1);
  }
  // top hem (where it hangs from the cord) + silver-stitched border
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(0, 0, BW, hem);
  const stitch = (gg: CanvasRenderingContext2D, alpha: number) => {
    gg.strokeStyle = `rgba(214,236,255,${alpha})`;
    gg.lineWidth = 2;
    gg.setLineDash([9, 7]);
    gg.strokeRect(14, hem + 6, BW - 28, body - hem - 14);
    gg.setLineDash([]);
    // little leaf diamonds along the border
    for (let k = 40; k < BW - 30; k += 64) {
      for (const yy of [hem + 6, body - 8]) {
        gg.fillStyle = `rgba(214,236,255,${alpha})`;
        gg.beginPath();
        gg.moveTo(k, yy - 5);
        gg.lineTo(k + 5, yy);
        gg.lineTo(k, yy + 5);
        gg.lineTo(k - 5, yy);
        gg.closePath();
        gg.fill();
      }
    }
  };
  stitch(g, 0.55);
  stitch(ge, 0.22);
  // the slogan: silver ink
  const maxW = BW - 120;
  const size = fitFont(g, text, maxW, 84);
  fitFont(ge, text, maxW, size);
  const ty = hem + (body - hem) / 2 + size * 0.36;
  g.textAlign = 'center';
  ge.textAlign = 'center';
  g.shadowColor = 'rgba(165,243,252,0.65)';
  g.shadowBlur = 14;
  g.fillStyle = '#eef8ff';
  g.fillText(text, BW / 2, ty);
  g.shadowBlur = 0;
  // slightly uneven paint: knock a few specks out of the letters
  g.globalCompositeOperation = 'source-atop';
  for (let k = 0; k < 500; k++) {
    g.fillStyle = `rgba(30,40,60,${0.15 + r() * 0.25})`;
    g.fillRect(r() * BW, hem + r() * (body - hem), 2 + r() * 3, 1 + r() * 2);
  }
  g.globalCompositeOperation = 'source-over';
  ge.shadowColor = 'rgba(255,255,255,0.9)';
  ge.shadowBlur = 10;
  ge.fillStyle = '#cfeeff';
  ge.fillText(text, BW / 2, ty);
  ge.shadowBlur = 0;
  // fringe: tassels cut out by alpha (alphaTest on the material)
  g.fillStyle = cloth;
  for (let k = 6; k < BW; k += 12) {
    const len = fringeH * (0.65 + r() * 0.35);
    g.fillRect(k, body - 1, 5, len);
    g.fillStyle = 'rgba(200,220,240,0.55)';
    g.fillRect(k + 1, body + len - 5, 3, 4);
    g.fillStyle = cloth;
  }
  g.restore();
  ge.restore();
}

// ------------------------------------------------------------------------------------------ signs
export function signAtlas(): Atlas {
  const W = SW * SCOLS, H = SH * SROWS;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const e = document.createElement('canvas');
  e.width = W;
  e.height = H;
  const g = c.getContext('2d')!;
  const ge = e.getContext('2d')!;
  ge.fillStyle = '#000';
  ge.fillRect(0, 0, W, H);
  SIGNS.forEach((text, i) => {
    if (i >= SCOLS * SROWS) return;
    const x = (i % SCOLS) * SW, y = Math.floor(i / SCOLS) * SH;
    paintSign(g, ge, x, y, text, i);
  });
  return {
    map: tex(c, true),
    emissive: tex(e, true),
    uv(i) {
      const x = (i % SCOLS) * SW, y = Math.floor(i / SCOLS) * SH;
      return [x / W, 1 - (y + SH) / H, (x + SW) / W, 1 - y / H];
    },
  };
}

function paintSign(g: CanvasRenderingContext2D, ge: CanvasRenderingContext2D, x: number, y: number, text: string, i: number) {
  const r = rnd(500 + i * 17);
  g.save();
  g.translate(x, y);
  ge.save();
  ge.translate(x, y);
  // weathered plank
  const grad = g.createLinearGradient(0, 0, 0, SH);
  grad.addColorStop(0, '#6a4a31');
  grad.addColorStop(1, '#4a3221');
  g.fillStyle = grad;
  g.fillRect(0, 0, SW, SH);
  for (let k = 0; k < 40; k++) {
    g.strokeStyle = `rgba(30,18,10,${0.15 + r() * 0.2})`;
    g.lineWidth = 1 + r() * 1.5;
    g.beginPath();
    const yy = r() * SH;
    g.moveTo(0, yy);
    for (let xx = 0; xx <= SW; xx += 32) g.lineTo(xx, yy + Math.sin(xx / 40 + k) * 3);
    g.stroke();
  }
  g.strokeStyle = 'rgba(20,12,6,0.8)';
  g.lineWidth = 6;
  g.strokeRect(5, 5, SW - 10, SH - 10);
  g.strokeStyle = 'rgba(243,196,119,0.35)';
  g.lineWidth = 2;
  g.strokeRect(13, 13, SW - 26, SH - 26);
  const size = fitFont(g, text, SW - 70, 44, 700, 'Cinzel, serif', 0.06);
  fitFont(ge, text, SW - 70, size, 700, 'Cinzel, serif', 0.06);
  g.textAlign = ge.textAlign = 'center';
  const ty = SH / 2 + size * 0.36;
  // carved: dark inset then amber paint
  g.fillStyle = 'rgba(15,8,4,0.85)';
  g.fillText(text, SW / 2 + 2, ty + 2);
  g.fillStyle = '#f3c477';
  g.fillText(text, SW / 2, ty);
  ge.fillStyle = '#7a5226';
  ge.fillText(text, SW / 2, ty);
  // tiny bloom marks either side
  const cols = ['#b79cff', '#ff7a6b', '#6fb6ff', '#e6f2ff'];
  for (const sx of [30, SW - 30]) {
    g.fillStyle = cols[i % cols.length];
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2;
      g.beginPath();
      g.ellipse(sx + Math.cos(a) * 7, SH / 2 + Math.sin(a) * 7, 6, 3.5, a, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.restore();
  ge.restore();
}

// ------------------------------------------------------------------------------------------ ground
/** the festival floor: packed earth, worn rings, petals and moss, fading out at the edge (alpha) */
export function groundTexture(): THREE.CanvasTexture {
  const N = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const r = rnd(77);
  const cx = N / 2;
  // packed earth
  const base = g.createRadialGradient(cx, cx, 0, cx, cx, cx);
  base.addColorStop(0, 'rgba(104,88,72,0.96)');
  base.addColorStop(0.62, 'rgba(90,76,60,0.92)');
  base.addColorStop(0.86, 'rgba(72,62,48,0.6)');
  base.addColorStop(1, 'rgba(40,32,24,0)');
  g.fillStyle = base;
  g.fillRect(0, 0, N, N);
  // mottling
  for (let k = 0; k < 9000; k++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * cx * 0.9;
    const x = cx + Math.cos(a) * d, y = cx + Math.sin(a) * d;
    const fall = 1 - d / (cx * 0.9);
    g.fillStyle = r() > 0.5 ? `rgba(110,86,60,${0.12 * fall})` : `rgba(28,20,14,${0.16 * fall})`;
    g.beginPath();
    g.ellipse(x, y, 2 + r() * 8, 1 + r() * 4, r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  // a dancing ring worn round the fire (centre of the texture = grove centre; the fire is a little off it)
  g.strokeStyle = 'rgba(126,108,88,0.3)';
  for (let k = 0; k < 6; k++) {
    g.lineWidth = 10 + r() * 14;
    g.beginPath();
    g.arc(cx + 58, cx, 150 + k * 9 + r() * 8, 0, Math.PI * 2);
    g.stroke();
  }
  // trodden-in moss near the edge
  for (let k = 0; k < 500; k++) {
    const a = r() * Math.PI * 2, d = cx * (0.7 + r() * 0.22);
    g.fillStyle = `rgba(80,150,120,${0.1 + r() * 0.15})`;
    g.beginPath();
    g.arc(cx + Math.cos(a) * d, cx + Math.sin(a) * d, 2 + r() * 6, 0, Math.PI * 2);
    g.fill();
  }
  return tex(c, true);
}

/** a small square texture for the gratitude notes: paper with a few lines of "handwriting" */
export function notesTexture(): THREE.CanvasTexture {
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const r = rnd(9);
  // 4×4 different notes
  for (let i = 0; i < 16; i++) {
    const x = (i % 4) * 128, y = Math.floor(i / 4) * 128;
    g.fillStyle = ['#efe4cc', '#e8dcc0', '#f2ead8', '#e4d6ba'][i % 4];
    g.fillRect(x + 2, y + 2, 124, 124);
    g.strokeStyle = i % 5 === 0 ? 'rgba(120,150,190,0.9)' : 'rgba(60,40,28,0.75)';
    g.lineWidth = 2;
    for (let l = 0; l < 6; l++) {
      const yy = y + 22 + l * 16;
      g.beginPath();
      let xx = x + 12;
      g.moveTo(xx, yy);
      while (xx < x + 112 - r() * 30) {
        xx += 4 + r() * 6;
        g.lineTo(xx, yy + (r() - 0.5) * 5);
      }
      g.stroke();
    }
    // a pin
    g.fillStyle = '#b79cff';
    g.beginPath();
    g.arc(x + 64, y + 10, 5, 0, Math.PI * 2);
    g.fill();
  }
  return tex(c, true);
}

/** a tiling scatter of real-sized petals (transparent between them); one tile covers about 5 m of ground */
export function petalTexture(seed = 5, n = 520): THREE.CanvasTexture {
  const N = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const r = rnd(seed);
  // mostly silver, a little violet, the odd red or blue: it is the Council's colour scheme now
  const pc = ['222,232,244', '222,232,244', '206,220,238', '222,232,244', '176,156,224', '176,156,224', '200,118,106', '112,150,206'];
  for (let k = 0; k < n; k++) {
    const x = r() * N, y = r() * N, a = r() * Math.PI * 2, L = 5 + r() * 5, w = L * (0.45 + r() * 0.2);
    const col = pc[Math.floor(r() * pc.length)], al = 0.55 + r() * 0.4;
    for (const ox of [-N, 0, N])
      for (const oy of [-N, 0, N]) {
        if (x + ox < -12 || x + ox > N + 12 || y + oy < -12 || y + oy > N + 12) continue;
        g.save();
        g.translate(x + ox, y + oy);
        g.rotate(a);
        const gr = g.createLinearGradient(-L, 0, L, 0);
        gr.addColorStop(0, `rgba(${col},${al * 0.55})`);
        gr.addColorStop(1, `rgba(${col},${al})`);
        g.fillStyle = gr;
        g.beginPath();
        g.moveTo(-L, 0);
        g.quadraticCurveTo(0, -w, L, -w * 0.15);
        g.quadraticCurveTo(L * 0.8, 0, L, w * 0.15);
        g.quadraticCurveTo(0, w, -L, 0);
        g.fill();
        g.restore();
      }
  }
  const t = tex(c, true);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export interface GlowSpot {
  /** 0..1 in the floor's own uv */
  u: number;
  v: number;
  /** radius in uv units */
  r: number;
  color: [number, number, number];
  k: number;
}

/** lantern light pooled on the ground, baked once (the moving lights only reach what is near the camera) */
export function lightMapTexture(spots: GlowSpot[]): THREE.CanvasTexture {
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, N, N);
  g.globalCompositeOperation = 'lighter';
  for (const s of spots) {
    const x = s.u * N, y = (1 - s.v) * N, R = s.r * N;
    const gr = g.createRadialGradient(x, y, 0, x, y, R);
    const col = s.color.map((q) => Math.round(Math.min(1, q) * 255)).join(',');
    gr.addColorStop(0, `rgba(${col},${s.k})`);
    gr.addColorStop(0.25, `rgba(${col},${s.k * 0.58})`);
    gr.addColorStop(0.55, `rgba(${col},${s.k * 0.2})`);
    gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr;
    g.fillRect(x - R, y - R, R * 2, R * 2);
  }
  // linear data: these are light colours, not paint
  return tex(c, false);
}
