// HOST A GROVE — the projector (1920×1080). 3D Mother Tree + lanterns (HostVisuals) under the DOM overlay
// (HostOverlay), driven by the authoritative GroveHost. The live session survives this screen being unmounted for
// the intro cinematic, and is persisted to sessionStorage so a refreshed projector resumes the same grove.
import type { Screen } from '../app';
import { app } from '../app';
import { getEngine } from '../core/engine';
import { createWorld } from '../world/World';
import { h } from '../ui/dom';
import { clearPersistedHost, GroveHost, loadPersistedHost } from './GroveHost';
import { HostOverlay } from './HostOverlay';
import { HostVisuals, type LanternInfo } from './HostVisuals';
import { saveClassRun, savePlayerScores, saveVotes } from './leaderboard';
import { makeRoomCode } from './names';
import { createTransport, type Transport } from './transport';

interface LiveSession {
  host: GroveHost;
  transport: Transport;
}
/** survives unmount while the intro cinematic plays (phones stay connected) */
let live: LiveSession | null = null;

async function openSession(): Promise<LiveSession> {
  if (live) return live;
  const restore = loadPersistedHost();
  const code = restore?.code ?? makeRoomCode();
  const transport = await createTransport(code, 'host', 'host');
  await transport.connect(8000).catch((e) => console.warn('[host] transport', e));
  const host = new GroveHost({ transport, code, restore });
  host.start();
  live = { host, transport };
  return live;
}

function closeSession(farewell: boolean) {
  if (!live) return;
  live.host.dispose(farewell);
  live.transport.close();
  live = null;
}

export default class HostScreen implements Screen {
  private root!: HTMLElement;
  private visuals: HostVisuals | null = null;
  private overlay: HostOverlay | null = null;
  private offs: (() => void)[] = [];
  private keepAlive = false;
  private saving = false;

  async mount(root: HTMLElement, params: Record<string, any> = {}) {
    this.root = root;
    const loading = h('div', { style: 'position:absolute;inset:0;display:grid;place-items:center;font-family:var(--font-title);letter-spacing:.3em;color:var(--amber)' }, 'OPENING THE GROVE…');
    root.appendChild(loading);
    const [world, session] = await Promise.all([createWorld(), openSession()]);
    loading.remove();
    const { host, transport } = session;
    const engine = getEngine();
    engine.renderingEnabled = true;

    this.visuals = new HostVisuals(world, { labelsRoot: root });
    this.visuals.dayLenS = host.T.dayMs / 1000;
    this.visuals.start();
    this.overlay = new HostOverlay(root, host, {
      onStart: (intro) => this.start(intro),
      onBack: () => this.leave('menu'),
      onPlayAgain: () => this.newGrove(),
      onLeaderboard: () => this.leave('leaderboard'),
      onToggleNames: (on) => this.visuals?.setShowNames(on),
    });
    this.overlay.setNet(transport.status === 'connecting' ? 'reconnecting' : transport.status);
    this.offs.push(transport.onStatus((s) => this.overlay?.setNet(s)));

    // sync visuals with the restored / current state
    const s = host.state;
    if (s.phase === 'collapse' || (s.phase === 'ended' && s.fell)) {
      world.motherTree.setCollapsed();
      world.setDust(0.6);
    }
    this.visuals.setPhase(s.phase, s.day, true);
    this.syncVisuals();

    this.offs.push(
      host.events.on((e) => {
        const v = this.visuals;
        if (!v) return;
        switch (e.k) {
          case 'phase':
            v.setPhase(e.phase, e.day);
            break;
          case 'infuse':
            v.pulse(e.id, e.legal ? 'infuse' : 'smuggle');
            break;
          case 'join':
            this.syncVisuals();
            v.pulse(e.id, 'join');
            break;
          case 'threshold':
            v.closeUp(e.level);
            break;
          case 'collapse':
            v.collapse();
            break;
          case 'worthClosed':
            this.save();
            break;
        }
      }),
    );
    const sync = window.setInterval(() => this.syncVisuals(), 400);
    this.offs.push(() => clearInterval(sync));

    // returning from the intro cinematic → begin Day 1
    if (s.phase === 'intro' && (params.resume || params.from === 'opening')) host.resumeFromIntro();
    (window as any).__mpHost = { host, code: host.code, visuals: this.visuals };
  }

  private syncVisuals() {
    const host = live?.host;
    const v = this.visuals;
    if (!host || !v) return;
    const s = host.state;
    v.setIntegrity(s.integrity);
    v.setFlags({ woven: s.woven, unsealed: s.legal });
    const list: LanternInfo[] = host.activePlayers().map((p) => ({
      id: p.id,
      name: p.name,
      house: p.house,
      online: p.online,
      champion: s.champion === p.id,
      tungsten: p.infApplied,
      leap: p.leap,
    }));
    v.setPlayers(list);
  }

  private start(intro: boolean) {
    const host = live?.host;
    if (!host) return;
    if (intro) {
      host.start_game({ intro: true });
      this.keepAlive = true;
      // OpeningScreen with then: 'host' calls app.go('host', { resume: true }) when the cinematic ends or is skipped.
      app.go('opening', { then: 'host' });
      return;
    }
    host.start_game();
  }

  private async save() {
    const host = live?.host;
    if (!host || this.saving || host.state.saved) return;
    this.saving = true;
    const s = host.state;
    host.computeFinal();
    const f = s.final!;
    const players = host.activePlayers().filter((p) => !p.bot);
    const ending = f.stood ? 'stood' : 'fell';
    const results = await Promise.all([
      saveClassRun({
        room_code: s.code,
        class_name: s.className,
        players: players.length,
        total_score: players.reduce((a, p) => a + (f.scores[p.id]?.[4] ?? 0), 0),
        tree_survived: f.stood,
        tree_integrity: f.integrity,
        worth_yes: f.worth.yes,
        worth_no: f.worth.no,
        worth_unsure: f.worth.unsure,
      }),
      savePlayerScores(
        players.map((p) => ({
          room_code: s.code,
          player_name: p.name,
          house: p.house,
          score: f.scores[p.id]?.[4] ?? 0,
          tungsten_used: p.infApplied,
          flowers_given: host.given(p),
          leapt: s.fell ? p.leap === 'ok' : null,
          ending,
        })),
      ),
      saveVotes(players.filter((p) => s.worth[p.id]).map((p) => ({ source: 'class' as const, choice: s.worth[p.id], ending, tungsten_used: p.infApplied }))),
    ]);
    host.markSaved();
    this.overlay?.setSaved(results.every((r) => r.remote));
    this.saving = false;
  }

  private newGrove() {
    closeSession(true);
    clearPersistedHost();
    this.keepAlive = true; // already closed; don't double-close
    app.go('host', { fresh: true });
  }

  private leave(to: 'menu' | 'leaderboard') {
    const host = live?.host;
    if (host && host.state.phase === 'ended' && !host.state.saved) void this.save();
    // the leaderboard opens on the Hall of Fame with this class's runs lit up
    if (to === 'leaderboard' && host) app.go('leaderboard', { tab: 'classes', highlight: { code: host.code, since: Date.now() - 6 * 3600e3 } });
    else app.go(to);
  }

  unmount() {
    this.offs.forEach((f) => f());
    this.offs = [];
    this.overlay?.destroy();
    this.visuals?.dispose();
    this.overlay = null;
    this.visuals = null;
    delete (window as any).__mpHost;
    if (!this.keepAlive) {
      const ended = live?.host.state.phase === 'ended';
      closeSession(true);
      if (ended) clearPersistedHost();
    }
  }
}
