// Minigames sandbox: launch each story minigame, log results, and play with the class-mode Grove.
// URL params: ?run=resonance|natural|tungsten|weave1|weave2|weave3|leap   ?grove=1 (grove full-screen)
//             ?mg=new|classic forces a version of every minigame (otherwise the New/Classic switches below decide)
//             ?house=violet|red|blue  ?phase=day|lobby|night|council|collapse|ended
import '../src/ui/styles.css';
import { minigames } from '../src/minigames';
import { MG_LIST, mgVersion, onMgPrefs, setMgVersion, type MgId } from '../src/minigames/prefs';
import { GroveGame } from '../src/minigames/grove/GroveGame';
import type { GroveRules, House, VillageRequest } from '../src/minigames/types';
import { audio } from '../src/audio';

const q = new URLSearchParams(location.search);
const app = document.getElementById('app')!;
document.body.style.cssText = 'overflow:hidden;background:#05070a';

// ---- faux "3D world" backdrop so overlay transparency can be judged
const bgc = document.createElement('canvas');
bgc.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:0';
app.appendChild(bgc);
function paintBg() {
  const w = (bgc.width = innerWidth), h = (bgc.height = innerHeight);
  const g = bgc.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#1d2f4a');
  sky.addColorStop(0.55, '#c98a5a');
  sky.addColorStop(1, '#2b1c14');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9; i++) {
    const x = (i / 8) * w + Math.sin(i * 3) * 60, tw = 40 + (i % 3) * 30;
    g.fillStyle = `rgb(${60 + i * 6},${30 + i * 3},${22})`;
    g.fillRect(x - tw / 2, h * 0.15, tw, h);
    g.fillStyle = 'rgba(20,50,30,0.9)';
    g.beginPath();
    g.arc(x, h * 0.18, tw * 1.6, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = 'rgba(127,240,220,0.5)';
  for (let i = 0; i < 80; i++) g.fillRect(Math.random() * w, h * 0.7 + Math.random() * h * 0.3, 2, 2);
}
paintBg();
addEventListener('resize', paintBg);

const unlock = () => audio.unlock().catch(() => {});
addEventListener('pointerdown', unlock, { once: true });
addEventListener('keydown', unlock, { once: true });

// ---- panel
const panel = document.createElement('div');
panel.className = 'panel';
panel.style.cssText = 'position:fixed;left:12px;top:12px;z-index:30;padding:12px 14px;width:300px;max-height:calc(100vh - 24px);overflow:auto;font-size:13px';
panel.innerHTML = `
  <div class="t-title" style="font-size:12px;color:var(--amber)">Minigames sandbox</div>
  <div style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0">
    <button class="btn" data-run="resonance">Resonance</button>
    <button class="btn" data-run="natural">Cultivate · natural</button>
    <button class="btn silver" data-run="tungsten">Cultivate · tungsten</button>
    <button class="btn" data-run="weave1">Weave 1</button>
    <button class="btn" data-run="weave2">Weave 2</button>
    <button class="btn" data-run="weave3">Weave 3</button>
    <button class="btn primary" data-run="leap">LEAP</button>
  </div>
  <div class="t-title" style="font-size:11px;color:var(--moss);margin-top:6px">Version <span style="opacity:.6;letter-spacing:0;text-transform:none;font-family:var(--font-ui)">· same switch as Settings</span></div>
  <div id="mgver" style="display:grid;grid-template-columns:1fr auto;gap:5px 8px;align-items:center;margin:8px 0 10px"></div>
  <div class="t-title" style="font-size:11px;color:var(--moss);margin-top:6px">Grove playground</div>
  <div style="display:grid;grid-template-columns:auto 1fr;gap:6px 8px;align-items:center;margin:8px 0">
    <label>View</label><select id="gview"><option value="phone">Phone 390×844</option><option value="laptop">Laptop 1100×640</option><option value="panel">Desktop panel 440×760</option><option value="full">Full screen</option></select>
    <label>House</label><select id="ghouse"><option>violet</option><option>red</option><option>blue</option></select>
    <label>Phase</label><select id="gphase"><option>day</option><option>lobby</option><option>night</option><option>council</option><option>collapse</option><option>ended</option></select>
    <label>Day</label><input id="gday" type="number" min="1" max="5" value="1" />
    <label>Phase sec</label><input id="gsec" type="number" value="40" />
    <label>Tungsten</label><span><label><input id="gavail" type="checkbox" checked /> available</label> <label><input id="glegal" type="checkbox" /> legal</label></span>
    <label>Growth×</label><input id="gmult" type="range" min="0.5" max="3" step="0.25" value="1" />
    <label>Integrity</label><input id="ginteg" type="range" min="0" max="1" step="0.05" value="1" />
    <label>Requests</label><label><input id="glocal" type="checkbox" checked /> local generator</label>
  </div>
  <div style="display:flex;flex-wrap:wrap;gap:6px">
    <button class="btn ghost" id="gstart">(Re)start grove</button>
    <button class="btn ghost" id="gstop">Close grove</button>
    <button class="btn ghost" id="greq">Push requests</button>
    <button class="btn ghost" id="gann">Announce</button>
    <button class="btn ghost" id="gann2">Announce danger</button>
    <button class="btn ghost" id="gleap">Leap</button>
    <button class="btn ghost" id="gpause">Pause</button>
  </div>
  <pre id="log" class="t-mono" style="white-space:pre-wrap;font-size:11px;color:var(--muted);margin-top:10px;max-height:220px;overflow:auto"></pre>
`;
app.appendChild(panel);
const tog = document.createElement('button');
tog.className = 'btn ghost';
tog.textContent = 'Panel';
tog.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:31;padding:6px 10px;font-size:11px;opacity:0.6';
tog.onclick = () => (panel.style.display = panel.style.display === 'none' ? '' : 'none');
app.appendChild(tog);
const logEl = panel.querySelector('#log') as HTMLPreElement;
const log = (...a: unknown[]) => {
  const line = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  console.log('[sandbox]', line);
  logEl.textContent = (line + '\n' + logEl.textContent).slice(0, 4000);
};

// ---- New / Classic switches (shared with Settings → Game → Mini games, stored on this device)
const verBox = panel.querySelector('#mgver') as HTMLDivElement;
const forced = /[?&]mg=(new|classic)\b/.exec(location.search)?.[1];
function paintVersions() {
  verBox.innerHTML = '';
  for (const m of MG_LIST) {
    const name = document.createElement('span');
    name.innerHTML = `<span style="color:var(--muted);font-size:11px">${m.chapter.replace('Chapter ', '')}</span> ${m.name}`;
    const seg = document.createElement('span');
    seg.style.cssText = 'display:inline-flex;border:1px solid rgba(255,255,255,.18);border-radius:999px;overflow:hidden';
    for (const v of ['new', 'classic'] as const) {
      const b = document.createElement('button');
      const on = mgVersion(m.id as MgId) === v;
      b.textContent = v === 'new' ? 'New' : 'Classic';
      b.disabled = !!forced;
      b.style.cssText = `border:0;padding:3px 10px;font:600 11px var(--font-ui);cursor:pointer;background:${on ? (v === 'new' ? 'var(--amber)' : 'rgba(255,255,255,.75)') : 'transparent'};color:${on ? '#1a120a' : 'var(--muted)'}`;
      b.onclick = () => setMgVersion(m.id as MgId, v);
      seg.appendChild(b);
    }
    verBox.append(name, seg);
  }
  if (forced) {
    const note = document.createElement('div');
    note.style.cssText = 'grid-column:1/-1;font-size:11px;color:var(--muted)';
    note.textContent = `?mg=${forced} in the address forces every game to ${forced}.`;
    verBox.appendChild(note);
  }
}
paintVersions();
onMgPrefs(paintVersions);

async function run(name: string) {
  log('▶', name);
  // keep the panel out of the way while a minigame is up (it would cover the game on a phone)
  const wasShown = panel.style.display !== 'none';
  panel.style.display = 'none';
  let r: unknown;
  try {
    if (name === 'resonance') r = await minigames.runResonance({ fragmentsNeeded: 3 });
    else if (name === 'natural') r = await minigames.runCultivation({ mode: 'natural' });
    else if (name === 'tungsten') r = await minigames.runCultivation({ mode: 'tungsten' });
    else if (name.startsWith('weave')) r = await minigames.runRootWeave({ difficulty: +name.slice(5) as 1 | 2 | 3 });
    else if (name === 'leap') r = await minigames.runLeapPrompt({ windowMs: 900 });
  } finally {
    if (wasShown) panel.style.display = '';
  }
  log('✔', name, r);
}
panel.querySelectorAll<HTMLButtonElement>('[data-run]').forEach((b) => (b.onclick = () => run(b.dataset.run!)));

// ---- grove
let grove: GroveGame | null = null;
let gbox: HTMLDivElement | null = null;
const $ = <T extends HTMLElement>(id: string) => panel.querySelector('#' + id) as T;
function rules(): Partial<GroveRules> {
  return {
    phase: $<HTMLSelectElement>('gphase').value as GroveRules['phase'],
    day: +$<HTMLInputElement>('gday').value,
    tungstenAvailable: $<HTMLInputElement>('gavail').checked,
    tungstenLegal: $<HTMLInputElement>('glegal').checked,
    growthMult: +$<HTMLInputElement>('gmult').value,
    treeIntegrity: +$<HTMLInputElement>('ginteg').value,
    phaseEndsAt: Date.now() + +$<HTMLInputElement>('gsec').value * 1000,
  };
}
function startGrove(view = $<HTMLSelectElement>('gview').value) {
  grove?.destroy();
  gbox?.remove();
  gbox = document.createElement('div');
  const css =
    view === 'phone'
      ? 'position:fixed;right:24px;top:50%;transform:translateY(-50%);width:390px;height:844px;max-height:calc(100vh - 20px);border-radius:28px;overflow:hidden;box-shadow:0 30px 80px #000;border:1px solid #333;z-index:20'
      : view === 'panel'
        ? 'position:fixed;right:40px;top:50%;transform:translateY(-50%);width:440px;height:760px;max-height:calc(100vh - 20px);border-radius:14px;overflow:hidden;box-shadow:0 30px 80px #000;border:1px solid #333;z-index:20'
        : view === 'laptop'
        ? 'position:fixed;right:20px;top:50%;transform:translateY(-50%);width:1100px;height:640px;max-width:calc(100vw - 340px);border-radius:14px;overflow:hidden;box-shadow:0 30px 80px #000;border:1px solid #333;z-index:20'
        : 'position:fixed;inset:0;z-index:20';
  gbox.style.cssText = css;
  app.appendChild(gbox);
  grove = new GroveGame(gbox, { name: q.get('name') ?? 'Ava', house: $<HTMLSelectElement>('ghouse').value as House, localRequests: $<HTMLInputElement>('glocal').checked, chrome: (q.get('chrome') as 'full' | 'minimal') ?? 'full' } as ConstructorParameters<typeof GroveGame>[1]);
  grove.setRules(rules());
  for (const ev of ['harvest', 'deliver', 'infuse', 'heartFail', 'score'] as const) grove.on(ev, (e) => ev !== 'score' && log(`grove:${ev}`, e));
  (window as any).__grove = grove;
}
$('gstart').onclick = () => startGrove();
$('gstop').onclick = () => {
  grove?.destroy();
  gbox?.remove();
  grove = null;
};
for (const id of ['gphase', 'gday', 'gsec', 'gavail', 'glegal', 'gmult', 'ginteg']) $(id).addEventListener('input', () => grove?.setRules(rules()));
$('greq').onclick = () => {
  const now = Date.now();
  const reqs: VillageRequest[] = [
    { id: 'r' + now, house: 'red', kind: 'red', count: 3, points: 60, expiresAt: now + 30000, label: 'Builders need 3 red blossoms' },
    { id: 'b' + now, house: 'blue', kind: 'blue', count: 2, points: 40, expiresAt: now + 25000, label: 'A scraped knee needs 2 blue' },
    { id: 'v' + now, house: 'any', kind: 'violet', count: 2, points: 45, expiresAt: now + 35000, label: 'A failing heart needs 2 violet' },
  ];
  grove?.setRequests(reqs);
};
$('gann').onclick = () => grove?.announce('The caves are unsealed', 'Tungsten is now legal. The council has spoken.', 'silver');
$('gann2').onclick = () => grove?.announce('The tree groans', 'Silver veins crawl up the bark.', 'danger');
$('gleap').onclick = async () => log('grove leap →', await grove?.leap(900));
let paused = false;
$('gpause').onclick = () => grove?.pause((paused = !paused));

(window as any).__mg = { minigames, run, startGrove, log };

// URL automation
const r = q.get('run');
if (r) setTimeout(() => run(r), 300);
if (q.get('grove')) {
  if (q.get('house')) $<HTMLSelectElement>('ghouse').value = q.get('house')!;
  if (q.get('phase')) $<HTMLSelectElement>('gphase').value = q.get('phase')!;
  if (q.get('legal')) $<HTMLInputElement>('glegal').checked = q.get('legal') === '1';
  if (q.get('integ')) $<HTMLInputElement>('ginteg').value = q.get('integ')!;
  startGrove(q.get('grove') === '1' ? 'full' : q.get('grove')!);
  if (q.get('grove') === '1') panel.style.display = 'none';
}
