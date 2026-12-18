// Audio sandbox — soundboard for the procedural audio system.
import '../src/ui/styles.css';
import { audio, audioDebug, type AmbienceProfile, type AdaptiveScoreState, type SfxName, type MusicHandle } from '../src/audio';
import { h } from '../src/ui/dom';
import { OPENING_BEATS } from '../src/badlandsMap';

const CSS = `
#app { overflow-y: auto; padding: 28px; }
.sb-wrap { max-width: 1280px; margin: 0 auto; display: grid; gap: 18px; }
.sb-head { display:flex; align-items:center; gap: 18px; padding: 18px 22px; }
.sb-head h1 { margin:0; font-size: 1.1rem; }
.sb-grid { display:grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 18px; }
.sb-panel { padding: 16px 18px; }
.sb-panel h3 { font-family: var(--font-title); font-size: .72rem; letter-spacing: .35em; color: var(--amber); margin: 0 0 12px; }
.sb-row { display:flex; flex-wrap: wrap; gap: 8px; align-items:center; margin: 6px 0; }
.sb-row label { min-width: 90px; font-size: .85rem; color: var(--muted); }
.sb-btn { padding: .45em .9em; font-size: .78rem; }
.sb-btn.on { background: rgba(127,240,220,.2); border-color: var(--moss); color: #fff; }
.sb-cat { font-size: .7rem; color: var(--muted); letter-spacing: .2em; text-transform: uppercase; margin: 10px 0 4px; }
.sb-mono { font-family: ui-monospace, Consolas, monospace; font-size: .8rem; color: var(--silver-glow); }
canvas.sb-meter { width: 100%; height: 70px; border-radius: 8px; background: rgba(0,0,0,.35); }
.beat { width: 14px; height: 14px; border-radius: 50%; background: #333; transition: background .08s; }
.beat.on { background: var(--amber); box-shadow: 0 0 14px var(--amber); }
input[type=range] { width: 170px; accent-color: #f3c477; }
`;
document.head.appendChild(h('style', { html: CSS }));
const app = document.getElementById('app')!;

const CATS: Record<string, SfxName[]> = {
  UI: ['ui_hover', 'ui_click', 'ui_confirm', 'ui_back', 'ui_error', 'page_turn', 'codex_unlock', 'achievement', 'choice_select'],
  Flowers: ['pickup_flower', 'harvest', 'harvest_perfect', 'bloom', 'bloom_burst', 'wilt', 'soil_dig', 'water_pour', 'grind'],
  Tungsten: ['tungsten_chip', 'tungsten_infuse', 'metal_ring', 'root_connect', 'root_spark', 'electric_hum', 'puzzle_complete', 'shimmer', 'glitch'],
  Movement: ['footstep_wood', 'footstep_dirt', 'footstep_stone', 'footstep_moss', 'jump', 'land', 'land_hard', 'grab', 'whoosh'],
  Body: ['heartbeat', 'gasp', 'breath_relief'],
  World: ['creak', 'crack_big', 'tree_groan', 'tree_fall_impact', 'debris', 'rumble', 'wind_gust', 'bird_chirp', 'water_drip', 'fire_crackle', 'door_stone', 'leaves_rustle', 'crowd_gasp', 'crowd_cheer', 'child_laugh'],
  Meta: ['vote_cast', 'join_chime', 'countdown_tick', 'round_start', 'round_end', 'leaderboard_up', 'alert', 'sparkle', 'title_hit'],
};
const AMBS: AmbienceProfile[] = ['silence', 'forest_dawn', 'forest_day', 'forest_dusk', 'forest_night', 'village', 'canyon', 'cave', 'corrupted', 'ruin'];
const MOODS: AdaptiveScoreState['mood'][] = ['peaceful', 'wonder', 'tense', 'eerie', 'triumph', 'collapse', 'grief', 'hope'];

const sfxOpts = { volume: 1, pitch: 1, pan: 0, exact: false };
const slider = (min: number, max: number, step: number, val: number, on: (v: number) => void) => {
  const el = h('input', { type: 'range', min, max, step, value: String(val) }) as HTMLInputElement;
  el.addEventListener('input', () => on(Number(el.value)));
  return el;
};
const status = h('span.sb-mono', 'locked — click Unlock');
const unlockBtn = h('button.btn.primary', { onclick: async () => { await audio.unlock(); } }, 'Unlock audio');
const meter = h('canvas.sb-meter', { width: 600, height: 70 }) as HTMLCanvasElement;

// --- music
let music: MusicHandle | null = null;
const mTime = h('span.sb-mono', '0.000 s');
const beatDot = h('div.beat');
const playTrack = async (url: string) => {
  music = await audio.playMusic(url, { volume: 0.9, fadeIn: 0.5 });
  const m = music;
  if (url.includes('opening')) for (const b of OPENING_BEATS) m.at(b, () => { beatDot.classList.add('on'); setTimeout(() => beatDot.classList.remove('on'), 90); });
};

// --- score
const score: AdaptiveScoreState = { mood: 'peaceful', intensity: 0.3, corruption: 0 };
const moodBtns = MOODS.map((m) => h('button.btn.ghost.sb-btn', { onclick: () => { score.mood = m; audio.setScore({ ...score }, 3); mark(moodBtns, m); } }, m));
const ambBtns = AMBS.map((a) => h('button.btn.ghost.sb-btn', { onclick: () => { audio.setAmbience(a, 3); mark(ambBtns, a); } }, a));
function mark(btns: HTMLElement[], label: string) { btns.forEach((b) => b.classList.toggle('on', b.textContent === label)); }
const scoreInfo = h('span.sb-mono', '');
let hb = { bpm: 72, vol: 0 };
const stats = new Map<string, HTMLElement>();

app.appendChild(h('div.sb-wrap',
  h('div.panel.sb-head', h('h1.t-title', 'Audio Sandbox'), unlockBtn, status),
  h('div.sb-grid',
    h('div.panel.sb-panel', h('h3', 'Master'), meter,
      h('div.sb-row', h('label', 'Master'), slider(0, 1, 0.01, 0.9, (v) => audio.setVolumes({ master: v }))),
      h('div.sb-row', h('label', 'Music'), slider(0, 1, 0.01, 0.8, (v) => audio.setVolumes({ music: v }))),
      h('div.sb-row', h('label', 'SFX'), slider(0, 1, 0.01, 0.9, (v) => audio.setVolumes({ sfx: v }))),
      h('div.sb-row', h('button.btn.ghost.sb-btn', { onclick: () => audio.duck(0.7, 2) }, 'Duck 70% / 2 s'))),
    h('div.panel.sb-panel', h('h3', 'Music'),
      h('div.sb-row', h('button.btn.sb-btn', { onclick: () => playTrack('/audio/badlands_opening.mp3') }, 'Opening'), h('button.btn.sb-btn', { onclick: () => playTrack('/audio/badlands_credits.mp3') }, 'Credits'),
        h('button.btn.ghost.sb-btn', { onclick: () => music?.fadeTo(0.2, 2) }, 'Fade 0.2'), h('button.btn.ghost.sb-btn', { onclick: () => audio.stopMusic(1.5) }, 'Stop')),
      h('div.sb-row', h('label', 'Time'), mTime, beatDot)),
    h('div.panel.sb-panel', h('h3', 'Ambience'), h('div.sb-row', ambBtns)),
    h('div.panel.sb-panel', h('h3', 'Adaptive score'), h('div.sb-row', moodBtns),
      h('div.sb-row', h('label', 'Intensity'), slider(0, 1, 0.01, 0.3, (v) => { score.intensity = v; audio.setScore({ intensity: v }, 1.5); })),
      h('div.sb-row', h('label', 'Corruption'), slider(0, 1, 0.01, 0, (v) => { score.corruption = v; audio.setScore({ corruption: v }, 1.5); })),
      h('div.sb-row', h('button.btn.ghost.sb-btn', { onclick: () => audio.setScore(null, 3) }, 'Stop score'), scoreInfo)),
    h('div.panel.sb-panel', h('h3', 'Heartbeat'),
      h('div.sb-row', h('label', 'BPM'), slider(40, 190, 1, 72, (v) => { hb.bpm = v; audio.setHeartbeat(hb.bpm, hb.vol); })),
      h('div.sb-row', h('label', 'Volume'), slider(0, 1, 0.01, 0, (v) => { hb.vol = v; audio.setHeartbeat(hb.bpm, hb.vol); }))),
    h('div.panel.sb-panel', h('h3', 'SFX options'),
      h('div.sb-row', h('label', 'Volume'), slider(0, 1, 0.01, 1, (v) => (sfxOpts.volume = v))),
      h('div.sb-row', h('label', 'Pitch'), slider(0.5, 2, 0.01, 1, (v) => (sfxOpts.pitch = v))),
      h('div.sb-row', h('label', 'Pan'), slider(-1, 1, 0.01, 0, (v) => (sfxOpts.pan = v))),
      h('div.sb-row', h('button.btn.silver.sb-btn', { onclick: () => analyzeAll() }, 'Analyze all (offline)'))),
  ),
  h('div.panel.sb-panel', h('h3', 'Sound effects'),
    Object.entries(CATS).map(([cat, names]) => [h('div.sb-cat', cat), h('div.sb-row', names.map((n) => {
      const st = h('span.sb-mono', { style: 'font-size:.65rem;opacity:.7' });
      stats.set(n, st);
      return h('button.btn.ghost.sb-btn', { onclick: () => audio.sfx(n, { ...sfxOpts }) }, n, ' ', st);
    }))]))));

async function analyzeAll() {
  const out: any[] = [];
  for (const names of Object.values(CATS)) for (const n of names) {
    try {
      const r = await audioDebug.analyzeSfx(n, n === 'tree_fall_impact' || n === 'tree_groan' || n === 'title_hit' ? 9 : 5);
      out.push(r);
      stats.get(n)!.textContent = `${r.peak.toFixed(2)}`;
    } catch (e) { out.push({ name: n, error: String(e) }); }
  }
  console.log(out.map((r) => r.error ? `${r.name} ERROR ${r.error}` : `${r.name} dur=${r.dur} peak=${r.peak} rms=${r.rms} clip=${r.clip}`).join('\n'));
  return out;
}
(window as any).__analyze = analyzeAll;
(window as any).__audio = audioDebug;

const an = () => audioDebug.debug.analyser;
const buf = new Float32Array(2048);
function draw() {
  requestAnimationFrame(draw);
  const ctx = audio.ctx;
  status.textContent = ctx ? `${ctx.state} · ${ctx.sampleRate} Hz · voices ${audioDebug.debug.voices} · amb ${audioDebug.debug.ambience}` : 'locked — click Unlock';
  if (music) mTime.textContent = `${music.currentTime.toFixed(3)} s / ${music.duration.toFixed(1)}`;
  const si = audioDebug.debug.score;
  if (si) scoreInfo.textContent = si.running ? `${si.mood} · bar ${si.bar} · chord ${si.chord}${si.flat ? ' (minor)' : ''}` : 'stopped';
  const a = an();
  const g = meter.getContext('2d')!;
  g.clearRect(0, 0, meter.width, meter.height);
  if (!a) return;
  a.getFloatTimeDomainData(buf);
  let pk = 0, sq = 0;
  for (const v of buf) { pk = Math.max(pk, Math.abs(v)); sq += v * v; }
  const rms = Math.sqrt(sq / buf.length);
  g.strokeStyle = '#7ff0dc'; g.beginPath();
  for (let i = 0; i < buf.length; i += 4) { const x = (i / buf.length) * meter.width, y = meter.height / 2 - buf[i] * meter.height / 2; i ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke();
  g.fillStyle = '#f3c477'; g.fillRect(0, meter.height - 4, Math.min(1, rms * 4) * meter.width, 4);
  g.fillStyle = pk > 0.98 ? '#ff5d5d' : '#a5f3fc'; g.fillRect(0, 0, Math.min(1, pk) * meter.width, 2);
}
draw();
