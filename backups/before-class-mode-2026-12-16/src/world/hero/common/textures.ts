// Procedural canvas textures for the hero layer (generated once, cached).
// No downloaded assets: everything is drawn with 2D canvas primitives + seeded randomness.
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';

const cache = new Map<string, THREE.Texture>();

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d')! };
}

function finish(c: HTMLCanvasElement, srgb = true, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

function cached(key: string, make: () => THREE.Texture) {
  let t = cache.get(key);
  if (!t) cache.set(key, (t = make()));
  return t;
}

/** Sequoia foliage spray: scale-like needle sprays on transparent background (alpha-tested cards). */
export function foliageTexture(): THREE.Texture {
  return cached('foliage', () => {
    const S = 256;
    const { c, g } = canvas(S, S);
    const rnd = mulberry32(77);
    g.clearRect(0, 0, S, S);
    g.lineCap = 'round';
    // several branchlets radiating from the bottom-centre
    for (let b = 0; b < 9; b++) {
      const ang = -Math.PI / 2 + (rnd() - 0.5) * 2.1;
      const len = S * (0.32 + rnd() * 0.18);
      let x = S / 2 + (rnd() - 0.5) * 30, y = S * 0.62 + (rnd() - 0.5) * 30;
      let a = ang;
      const steps = 16;
      for (let i = 0; i < steps; i++) {
        const t = i / steps;
        const nx = x + Math.cos(a) * (len / steps);
        const ny = y + Math.sin(a) * (len / steps);
        a += (rnd() - 0.5) * 0.18;
        // stem
        g.strokeStyle = `rgba(${40 + t * 30},${70 + t * 40},${38 + t * 10},1)`;
        g.lineWidth = 3.2 * (1 - t) + 1;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(nx, ny);
        g.stroke();
        // scale-like needle tufts on both sides
        for (const side of [-1, 1]) {
          const na = a + side * (0.9 + rnd() * 0.4);
          const nl = (12 + rnd() * 12) * (1 - t * 0.55);
          const l = 34 + rnd() * 30 + t * 30;
          g.strokeStyle = `hsl(${105 + rnd() * 25},${38 + rnd() * 20}%,${l * 0.42}%)`;
          g.lineWidth = 3.4 * (1 - t * 0.5);
          g.beginPath();
          g.moveTo(nx, ny);
          g.quadraticCurveTo(nx + Math.cos(na) * nl * 0.6, ny + Math.sin(na) * nl * 0.6, nx + Math.cos(na + side * 0.4) * nl, ny + Math.sin(na + side * 0.4) * nl);
          g.stroke();
        }
        x = nx;
        y = ny;
      }
    }
    const t = finish(c, true, false);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

/** Weathered plank wood (grain along U). Tiles in both directions; 1 tile ≈ 2 m × 2 m. */
export function woodTexture(): THREE.Texture {
  return cached('wood', () => {
    const W = 512, H = 512;
    const { c, g } = canvas(W, H);
    const rnd = mulberry32(5);
    g.fillStyle = '#7a5a3e';
    g.fillRect(0, 0, W, H);
    // long grain lines
    for (let i = 0; i < 900; i++) {
      const y = rnd() * H;
      const l = 40 + rnd() * 300;
      const x = rnd() * W;
      const v = rnd();
      g.strokeStyle = v < 0.5 ? `rgba(60,38,22,${0.08 + rnd() * 0.22})` : `rgba(170,130,90,${0.05 + rnd() * 0.15})`;
      g.lineWidth = 0.6 + rnd() * 2.2;
      g.beginPath();
      g.moveTo(x, y);
      g.bezierCurveTo(x + l * 0.3, y + (rnd() - 0.5) * 6, x + l * 0.6, y + (rnd() - 0.5) * 6, x + l, y + (rnd() - 0.5) * 4);
      g.stroke();
      if (x + l > W) {
        g.beginPath();
        g.moveTo(x - W, y);
        g.lineTo(x + l - W, y);
        g.stroke();
      }
    }
    // knots
    for (let i = 0; i < 10; i++) {
      const x = rnd() * W, y = rnd() * H, r = 4 + rnd() * 9;
      const gr = g.createRadialGradient(x, y, 0, x, y, r * 2.2);
      gr.addColorStop(0, 'rgba(40,24,14,0.85)');
      gr.addColorStop(0.5, 'rgba(70,45,28,0.4)');
      gr.addColorStop(1, 'rgba(70,45,28,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(x, y, r * 2.6, r, 0, 0, Math.PI * 2);
      g.fill();
    }
    // weathering blotches (grey/green)
    for (let i = 0; i < 60; i++) {
      const x = rnd() * W, y = rnd() * H, r = 10 + rnd() * 50;
      g.fillStyle = rnd() < 0.6 ? `rgba(120,120,110,${0.05 + rnd() * 0.07})` : `rgba(60,90,40,${0.05 + rnd() * 0.08})`;
      g.beginPath();
      g.ellipse(x, y, r * 2, r * 0.6, 0, 0, Math.PI * 2);
      g.fill();
    }
    return finish(c);
  });
}

/** Rough branch bark for rails / posts / woven bridges (U around, V along). */
export function branchBarkTexture(): THREE.Texture {
  return cached('branchBark', () => {
    const W = 256, H = 256;
    const { c, g } = canvas(W, H);
    const rnd = mulberry32(9);
    g.fillStyle = '#5b3f2c';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 500; i++) {
      const x = rnd() * W, y = rnd() * H;
      const l = 10 + rnd() * 60;
      g.strokeStyle = rnd() < 0.6 ? `rgba(30,18,10,${0.2 + rnd() * 0.4})` : `rgba(150,110,80,${0.1 + rnd() * 0.25})`;
      g.lineWidth = 1 + rnd() * 3;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rnd() - 0.5) * 6, y + l);
      g.stroke();
    }
    for (let i = 0; i < 40; i++) {
      const x = rnd() * W, y = rnd() * H, r = 6 + rnd() * 20;
      g.fillStyle = `rgba(80,110,50,${0.1 + rnd() * 0.15})`;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    return finish(c);
  });
}

/** Overlapping bark-shingle / moss thatch roof texture. U around, V down the slope. */
export function roofTexture(): THREE.Texture {
  return cached('roof', () => {
    const W = 512, H = 512;
    const { c, g } = canvas(W, H);
    const rnd = mulberry32(31);
    g.fillStyle = '#3d3524';
    g.fillRect(0, 0, W, H);
    const rows = 14;
    for (let r = 0; r < rows; r++) {
      const y = (r / rows) * H;
      const off = (r % 2) * 18;
      for (let x = -40 + off; x < W + 40; x += 30 + rnd() * 16) {
        const w = 28 + rnd() * 18, h = H / rows + 14;
        const l = 18 + rnd() * 22;
        const hue = rnd() < 0.55 ? 25 + rnd() * 15 : 70 + rnd() * 40; // bark brown or mossy
        g.fillStyle = `hsl(${hue},${25 + rnd() * 25}%,${l}%)`;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + w, y);
        g.lineTo(x + w * 0.92, y + h);
        g.quadraticCurveTo(x + w / 2, y + h + 6, x + w * 0.08, y + h);
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(15,10,5,0.55)';
        g.lineWidth = 2;
        g.stroke();
      }
    }
    // moss clumps
    for (let i = 0; i < 160; i++) {
      const x = rnd() * W, y = rnd() * H, r = 4 + rnd() * 22;
      g.fillStyle = `hsla(${85 + rnd() * 30},${40 + rnd() * 20}%,${22 + rnd() * 14}%,${0.35 + rnd() * 0.4})`;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    return finish(c);
  });
}

/** Cob / wattle wall: warm clay with straw and stick texture. */
export function wallTexture(): THREE.Texture {
  return cached('wall', () => {
    const W = 512, H = 256;
    const { c, g } = canvas(W, H);
    const rnd = mulberry32(13);
    g.fillStyle = '#8a6a4a';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 2200; i++) {
      const x = rnd() * W, y = rnd() * H, r = 1 + rnd() * 7;
      const l = 30 + rnd() * 25;
      g.fillStyle = `hsla(${24 + rnd() * 14},${25 + rnd() * 20}%,${l}%,${0.15 + rnd() * 0.25})`;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // straw flecks
    for (let i = 0; i < 500; i++) {
      const x = rnd() * W, y = rnd() * H, a = rnd() * Math.PI;
      g.strokeStyle = `rgba(200,170,110,${0.2 + rnd() * 0.3})`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6);
      g.stroke();
    }
    return finish(c);
  });
}

/** Soft radial dot (sprites: dust, glow, fire). Linear, clamp. */
export function softDotTexture(): THREE.Texture {
  return cached('softDot', () => {
    const S = 128;
    const { c, g } = canvas(S, S);
    const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
    const t = finish(c, false, false);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

/** Woven cloth (curtains, blankets): soft linen weave, tinted by material colour. */
export function clothTexture(): THREE.Texture {
  return cached('cloth', () => {
    const S = 256;
    const { c, g } = canvas(S, S);
    const rnd = mulberry32(3);
    g.fillStyle = '#d8d0c0';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < S; i += 2) {
      g.fillStyle = `rgba(80,60,40,${0.04 + rnd() * 0.06})`;
      g.fillRect(i, 0, 1, S);
      g.fillStyle = `rgba(80,60,40,${0.04 + rnd() * 0.06})`;
      g.fillRect(0, i, S, 1);
    }
    // simple woven pattern stripes
    for (let y = 20; y < S; y += 64) {
      g.fillStyle = 'rgba(120,70,60,0.25)';
      g.fillRect(0, y, S, 6);
      g.fillStyle = 'rgba(60,80,110,0.2)';
      g.fillRect(0, y + 10, S, 3);
    }
    return finish(c);
  });
}

/** Granite / river stone texture. */
export function stoneTexture(): THREE.Texture {
  return cached('stone', () => {
    const S = 256;
    const { c, g } = canvas(S, S);
    const rnd = mulberry32(21);
    g.fillStyle = '#7d7a74';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 3000; i++) {
      const x = rnd() * S, y = rnd() * S, r = 0.5 + rnd() * 2.5;
      const l = 30 + rnd() * 45;
      g.fillStyle = `hsla(${30 + rnd() * 20},${5 + rnd() * 8}%,${l}%,${0.3 + rnd() * 0.4})`;
      g.fillRect(x, y, r, r);
    }
    for (let i = 0; i < 40; i++) {
      const x = rnd() * S, y = rnd() * S, r = 6 + rnd() * 24;
      g.fillStyle = `rgba(70,95,45,${0.08 + rnd() * 0.12})`;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    return finish(c);
  });
}
