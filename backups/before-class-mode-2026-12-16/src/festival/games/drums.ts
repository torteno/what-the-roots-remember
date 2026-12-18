// DRUM CIRCLE. Embers drift out of the trees and land on three drums in time with the festival band; hit each drum
// as its ember lands. Three verses of it, getting busier. Then the silver verse: pale embers that strike the drums
// by themselves, more and more of them, until the last bar, which nobody plays at all.
import * as THREE from 'three';
import { FloatTexts, glow, Particles } from '../../minigames/shared/fx';
import { clamp, el, seeded, sfx, vibrate } from '../../minigames/shared/util';
import type { Festival } from '../festival';
import { V3 } from '../site';
import { BeatClock, FestStage } from './stage';
import type { GameOpts, GameResult } from './types';

type Lane = 0 | 1 | 2;
interface Note {
  beat: number;
  lane: Lane;
  /** plays itself */
  silver: boolean;
  state: 'wait' | 'hit' | 'miss' | 'self';
}

const KIND = ['mid', 'low', 'high'] as const;
const RGB = ['186, 150, 255', '255, 176, 92', '120, 240, 214'];
const SILVER = '214, 246, 255';
const PERFECT = 0.06, GOOD = 0.125;

// one bar of 4/4 in eighths: m l h = the three drums · B = both outer drums · x = low + high · r = two quick highs
const VERSES: string[][] = [
  ['l.m.l.m.', 'l.h.l.h.', 'l.m.l.h.', 'l.l.m.h.'],
  ['l..l.m.h', 'l..m.lh.', 'l.ml.mh.', 'lm.l.hm.', 'l..l.hhm'],
  ['B.l.B.lm', 'lhmlhml.', 'x.mhx.ml', 'l.r.l.rm', 'lmhlmhB.'],
  ['lhmhlhmB', 'xmhmxmhr', 'lrmrlrmB', 'BlhmBlhm'],
];
const BARS = [8, 8, 8, 4];
const BEATS = BARS.reduce((a, b) => a + b, 0) * 4;

export function chart(seed: number): Note[] {
  const rnd = seeded(seed);
  const out: Note[] = [];
  let bar = 0;
  for (let v = 0; v < 4; v++) {
    for (let b = 0; b < BARS[v]; b++, bar++) {
      // phrases repeat, so a pattern can be learned: A A' B A, with the last bar of a verse left open
      const set = VERSES[v];
      const pick = (b % 4 === 3 ? 2 + Math.floor(rnd() * (set.length - 2)) : b % 4 === 2 ? 1 : 0) % set.length;
      const s = b === BARS[v] - 1 && v < 3 ? 'l.m.x...' : set[(pick + Math.floor(b / 4)) % set.length];
      // how much of the silver verse plays itself
      const self = v < 3 ? 0 : [0.25, 0.55, 0.85, 1][b];
      for (let i = 0; i < 8; i++) {
        const at = bar * 4 + i / 2;
        const put = (lane: Lane, d = 0) => out.push({ beat: at + d, lane, silver: rnd() < self, state: 'wait' });
        const c = s[i];
        if (c === 'm') put(0);
        else if (c === 'l') put(1);
        else if (c === 'h') put(2);
        else if (c === 'B') put(0), put(2);
        else if (c === 'x') put(1), put(2);
        else if (c === 'r') put(2), put(2, 0.25);
      }
    }
  }
  // a chord is all silver or not at all
  for (let i = 1; i < out.length; i++) if (out[i].beat === out[i - 1].beat) out[i].silver = out[i - 1].silver;
  return out;
}

export function playDrums(f: Festival, opts: GameOpts): Promise<GameResult> {
  return new Promise((resolve) => {
    const B = f.grove.anchors.booth.drums, fr = B.frame, heads = f.grove.anchors.drums;
    const live = opts.live;
    const st = new FestStage(f, {
      id: 'drums',
      title: 'Drum Circle',
      epigraph: 'You don’t count it. You let it count you.',
      how: [
        { icon: '<span class="key">A</span>', text: 'Left drum <span class="key">A</span> · big drum <span class="key">S</span> or <span class="key">Space</span> · right drum <span class="key">D</span> (arrows work too, or tap the drums)' },
        { icon: '✺', text: 'Strike each drum just as the ember lands on it.' },
        { icon: '×', text: 'Every ten in a row makes the circle louder, and each hit worth more.' },
      ],
      live,
    });
    const clock = new BeatClock(st, f);
    const notes = chart(live?.seed ?? Math.floor(Math.random() * 1e6));
    const playable = notes.filter((n) => !n.silver).length;

    // ---------------------------------------------------------------- the seat behind the drums
    const eye = fr.p(0, 2.62, 3.15), aim = fr.p(0, 1.2, -0.4), eyeTall = fr.p(0, 4.2, 4.9);
    st.camera((p, l) => {
      const sway = st.reduced ? 0 : Math.sin(clock.beat * Math.PI) * 0.008;
      p.copy(st.portrait ? eyeTall : eye);
      p.y += sway;
      l.copy(aim);
    }, 50, 74);
    const me = f.s.player, body = me.rig.object;
    const bram = f.cast.bram, home = { p: bram.pos.clone(), yaw: bram.yaw };
    bram.place(fr.p(-2.75, 0, -0.7), fr.p(0.3, 0, 0.4));
    f.crowd.lens = { p: eye, r: 3.1 };
    f.feast.drop();
    const sticks = makeSticks(f);
    st.onClose(() => {
      body.visible = true;
      bram.place(home.p, home.yaw);
      bram.setPose('idle');
      f.crowd.lens = null;
      f.music.silver = 0.35;
      sticks.dispose();
    });
    st.each((dt) => {
      body.visible = false;
      const bob = Math.abs(Math.sin(clock.beat * Math.PI));
      bram.setPose(combo >= 10 ? 'cheer' : 'carry');
      bram.object.position.y = bram.pos.y + bob * 0.05;
      sticks.update(dt, heads);
    });

    // ---------------------------------------------------------------- state
    let score = 0, combo = 0, best = 0, hits = 0, perfects = 0, over = false, verse = -1, selfPlayed = 0;
    const flashT = [0, 0, 0], flashS = [false, false, false], down = [0, 0, 0];
    const fx = new Particles(), txt = new FloatTexts();
    const chip = (l: string) => {
      const c = el('div', 'm2-chip', `<span class="l">${l}</span><b></b>`);
      st.hud.append(c);
      return c.querySelector('b')!;
    };
    const cScore = chip('Score'), cRun = chip('In a row');

    const strike = (lane: Lane) => {
      if (over || clock.beat < -4.2) return;
      const now = clock.beat;
      down[lane] = 1;
      sticks.hit(lane);
      // the nearest ember for this drum
      let n: Note | null = null;
      for (const q of notes) {
        if (q.lane !== lane || q.state !== 'wait' || q.silver) continue;
        const d = ((q.beat - now) * 60) / clock.bpm;
        if (d > GOOD + 0.04) break;
        if (Math.abs(d) <= GOOD + 0.02) {
          n = q;
          break;
        }
      }
      const p = st.project(heads[lane]);
      if (!n) {
        f.music.hit(KIND[lane], 0.42);
        flashT[lane] = Math.max(flashT[lane], 0.35);
        flashS[lane] = false;
        return;
      }
      const off = Math.abs(((n.beat - now) * 60) / clock.bpm), perfect = off <= PERFECT;
      n.state = 'hit';
      hits++;
      if (perfect) perfects++;
      combo++;
      best = Math.max(best, combo);
      const pts = Math.round((perfect ? 100 : 60) * (1 + Math.min(4, Math.floor(combo / 10)) * 0.25));
      score += pts;
      f.music.hit(KIND[lane], perfect ? 1 : 0.8);
      vibrate(perfect ? 16 : 8);
      flashT[lane] = 1;
      flashS[lane] = false;
      fx.burst(p.x, p.y, perfect ? 18 : 9, { kind: 'spark', color: RGB[lane], speed: [120, 380], g: 420, size: 9, maxLife: [0.25, 0.6], dir: -Math.PI / 2, spread: 2.2 });
      fx.add({ kind: 'ring', x: p.x, y: p.y, size: p.s * 0.3, size1: p.s * (perfect ? 1.15 : 0.8), color: RGB[lane], max: 0.42 });
      txt.add(perfect ? 'Perfect' : 'Good', p.x, p.y - p.s * 0.45, perfect ? '#fff3d6' : `rgb(${RGB[lane]})`, perfect ? 19 : 15, 0.7);
      if (combo % 10 === 0) {
        st.call(`${combo} in a row`, 'good', combo === 10 ? 'The circle leans in.' : combo === 30 ? 'The whole grove is on your beat.' : '');
        if (combo >= 20) f.crowd.cheer(2);
      }
    };

    // ---------------------------------------------------------------- input
    const KEYS: Record<string, Lane> = { KeyA: 0, ArrowLeft: 0, KeyF: 0, KeyS: 1, ArrowDown: 1, Space: 1, KeyG: 1, KeyD: 2, ArrowRight: 2, KeyJ: 2, KeyQ: 0, KeyR: 2, Enter: 1 };
    st.onKey((e) => {
      const l = KEYS[e.code];
      if (l === undefined || e.repeat) return;
      e.preventDefault();
      strike(l);
    });
    st.canvas.addEventListener('pointerdown', (e) => {
      if (!st.live) return;
      e.preventDefault();
      const q = st.pos(e);
      let bestL: Lane = 1, bd = 1e9;
      heads.forEach((h, i) => {
        const p = st.project(h), d = Math.abs(q.x - p.x);
        if (d < bd) (bd = d), (bestL = i as Lane);
      });
      strike(bestL);
    }, { signal: st.ac.signal });

    // ---------------------------------------------------------------- lanes
    const FLY = 3.6; // beats an ember is in the air
    const from = [-1, 0, 1].map((k) => fr.p(k * 1.7, 4.5, -7.5));
    const tmp = V3();
    const where = (lane: number, u: number) => {
      // slides down out of the trees and settles on the skin
      const k = Math.pow(clamp(u), 1.25);
      tmp.copy(from[lane]).lerp(heads[lane], k);
      tmp.y += Math.sin(clamp(u) * Math.PI) * 0.55;
      return st.project(tmp);
    };
    const rim = (lane: number, r: number) => {
      const g = st.ctx;
      g.beginPath();
      for (let i = 0; i <= 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        const p = st.project(tmp.set(heads[lane].x + Math.cos(a) * r, heads[lane].y + 0.03, heads[lane].z + Math.sin(a) * r));
        if (i) g.lineTo(p.x, p.y);
        else g.moveTo(p.x, p.y);
      }
      g.closePath();
    };
    const R = [0.46, 0.55, 0.46], LABEL = ['A', 'S', 'D'];

    const finish = async (skipped: boolean) => {
      if (over) return;
      over = true;
      const acc = playable ? hits / playable : 0;
      const grade = acc >= 0.92 ? 3 : acc >= 0.76 ? 2 : acc >= 0.5 ? 1 : 0;
      st.standings(9, score, true);
      if (skipped) {
        st.destroy();
        resolve({ score, grade: 0, skipped: true, detail: { best, acc } });
        return;
      }
      await st.finish({
        title: ['The circle closes', 'You found the beat', 'The grove kept your time', 'The heart of the circle'][grade],
        story: 'The last bar played itself. My hands were in my lap.',
        stats: [['Score', String(score)], ['Struck', `${Math.round(acc * 100)}%`], ['Longest run', String(best)]],
        grade,
        gradeLabel: ['Off the beat', 'In time', 'In step', 'One heartbeat'][grade],
        tone: 'silver',
      }, live ? 7000 : 12000);
      resolve({ score, grade, skipped: false, detail: { best, acc } });
    };
    st.onSkip(() => void finish(true));

    const TITLES: [string, string][] = [['First verse', 'Find the beat'], ['Second verse', 'Off the beat'], ['Third verse', 'All hands'], ['Last verse', 'The silver drums']];
    const COACH = [
      'Strike each drum as its ember <b>lands</b>.',
      'The beat starts to skip. Listen for the gaps.',
      'Two embers side by side: strike <b>both</b> drums together.',
      'The pale embers don’t need you. Play the ones that still do.',
    ];

    st.run((dt) => {
      const g = st.ctx, W = st.w, H = st.h;
      g.clearRect(0, 0, W, H);
      const d = st.tick(dt);
      clock.update(st.round ? Math.max(d, dt) : dt);
      const now = clock.beat;
      fx.scale = clamp(H / 800, 0.6, 1.4);

      // verses
      if (st.started && !over) {
        const v = now < -0.5 ? -1 : now < 32 ? 0 : now < 64 ? 1 : now < 96 ? 2 : 3;
        if (v !== verse && v >= 0) {
          verse = v;
          st.banner(TITLES[v][0], TITLES[v][1]);
          st.coach(COACH[v]);
          f.music.silver = [0.35, 0.4, 0.5, 1][v];
        }
        // misses, and embers that play themselves
        for (const n of notes) {
          if (n.state !== 'wait') continue;
          if (n.beat > now + 0.3) break;
          if (n.silver && now >= n.beat) {
            n.state = 'self';
            selfPlayed++;
            flashT[n.lane] = 1;
            flashS[n.lane] = true;
            f.music.hit(KIND[n.lane], 0.9);
            if (selfPlayed % 3 === 1) sfx('tungsten_chip', { volume: 0.14, pitch: 1.3 + n.lane * 0.2 });
            const p = st.project(heads[n.lane]);
            fx.add({ kind: 'ring', x: p.x, y: p.y, size: p.s * 0.3, size1: p.s * 0.95, color: SILVER, max: 0.5 });
          } else if (!n.silver && ((now - n.beat) * 60) / clock.bpm > GOOD + 0.02) {
            n.state = 'miss';
            if (combo >= 10) st.call('Lost it', 'warn');
            combo = 0;
          }
        }
        if (now > BEATS + 2.5) void finish(false);
      }

      // the three paths, faint
      for (let l = 0; l < 3; l++) {
        g.lineWidth = 2;
        g.strokeStyle = `rgba(${RGB[l]}, 0.2)`;
        g.beginPath();
        for (let i = 0; i <= 18; i++) {
          const p = where(l, i / 18);
          if (i) g.lineTo(p.x, p.y);
          else g.moveTo(p.x, p.y);
        }
        g.stroke();
      }
      // drum skins
      for (let l = 0; l < 3; l++) {
        flashT[l] = Math.max(0, flashT[l] - dt * 4.2);
        down[l] = Math.max(0, down[l] - dt * 7);
        const c = flashS[l] ? SILVER : RGB[l];
        rim(l, R[l] * (1 - 0.05 * down[l]));
        if (flashT[l] > 0.01) {
          g.fillStyle = `rgba(${c}, ${0.55 * flashT[l]})`;
          g.fill();
        }
        g.lineWidth = 3 + 4 * flashT[l];
        g.strokeStyle = `rgba(${c}, ${0.6 + 0.4 * flashT[l]})`;
        g.stroke();
        // the beat, as a soft ring
        const pulse = 1 - (((now % 1) + 1) % 1);
        rim(l, R[l] * (0.55 + 0.4 * (1 - pulse)));
        g.lineWidth = 1.5;
        g.strokeStyle = `rgba(${RGB[l]}, ${0.25 * pulse})`;
        g.stroke();
        if (!st.touch) {
          const p = st.project(tmp.copy(heads[l]).addScaledVector(fr.z, R[l] + 0.2));
          g.font = '700 15px Inter, system-ui, sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillStyle = 'rgba(6, 10, 10, 0.72)';
          g.beginPath();
          g.roundRect(p.x - 15, p.y - 14, 30, 28, 7);
          g.fill();
          g.strokeStyle = `rgba(${RGB[l]}, 0.6)`;
          g.lineWidth = 1.5;
          g.stroke();
          g.fillStyle = '#f5eee0';
          g.fillText(LABEL[l], p.x, p.y + 1);
        }
      }
      // embers, far ones first
      g.save();
      let last: { beat: number; x: number; y: number } | null = null;
      for (let i = notes.length - 1; i >= 0; i--) {
        const n = notes[i];
        const u = 1 - (n.beat - now) / FLY;
        if (u < 0 || (n.state !== 'wait' && n.state !== 'miss')) continue;
        if (u > 1.35) continue;
        const p = where(n.lane, u);
        if (!p.ok) continue;
        const gone = n.state === 'miss' ? clamp(1 - (u - 1) / 0.3) : 1;
        const c = n.silver ? SILVER : RGB[n.lane];
        const r = p.s * 0.15 * clamp(u * 5) * (n.state === 'miss' ? 0.8 : 1);
        // two drums on one beat: a thread between them
        if (last && last.beat === n.beat && n.state === 'wait') {
          g.globalCompositeOperation = 'source-over';
          g.globalAlpha = 0.5 * clamp(u * 2);
          g.strokeStyle = `rgba(${c}, 1)`;
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(last.x, last.y);
          g.lineTo(p.x, p.y);
          g.stroke();
        }
        last = { beat: n.beat, x: p.x, y: p.y };
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.9 * clamp(u * 3) * gone;
        const sp = glow(c, 64);
        g.drawImage(sp, p.x - r * 3, p.y - r * 3, r * 6, r * 6);
        // tail
        for (let k = 1; k < 5; k++) {
          const q = where(n.lane, u - k * 0.028);
          const rr = r * (1 - k * 0.16) * 2;
          g.globalAlpha = 0.28 * (1 - k / 5) * clamp(u * 3) * gone;
          g.drawImage(sp, q.x - rr, q.y - rr, rr * 2, rr * 2);
        }
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = clamp(u * 4) * gone;
        g.fillStyle = n.silver ? '#f2fdff' : `rgb(${c})`;
        g.beginPath();
        if (n.silver) {
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2 + now * 0.4, q = k % 2 ? r * 0.55 : r * 1.15;
            g.lineTo(p.x + Math.cos(a) * q, p.y + Math.sin(a) * q);
          }
          g.closePath();
        } else g.arc(p.x, p.y, r, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(255, 255, 255, 0.85)';
        g.beginPath();
        g.arc(p.x - r * 0.25, p.y - r * 0.3, r * 0.35, 0, Math.PI * 2);
        g.fill();
        // landing ring closing on the skin
        if (n.state === 'wait' && u > 0.72) {
          g.globalAlpha = (u - 0.72) / 0.28;
          rim(n.lane, R[n.lane] * (1 + (1 - u) * 2.6));
          g.strokeStyle = `rgba(${c}, 0.8)`;
          g.lineWidth = 2;
          g.stroke();
        }
      }
      g.restore();
      fx.update(dt);
      txt.update(dt);
      fx.draw(g);
      txt.draw(g);

      cScore.textContent = String(score);
      cRun.textContent = `${combo}${combo >= 10 ? `  ×${(1 + Math.min(4, Math.floor(combo / 10)) * 0.25).toFixed(2).replace(/0$/, '')}` : ''}`;
      st.standings(dt, score);
    });

    if (import.meta.env.DEV) (window as unknown as { __game?: unknown }).__game = { kind: 'drums', notes, clock, strike, stage: st, get score() { return score; } };
  });
}

// ---------------------------------------------------------------- the player's drumsticks
function makeSticks(f: Festival) {
  const geoS = new THREE.CylinderGeometry(0.011, 0.016, 0.62, 7), geoB = new THREE.SphereGeometry(0.034, 10, 8);
  const wood = new THREE.MeshStandardMaterial({ color: 0x9a7048, roughness: 0.7 }), felt = new THREE.MeshStandardMaterial({ color: 0xd9cbb2, roughness: 1 });
  const fr = f.grove.anchors.booth.drums.frame;
  const make = (side: number) => {
    const g = new THREE.Group();
    const a = new THREE.Mesh(geoS, wood), b = new THREE.Mesh(geoB, felt);
    a.position.y = -0.31;
    g.add(a, b);
    a.castShadow = b.castShadow = true;
    f.s.world.scene.add(g);
    return { g, side, t: 1, lane: side < 0 ? 0 : 2, tip: fr.p(side * 0.8, 1.35, 0.75) };
  };
  const L = make(-1), R = make(1);
  let turn = 0;
  const up = V3(0, 1, 0), dir = V3(), want = V3(), butt = V3();
  return {
    hit(lane: number) {
      const s = lane === 0 ? L : lane === 2 ? R : turn++ % 2 ? L : R;
      s.lane = lane;
      s.t = 0;
    },
    update(dt: number, heads: THREE.Vector3[]) {
      for (const s of [L, R]) {
        s.t = Math.min(1, s.t + dt / 0.26);
        // down fast, back slower, hovering over its own side between strokes
        const k = s.t < 0.22 ? s.t / 0.22 : 1 - (s.t - 0.22) / 0.78;
        const rest = heads[s.side < 0 ? 0 : 2];
        want.copy(rest).lerp(heads[1], 0.3).addScaledVector(fr.z, 0.32).add(V3(0, 0.36, 0));
        if (s.t < 1) want.lerp(heads[s.lane], Math.sin(Math.min(1, k) * Math.PI * 0.5)).add(V3(0, 0.03, 0));
        s.tip.lerp(want, 1 - Math.exp(-(s.t < 0.3 ? 60 : 14) * dt));
        butt.copy(fr.p(s.side * 0.5, 1.5, 2.1));
        dir.subVectors(s.tip, butt).normalize();
        s.g.position.copy(s.tip);
        s.g.quaternion.setFromUnitVectors(up, dir);
      }
    },
    dispose() {
      for (const s of [L, R]) s.g.removeFromParent();
      geoS.dispose();
      geoB.dispose();
      wood.dispose();
      felt.dispose();
    },
  };
}
