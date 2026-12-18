// Applies the accessibility / display preferences to the page. Everything here works through
// CSS classes, CSS variables and an inline SVG filter, so no other module has to know about it:
//  - subtitle size + background box (story subtitles and the dialogue box)
//  - readable font (Atkinson Hyperlegible) and interface text size
//  - stronger contrast
//  - colour-vision correction (daltonize matrices, Machado et al. 2009 simulation, severity 1.0)
//  - brightness (a gamma curve on the 3D view only, so the UI is unaffected)
import { prefs, prefsBus } from './prefs';

type M3 = number[];

// Simulation matrices (linear RGB) for complete dichromacy.
const SIM: Record<'protan' | 'deutan' | 'tritan', M3> = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
// Error-redistribution matrices (Fidaner et al.): move the information a viewer can't see into
// channels they can.
const SHIFT: Record<'protan' | 'deutan' | 'tritan', M3> = {
  protan: [0, 0, 0, 0.7, 1, 0, 0.7, 0, 1],
  deutan: [0, 0, 0, 0.7, 1, 0, 0.7, 0, 1],
  tritan: [1, 0, 0.7, 0, 1, 0.7, 0, 0, 0],
};
const I3: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function mul(a: M3, b: M3): M3 {
  const o = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) o[r * 3 + c] += a[r * 3 + k] * b[k * 3 + c];
  return o;
}

/** Daltonize correction matrix: C = I + Shift·(I − Sim), blended toward I by (1 − strength). */
export function correctionMatrix(kind: 'protan' | 'deutan' | 'tritan', strength = 1): M3 {
  const s = SIM[kind];
  const iMinusS = I3.map((v, i) => v - s[i]);
  const e = mul(SHIFT[kind], iMinusS);
  return I3.map((v, i) => v + e[i] * strength);
}

function matrixValues(m: M3) {
  const f = (n: number) => n.toFixed(5);
  return `${f(m[0])} ${f(m[1])} ${f(m[2])} 0 0 ${f(m[3])} ${f(m[4])} ${f(m[5])} 0 0 ${f(m[6])} ${f(m[7])} ${f(m[8])} 0 0 0 0 0 1 0`;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
let svgRoot: SVGSVGElement | null = null;

/** Make sure the shared SVG filters exist (settings previews reference them). */
export function ensureFilterSvg() {
  const had = !!svgRoot;
  ensureSvg();
  if (!had) applyA11y();
}

function ensureSvg() {
  if (svgRoot) return svgRoot;
  svgRoot = document.createElementNS(SVG_NS, 'svg');
  svgRoot.setAttribute('aria-hidden', 'true');
  svgRoot.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  svgRoot.innerHTML = `
    <defs>
      <filter id="wtr-gl" x="0" y="0" width="100%" height="100%" color-interpolation-filters="linearRGB">
        <feComponentTransfer color-interpolation-filters="sRGB">
          <feFuncR type="gamma" amplitude="1" exponent="1" offset="0"/>
          <feFuncG type="gamma" amplitude="1" exponent="1" offset="0"/>
          <feFuncB type="gamma" amplitude="1" exponent="1" offset="0"/>
        </feComponentTransfer>
        <feColorMatrix type="matrix" values="${matrixValues(I3)}"/>
      </filter>
      <filter id="wtr-cv" x="0" y="0" width="100%" height="100%" color-interpolation-filters="linearRGB">
        <feColorMatrix type="matrix" values="${matrixValues(I3)}"/>
      </filter>
    </defs>`;
  document.body.appendChild(svgRoot);
  return svgRoot;
}

/** brightness 0..10 (5 = neutral) → gamma exponent */
export function brightnessExponent(b: number) {
  return Math.pow(2, -((b - 5) / 5) * 0.75);
}

let fontLinked = false;
function ensureReadableFont() {
  if (fontLinked) return;
  fontLinked = true;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400;1,700&display=swap';
  document.head.appendChild(l);
}

export function applyA11y() {
  const root = document.documentElement;
  root.dataset.wtrSub = prefs.subSize;
  root.dataset.wtrSubbg = prefs.subBg;
  root.classList.toggle('wtr-contrast', prefs.highContrast);
  if (prefs.readableFont) ensureReadableFont();
  root.classList.toggle('wtr-readable', prefs.readableFont);
  root.style.fontSize = Math.abs(prefs.textScale - 1) < 0.001 ? '' : `${(prefs.textScale * 100).toFixed(1)}%`;

  // 3D-view filter: brightness gamma + colour correction. Only attached when it does something,
  // because a CSS filter on the WebGL canvas costs a full-screen compositor pass.
  const colorOn = prefs.colorFilter !== 'off' && prefs.colorStrength > 0.01;
  const brightOn = Math.abs(prefs.brightness - 5) > 0.01;
  if (colorOn || brightOn || svgRoot) {
    const svg = ensureSvg();
    const exp = brightnessExponent(prefs.brightness).toFixed(4);
    svg.querySelectorAll('#wtr-gl feFuncR, #wtr-gl feFuncG, #wtr-gl feFuncB').forEach((f) => f.setAttribute('exponent', exp));
    const m = colorOn ? correctionMatrix(prefs.colorFilter as 'protan', prefs.colorStrength) : I3;
    svg.querySelector('#wtr-gl feColorMatrix')!.setAttribute('values', matrixValues(m));
    svg.querySelector('#wtr-cv feColorMatrix')!.setAttribute('values', matrixValues(m));
  }
  root.classList.toggle('wtr-gl-filter', colorOn || brightOn);
  root.classList.toggle('wtr-cv-filter', colorOn);
}

export function installA11y() {
  applyA11y();
  prefsBus.on('changed', ({ key }) => {
    if (
      key === 'all' || key === 'subSize' || key === 'subBg' || key === 'highContrast' || key === 'readableFont' ||
      key === 'textScale' || key === 'colorFilter' || key === 'colorStrength' || key === 'brightness'
    ) applyA11y();
  });
}
