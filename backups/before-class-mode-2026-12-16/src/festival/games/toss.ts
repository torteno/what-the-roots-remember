// LANTERN TOSS. Forty-five seconds, as many paper lanterns as you can throw, four baskets on swinging cords and a
// wind that won't hold still. Point where you want it, hold to stretch the arc, let go. The three wicker baskets
// build a streak. The Council's silver basket is easy (it moves to meet you), pays well, and takes your streak.
import * as THREE from 'three';
import { FloatTexts, Particles } from '../../minigames/shared/fx';
import { clamp, el, noise1, sfx, vibrate } from '../../minigames/shared/util';
import type { Festival } from '../festival';
import { V3 } from '../site';
import { FestStage } from './stage';
import type { GameOpts, GameResult } from './types';

const ROUND = 45;
const G = 7.2;
const PLANE = -1.6; // the beam, in the booth's own z
const HAND = { x: 0, y: 1.5, z: 3.1 };
const ELEV = (60 * Math.PI) / 180;
const V0 = 5.9, V1 = 9.1;
const GLOW = 0.75; // how brightly a lantern burns
const CHARGE = 1.35; // seconds from slack to full stretch

interface Basket {
  home: number; // x along the beam
  len: number; // cord length
  pts: number;
  council: boolean;
  x: number;
  rim: number; // height of the rim
  slide: number;
  bump: number;
}
interface Ball {
  m: THREE.Group;
  mat: THREE.MeshStandardMaterial;
  p: THREE.Vector3;
  v: THREE.Vector3;
  st: 'fly' | 'in' | 'out' | 'ground';
  t: number;
  b: Basket | null;
}

export function playToss(f: Festival, opts: GameOpts): Promise<GameResult> {
  return new Promise((resolve) => {
    const A = f.grove.anchors, B = A.booth.toss, fr = B.frame;
    const live = opts.live;
    const seed = (live?.seed ?? Math.floor(Math.random() * 1e6)) % 9973;
    const st = new FestStage(f, {
      id: 'toss',
      title: 'Lantern Toss',
      epigraph: 'It’s easy! You just throw it where the wind is going to be.',
      how: [
        { icon: '⌖', text: 'Point at a basket. Hold to stretch the throw, let go to send it.' },
        { icon: '≈', text: 'The arc doesn’t know about the wind. You do: aim upwind.' },
        { icon: '×', text: 'Wicker baskets in a row build a streak. The Council’s silver basket is easy, but it takes your streak.' },
      ],
      live,
    });

    // ---------------------------------------------------------------- the range
    const eye = fr.p(0.15, 1.95, 5.3), aim = fr.p(0, 2.15, -1.6), eyeTall = fr.p(0, 2.0, 7.2), aimTall = fr.p(0, 1.75, -1.6);
    st.camera((p, l) => {
      p.copy(st.portrait ? eyeTall : eye);
      l.copy(st.portrait ? aimTall : aim);
      if (!st.reduced) p.x += Math.sin(st.playTime * 0.5) * 0.02;
    }, 52, 72);
    const baskets: Basket[] = A.swing.map((g, i) => ({
      home: [-1.75, -0.6, 0.55, 1.75][i],
      len: 4.2 - [2.4, 3.0, 2.2, 3.35][i],
      pts: [15, 25, 10, 20][i],
      council: i === 3,
      x: 0,
      rim: 0,
      slide: 0,
      bump: 0,
      g,
    }) as Basket & { g: THREE.Group });
    const body = f.s.player.rig.object;
    const { wren, tobin } = f.cast;
    const homes = [wren, tobin].map((n) => ({ n, p: n.pos.clone(), yaw: n.yaw }));
    wren.place(fr.p(-2.25, 0, 0.4), fr.p(-0.4, 0, 2.6));
    tobin.place(fr.p(2.2, 0, 0.1), fr.p(0.4, 0, 2.6));
    f.crowd.lens = { p: fr.p(0, 0, 4.2), r: 3 };
    f.feast.drop();

    // paper lanterns
    const skin = paperTexture();
    const geo = new THREE.SphereGeometry(0.135, 14, 10), cap = new THREE.CylinderGeometry(0.05, 0.05, 0.025, 10);
    const capMat = new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.9 });
    const TINT = [0xffb35c, 0xff8a7a, 0xc79bff, 0xffd98a, 0x9fe6ff];
    const balls: Ball[] = [];
    let made = 0;
    const makeBall = (): Ball => {
      const mat = new THREE.MeshStandardMaterial({ color: TINT[made % TINT.length], map: skin, emissive: TINT[made % TINT.length], emissiveMap: skin, emissiveIntensity: GLOW, roughness: 0.8, transparent: true });
      made++;
      const m = new THREE.Group();
      const s = new THREE.Mesh(geo, mat);
      s.scale.y = 1.12;
      const c0 = new THREE.Mesh(cap, capMat), c1 = new THREE.Mesh(cap, capMat);
      c0.position.y = 0.15;
      c1.position.y = -0.15;
      m.add(s, c0, c1);
      f.s.world.scene.add(m);
      const b: Ball = { m, mat, p: V3(), v: V3(), st: 'fly', t: 0, b: null };
      balls.push(b);
      return b;
    };
    const toss = (b: Ball) => {
      balls.splice(balls.indexOf(b), 1);
      b.m.removeFromParent();
      b.mat.dispose();
    };
    let hand: Ball | null = makeBall();

    // ---------------------------------------------------------------- the wind (the same for everyone in a class round)
    const windAt = (t: number) => {
      const k = t < 0 ? 0.35 : 0.35 + 0.65 * clamp(t / 18) + (t > ROUND - 15 ? 0.35 : 0);
      return noise1(t * 0.23 + 3.7, seed) * 1.75 * k;
    };
    const swayAt = (b: Basket, i: number, t: number) => {
      const amp = (0.1 + 0.16 * clamp(t / 20) + (t > ROUND - 15 ? 0.08 : 0)) * (b.council ? 0.35 : 1);
      return Math.sin(t * Math.sqrt(9.8 / b.len) * 0.52 + i * 1.9 + seed) * amp;
    };

    let score = 0, streak = 0, best = 0, thrown = 0, caught = 0, council = 0, over = false, last15 = false, called = -9;
    let aimX = 0, holding = false, holdT = 0, reload = 0, power = 0;
    const key = { l: false, r: false };
    const fx = new Particles(), txt = new FloatTexts();
    const chip = (l: string) => {
      const c = el('div', 'm2-chip', `<span class="l">${l}</span><b></b>`);
      st.hud.append(c);
      return c.querySelector('b')!;
    };
    const cTime = chip('Time'), cScore = chip('Score'), cRun = chip('Streak'), cWind = chip('Wind');

    const launch = (x: number, pw: number, out: THREE.Vector3) => {
      const dx = x - HAND.x, dz = PLANE - HAND.z, d = Math.hypot(dx, dz);
      const v = V0 + (V1 - V0) * pw;
      return out.set((dx / d) * v * Math.cos(ELEV), v * Math.sin(ELEV), (dz / d) * v * Math.cos(ELEV));
    };
    const release = () => {
      if (!holding || !hand || over) return;
      holding = false;
      const b = hand;
      hand = null;
      reload = 0.32;
      b.st = 'fly';
      b.t = 0;
      b.p.set(HAND.x, HAND.y, HAND.z);
      launch(aimX, power, b.v);
      thrown++;
      holdT = 0;
      sfx('whoosh', { volume: 0.4, pitch: 0.9 + power * 0.5 });
    };
    const press = () => {
      if (over || !hand || st.time < 0) return;
      holding = true;
      holdT = 0;
    };

    // ---------------------------------------------------------------- input
    const point = (e: PointerEvent) => {
      const q = st.pos(e);
      const r = st.ray(q.x, q.y);
      // where the pointer's ray meets the plane of the baskets
      const o = r.origin.clone().sub(fr.o), oz = o.dot(fr.z), dz = r.direction.dot(fr.z);
      if (Math.abs(dz) < 1e-4) return;
      const t = (PLANE - oz) / dz;
      if (t > 0) aimX = clamp(o.dot(fr.x) + r.direction.dot(fr.x) * t, -3.4, 3.4);
    };
    const sig = { signal: st.ac.signal };
    st.canvas.addEventListener('pointermove', (e) => st.started && point(e), sig);
    st.canvas.addEventListener('pointerdown', (e) => {
      if (!st.live) return;
      e.preventDefault();
      st.capture(e);
      point(e);
      press();
    }, sig);
    st.canvas.addEventListener('pointerup', () => release(), sig);
    st.canvas.addEventListener('pointercancel', () => (holding = false), sig);
    st.onKey(
      (e) => {
        if (e.code === 'ArrowLeft' || e.code === 'KeyA') key.l = true;
        else if (e.code === 'ArrowRight' || e.code === 'KeyD') key.r = true;
        else if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) press();
        else return;
        e.preventDefault();
      },
      (e) => {
        if (e.code === 'ArrowLeft' || e.code === 'KeyA') key.l = false;
        else if (e.code === 'ArrowRight' || e.code === 'KeyD') key.r = false;
        else if (e.code === 'Space' || e.code === 'Enter') release();
      },
    );

    const score1 = (ball: Ball, k: Basket, dead: boolean) => {
      caught++;
      ball.st = 'in';
      ball.t = 0;
      ball.b = k;
      k.bump = 1;
      const top = st.project(fr.p(k.x, k.rim, PLANE));
      let pts: number;
      if (k.council) {
        council++;
        pts = k.pts;
        const had = streak;
        streak = 0;
        st.call('The Council thanks you', 'silver', had >= 2 ? `It kept your streak of ${had}.` : council === 1 ? 'Did that basket just move?' : '');
        sfx('tungsten_chip', { volume: 0.5 });
        sfx('metal_ring', { volume: 0.25, pitch: 1.5 });
        fx.burst(top.x, top.y, 22, { kind: 'shard', color: '#dff8ff', speed: [80, 300], g: 300, size: 7, maxLife: [0.4, 0.8], add: false });
        f.s.world.burst('silver', fr.p(k.x, k.rim, PLANE), 16);
      } else {
        streak++;
        best = Math.max(best, streak);
        pts = Math.round(k.pts * (1 + Math.min(5, streak - 1) * 0.2) * (dead ? 1.25 : 1));
        sfx('puzzle_complete', { volume: 0.22, pitch: 1 + Math.min(6, streak) * 0.07 });
        sfx('leaves_rustle', { volume: 0.35 });
        fx.burst(top.x, top.y, 18, { kind: 'spark', color: '255, 206, 130', speed: [100, 340], g: 420, size: 8, maxLife: [0.3, 0.7] });
        f.s.world.burst('pollen', fr.p(k.x, k.rim, PLANE), 12, 0xffd08a);
        if (streak === 3 || streak === 6 || streak === 10) {
          st.call(`${streak} in a row`, 'good', ['Tobin is jumping up and down.', 'Wren says you’re cheating.', 'Nobody has ever done that.'][streak === 3 ? 0 : streak === 6 ? 1 : 2]);
          f.crowd.cheer(2);
          sfx('child_laugh', { volume: 0.35 });
        }
      }
      score += pts;
      vibrate(14);
      txt.add(`+${pts}${dead ? ' clean' : ''}`, top.x, top.y - 22, k.council ? '#dff8ff' : '#ffdf9e', 24, 1.2);
    };

    const finish = async (skipped: boolean) => {
      if (over) return;
      over = true;
      holding = false;
      st.standings(9, score, true);
      const grade = score >= 400 ? 3 : score >= 230 ? 2 : score >= 100 ? 1 : 0;
      if (skipped) {
        st.destroy();
        resolve({ score, grade: 0, skipped: true, detail: { council, best } });
        return;
      }
      await new Promise((r) => setTimeout(r, 900));
      const share = caught ? council / caught : 0;
      await st.finish({
        title: ['The wind won', 'A good arm', 'The wind’s friend', 'Lantern-hand'][grade],
        story: council === 0 && caught > 2 ? 'Nothing for the Council’s basket. The Crier wrote something down.' : share > 0.6 ? 'Most of them went to the Council. It was easier. That was the point of it.' : 'The ones that landed floated up again by themselves, and went to find the others.',
        stats: [['Score', String(score)], ['Landed', `${caught}/${thrown}`], ['Best streak', String(best)], ['To the Council', String(council)]],
        grade,
        gradeLabel: ['Blown off course', 'Steady', 'Sharp', 'Uncanny'][grade],
        tone: share > 0.6 ? 'silver' : 'amber',
      }, live ? 7000 : 12000);
      resolve({ score, grade, skipped: false, detail: { council, best } });
    };
    st.onSkip(() => void finish(true));

    st.onClose(() => {
      body.visible = true;
      for (const b of [...balls]) toss(b);
      geo.dispose();
      cap.dispose();
      capMat.dispose();
      skin.dispose();
      baskets.forEach((b, i) => {
        A.swing[i].position.copy(fr.p(b.home, 4.2, PLANE));
        A.swing[i].rotation.z = 0;
      });
      for (const h of homes) {
        h.n.place(h.p, h.yaw);
        h.n.setPose('idle');
      }
      f.crowd.lens = null;
    });

    const tmp = V3(), vel = V3(), pr = V3();
    st.each((dt) => {
      body.visible = false;
      const t = Math.max(0, st.time), wind = windAt(st.time);
      // baskets swing along the beam; the Council's one also goes where your lantern is going
      let chase: number | null = null;
      for (const b of balls) {
        if (b.st !== 'fly') continue;
        const k = baskets[3];
        const tt = (PLANE - b.p.z) / Math.min(-0.5, b.v.z);
        const px = b.p.x + b.v.x * tt + 0.5 * wind * tt * tt;
        if (Math.abs(px - k.home) < 1.15) chase = px - k.home;
      }
      baskets.forEach((b, i) => {
        const a = swayAt(b, i, t);
        if (b.council) b.slide += ((chase === null ? 0 : clamp(chase, -0.9, 0.95)) - b.slide) * (1 - Math.exp(-5 * dt));
        b.bump *= Math.exp(-5 * dt);
        b.x = b.home + b.slide + Math.sin(a) * b.len;
        b.rim = 4.2 - Math.cos(a) * (b.len - 0.36) - b.bump * 0.06;
        const g = A.swing[i];
        g.position.copy(fr.p(b.home + b.slide, 4.2 - b.bump * 0.06, PLANE));
        g.rotation.set(0, fr.yaw, a);
      });
      // lanterns
      for (const b of [...balls]) {
        if (b === hand) continue;
        b.t += dt;
        if (b.st === 'fly') {
          const py = b.p.y, pxx = b.p.x, pz = b.p.z;
          b.v.x += wind * dt;
          b.v.y -= G * dt;
          b.p.addScaledVector(b.v, dt);
          if (b.v.y < 0 && !over) {
            for (const k of baskets) {
              if (!(py >= k.rim && b.p.y < k.rim)) continue;
              const u = (py - k.rim) / Math.max(1e-4, py - b.p.y);
              const dx = pxx + (b.p.x - pxx) * u - k.x, dz = pz + (b.p.z - pz) * u - PLANE;
              const d = Math.hypot(dx, dz), r = k.council ? 0.5 : 0.4;
              if (d < r) {
                score1(b, k, d < 0.12 && !k.council);
                break;
              }
              if (d < r + 0.15) {
                // off the rim
                b.p.y = k.rim + 0.02;
                b.v.y = 1.7;
                b.v.x = (dx / d) * 1.3;
                b.v.z = (dz / d) * 1.1 - 0.2;
                k.bump = 0.6;
                sfx('creak', { volume: 0.3, pitch: 1.6 });
                const q = st.project(fr.p(k.x, k.rim, PLANE));
                if (st.time - called > 1.6) (called = st.time), txt.add('Off the rim!', q.x, q.y - 18, '#ffc9a0', 17, 0.9);
                break;
              }
            }
          }
          tmp.copy(fr.p(b.p.x, 0, b.p.z));
          const gy = f.s.world.heightAt(tmp.x, tmp.z) - fr.o.y + 0.14;
          if (b.p.y < gy) {
            b.st = 'ground';
            b.t = 0;
            b.p.y = gy;
            if (!over) streak = 0;
            sfx('leaves_rustle', { volume: 0.18, pitch: 0.8 });
            const q = st.project(fr.p(b.p.x, b.p.y - 0.1, b.p.z));
            if (q.ok) fx.burst(q.x, q.y, 7, { kind: 'dust', color: '150, 122, 96', speed: [20, 80], dir: -Math.PI / 2, spread: 2.4, g: 60, size: q.s * 0.08, size1: q.s * 0.26, maxLife: [0.4, 0.8], add: false });
          }
        } else if (b.st === 'in' && b.b) {
          // it sits in the basket a moment, then floats up out of it
          const sit = clamp(b.t / 0.16);
          if (b.t < 0.7) b.p.set(b.p.x + (b.b.x - b.p.x) * 0.3, b.b.rim - 0.12 * sit, b.p.z + (PLANE - b.p.z) * 0.3);
          else {
            b.st = 'out';
            b.t = 0;
            b.v.set(wind * 0.2, 0.2, 0);
          }
        } else if (b.st === 'out') {
          b.v.y = Math.min(1.5, b.v.y + dt * 1.1);
          b.v.x += wind * 0.25 * dt;
          b.p.addScaledVector(b.v, dt);
          if (b.b?.council) b.mat.emissive.lerp(new THREE.Color(0xc9f4ff), dt * 2);
          b.mat.opacity = clamp(4.5 - b.t);
          if (b.t > 4.5) {
            toss(b);
            continue;
          }
        } else if (b.st === 'ground') {
          b.v.multiplyScalar(Math.exp(-4 * dt));
          b.mat.emissiveIntensity = GLOW * clamp(1 - b.t / 0.9);
          b.mat.opacity = clamp(2.2 - b.t);
          if (b.t > 2.2) {
            toss(b);
            continue;
          }
        }
        b.m.position.copy(fr.p(b.p.x, b.p.y, b.p.z));
        b.m.rotation.set(Math.sin(b.t * 5) * 0.25, b.t * 2, Math.cos(b.t * 4) * 0.2);
      }
      // the one in your hand, pulled back as you stretch
      if (hand) {
        const k = holding ? power : 0;
        hand.p.set(HAND.x + aimX * 0.06, HAND.y - 0.28 - 0.1 * k, HAND.z + 0.25 + 0.35 * k);
        hand.m.position.copy(fr.p(hand.p.x, hand.p.y, hand.p.z));
        hand.m.rotation.set(-0.5 * k, 0, Math.sin(st.playTime * 2) * 0.06);
      }
      const jolly = streak >= 3;
      wren.setPose(jolly || Math.sin(t * 1.3) > 0.7 ? 'cheer' : 'idle');
      tobin.setPose(jolly || Math.sin(t * 1.1 + 2) > 0.75 ? 'cheer' : 'idle');
    });

    const leaves = Array.from({ length: 26 }, (_, i) => ({ x: Math.random(), y: 0.12 + ((i * 0.618) % 1) * 0.6, s: 0.6 + Math.random() * 0.9, r: Math.random() * 7 }));
    st.run((dt) => {
      const g = st.ctx, W = st.w, H = st.h;
      g.clearRect(0, 0, W, H);
      const d = st.tick(dt);
      const wind = windAt(st.time);
      fx.scale = clamp(H / 800, 0.6, 1.4);
      if (st.started && !over && st.time > 0) {
        if (st.time - d <= 0) st.coach(st.touch ? 'Drag to aim, <b>hold</b> to stretch, let go to throw.' : '<b>Hold</b> to stretch the throw. Let go when the arc drops into a basket.');
        if (st.time > 9 && st.time < ROUND - 16) st.coach('');
        if (st.time > ROUND - 9) st.coach('');
        if (!last15 && st.time > ROUND - 15) {
          last15 = true;
          st.banner('Fifteen seconds', 'The wind is up');
          st.coach('Aim <b>upwind</b>. The baskets swing wider now.');
          sfx('wind_gust', { volume: 0.5 });
        }
        if (st.time >= ROUND) void finish(false);
      }
      const ax = st.stick().x;
      aimX = clamp(aimX + ((key.r ? 1 : 0) - (key.l ? 1 : 0) + ax) * 2.3 * dt, -3.4, 3.4);
      if (!hand && (reload -= dt) <= 0 && !over) hand = makeBall();
      if (holding) {
        holdT += dt;
        // it stretches, then starts to slip back: you can't just hold on
        const k = (holdT / CHARGE) % 2;
        power = k < 1 ? k : 2 - k;
      }

      // the wind, drawn as drifting petals
      if (st.started) {
        g.fillStyle = 'rgba(226, 214, 255, 0.5)';
        for (const l of leaves) {
          l.x += wind * 0.13 * l.s * dt;
          l.r += dt * (1 + Math.abs(wind));
          if (l.x > 1.04) l.x = -0.04;
          if (l.x < -0.04) l.x = 1.04;
          g.save();
          g.globalAlpha = clamp(Math.abs(wind) * 0.8 + 0.1) * 0.6;
          g.translate(l.x * W, l.y * H + Math.sin(l.r) * 8);
          g.rotate(l.r * 0.4);
          g.beginPath();
          g.ellipse(0, 0, 5 * l.s, 2.2 * l.s, 0, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      }

      // the arc
      if (st.started && !over && st.time > -0.2 && hand) {
        const pw = holding ? power : 0.3;
        launch(aimX, pw, vel);
        pr.set(HAND.x, HAND.y, HAND.z);
        let on: Basket | null = null;
        const pts: { x: number; y: number; s: number }[] = [];
        for (let i = 0; i < 60; i++) {
          const py = pr.y;
          vel.y -= G * 0.035;
          pr.addScaledVector(vel, 0.035);
          if (vel.y < 0) for (const k of baskets) if (py >= k.rim && pr.y < k.rim && Math.hypot(pr.x - k.x, pr.z - PLANE) < 0.42) on = k;
          const q = st.project(fr.p(pr.x, pr.y, pr.z));
          pts.push(q);
          if (on || pr.z < PLANE - 0.6 || pr.y < 0.1) break;
        }
        const col = on ? (on.council ? '214, 246, 255' : '150, 255, 214') : '255, 214, 150';
        pts.forEach((q, i) => {
          if (i % 2) return;
          g.globalAlpha = (holding ? 0.95 : 0.28) * (0.35 + 0.65 * (i / pts.length));
          g.fillStyle = `rgba(${col}, 1)`;
          g.beginPath();
          g.arc(q.x, q.y, Math.max(1.6, q.s * 0.022), 0, Math.PI * 2);
          g.fill();
        });
        const e = pts[pts.length - 1];
        if (e && holding) {
          g.globalAlpha = 1;
          g.strokeStyle = `rgba(${col}, 0.95)`;
          g.lineWidth = 2.5;
          g.beginPath();
          g.ellipse(e.x, e.y, e.s * 0.2, e.s * 0.08, 0, 0, Math.PI * 2);
          g.stroke();
        }
        g.globalAlpha = 1;
        // the stretch, as a bow beside the hand
        if (holding) {
          const q = st.project(fr.p(HAND.x, HAND.y - 0.28, HAND.z + 0.25));
          g.lineCap = 'round';
          g.lineWidth = 6;
          g.strokeStyle = 'rgba(8, 10, 10, 0.6)';
          g.beginPath();
          g.arc(q.x, q.y, q.s * 0.26, Math.PI * 0.75, Math.PI * 2.25);
          g.stroke();
          g.strokeStyle = `rgba(${col}, 1)`;
          g.beginPath();
          g.arc(q.x, q.y, q.s * 0.26, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * power));
          g.stroke();
        }
      }
      // what each basket pays
      if (st.started)
        for (const k of baskets) {
          const q = st.project(fr.p(k.x, k.rim - 0.2, PLANE + 0.4));
          g.font = `700 ${Math.round(clamp(q.s * 0.17, 13, 24))}px Cinzel, Georgia, serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineWidth = 4;
          g.strokeStyle = 'rgba(0, 0, 0, 0.7)';
          g.strokeText(String(k.pts), q.x, q.y);
          g.fillStyle = k.council ? '#e6fbff' : '#ffe6b8';
          g.fillText(String(k.pts), q.x, q.y);
        }
      fx.update(dt);
      txt.update(dt);
      fx.draw(g);
      txt.draw(g);

      const left = Math.max(0, ROUND - Math.max(0, st.time));
      cTime.textContent = left.toFixed(left < 10 ? 1 : 0);
      cTime.parentElement!.classList.toggle('warn', left < 10);
      cScore.textContent = String(score);
      cRun.textContent = streak >= 2 ? `${streak}  ×${(1 + Math.min(5, streak - 1) * 0.2).toFixed(1)}` : String(streak);
      const ww = Math.round(Math.abs(wind) * 6);
      cWind.textContent = ww === 0 ? 'still' : wind < 0 ? `◀ ${ww}` : `${ww} ▶`;
      st.standings(dt, score);
    });
    if (import.meta.env.DEV)
      (window as unknown as { __game?: unknown }).__game = {
        kind: 'toss', stage: st, baskets, balls, windAt, press, release,
        aim: (x: number) => (aimX = x),
        get power() { return power; }, get hand() { return !!hand; }, get score() { return score; }, get stats() { return { score, caught, thrown, council, best }; },
        /** test bot: the aim and stretch that land in a basket, allowing for wind and swing */
        solve(i: number) {
          let bestE = 9, out = { x: 0, p: 0.5 };
          for (let p = 0.05; p <= 1; p += 0.02)
            for (let x = -3; x <= 3; x += 0.06) {
              const v = launch(x, p, V3());
              const q = V3(HAND.x, HAND.y, HAND.z);
              for (let k = 0; k < 80; k++) {
                const t = st.time + p * CHARGE + k * 0.03, py = q.y;
                v.x += windAt(t) * 0.03;
                v.y -= G * 0.03;
                q.addScaledVector(v, 0.03);
                const b = baskets[i], a = swayAt(b, i, Math.max(0, t)), rim = 4.2 - Math.cos(a) * (b.len - 0.36);
                if (v.y < 0 && py >= rim && q.y < rim) {
                  const er = Math.hypot(q.x - (b.home + Math.sin(a) * b.len), q.z - PLANE);
                  if (er < bestE) (bestE = er), (out = { x, p });
                  break;
                }
              }
            }
          return { ...out, e: bestE };
        },
      };
  });
}

/** ribbed paper, with a soft bright belly */
function paperTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, '#8a7a66');
  gr.addColorStop(0.5, '#ffffff');
  gr.addColorStop(1, '#8a7a66');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = 'rgba(60, 36, 16, 0.35)';
  for (let y = 4; y < 64; y += 8) g.fillRect(0, y, 128, 1.6);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
