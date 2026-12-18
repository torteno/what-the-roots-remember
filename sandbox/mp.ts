// Multiplayer sandbox: one projector + N phones as iframes of the same origin (BroadcastChannel transport).
// /sandbox/mp.html?players=4&fast=1   — click "Begin" in the host frame, then the phones auto-join with names.
import '../src/ui/styles.css';

const q = new URLSearchParams(location.search);
const players = Math.max(1, Math.min(8, Number(q.get('players')) || 4));
const fast = q.get('fast') ?? '1';
const names = ['Ava', 'Ben', 'Chloe', 'Dev', 'Ema', 'Finn', 'Gia', 'Hugo'];

document.body.style.cssText = 'margin:0;background:#050806;color:#efe8db;font:13px Inter,sans-serif;overflow:auto';
const bar = document.createElement('div');
bar.style.cssText = 'padding:8px 12px;display:flex;gap:10px;align-items:center;border-bottom:1px solid #2a201a';
bar.innerHTML = `<b>Grove sandbox</b> <span id="st">waiting for host code…</span>
  <a style="color:#f3c477" href="/?screen=solo-grove&transport=local&fast=${fast}" target="_blank">Solo</a>
  <a style="color:#f3c477" href="/?screen=leaderboard&transport=local" target="_blank">Leaderboard</a>`;
document.body.appendChild(bar);

const grid = document.createElement('div');
grid.style.cssText = 'display:flex;gap:10px;padding:10px;align-items:flex-start;flex-wrap:wrap';
document.body.appendChild(grid);

const frame = (src: string, w: number, h: number, scale: number) => {
  const box = document.createElement('div');
  box.style.cssText = `width:${w * scale}px;height:${h * scale}px;overflow:hidden;border:1px solid #333;border-radius:8px`;
  const f = document.createElement('iframe');
  f.src = src;
  f.style.cssText = `width:${w}px;height:${h}px;border:0;transform:scale(${scale});transform-origin:0 0`;
  box.appendChild(f);
  grid.appendChild(box);
  return f;
};

const host = frame(`/?host&transport=local&fast=${fast}`, 1920, 1080, 0.5);
const timer = setInterval(() => {
  const code = (host.contentWindow as any)?.__mpHost?.code;
  if (!code) return;
  clearInterval(timer);
  document.getElementById('st')!.textContent = `room ${code}`;
  for (let i = 0; i < players; i++) frame(`/?join=${code}&transport=local&fast=${fast}&name=${names[i]}&pid=sbx${i}&autojoin=1`, 390, 844, 0.6);
}, 500);
