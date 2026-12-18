// TUG-OF-VINE. Two teams, one vine, and a drum to heave on. Tap when the ring closes; when the other side surges,
// hold on until it passes. Halfway through, Tamsin takes a pinch of silver and stops getting tired. (So did you, if
// you said yes to the Crier: then it's easy, and your heart never even speeds up.)
import * as THREE from 'three';
import { FloatTexts, glow, Particles } from '../../minigames/shared/fx';
import { clamp, el, seeded, sfx, vibrate } from '../../minigames/shared/util';
import type { Extra } from '../crowd';
import type { Festival } from '../festival';
import { V3 } from '../site';
import { BeatClock, FestStage } from './stage';
import type { GameOpts, GameResult } from './types';

interface Heave {
  beat: number;
  /** beats to hold on for (0 = a tap) */
  len: number;
  state: 'wait' | 'held' | 'done' | 'miss';
  got: number;
}
const BEATS = 84;
const PERFECT = 0.07, GOOD = 0.145;

function chart(seed: number): Heave[] {
  const rnd = seeded(seed);
  const out: Heave[] = [];
  const put = (beat: number, len = 0) => out.push({ beat, len, state: 'wait', got: 0 });
  for (let bar = 0; bar < BEATS / 4; bar++) {
    const b = bar * 4 + 2;
    if (b > BEATS - 4) break;
    if (bar < 6) {
      // one heave every two beats; every third bar, a surge
      put(b);
      if (bar % 3 === 2) put(b + 2, 1.5);
      else put(b + 2);
    } else if (bar < 14) {
      const k = rnd();
      put(b);
      if (bar % 4 === 3) put(b + 1), put(b + 2, 1.5);
      else if (k < 0.5) put(b + 1), put(b + 2);
      else put(b + 2), put(b + 3);
    } else {
      const k = rnd();
      put(b);
      put(b + 1);
      if (bar % 3 === 1) put(b + 2, 1.5);
      else {
        put(b + 2);
        if (k < 0.65) put(b + 3);
      }
    }
  }
  return out;
}

export function playTug(f: Festival, opts: GameOpts): Promise<GameResult> {
  return new Promise((resolve) => {
    const A = f.grove.anchors, fr = A.booth.tug.frame, s = f.s;
    const live = opts.live, silver = !!opts.silver && !live;
    const st = new FestStage(f, {
      id: 'tug',
      title: 'Tug-of-Vine',
      epigraph: live ? 'Pull together or don’t pull at all.' : silver ? 'A pinch for the cultivator. There. Now you can’t lose.' : 'Dig your heels in, cultivator. I haven’t lost since the seals came off.',
      how: [
        { icon: '<span class="key">␣</span>', text: 'Press <span class="key">Space</span>, click or tap to <b>heave</b> as the ring closes.' },
        { icon: '▬', text: 'When they surge, press and <b>hold</b> until the bar runs out.' },
        { icon: '♥', text: silver ? 'The silver keeps your heart quiet. You won’t feel a thing.' : 'Your heart climbs with every pull. Holding steady calms it.' },
      ],
      tone: silver ? 'silver' : 'amber',
      live,
      lead: 2.4,
    });
    const clock = new BeatClock(st, f);
    const heaves = chart(live?.seed ?? Math.floor(Math.random() * 1e6));

    // ---------------------------------------------------------------- the teams
    const gy = (x: number, z: number) => {
      const p = fr.p(x, 0, z);
      return s.world.heightAt(p.x, p.z);
    };
    const eye = fr.p(0, 1.55, 6.1), aim = fr.p(0, 0.95, 0), eyeTall = fr.p(0, 2.3, 9.6);
    st.camera((p, l) => {
      p.copy(st.portrait ? eyeTall : eye).addScaledVector(fr.x, -rope * 0.45);
      l.copy(aim).addScaledVector(fr.x, -rope * 0.6);
      p.y += shake * Math.sin(st.playTime * 60) * 0.03;
    }, 46, 80);
    const p = s.player, tamsin = f.cast.tamsin;
    const was = { pos: p.pos.clone(), yaw: p.yaw, tp: tamsin.pos.clone(), ty: tamsin.yaw };
    p.kinematic = true;
    p.setPose('carry');
    f.feast.drop();
    f.crowd.lens = innerHeight > innerWidth ? { p: fr.p(0, 0, 7), r: 5.5 } : { p: fr.p(0, 0, 4), r: 3.4 };
    const yawR = Math.atan2(fr.x.x, fr.x.z), yawL = yawR + Math.PI;
    const mates: { x: Extra; at: number; side: -1 | 1; name: string }[] = [];
    const add = (side: -1 | 1, at: number, seed: number, name = '') => mates.push({ x: f.crowd.puller(fr.p(side * at, 0, -0.26), side < 0 ? yawR : yawL, seed, name ? 'protagonist' : undefined), at, side, name });
    if (live) {
      // everybody in the round is on the vine, with their name over their head; villagers fill the gaps
      const rows = live.board(), us = rows.filter((r) => r.team === live.team && !r.me), them = rows.filter((r) => r.team !== live.team);
      for (let i = 0; i < Math.max(2, us.length); i++) add(-1, 2.35 + i * 0.82, 811 - i * 157, us[i]?.name);
      for (let i = 0; i < Math.max(3, them.length); i++) add(1, 1.45 + i * 0.84, 745 + i * 82, them[i]?.name);
      tamsin.place(fr.p(0.75, 0, -1.7), fr.p(0, 0, 4));
      tamsin.setPose('cheer');
    } else {
      for (const [side, at, seed] of [[-1, 2.35, 811], [-1, 3.2, 654], [1, 2.35, 745], [1, 3.25, 909]] as const) add(side, at, seed);
      tamsin.setPose('carry');
      tamsin.noSnap = true;
      tamsin.lookAtPlayer = false;
    }

    // the vine, off its posts
    A.vine.visible = false;
    const vine = new THREE.Group();
    const path = new THREE.CatmullRomCurve3([V3(-5.6, -0.1, 0.5), V3(-4.9, 0.3, 0.25), V3(-4.0, 0.78, 0), V3(-1.5, 0.89, 0), V3(0, 0.83, 0), V3(1.5, 0.89, 0), V3(4.0, 0.78, 0), V3(4.9, 0.3, 0.2), V3(5.6, -0.05, 0.45)]);
    const geo = new THREE.TubeGeometry(path, 60, 0.052, 7), green = new THREE.MeshStandardMaterial({ color: 0x4c6b34, roughness: 0.85 });
    const podG = new THREE.IcosahedronGeometry(0.055, 0), podM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 2.0, 1.6), toneMapped: false });
    const knotM = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 2.5, 3.0), toneMapped: false }), knotG = new THREE.BoxGeometry(0.06, 0.46, 0.015);
    const tube = new THREE.Mesh(geo, green);
    tube.castShadow = true;
    vine.add(tube);
    for (let i = 1; i < 12; i++) {
      const m = new THREE.Mesh(podG, podM);
      path.getPointAt(i / 12, m.position);
      m.position.y += 0.06;
      vine.add(m);
    }
    const knot = new THREE.Mesh(knotG, knotM);
    knot.position.set(0, 0.66, 0);
    vine.add(knot);
    vine.rotation.y = fr.yaw;
    s.world.scene.add(vine);

    st.onClose(() => {
      vine.removeFromParent();
      for (const x of [geo, podG, knotG, green, podM, knotM]) x.dispose();
      A.vine.visible = true;
      for (const m of mates) f.crowd.remove(m.x);
      p.kinematic = false;
      p.setPose(null);
      p.teleport(was.pos, was.yaw, true);
      tamsin.noSnap = false;
      tamsin.lookAtPlayer = true;
      tamsin.setPose('idle');
      tamsin.rig.setGlow(0.5, 0xa5f3fc);
      tamsin.place(was.tp, was.ty);
      f.crowd.lens = null;
    });

    // ---------------------------------------------------------------- state. rope: + = your side, ±1 = over the line
    let rope = 0, ropeV = 0, shown = 0, over = false, score = 0, power = 0, shake = 0, pullMe = 0, pullThem = 0, slip = 0;
    let tapped = 0, perfects = 0, bpm = silver ? 60 : 84, boosted = false, cur: Heave | null = null, holdKey = false, run = 0, hoot = 0;
    const win = silver ? 1.8 : 1;
    const fx = new Particles(), txt = new FloatTexts();
    const chip = (html: string) => {
      const c = el('div', 'm2-chip', html);
      st.hud.append(c);
      return c;
    };
    const cHeart = chip('<i class="heart"></i><b></b>'), cScore = live ? chip('<span class="l">Pull</span><b></b>') : null, cTime = chip('<span class="l">Time</span><b></b>');

    const ringAt = () => ({ x: st.w / 2, y: st.h * (st.portrait ? 0.72 : 0.76), r: clamp(st.h * 0.058, 34, 56) });
    const gain = (amt: number) => {
      power += amt;
      score += amt * 100;
      ropeV += amt * (silver ? 1.8 : 1);
    };
    const press = () => {
      if (over || !st.started) return;
      holdKey = true;
      const now = clock.beat, o = ringAt();
      let n: Heave | null = null;
      for (const q of heaves) {
        if (q.state !== 'wait') continue;
        const d = ((q.beat - now) * 60) / clock.bpm;
        if (d > 0.4) break;
        n = q;
        break;
      }
      if (!n) return;
      const off = (((n.beat - now) * 60) / clock.bpm), ad = Math.abs(off);
      if (ad > GOOD * win + (n.len ? 0.06 : 0)) {
        // too early: you slip
        n.state = 'miss';
        stumble('Too soon');
        return;
      }
      tapped++;
      if (n.len) {
        n.state = 'held';
        cur = n;
        txt.add('Hold!', o.x, o.y - o.r * 1.7, '#dff8ff', 22, 0.7);
        sfx('creak', { volume: 0.4, pitch: 0.9 });
        return;
      }
      n.state = 'done';
      const perfect = ad <= PERFECT * win;
      if (perfect) perfects++;
      run++;
      gain(perfect ? 0.075 : 0.045);
      pullMe = perfect ? 1 : 0.7;
      shake = perfect ? 1 : 0.5;
      if (!silver) bpm = Math.min(172, bpm + (perfect ? 4.5 : 5.5));
      f.music.hit('low', perfect ? 1 : 0.75);
      sfx('leaves_rustle', { volume: 0.2, pitch: 0.7 });
      vibrate(perfect ? 22 : 12);
      const rgb = silver ? '200, 244, 255' : '255, 206, 130';
      fx.add({ kind: 'ring', x: o.x, y: o.y, size: o.r, size1: o.r * (perfect ? 2.6 : 1.8), color: rgb, max: 0.4 });
      if (perfect) fx.burst(o.x, o.y, 16, { kind: 'spark', color: rgb, speed: [140, 380], size: 8, maxLife: [0.25, 0.5] });
      txt.add(perfect ? 'HEAVE!' : 'Heave', o.x, o.y - o.r * 1.7, perfect ? '#fff3d6' : '#e9c48c', perfect ? 25 : 18, 0.7);
      scuff(p.pos, perfect ? 7 : 3);
      if (run === 8 || run === 16 || run === 28) f.crowd.cheer(2.2), sfx('crowd_cheer', { volume: 0.4 });
    };
    /** a little earth kicked up at someone's heels */
    const scuff = (at: THREE.Vector3, n: number) => {
      const q = st.project(at);
      if (q.ok) fx.burst(q.x, q.y, n, { kind: 'dust', color: '150, 122, 96', speed: [20, 90], dir: -Math.PI / 2, spread: 1.6, g: 60, size: q.s * 0.09, size1: q.s * 0.3, maxLife: [0.4, 0.8], add: false });
    };
    const letGo = () => {
      holdKey = false;
      if (!cur) return;
      const h = cur;
      cur = null;
      const left = h.beat + h.len - clock.beat;
      h.state = left > 0.35 ? 'miss' : 'done';
      if (left > 0.35) txt.add('Let go too soon', ringAt().x, ringAt().y - 60, '#ffb38a', 18, 0.9);
      else braced();
    };
    const braced = () => {
      run++;
      gain(0.05);
      if (!silver) bpm = Math.max(84, bpm - 12);
      const o = ringAt();
      txt.add('Held', o.x, o.y - o.r * 1.7, '#bff5e4', 22, 0.8);
      sfx('breath_relief', { volume: 0.25 });
    };
    const stumble = (why: string) => {
      run = 0;
      slip = 1;
      ropeV -= 0.02;
      const o = ringAt();
      txt.add(why, o.x, o.y - o.r * 1.7, '#ffb38a', 18, 0.8);
      sfx('footstep_dirt', { volume: 0.6, pitch: 0.7 });
    };

    const KEYS = ['Space', 'Enter', 'KeyE', 'KeyF', 'ArrowDown', 'KeyS', 'ArrowLeft', 'KeyA'];
    st.onKey(
      (e) => {
        if (!KEYS.includes(e.code)) return;
        e.preventDefault();
        if (!e.repeat) press();
      },
      (e) => KEYS.includes(e.code) && letGo(),
    );
    st.canvas.addEventListener('pointerdown', (e) => {
      if (!st.live) return;
      e.preventDefault();
      st.capture(e);
      press();
    }, { signal: st.ac.signal });
    for (const t of ['pointerup', 'pointercancel'] as const) st.canvas.addEventListener(t, () => letGo(), { signal: st.ac.signal });

    const finish = async (skipped: boolean) => {
      if (over) return;
      over = true;
      cur = null;
      st.standings(9, score, true);
      const won = rope > 0;
      const acc = tapped / Math.max(1, heaves.filter((h) => h.state !== 'wait').length);
      if (skipped) {
        st.destroy();
        resolve({ score, grade: 0, skipped: true, detail: { won: 0, silver: silver ? 1 : 0 } });
        return;
      }
      (won ? pullThem : pullMe) && (won ? (pullThem = 0) : (pullMe = 0));
      slip = won ? 0 : 1;
      st.call(won ? 'Over the line!' : 'Dragged over', won ? 'good' : 'warn');
      sfx(won ? 'crowd_cheer' : 'crowd_gasp', { volume: 0.7 });
      if (won) f.crowd.cheer(3);
      await new Promise((r) => setTimeout(r, 1500));
      let grade = won ? (rope > 0.95 ? 3 : 2) : rope > -0.6 ? 1 : 0;
      if (silver) grade = Math.min(grade, 2);
      if (live) grade = won ? (live.board().filter((r) => r.team === live.team).every((r) => r.me || r.score <= score) ? 3 : 2) : 1;
      await st.finish({
        title: silver && won ? 'You win' : won ? ['', '', 'You held the line', 'Heels like roots'][grade] : ['Flat on your face', 'So close'][grade],
        story: silver && won
          ? 'It took no effort at all. I kept waiting to feel tired, so that I could feel proud.'
          : won
            ? live ? 'We went over backwards in a heap, all of us, laughing.' : 'We went over backwards in a heap, all of us, laughing. Tamsin wasn’t even out of breath. Tamsin wasn’t laughing, either.'
            : live ? 'The vine went past us like a river. We cheered for them anyway.' : 'Tamsin pulled until long after the vine had stopped. It took two people to make it clear that it was over.',
        stats: live
          ? [['Your pull', String(Math.round(score))], ['Perfect heaves', String(perfects)]]
          : [['Timing', `${Math.round(acc * 100)}%`], ['Perfect heaves', String(perfects)], ['Heart', `${Math.round(bpm)} bpm`]],
        grade,
        gradeLabel: silver && won ? 'By a pinch' : ['Uprooted', 'Dug in', 'Steady', 'Immovable'][grade],
        tone: silver ? 'silver' : 'amber',
      }, live ? 7000 : 12000);
      resolve({ score, grade, skipped: false, detail: { won: won ? 1 : 0, silver: silver ? 1 : 0 } });
    };
    st.onSkip(() => void finish(true));

    const tmp = V3(), tip = V3(), q = new THREE.Quaternion(), qx = new THREE.Quaternion(), X = V3(1, 0, 0), Y = V3(0, 1, 0);
    const lean = (o: THREE.Object3D, yaw: number, a: number) => o.quaternion.copy(q.setFromAxisAngle(Y, yaw)).multiply(qx.setFromAxisAngle(X, -a));
    st.each((dt) => {
      shown += (rope - shown) * (1 - Math.exp(-7 * dt));
      pullMe *= Math.exp(-5 * dt);
      pullThem *= Math.exp(-5 * dt);
      slip *= Math.exp(-2.6 * dt);
      shake *= Math.exp(-9 * dt);
      const off = -shown * 1.25;
      const jit = Math.sin(st.playTime * 31) * 0.012 * (1 + (cur ? 2 : 0));
      vine.position.copy(fr.p(off + jit, 0, 0)).setY((gy(-1.5, 0) + gy(1.5, 0)) / 2);
      const strain = cur ? 0.14 : 0;
      const mine = 0.2 + 0.24 * pullMe + strain - 0.34 * slip, theirs = 0.22 + 0.24 * pullThem + (boosted ? 0.06 : 0);
      const at = (x: number, z: number) => {
        const w = fr.p(x, 0, z);
        w.y = s.world.heightAt(w.x, w.z);
        return w;
      };
      p.pos.copy(at(-1.45 + off - 0.16 * pullMe, -0.24));
      p.yaw = yawR;
      p.rig.object.position.copy(p.pos);
      lean(p.rig.object, yawR, mine);
      if (!live) {
      tamsin.pos.copy(at(1.45 + off + 0.16 * pullThem, -0.24));
      tamsin.yaw = yawL;
      tamsin.object.position.copy(tamsin.pos);
      lean(tamsin.object, yawL, theirs);
      }
      mates.forEach((m, i) => {
        const k = m.side < 0 ? pullMe : pullThem;
        m.x.pos.copy(at(m.side * m.at + off + m.side * 0.14 * k, i % 2 ? -0.3 : -0.22));
        m.x.lean = (m.side < 0 ? mine + 0.1 * slip : theirs) + 0.04 * Math.sin(st.playTime * 3 + i);
      });
    });

    // everyone pulls with the 'carry' arms, without the basket that comes with them
    const rigs = [p.rig, ...(live ? [] : [tamsin.rig]), ...mates.map((m) => m.x.rig)] as unknown as { getBone?(n: string): THREE.Bone | undefined }[];
    st.each(() => {
      for (const r of rigs) {
        const b = r.getBone?.('carry');
        if (b) b.scale.setScalar(1e-4), b.updateMatrix();
      }
    }, 8.5);

    st.run((dt) => {
      const g = st.ctx, W = st.w, H = st.h;
      g.clearRect(0, 0, W, H);
      const d = st.tick(dt);
      clock.update(st.round ? Math.max(d, dt) : dt);
      const now = clock.beat, o = ringAt(), t = Math.max(0, st.time);
      fx.scale = clamp(H / 800, 0.6, 1.4);
      if (st.started && !over && st.time > 0) {
        if (t - d <= 0) st.coach(st.touch ? '<b>Tap</b> as the ring closes: heave!' : 'Press <span class="key">Space</span> as the ring closes: <b>heave!</b>');
        // missed ones
        for (const h of heaves) {
          if (h.state !== 'wait') continue;
          if (h.beat > now) break;
          if (((now - h.beat) * 60) / clock.bpm > GOOD * win + 0.03) {
            h.state = 'miss';
            stumble('Missed it');
          }
        }
        // a surge: hold, or be dragged
        const surge = heaves.find((h) => h.len && now >= h.beat && now < h.beat + h.len);
        if (surge) pullThem = Math.max(pullThem, 0.75);
        if (cur && now >= cur.beat + cur.len) {
          cur.state = 'done';
          cur = null;
          braced();
        }
        if (live) {
          const rows = live.board(), mine = rows.filter((r) => r.team === live.team), them = rows.filter((r) => r.team !== live.team);
          const avg = (l: typeof rows) => (l.length ? l.reduce((a, r) => a + (r.me ? Math.max(r.score, score) : r.score), 0) / l.length : 0);
          const want = clamp((avg(mine) - avg(them)) / 90, -1, 1);
          rope += (want - rope) * (1 - Math.exp(-1.6 * dt));
          if (st.time > hoot) (hoot = st.time + 1.1), (pullThem = 0.8);
        } else {
          // their steady pull, and a shove on each of their own heaves
          const base = boosted ? 0.058 : 0.026 + 0.012 * clamp(t / 20);
          rope -= base * dt;
          if (surge) rope -= (cur === surge ? 0.015 : 0.15) * dt;
          if (st.time > hoot) (hoot = st.time + (boosted ? 0.85 : 1.15)), (pullThem = 0.85);
          const step = ropeV * (1 - Math.exp(-9 * dt));
          rope += step;
          ropeV -= step;
          if (!boosted && (rope > 0.42 || t > 20)) {
            boosted = true;
            ropeV -= 0.2;
            st.banner('Across the vine', 'Tamsin takes a pinch');
            st.coach(silver ? 'The pinch makes it easy. You don’t have to try.' : 'Tamsin’s arms don’t get tired now. <b>Don’t miss.</b>');
            sfx('tungsten_infuse', { volume: 0.6 });
            tamsin.rig.setGlow(1.6, 0xdff8ff);
            s.world.burst('silver', tamsin.pos.clone().add(V3(0, 1.2, 0)), 34);
          }
        }
        rope = clamp(rope, -1, 1);
        if (!silver) bpm += (88 - bpm) * 0.035 * dt;
        if (now > BEATS || (!live && Math.abs(rope) >= 1)) void finish(false);
      }

      // the vine's tally: a cord with a knot on it, yours on the left
      const bw = Math.min(W * 0.5, 460), bx = W / 2 - bw / 2, by = st.portrait ? 128 : 92;
      if (st.started) {
        g.lineCap = 'round';
        g.lineWidth = 12;
        g.strokeStyle = 'rgba(6, 10, 9, 0.7)';
        g.beginPath();
        g.moveTo(bx, by);
        g.lineTo(bx + bw, by);
        g.stroke();
        g.lineWidth = 4;
        g.strokeStyle = 'rgba(120, 168, 96, 0.9)';
        g.stroke();
        for (const [k, c] of [[0.06, '255, 206, 130'], [0.94, '200, 244, 255']] as const) {
          g.strokeStyle = `rgba(${c}, 0.9)`;
          g.lineWidth = 3;
          g.beginPath();
          g.moveTo(bx + bw * k, by - 13);
          g.lineTo(bx + bw * k, by + 13);
          g.stroke();
        }
        const kx = bx + bw * (0.5 - 0.44 * shown);
        const sp = glow('214, 246, 255', 64);
        g.globalCompositeOperation = 'lighter';
        g.drawImage(sp, kx - 26, by - 26, 52, 52);
        g.globalCompositeOperation = 'source-over';
        g.fillStyle = '#eafcff';
        g.beginPath();
        g.moveTo(kx, by - 11);
        g.lineTo(kx + 8, by);
        g.lineTo(kx, by + 11);
        g.lineTo(kx - 8, by);
        g.fill();
        g.font = '600 12px Inter, system-ui, sans-serif';
        g.textBaseline = 'middle';
        g.textAlign = 'left';
        g.fillStyle = 'rgba(255, 226, 180, 0.9)';
        g.fillText(live ? 'Your side' : 'You', bx, by + 27);
        g.textAlign = 'right';
        g.fillStyle = 'rgba(206, 244, 255, 0.9)';
        g.fillText(live ? 'Their side' : 'Tamsin', bx + bw, by + 27);
      }

      // who's who
      if (live && st.started) {
        g.font = '600 13px Inter, system-ui, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        const tag = (w: THREE.Vector3, name: string, col: string, up: number) => {
          const q = st.project(tmp.copy(w).setY(w.y + up));
          if (!q.ok) return;
          g.lineWidth = 4;
          g.strokeStyle = 'rgba(0, 0, 0, 0.75)';
          g.strokeText(name, q.x, q.y);
          g.fillStyle = col;
          g.fillText(name, q.x, q.y);
        };
        tag(tip.copy(p.pos).addScaledVector(fr.x, -Math.sin(0.2 + 0.24 * pullMe - 0.34 * slip) * 1.5), 'You', '#fff3d6', 2);
        mates.forEach((m, i) => m.name && tag(tip.copy(m.x.pos).addScaledVector(fr.x, m.side * Math.sin(m.x.lean) * 1.5), m.name, m.side < 0 ? '#ffd9a0' : '#b9f4ff', 1.98 + (i % 2) * 0.17));
      }

      // the heave ring
      if (st.started && !over) {
        const beat = 1 - (((now % 1) + 1) % 1);
        g.fillStyle = 'rgba(6, 10, 10, 0.5)';
        g.beginPath();
        g.arc(o.x, o.y, o.r * 1.22, 0, Math.PI * 2);
        g.fill();
        // the window, as a soft band
        const perS = o.r * 1.9 * (clock.bpm / 60) * 0.5;
        g.lineWidth = Math.max(5, GOOD * win * perS * 1.2);
        g.strokeStyle = silver ? 'rgba(200, 244, 255, 0.2)' : 'rgba(255, 206, 130, 0.18)';
        g.beginPath();
        g.arc(o.x, o.y, o.r, 0, Math.PI * 2);
        g.stroke();
        g.lineWidth = 3 + 2 * beat;
        g.strokeStyle = silver ? 'rgba(220, 250, 255, 0.95)' : 'rgba(255, 222, 160, 0.95)';
        g.stroke();
        // a heart in the middle, beating at your own rate
        const hb = silver ? 1 : 1 + 0.14 * Math.max(0, Math.sin((st.playTime * bpm * Math.PI * 2) / 60));
        heart(g, o.x, o.y + 1, o.r * 0.36 * hb, silver ? '#cfe9f2' : bpm > 140 ? '#ff6b6b' : '#ffb38a');
        let shownN = 0;
        for (const h of heaves) {
          if (h.state !== 'wait' && h !== cur) continue;
          const u = h.beat - now;
          if (u > 4) break;
          if (h === cur) {
            // the bar running out
            const k = clamp((now - h.beat) / h.len);
            g.lineCap = 'round';
            g.lineWidth = 9;
            g.strokeStyle = 'rgba(180, 255, 230, 0.95)';
            g.beginPath();
            g.arc(o.x, o.y, o.r, -Math.PI / 2 + Math.PI * 2 * k, Math.PI * 1.5);
            g.stroke();
            shownN++;
            continue;
          }
          if (shownN++ > 2) break;
          const r = o.r + Math.max(0, u) * o.r * 0.95;
          const a = clamp(1.25 - u / 3.2) * (shownN === 1 ? 1 : 0.5);
          g.lineWidth = h.len ? 7 : 3.5;
          g.strokeStyle = h.len ? `rgba(180, 255, 230, ${a})` : silver ? `rgba(214, 246, 255, ${a})` : `rgba(255, 196, 110, ${a})`;
          g.beginPath();
          g.arc(o.x, o.y, r, 0, Math.PI * 2);
          g.stroke();
          if (h.len && shownN === 1) {
            g.font = '700 13px Inter, system-ui, sans-serif';
            g.textAlign = 'center';
            g.fillStyle = `rgba(206, 255, 238, ${a})`;
            g.fillText('HOLD', o.x, o.y - r - 12);
          }
        }
      }
      fx.update(dt);
      txt.update(dt);
      fx.draw(g);
      txt.draw(g);
      cHeart.querySelector('b')!.textContent = `${Math.round(bpm)} bpm`;
      cHeart.classList.toggle('warn', bpm > 138);
      if (cScore) cScore.querySelector('b')!.textContent = String(Math.round(score));
      cTime.querySelector('b')!.textContent = String(Math.max(0, Math.ceil(((BEATS - Math.max(0, now)) * 60) / clock.bpm)));
      st.standings(dt, score);
      void holdKey;
      void power;
    });
    if (import.meta.env.DEV) (window as unknown as { __game?: unknown }).__game = { kind: 'tug', heaves, clock, press, letGo, stage: st, get rope() { return rope; }, get score() { return score; } };
  });
}

function heart(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x, y + r * 0.95);
  g.bezierCurveTo(x - r * 1.5, y - r * 0.1, x - r * 0.95, y - r * 1.15, x, y - r * 0.38);
  g.bezierCurveTo(x + r * 0.95, y - r * 1.15, x + r * 1.5, y - r * 0.1, x, y + r * 0.95);
  g.fill();
}
