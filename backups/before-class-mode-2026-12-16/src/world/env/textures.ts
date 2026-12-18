// Procedural textures generated once at load (no downloaded assets).
// - tileable multi-channel noise (terrain detail, clouds, water, rock)
// - sequoia bark albedo + normal
// - foliage / fern / grass alpha cards
// - ancestral warning pictographs (carving mask)
import * as THREE from 'three';
import { mulberry32 } from '../../core/math';

// ---------------------------------------------------------------- periodic value noise
/** Smooth periodic value noise on an integer lattice of period `p` (tileable). */
function makePeriodicNoise(seed: number) {
  const rnd = mulberry32(seed);
  const N = 256;
  const table = new Float32Array(N * N);
  for (let i = 0; i < table.length; i++) table[i] = rnd();
  const at = (ix: number, iy: number, px: number, py: number) => {
    const x = ((ix % px) + px) % px;
    const y = ((iy % py) + py) % py;
    return table[(y & 255) * N + (x & 255)];
  };
  /** value noise periodic with px cells in x and py cells in y */
  return (x: number, y: number, px: number, py = px) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = at(ix, iy, px, py), b = at(ix + 1, iy, px, py), c = at(ix, iy + 1, px, py), d = at(ix + 1, iy + 1, px, py);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
}

/** Tileable fbm in [0,1]. (u,v) in [0,1); basePeriod = lattice cells across the tile. */
function tileFbm(n: ReturnType<typeof makePeriodicNoise>, u: number, v: number, basePeriod: number, oct: number, gain = 0.5, basePeriodV = basePeriod) {
  let s = 0, a = 0.5, norm = 0, p = basePeriod, q = basePeriodV;
  for (let i = 0; i < oct; i++) {
    s += a * n(u * p, v * q, p, q);
    norm += a;
    a *= gain;
    p *= 2;
    q *= 2;
  }
  return s / norm;
}

/** Tileable cellular (Worley F2-F1) — crack networks. */
const cellCache = new Map<string, number[]>();
function tileCells(u: number, v: number, cells: number, seed: number) {
  const ck = cells + ':' + seed;
  let pts = cellCache.get(ck);
  if (!pts) {
    const rnd = mulberry32(seed);
    pts = [];
    for (let i = 0; i < cells * cells; i++) pts.push(rnd(), rnd());
    cellCache.set(ck, pts);
  }
  const x = u * cells, y = v * cells;
  const ix = Math.floor(x), iy = Math.floor(y);
  let f1 = 9, f2 = 9;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cy = iy + dy;
      const wx = ((cx % cells) + cells) % cells, wy = ((cy % cells) + cells) % cells;
      const k = (wy * cells + wx) * 2;
      const px = cx + pts[k], py = cy + pts[k + 1];
      const d = Math.hypot(px - x, py - y);
      if (d < f1) {
        f2 = f1;
        f1 = d;
      } else if (d < f2) f2 = d;
    }
  return f2 - f1;
}

function dataTex(data: Uint8Array, w: number, h: number, srgb = false) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

let _noise: THREE.DataTexture | null = null;
/**
 * 256² tileable noise. R = low fbm, G = mid fbm, B = crack cells (1 = on crack), A = fine grain.
 */
export function getNoiseTexture(): THREE.DataTexture {
  if (_noise) return _noise;
  const S = 256;
  const n1 = makePeriodicNoise(11);
  const n2 = makePeriodicNoise(23);
  const n3 = makePeriodicNoise(37);
  const d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      const i = (y * S + x) * 4;
      d[i] = 255 * tileFbm(n1, u, v, 4, 5);
      d[i + 1] = 255 * tileFbm(n2, u, v, 16, 4);
      const c = tileCells(u + 0.03 * (n3(u * 8, v * 8, 8) - 0.5), v, 10, 5);
      d[i + 2] = 255 * Math.max(0, 1 - c * 7);
      d[i + 3] = 255 * tileFbm(n3, u, v, 64, 2);
    }
  _noise = dataTex(d, S, S);
  return _noise;
}

// ---------------------------------------------------------------- sequoia bark
let _bark: { map: THREE.DataTexture; normal: THREE.DataTexture } | null = null;
/** Cinnamon-red fibrous sequoia bark with deep vertical fissures. Tiles in u (around) and v (up). */
export function getBarkTextures() {
  if (_bark) return _bark;
  const W = 256, H = 512;
  const n = makePeriodicNoise(77);
  const n2 = makePeriodicNoise(91);
  const hgt = new Float32Array(W * H);
  const tone = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = x / W, v = y / H;
      // warp the vertical ridges slowly along the height
      const warp = (tileFbm(n2, u, v, 3, 3) - 0.5) * 0.18 + (n2(u * 4, v * 14, 4, 14) - 0.5) * 0.03;
      const uu = u + warp;
      // anisotropic fibres: high frequency across, low along
      const fib = tileFbm(n, uu, v, 24, 3, 0.55, 3); // fibres: period 24 across, 3 along
      const ridge = 1 - Math.abs(Math.sin((uu * 9 + 0.7 * (fib - 0.5)) * Math.PI * 2 * 1.0));
      const fissure = Math.pow(Math.max(0, ridge), 0.35);
      const fine = n(uu * 96, v * 12, 96, 12);
      const h = 0.55 * fissure + 0.35 * fib + 0.1 * fine;
      hgt[y * W + x] = h;
      tone[y * W + x] = tileFbm(n2, u, v, 6, 3);
    }
  const map = new Uint8Array(W * H * 4);
  const nrm = new Uint8Array(W * H * 4);
  const deep = [0.13, 0.06, 0.035];
  const cinn = [0.55, 0.27, 0.15];
  const pale = [0.66, 0.42, 0.3];
  const grey = [0.48, 0.42, 0.38];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const h = hgt[i];
      const t = tone[i];
      const k = Math.min(1, Math.max(0, (h - 0.22) / 0.6));
      let r = deep[0] + (cinn[0] - deep[0]) * k, g = deep[1] + (cinn[1] - deep[1]) * k, b = deep[2] + (cinn[2] - deep[2]) * k;
      const top = Math.max(0, (h - 0.62) / 0.3);
      r += (pale[0] - r) * top * 0.6;
      g += (pale[1] - g) * top * 0.6;
      b += (pale[2] - b) * top * 0.6;
      const gw = Math.max(0, t - 0.55) * 1.6;
      r += (grey[0] - r) * gw * 0.5;
      g += (grey[1] - g) * gw * 0.5;
      b += (grey[2] - b) * gw * 0.5;
      map[i * 4] = Math.min(255, r * 255);
      map[i * 4 + 1] = Math.min(255, g * 255);
      map[i * 4 + 2] = Math.min(255, b * 255);
      map[i * 4 + 3] = 255 * h; // height in alpha (used for AO in shaders)
      const hl = hgt[y * W + ((x - 1 + W) % W)], hr = hgt[y * W + ((x + 1) % W)];
      const hd = hgt[((y - 1 + H) % H) * W + x], hu = hgt[((y + 1) % H) * W + x];
      const nx = (hl - hr) * 3.2, ny = (hd - hu) * 1.6;
      const inv = 1 / Math.hypot(nx, ny, 1);
      nrm[i * 4] = (nx * inv * 0.5 + 0.5) * 255;
      nrm[i * 4 + 1] = (ny * inv * 0.5 + 0.5) * 255;
      nrm[i * 4 + 2] = (inv * 0.5 + 0.5) * 255;
      nrm[i * 4 + 3] = 255;
    }
  _bark = { map: dataTex(map, W, H, true), normal: dataTex(nrm, W, H) };
  return _bark;
}

// ---------------------------------------------------------------- canvas helpers
function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

function canvasTex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;

let _foliage: THREE.CanvasTexture | null = null;
/**
 * Sequoia foliage card: a radial clump of rope-like scale-leaf sprays (alpha cutout).
 * Colour is near-white-green so the shader can tint per tree / time / corruption.
 */
export function getFoliageTexture(): THREE.CanvasTexture {
  if (_foliage) return _foliage;
  const S = 256;
  const [c, g] = canvas(S, S);
  const rnd = mulberry32(4242);
  g.clearRect(0, 0, S, S);
  g.lineCap = 'round';
  const spray = (x: number, y: number, ang: number, len: number, depth: number, w: number) => {
    let px = x, py = y, a = ang;
    const steps = Math.max(3, Math.floor(len / 5));
    for (let i = 0; i < steps; i++) {
      a += (rnd() - 0.5) * 0.35;
      const nx = px + Math.cos(a) * (len / steps), ny = py + Math.sin(a) * (len / steps);
      // rope-like scale leaves: overlapping small ellipses along the twig
      const f = 1 - i / steps;
      const lum = 22 + rnd() * 18 + (1 - f) * 10;
      g.fillStyle = hsl(95 + rnd() * 30, 38 + rnd() * 18, lum);
      g.beginPath();
      g.ellipse(nx, ny, w * (0.6 + f * 0.6), w * 0.55, a, 0, Math.PI * 2);
      g.fill();
      if (depth > 0 && rnd() < 0.55) spray(nx, ny, a + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.6), len * 0.5, depth - 1, w * 0.75);
      px = nx;
      py = ny;
    }
  };
  // dense core + radial sprays
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2;
    const r0 = rnd() * 22;
    spray(S / 2 + Math.cos(a) * r0, S / 2 + Math.sin(a) * r0, a, 50 + rnd() * 58, 2, 4.2 + rnd() * 2.2);
  }
  // soften: slight inner shading darker in the core (fake self-occlusion), in alpha we keep cutout
  const img = g.getImageData(0, 0, S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const d = Math.hypot(x - S / 2, y - S / 2) / (S / 2);
      const k = 0.55 + 0.45 * Math.min(1, d * 1.3);
      img.data[i] *= k;
      img.data[i + 1] *= k;
      img.data[i + 2] *= k;
    }
  g.putImageData(img, 0, 0);
  _foliage = canvasTex(c);
  return _foliage;
}

let _fern: THREE.CanvasTexture | null = null;
/** Fern frond (pointing up the texture), alpha cutout. */
export function getFernTexture(): THREE.CanvasTexture {
  if (_fern) return _fern;
  const W = 128, H = 256;
  const [c, g] = canvas(W, H);
  const rnd = mulberry32(99);
  g.lineCap = 'round';
  const cx = W / 2;
  // rachis
  g.strokeStyle = hsl(85, 40, 22);
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(cx, H);
  g.quadraticCurveTo(cx + 4, H * 0.5, cx, 6);
  g.stroke();
  for (let i = 0; i < 26; i++) {
    const t = i / 26;
    const y = H - 10 - t * (H - 18);
    const len = (Math.sin(Math.min(1, t * 1.15) * Math.PI) * 0.85 + 0.15) * (W * 0.46) * (1 - t * 0.35);
    for (const s of [-1, 1]) {
      const yy = y + (s > 0 ? 3 : 0);
      g.fillStyle = hsl(92 + rnd() * 18, 45 + rnd() * 10, 26 + rnd() * 12 + t * 8);
      g.beginPath();
      // pinna: lobed leaflet
      g.moveTo(cx, yy);
      const tipX = cx + s * len, tipY = yy - len * 0.32;
      g.quadraticCurveTo(cx + s * len * 0.5, yy - 7, tipX, tipY);
      g.quadraticCurveTo(cx + s * len * 0.5, yy + 4, cx, yy + 3);
      g.fill();
      // leaflet lobes
      g.strokeStyle = hsl(95, 35, 18, 0.5);
      g.lineWidth = 1;
      for (let k = 1; k < 5; k++) {
        const lx = cx + s * len * (k / 5);
        g.beginPath();
        g.moveTo(lx, yy - len * 0.32 * (k / 5) + 1);
        g.lineTo(lx + s * 2, yy - len * 0.32 * (k / 5) - 3);
        g.stroke();
      }
    }
  }
  _fern = canvasTex(c);
  return _fern;
}

let _grass: THREE.CanvasTexture | null = null;
/** Clump of grass blades, alpha cutout. */
export function getGrassTexture(): THREE.CanvasTexture {
  if (_grass) return _grass;
  const S = 128;
  const [c, g] = canvas(S, S);
  const rnd = mulberry32(7);
  for (let i = 0; i < 40; i++) {
    const x = S * 0.15 + rnd() * S * 0.7;
    const h = S * (0.45 + rnd() * 0.53);
    const lean = (rnd() - 0.5) * 34;
    const w = 2 + rnd() * 2.6;
    g.fillStyle = hsl(70 + rnd() * 35, 35 + rnd() * 20, 24 + rnd() * 22);
    g.beginPath();
    g.moveTo(x - w, S);
    g.quadraticCurveTo(x + lean * 0.3, S - h * 0.6, x + lean, S - h);
    g.quadraticCurveTo(x + lean * 0.3 + w * 0.6, S - h * 0.6, x + w, S);
    g.fill();
  }
  _grass = canvasTex(c);
  return _grass;
}

// ---------------------------------------------------------------- ancestral carvings
let _carve: THREE.CanvasTexture | null = null;
/**
 * Warning pictographs, four panels read left to right:
 *  1. a great tree with people beneath it, hands raised
 *  2. people carrying stones out of a cave mouth; silver lines in the stones
 *  3. silver lines climbing into the roots and up the trunk like veins
 *  4. the tree split and falling, tiny figures fleeing; the cave sealed with a cross
 * R channel = incised strokes, G channel = silver inlay strokes, B = panel frame.
 */
export function getCarvingTexture(): THREE.CanvasTexture {
  if (_carve) return _carve;
  const W = 1024, H = 256;
  const [c, g] = canvas(W, H);
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const rnd = mulberry32(1903);
  const jitter = (v: number, a = 1.6) => v + (rnd() - 0.5) * a;
  const stroke = (pts: [number, number][], w: number, col: string) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(jitter(x), jitter(y)) : g.moveTo(jitter(x), jitter(y))));
    g.stroke();
  };
  const R = 'rgb(255,0,0)';
  const S = 'rgb(255,255,0)'; // carved AND silver
  const person = (x: number, y: number, s: number, arms: 'up' | 'carry' | 'run' = 'up', col = R) => {
    g.fillStyle = col;
    g.beginPath();
    g.arc(x, y - 22 * s, 4.2 * s, 0, Math.PI * 2);
    g.fill();
    stroke([[x, y - 17 * s], [x, y - 4 * s]], 3 * s, col);
    if (arms === 'run') {
      stroke([[x, y - 4 * s], [x - 6 * s, y + 8 * s]], 2.6 * s, col);
      stroke([[x, y - 4 * s], [x + 7 * s, y + 6 * s]], 2.6 * s, col);
      stroke([[x - 7 * s, y - 16 * s], [x, y - 13 * s], [x + 8 * s, y - 10 * s]], 2.4 * s, col);
    } else {
      stroke([[x, y - 4 * s], [x - 5 * s, y + 8 * s]], 2.6 * s, col);
      stroke([[x, y - 4 * s], [x + 5 * s, y + 8 * s]], 2.6 * s, col);
      if (arms === 'up') stroke([[x - 8 * s, y - 24 * s], [x, y - 14 * s], [x + 8 * s, y - 24 * s]], 2.4 * s, col);
      else stroke([[x - 8 * s, y - 12 * s], [x, y - 14 * s], [x + 8 * s, y - 12 * s]], 2.4 * s, col);
    }
  };
  const tree = (x: number, base: number, hgt: number, lean = 0, col = R) => {
    const top: [number, number] = [x + lean * hgt, base - hgt];
    stroke([[x - 6, base], [x + lean * hgt * 0.5 - 3, base - hgt * 0.5], [top[0] - 2, top[1] + 20]], 4, col);
    stroke([[x + 6, base], [x + lean * hgt * 0.5 + 3, base - hgt * 0.5], [top[0] + 2, top[1] + 20]], 4, col);
    // crown: concentric arcs
    for (let k = 0; k < 3; k++) {
      g.strokeStyle = col;
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(top[0], top[1] + 14, 30 - k * 9, 22 - k * 6, lean * 1.2, Math.PI, Math.PI * 2);
      g.stroke();
    }
    // roots spreading
    for (let k = -3; k <= 3; k++) stroke([[x + k * 2, base], [x + k * 12, base + 10 + Math.abs(k) * 2], [x + k * 20, base + 16]], 2.4, col);
  };
  const spiral = (x: number, y: number, r: number, col = R) => {
    g.strokeStyle = col;
    g.lineWidth = 2.6;
    g.beginPath();
    for (let a = 0; a < Math.PI * 5; a += 0.2) {
      const rr = (r * a) / (Math.PI * 5);
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      a === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
    }
    g.stroke();
  };
  const pw = W / 4;
  // panel frames
  for (let p = 0; p < 4; p++) {
    g.strokeStyle = 'rgb(0,0,255)';
    g.lineWidth = 5;
    g.strokeRect(p * pw + 10, 10, pw - 20, H - 20);
  }
  // 1. the great tree, people worshipping
  tree(pw * 0.5, 200, 150);
  person(pw * 0.2, 222, 1, 'up');
  person(pw * 0.32, 226, 0.8, 'up');
  person(pw * 0.7, 224, 0.9, 'up');
  person(pw * 0.82, 222, 1, 'up');
  spiral(40, 44, 16);
  // 2. the cave and silver stones
  const p2 = pw;
  g.strokeStyle = R;
  g.lineWidth = 4;
  g.beginPath();
  g.arc(p2 + 60, 210, 44, Math.PI, Math.PI * 2);
  g.stroke();
  for (let i = 0; i < 3; i++) {
    const x = p2 + 120 + i * 42;
    person(x, 222, 0.95, 'carry');
    g.strokeStyle = S;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x - 9, 194);
    g.lineTo(x, 184);
    g.lineTo(x + 9, 194);
    g.lineTo(x, 202);
    g.closePath();
    g.stroke();
  }
  // silver zigzag veins in the rock above
  stroke([[p2 + 20, 120], [p2 + 50, 100], [p2 + 80, 126], [p2 + 120, 96], [p2 + 160, 124], [p2 + 200, 98], [p2 + 236, 118]], 3, S);
  stroke([[p2 + 30, 70], [p2 + 70, 56], [p2 + 110, 74], [p2 + 150, 52]], 2.4, S);
  // 3. silver climbing the tree like veins; it grows huge, flowers everywhere
  const p3 = pw * 2;
  tree(p3 + pw * 0.5, 210, 170);
  for (let k = -2; k <= 2; k++) {
    const x0 = p3 + pw * 0.5 + k * 30;
    stroke([[x0, 236], [p3 + pw * 0.5 + k * 9, 214], [p3 + pw * 0.5 + k * 3, 150], [p3 + pw * 0.5 + k * 6, 90]], 2.6, S);
  }
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI;
    const r = 24 + rnd() * 40;
    const x = p3 + pw * 0.5 + Math.cos(a) * r * 1.4, y = 70 - Math.sin(a) * r * 0.6 + 20;
    g.fillStyle = S;
    for (let k = 0; k < 5; k++) {
      g.beginPath();
      g.arc(x + Math.cos((k / 5) * Math.PI * 2) * 4, y + Math.sin((k / 5) * Math.PI * 2) * 4, 2.2, 0, Math.PI * 2);
      g.fill();
    }
  }
  person(p3 + 30, 226, 0.8, 'up');
  person(p3 + pw - 30, 226, 0.8, 'up');
  // 4. the fall
  const p4 = pw * 3;
  // stump split
  stroke([[p4 + 70, 224], [p4 + 66, 196], [p4 + 74, 184], [p4 + 70, 172]], 4, R);
  stroke([[p4 + 92, 224], [p4 + 96, 196], [p4 + 88, 182]], 4, R);
  // falling trunk diagonal
  stroke([[p4 + 92, 176], [p4 + 210, 96]], 5, R);
  stroke([[p4 + 100, 190], [p4 + 220, 110]], 5, R);
  g.strokeStyle = R;
  g.lineWidth = 3;
  g.beginPath();
  g.ellipse(p4 + 228, 86, 26, 18, -0.6, 0, Math.PI * 2);
  g.stroke();
  // silver cracks through the trunk
  stroke([[p4 + 120, 160], [p4 + 132, 150], [p4 + 128, 140], [p4 + 146, 128], [p4 + 160, 126], [p4 + 172, 112]], 2.2, S);
  person(p4 + 30, 226, 0.75, 'run');
  person(p4 + 150, 228, 0.7, 'run');
  person(p4 + 190, 226, 0.7, 'run');
  // sealed cave: arch with cross
  g.strokeStyle = R;
  g.lineWidth = 4;
  g.beginPath();
  g.arc(p4 + 40, 80, 24, Math.PI, Math.PI * 2);
  g.lineTo(p4 + 64, 104);
  g.lineTo(p4 + 16, 104);
  g.closePath();
  g.stroke();
  stroke([[p4 + 24, 66], [p4 + 56, 100]], 4, R);
  stroke([[p4 + 56, 66], [p4 + 24, 100]], 4, R);
  // weather the carving: knock out random flecks
  const img = g.getImageData(0, 0, W, H);
  const nn = makePeriodicNoise(5);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const wv = nn((x / W) * 64, (y / H) * 16, 64, 16);
      if (wv < 0.25) {
        img.data[i] *= 0.4;
        img.data[i + 1] *= 0.4;
      }
    }
  g.putImageData(img, 0, 0);
  _carve = canvasTex(c, false);
  return _carve;
}

/** Soft round sprite (white, alpha falloff) for particles / glows. */
let _soft: THREE.CanvasTexture | null = null;
export function getSoftSprite(): THREE.CanvasTexture {
  if (_soft) return _soft;
  const S = 64;
  const [c, g] = canvas(S, S);
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  _soft = canvasTex(c, false);
  return _soft;
}
