// STORY TOGETHER — the projector. Lobby (QR, code, who's here, options) → live view while the class plays (the
// village from above with every student's lantern, a chapter track, the class feed and running tallies) → the
// class reveal. The room survives a refresh (sessionStorage) and students reconnect on their own.
import * as THREE from 'three';
import QRCode from 'qrcode';
import type { Screen } from '../app';
import { app } from '../app';
import { audio } from '../audio';
import { PUBLIC_URL } from '../config';
import { getEngine } from '../core/engine';
import { input } from '../core/input';
import { devQuery, USE_SUPABASE } from '../multiplayer/flags';
import { makeRoomCode } from '../multiplayer/names';
import { createTransport, type Transport, type TransportStatus } from '../multiplayer/transport';
import { esc, h } from '../ui/dom';
import { BLOOM_INFO } from './blooms';
import { BELL_TOTAL, SKY_NAMES, unpackSky } from './commons';
import { GAME_INFO } from './play/info';
import { outcomePick } from './outcome';
import { CH_DONE, CH_LOBBY, roomKey, type DecisionResult, type TOpts, type TToggle } from './protocol';
import { RevealView } from './reveal';
import { drawClassSky } from './skyArt';
import { Wisps, type WispTarget } from './story/wisps';
import { CHAPTER_SHORT, CHAPTER_TITLES, clearPersistedTogether, loadPersistedTogether, TogetherHost, type TPlayer } from './TogetherHost';
import { HOME_TREE } from '../world/layout';
import { VILLAGE_TREES } from '../world/hero/heroLayout';

/** the giant trees (trunk + decks, and how far their branches spread): a projector shot beside one is all bark */
const GIANTS = [
  { x: 0, z: 0, r: 19, crown: 48 },
  { x: HOME_TREE.pos.x, z: HOME_TREE.pos.z, r: 11, crown: 28 },
  ...VILLAGE_TREES.map((t) => ({ x: t.pos.x, z: t.pos.z, r: t.baseR + Math.max(0, ...t.platforms.map((p) => p.outer)) + 1, crown: 24 })),
];
import './together.css';

interface Live {
  host: TogetherHost;
  transport: Transport;
}
let live: Live | null = null;

async function openRoom(params: Record<string, any>): Promise<Live> {
  if (live && !params.fresh_story) return live;
  if (live) closeRoom(true);
  if (params.fresh_story) clearPersistedTogether();
  const restore = params.fresh_story ? null : loadPersistedTogether();
  const code = restore?.code ?? makeRoomCode();
  const transport = await createTransport(roomKey(code), 'host', 'host');
  await transport.connect(8000).catch((e) => console.warn('[together] host transport', e));
  const opts = params.opts && typeof params.opts === 'object' ? (params.opts as Partial<TOpts>) : undefined;
  const host = new TogetherHost(transport, code, restore, opts);
  host.start();
  live = { host, transport };
  return live;
}

function closeRoom(farewell: boolean) {
  if (!live) return;
  const { host, transport } = live;
  live = null;
  host.dispose(farewell);
  setTimeout(() => transport.close(), farewell ? 700 : 0);
}

/** the link the QR code opens: straight into Story Together (full game, then the join form) */
export function togetherUrl(code: string) {
  let u = `${PUBLIC_URL.replace(/\/$/, '')}/?together=${code}`;
  if (!USE_SUPABASE) u += '&transport=local';
  return u;
}

const COLS: { ch: number; short: string; title: string }[] = [
  ...CHAPTER_TITLES.map((title, i) => ({ ch: i, short: CHAPTER_SHORT[i], title })),
  { ch: CH_DONE, short: '✦', title: 'Finished' },
];

/** arm-then-confirm buttons (no browser dialogs on a projector) */
function armed(btn: HTMLElement, label: string, confirmLabel: string, act: () => void) {
  let t = 0;
  btn.textContent = label;
  btn.addEventListener('click', () => {
    if (btn.classList.contains('armed')) {
      clearTimeout(t);
      act();
      return;
    }
    btn.classList.add('armed');
    btn.textContent = confirmLabel;
    audio.sfx('ui_click', { volume: 0.5 });
    t = window.setTimeout(() => {
      btn.classList.remove('armed');
      btn.textContent = label;
    }, 3500);
  });
  return btn;
}

export default class HostProjector implements Screen {
  private root!: HTMLElement;
  private el!: HTMLElement;
  private offs: (() => void)[] = [];
  private gone = false;
  private wisps: Wisps | null = null;
  private view: 'lobby' | 'story' | 'reveal' | null = null;
  private body!: HTMLElement;
  private reveal: RevealView | null = null;
  private sigs = new Map<string, string>();
  private net: TransportStatus = 'connecting';
  private ended = false;
  private pick: ReturnType<typeof outcomePick> | null = null;
  private skyRaf = 0;

  async mount(root: HTMLElement, params: Record<string, any> = {}) {
    this.root = root;
    input.exitPointerLock();
    input.setTouchControls(false);
    const loading = h('div.tg-loading', 'Opening the room…');
    root.appendChild(loading);
    const [{ host, transport }] = await Promise.all([openRoom(params), this.setup3D(root)]);
    loading.remove();
    if (this.gone) return;
    // a refresh brings the presenter back here
    history.replaceState(null, '', `${location.pathname}?host=story${devQuery()}`);

    this.el = h('div.tg-proj');
    this.body = h('div.tg-proj-body');
    this.el.appendChild(this.body);
    root.appendChild(this.el);

    this.net = transport.status;
    this.offs.push(
      transport.onStatus((s) => {
        this.net = s;
        this.refresh();
      }),
      host.events.on((e) => {
        if (e.k === 'phase') this.show(e.phase);
        else if (e.k === 'join') {
          if (!e.rejoin) {
            audio.sfx('join_chime', { volume: 0.55 });
            this.joinPop(e.name, e.bloom);
          }
          this.refresh();
        } else if (e.k === 'decision') {
          this.refresh();
          this.decided(e.r);
        } else if (e.k === 'lift') {
          audio.sfx(e.ids.length >= 6 ? 'puzzle_complete' : 'creak', { volume: 0.5 });
          this.refresh();
        } else this.refresh();
      }),
    );
    const tick = window.setInterval(() => this.refresh(), 700);
    this.offs.push(() => clearInterval(tick));
    this.show(host.state.phase);
    audio.setAmbience('forest_dawn', 2.5);
    audio.setScore({ mood: 'peaceful', intensity: 0.14, corruption: 0 }, 3);
    (window as any).__tgHost = { host, code: host.code, projector: this };
  }

  // ------------------------------------------------------------------ 3D: the village, the class's lanterns
  private async setup3D(root: HTMLElement) {
    const engine = getEngine();
    engine.renderingEnabled = true;
    engine.timeScale = 1;
    const { createWorld } = await import('../world/World');
    const world = await createWorld();
    if (this.gone) return;
    engine.setView(world.scene, world.camera);
    world.setAmbientVillagers(true);
    world.setTimeOfDay(8.6, 0);
    world.setCorruption(0);
    world.setCanyonStars(0);
    world.setDust(0);
    world.motherTree.reset();
    world.camera.fov = 50;
    world.camera.updateProjectionMatrix();
    engine.post.setGrade('day');
    engine.post.setStress(0);
    engine.post.setSilver(0);
    engine.post.setDOF(160, 120, 0);
    engine.post.fadeTo(0, 0x000000, 1.2);

    const wisps = new Wisps(root, { scale: 4.2, labelRange: 900, maxLabels: 40, xray: true });
    wisps.attach(world.scene);
    this.wisps = wisps;
    const cam = world.camera;
    const focus = new THREE.Vector3(-16, 0, 10);
    const want = new THREE.Vector3();
    let radius = 120;
    let az = 2.5;
    let azGoal = az;
    let rethink = 0;
    let tagAlpha = 1;
    // line of sight from a camera spot to the class: trunks (blockers), platforms and bridges (walkables), hills
    const probe = new THREE.Vector3();
    const from = new THREE.Vector3();
    const to = new THREE.Vector3();
    const camAt = (a: number, out: THREE.Vector3) => {
      out.set(focus.x + Math.cos(a) * radius, 0, focus.z + Math.sin(a) * radius);
      const gy = world.heightAt(focus.x, focus.z);
      out.y = Math.max(gy + radius * 0.42 + 14, world.heightAt(out.x, out.z) + 16);
      return out;
    };
    const blocked = (a: number) => {
      camAt(a, from);
      to.set(focus.x, world.heightAt(focus.x, focus.z) + 3, focus.z);
      let hits = 0;
      for (let i = 2; i < 30; i++) {
        probe.lerpVectors(from, to, i / 30);
        const px = probe.x,
          pz = probe.z,
          py = probe.y;
        if (world.heightAt(px, pz) > py) {
          hits++;
          continue;
        }
        world.collision.collide(probe, 0.5, py);
        if (Math.abs(probe.x - px) + Math.abs(probe.z - pz) > 1e-3) {
          hits++;
          continue;
        }
        const g = world.collision.groundAt(px, py, pz, 2);
        if (g !== null && g > py - 2) hits++;
      }
      return hits;
    };
    /** how much of the frame the giant trees would fill from this spot, and whether one stands in front of the class */
    const clutter = (a: number) => {
      camAt(a, from);
      const fx = focus.x - from.x,
        fz = focus.z - from.z;
      const dist = Math.hypot(fx, fz) || 1;
      const ux = fx / dist,
        uz = fz / dist;
      const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect);
      let score = 0;
      for (const g of GIANTS) {
        const dx = g.x - from.x,
          dz = g.z - from.z;
        const d = Math.hypot(dx, dz);
        if (d < g.crown) score += 1 + 3 * (1 - d / g.crown); // the camera would sit in its branches
        const along = dx * ux + dz * uz;
        if (along < 1 || along > dist + g.r) continue; // behind the camera, or behind the class (a backdrop is fine)
        const th = Math.atan2(dx * uz - dz * ux, along);
        const w = Math.asin(Math.min(1, g.r / Math.max(d, g.r)));
        const lo = Math.max(-half, th - w),
          hi = Math.min(half, th + w);
        if (hi > lo) score += ((hi - lo) / (2 * half)) * 4;
        if (Math.abs(th) < w + 0.06) score += 3;
      }
      return score;
    };
    this.offs.push(
      engine.onUpdate((dt) => {
        const host = live?.host;
        const targets: WispTarget[] = [];
        let spread = 30;
        want.set(-16, 0, 10);
        if (host && this.view !== 'lobby') {
          const ps = host.activePlayers().filter((p) => p.online && p.sp === 0 && p.ch >= 0 && p.ch < CH_DONE && !p.flags.includes('W'));
          for (const p of ps) targets.push({ id: p.id, name: p.name, bloom: p.bloom, pos: new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]) });
          if (ps.length) {
            want.set(0, 0, 0);
            for (const t of targets) want.add(t.pos);
            want.divideScalar(targets.length);
            want.y = 0;
            if (want.length() > 170) want.setLength(170);
            spread = Math.max(...targets.map((t) => Math.hypot(t.pos.x - want.x, t.pos.z - want.z)));
          }
        }
        wisps.set(targets);
        focus.lerp(want, 1 - Math.exp(-dt * 0.22));
        const rWant = THREE.MathUtils.clamp(spread * 1.3 + 75, 85, 180);
        radius += (rWant - radius) * (1 - Math.exp(-dt * 0.25));
        // every few seconds, look around for the clearest view of the class (small moves preferred)
        rethink -= dt;
        if (rethink <= 0) {
          rethink = 3;
          let best = azGoal;
          let bestScore = Infinity;
          for (let k = 0; k < 16; k++) {
            const a = azGoal + (k * Math.PI) / 8;
            const turn = Math.abs(Math.atan2(Math.sin(a - az), Math.cos(a - az)));
            const score = clutter(a) * 3 + blocked(a) * 0.6 + turn * 1.5;
            if (score < bestScore) {
              bestScore = score;
              best = a;
            }
          }
          azGoal = best;
        }
        azGoal += dt * 0.02; // keep a slow drift so the shot is never still
        const dAz = Math.atan2(Math.sin(azGoal - az), Math.cos(azGoal - az));
        az += dAz * (1 - Math.exp(-dt * 0.3));
        camAt(az, cam.position);
        cam.lookAt(focus.x, world.heightAt(focus.x, focus.z) + 5, focus.z);
        // the reveal owns the screen: lanterns and names fade away beneath it
        tagAlpha += ((this.view === 'reveal' ? 0 : 1) - tagAlpha) * (1 - Math.exp(-dt * 3));
        wisps.update(dt, cam, tagAlpha, !!host?.state.opts.names, cam.position);
      }, 40),
    );
  }

  // ------------------------------------------------------------------ views
  private show(phase: 'lobby' | 'story' | 'reveal') {
    if (this.gone || !live) return;
    if (phase === this.view) return;
    this.view = phase;
    this.sigs.clear();
    this.reveal?.dispose();
    this.reveal = null;
    this.body.replaceChildren();
    this.el.dataset.view = phase;
    if (phase === 'lobby') this.lobby();
    else if (phase === 'story') this.liveView();
    else this.revealView();
    this.refresh();
  }

  private lobby() {
    const host = live!.host;
    const code = host.code;
    const url = togetherUrl(code);
    const qr = h('div.tg-qr');
    QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0d1411', light: '#fff8ea' } })
      .then((svg) => (qr.innerHTML = svg))
      .catch(() => (qr.textContent = url));

    const o = host.state.opts;
    const toggle = (key: TToggle, title: string) => {
      const box = h('input', { type: 'checkbox' }) as HTMLInputElement;
      box.checked = o[key];
      box.addEventListener('change', () => {
        host.setOpts({ [key]: box.checked });
        audio.sfx('ui_click', { volume: 0.5 });
      });
      return h('label.tg-opt.small', box, h('span.tg-opt-box'), h('span.tg-opt-text', h('b', title)));
    };

    this.pick = outcomePick(o.outcome, (v) => host.setOpts({ outcome: v }), { small: true });

    const begin = h('button.btn.primary.big', {
      onclick: () => {
        if (!host.activePlayers().length) return;
        audio.sfx('round_start');
        host.begin();
      },
    }, 'Begin the story');
    begin.dataset.role = 'begin';

    this.body.append(
      h(
        'div.tg-pl',
        h(
          'section.tg-pl-join.panel',
          h('div.tg-step', h('b', '1'), 'Scan to join on your device'),
          qr,
          h('div.tg-url', url.replace(/^https?:\/\//, '')),
          h('div.tg-code-label', 'or choose “Join a class” and enter'),
          h('div.tg-code', ...code.split('').map((c) => h('span', c))),
        ),
        h(
          'header.tg-pl-title',
          h('div.tg-kicker', 'Class Mode · Story Together'),
          h('h1.tg-title', 'What the Roots Remember'),
          h('p.tg-lede', 'Everyone plays the story on their own device. Along the way you’ll find each other’s lanterns in the village, games to play together, and things to make, if you choose to.'),
        ),
        h(
          'section.tg-pl-roster.panel',
          h('div.tg-roster-head', h('span.tg-roster-title', 'In the village'), h('b.tg-roster-count', { 'data-k': 'count' }, '0')),
          h('div.tg-chips', { 'data-k': 'chips' }),
          h('div.tg-roster-hint', 'Click a name twice to remove it.'),
        ),
      ),
      h(
        'div.tg-pl-bar',
        h('div.tg-pl-opts', this.pick.el, h('div.tg-pl-toggles', toggle('moments', 'Lanterns, games & moments'), toggle('names', 'Names above lanterns'), toggle('opening', 'Opening cinematic'))),
        begin,
        h('button.btn.ghost', { onclick: () => this.back() }, 'Back'),
      ),
      h('div.tg-net', { 'data-k': 'net' }),
    );
  }

  private liveView() {
    const host = live!.host;
    const reveal = h('button.btn.primary', { onclick: () => { audio.sfx('title_hit', { volume: 0.6 }); host.startReveal(); } }, 'Begin the class reveal');
    const end = armed(h('button.btn.ghost') as HTMLElement, 'End class', 'Click again to end', () => this.endClass());
    this.pick = outcomePick(host.state.opts.outcome, (v) => {
      host.setOpts({ outcome: v });
      this.refresh();
    }, { small: true });
    const o = host.state.opts;
    const toggle = (key: TToggle, title: string) => {
      const box = h('input', { type: 'checkbox' }) as HTMLInputElement;
      box.checked = o[key];
      box.addEventListener('change', () => host.setOpts({ [key]: box.checked }));
      return h('label.tg-opt.small', box, h('span.tg-opt-box'), h('span.tg-opt-text', h('b', title)));
    };
    this.body.append(
      h('div.tg-pv-track', { 'data-k': 'track' }),
      h('div.tg-pv-ready', { 'data-k': 'ready' }),
      h('div.tg-pv-code.panel', h('span', 'Join late'), h('b', host.code), h('span.tg-url', togetherUrl(host.code).replace(/^https?:\/\//, ''))),
      h(
        'div.tg-pv-left',
        h('section.tg-pv-sky.panel', { 'data-k': 'sky' }),
        h('section.tg-pv-now.panel', { 'data-k': 'now' }),
        h('section.tg-pv-tally.panel', h('div.tg-kicker', 'The roots remember'), h('div.tg-tally', { 'data-k': 'tally' })),
      ),
      h('div.tg-feed', { 'data-k': 'feed' }),
      h(
        'section.tg-pv-ctl.panel',
        h('div.tg-pv-dec', { 'data-k': 'dec' }),
        h('div.tg-pv-done', { 'data-k': 'done' }),
        reveal,
        h('div.tg-pv-row', toggle('names', 'Names'), toggle('moments', 'Shared moments'), end),
        h('div.tg-net', { 'data-k': 'net' }),
      ),
    );
  }

  private revealView() {
    const host = live!.host;
    const s = host.state;
    if (!s.revealData) s.revealData = host.computeReveal();
    this.reveal = new RevealView(this.body, s.revealData, s.reveal, () => Date.now(), s.lights, { big: true, sky: () => host.commons.st.sky });
    const end = armed(h('button.btn.ghost') as HTMLElement, 'End class', 'Click again to end', () => this.endClass());
    this.body.append(
      h(
        'div.tg-rv-ctl',
        h('button.btn.ghost', { onclick: () => host.cancelReveal() }, '← Back to the live view'),
        h('button.btn.ghost', { onclick: () => { host.replayReveal(); this.view = null; this.show('reveal'); } }, 'Replay'),
        end,
      ),
    );
  }

  // ------------------------------------------------------------------ refresh (cheap: rebuilds a block only when it changed)
  private set(key: string, sig: string, build: (el: HTMLElement) => void) {
    const el = this.body.querySelector<HTMLElement>(`[data-k="${key}"]`);
    if (!el || this.sigs.get(key) === sig) return;
    this.sigs.set(key, sig);
    build(el);
  }

  private refresh() {
    if (this.gone || !live) return;
    const host = live.host;
    const s = host.state;
    const ps = host.activePlayers();
    const net = this.net;
    this.set('net', net, (el) => {
      el.dataset.s = net;
      el.innerHTML = `<i></i>${net === 'online' ? (USE_SUPABASE ? 'Live' : 'Local (this computer only)') : net === 'offline' ? 'Offline — reconnecting' : 'Connecting…'}`;
    });

    if (this.view === 'lobby') {
      const sig = ps.map((p) => p.id + p.name + p.bloom + (p.online ? 1 : 0)).join('|');
      this.set('chips', sig, (el) => {
        el.replaceChildren(...ps.map((p) => this.chip(p, true)));
        if (!ps.length) el.appendChild(h('div.tg-empty', 'Lanterns appear here as your class joins.'));
      });
      this.set('count', String(ps.length), (el) => (el.textContent = String(ps.length)));
      const b = this.body.querySelector<HTMLButtonElement>('[data-role="begin"]');
      if (b) b.disabled = !ps.length;
      return;
    }

    if (this.view === 'story') {
      // chapter track
      const trackSig = ps.map((p) => `${p.id}:${p.ch}:${p.online ? 1 : 0}:${p.name}`).join('|');
      this.set('track', trackSig, (el) => {
        el.replaceChildren(
          ...COLS.map((c) => {
            const here = ps.filter((p) => (c.ch === CH_DONE ? p.ch >= CH_DONE : p.ch === c.ch));
            const shown = here.slice(0, 9);
            return h(
              `div.tg-col${here.length ? '.on' : ''}${c.ch === CH_DONE ? '.done' : ''}`,
              h('div.tg-col-head', h('span.tg-col-num', c.short), h('b.tg-col-count', String(here.length))),
              h('div.tg-col-title', c.title),
              h('div.tg-col-chips', ...shown.map((p) => this.chip(p, false)), here.length > shown.length ? h('span.tg-more', `+${here.length - shown.length}`) : null),
            );
          }),
        );
      });
      const ready = ps.filter((p) => p.ch === CH_LOBBY);
      this.set('ready', ready.map((p) => p.id).join(','), (el) => {
        el.textContent = ready.length ? `${ready.length} getting ready — ${ready.slice(0, 6).map((p) => p.name).join(', ')}${ready.length > 6 ? '…' : ''}` : '';
      });
      // feed
      const feed = s.feed.slice(-5);
      this.set('feed', feed.map((f) => f.at).join(','), (el) => {
        el.replaceChildren(...feed.map((f) => h(`div.tg-f.${f.tone}`, f.text)));
      });
      // the stars the class has drawn
      const skyRows = host.commons.st.sky;
      this.set('sky', skyRows.map((r) => r[0] + r[3]).join('|'), (el) => {
        cancelAnimationFrame(this.skyRaf);
        el.classList.toggle('show', skyRows.length > 0);
        if (!skyRows.length) return el.replaceChildren();
        const cv = h('canvas') as HTMLCanvasElement;
        const newest = skyRows[skyRows.length - 1], d = unpackSky(newest[3]);
        el.replaceChildren(h('div.tg-kicker', 'The class sky'), cv, h('div.tg-sky-cap', d ? `${newest[1]} drew “${SKY_NAMES[d.name]}”` : ''));
        const draw = (now: number) => {
          if (!cv.isConnected) return;
          drawClassSky(cv, skyRows, now / 1000);
          this.skyRaf = requestAnimationFrame(draw);
        };
        this.skyRaf = requestAnimationFrame(draw);
      });
      // tallies
      const t = host.tally();
      const n = (k: string, v: string) => t[k]?.[v] ?? 0;
      const rows: [string, string][] = [];
      if (n('ration', 'took') + n('ration', 'left')) rows.push(['Ration taken · left for the boy', `${n('ration', 'took')} · ${n('ration', 'left')}`]);
      if (s.hands) rows.push(['Hands on the fallen beam', `${s.hands}${s.bestHands && s.bestHands > 1 ? ` (best ${s.bestHands})` : ''}`]);
      if (s.marks.length) rows.push(['Names beneath the warning', String(s.marks.length)]);
      if (s.shared) rows.push(['Silver blooms shared', String(s.shared)]);
      if (!host.undecided && n('press_flower', 'press') + n('press_flower', 'step_back')) rows.push(['Pressed the flower · stepped back', `${n('press_flower', 'press')} · ${n('press_flower', 'step_back')}`]);
      if (s.lights.length) rows.push(['Lights for the Mother Tree', String(s.lights.length)]);
      const com = host.commons.st, bells = Object.keys(com.bells).length;
      if (com.stones) rows.push(['Stones on the class cairn', String(com.stones)]);
      if (bells) rows.push(['Hidden wind-bells found', `${bells} of ${BELL_TOTAL}`]);
      if (com.ribbons.length) rows.push(['Ribbons on the Mother Tree', String(com.ribbons.length)]);
      if (com.rounds) rows.push(['Games played together', String(com.rounds)]);
      const tallySig = rows.map((r) => r.join('=')).join('|');
      this.set('tally', tallySig, (el) => {
        el.innerHTML = rows.length
          ? rows.map(([a, b]) => `<div class="tg-trow"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('')
          : '<div class="tg-empty small">The class’s choices will gather here.</div>';
      });
      this.decisionPanel();
      // circles gathering and rounds being played, right now
      const rounds = host.rounds();
      this.set('now', rounds.map((r) => `${r.k}${r.on}${r.m.join()}${r.sc.join()}${r.dn}`).join('|'), (el) => {
        el.classList.toggle('show', rounds.length > 0);
        el.replaceChildren(
          h('div.tg-kicker', 'Happening now'),
          ...rounds.slice(0, 5).map((r) => {
            const who = r.m.map((id, i) => ({ p: host.get(id), v: r.sc[i] ?? 0, out: r.dn[i] === 'x' })).filter((x) => x.p && !x.out).sort((a, b) => b.v - a.v);
            const info = GAME_INFO[r.g];
            return h(
              `div.tg-now${r.on ? '.on' : ''}`,
              h('div.t', h('b', info.title), h('span', r.on ? (r.dn.includes('0') ? 'playing' : 'finished') : `${who.length} waiting · room for ${8 - who.length}`)),
              h('div.w', ...who.slice(0, 8).map((x) => h('span', { style: `--bc:${BLOOM_INFO[x.p!.bloom].css}` }, h('i'), x.p!.name, r.on ? h('b', `${x.v}${info.suffix ?? ''}`) : null))),
            );
          }),
        );
      });
      const done = ps.filter((p) => p.ch >= CH_DONE).length;
      this.set('done', `${done}/${ps.length}`, (el) => {
        el.innerHTML = done === ps.length && ps.length
          ? '<b>Everyone has finished.</b> Ready when you are.'
          : `<b>${done}</b> of ${ps.length} finished. Students still playing can join the reveal when they’re ready.`;
      });
    }
  }

  /** Chapter IV's question, when the class settles it: voices in, and the presenter's hand on the count */
  private decisionPanel() {
    const host = live!.host;
    const o = host.state.opts.outcome;
    this.pick?.set(o);
    const r = host.decision.result, c = host.decision.counts(), ends = host.decision.ends, all = !!host.state.decision?.all;
    const left = ends ? Math.max(0, Math.ceil((ends - Date.now()) / 1000)) : 0;
    this.set('dec', [o, r?.at ?? 0, c.n, c.of, c.w, left, all].join('|'), (el) => {
      if (r && o === 'class') {
        const all_ = r.p + r.b;
        el.replaceChildren(
          h('div.tg-kicker', 'The class has decided'),
          h('div.tg-dec-r', { 'data-tone': r.v === 'press' ? 'silver' : 'moss' }, r.v === 'press' ? 'Press the flower in' : 'Step back'),
          h('div.tg-dec-s', r.tie ? `An even split, ${r.p} to ${r.b}. Pressing needs more than half.` : `${r.v === 'press' ? r.p : r.b} of ${all_}`),
          h('button.btn.ghost', { type: 'button', onclick: () => this.decided(r) }, 'Show it again'),
        );
        return;
      }
      const kids: (Node | null)[] = [this.pick!.el];
      if (o === 'class') {
        const tot = Math.max(c.of, c.n, 1);
        kids.push(
          h('div.tg-dec-n', h('b', String(c.n)), ` of ${Math.max(c.of, c.n)} voices in`, c.w ? h('span', `${c.w} waiting at the roots`) : null),
          h('div.tg-dec-dots', ...Array.from({ length: Math.min(40, tot) }, (_, i) => h(`i${i < Math.round((c.n / tot) * Math.min(40, tot)) ? '.on' : ''}`))),
        );
        if (ends)
          kids.push(
            h('div.tg-dec-s', all ? `Every voice is in. Counting in ${left} s` : `Last voices: ${left} s`),
            h('div.tg-dec-b', h('button.btn.primary', { type: 'button', onclick: () => host.decision.close() }, 'Decide now'), all ? null : h('button.btn.ghost', { type: 'button', onclick: () => { host.decision.cancelCall(); this.refresh(); } }, 'Cancel')),
          );
        else if (c.n)
          kids.push(
            h('div.tg-dec-s', c.n < c.of ? 'The count closes by itself once everyone has answered.' : ''),
            h('div.tg-dec-b', h('button.btn', { type: 'button', onclick: () => { audio.sfx('ui_confirm'); host.callDecision(); this.refresh(); } }, 'Call for the last voices')),
          );
        else kids.push(h('div.tg-dec-s', 'Voices arrive as students reach the roots in Chapter IV. The split stays secret until the count closes.'));
      }
      el.replaceChildren(...kids.filter((x): x is Node => !!x));
    });
  }

  /** the moment the class's answer is known, across the whole projector */
  private decided(r: DecisionResult) {
    this.el.querySelector('.tg-moment')?.remove();
    if (this.view !== 'story') return;
    const all = r.p + r.b, shown = Math.min(60, all), pressed = Math.round((r.p / Math.max(1, all)) * shown);
    const lights = (n: number, cls: string) => h(`div.lights.${cls}`, ...Array.from({ length: n }, (_, i) => h('i', { style: `--d:${(0.5 + i * 0.05).toFixed(2)}s` })));
    const win = r.v === 'press';
    const el = h(
      `div.tg-moment.${r.v}`,
      { role: 'status', 'aria-live': 'assertive' },
      h('div.in',
        h('div.tg-kicker', 'The class has decided'),
        h('div.sides',
          h(`div.side.press${win ? '.won' : ''}`, h('b', String(r.p)), h('span', 'held out the flower'), lights(pressed, 'press')),
          h(`div.side.back${win ? '' : '.won'}`, h('b', String(r.b)), h('span', 'stepped back'), lights(shown - pressed, 'back')),
        ),
        h('div.say', r.tie ? 'An even split. A tree isn’t woken on half an answer.' : win ? 'The flower goes into the roots.' : 'The roots are left to sleep.'),
        h('div.sub', 'Every student is being called back to the Mother Tree.'),
      ),
    );
    this.el.append(el);
    document.body.classList.add('tg-deciding');
    audio.sfx('title_hit', { volume: 0.6 });
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
    const close = () => {
      el.classList.remove('show');
      document.body.classList.remove('tg-deciding');
      setTimeout(() => el.remove(), 1100);
    };
    el.addEventListener('click', close);
    setTimeout(close, 12_000);
  }

  private chip(p: TPlayer, kickable: boolean) {
    const c = h(`span.tg-chip${p.online ? '' : '.off'}`, { style: `--bc:${BLOOM_INFO[p.bloom].css}`, title: p.online ? p.name : `${p.name} (offline)` }, h('i'), h('span', p.name));
    if (kickable) {
      let t = 0;
      c.addEventListener('click', () => {
        if (c.classList.contains('armed')) {
          live?.host.kick(p.id);
          this.refresh();
          return;
        }
        c.classList.add('armed');
        c.querySelector('span')!.textContent = `Remove ${p.name}?`;
        t = window.setTimeout(() => {
          c.classList.remove('armed');
          c.querySelector('span')!.textContent = p.name;
        }, 3000);
      });
      c.addEventListener('mouseleave', () => {
        clearTimeout(t);
        if (c.classList.contains('armed')) {
          c.classList.remove('armed');
          c.querySelector('span')!.textContent = p.name;
        }
      });
    }
    return c;
  }

  private joinPop(name: string, bloom: keyof typeof BLOOM_INFO) {
    const pop = h('div.tg-joinpop', { style: `--bc:${BLOOM_INFO[bloom].css}` }, h('i'), h('span', name), h('em', 'joined'));
    this.el.appendChild(pop);
    requestAnimationFrame(() => pop.classList.add('in'));
    setTimeout(() => {
      pop.classList.remove('in');
      setTimeout(() => pop.remove(), 600);
    }, 2600);
  }

  // ------------------------------------------------------------------ leaving
  private back() {
    audio.sfx('ui_back');
    // the room is kept (resume from Class Mode); students keep knocking and reconnect when it reopens
    void app.go('host', {});
  }

  private endClass() {
    this.ended = true;
    closeRoom(true);
    clearPersistedTogether();
    history.replaceState(null, '', `${location.pathname}${devQuery() ? '?' + devQuery().slice(1) : ''}`);
    void app.go('menu');
  }

  unmount() {
    this.gone = true;
    cancelAnimationFrame(this.skyRaf);
    this.offs.forEach((f) => f());
    this.offs = [];
    this.reveal?.dispose();
    this.wisps?.dispose();
    this.wisps = null;
    if (!this.ended) {
      closeRoom(false);
      if (new URLSearchParams(location.search).get('host') === 'story') history.replaceState(null, '', `${location.pathname}${devQuery() ? '?' + devQuery().slice(1) : ''}`);
    }
    delete (window as any).__tgHost;
  }
}
