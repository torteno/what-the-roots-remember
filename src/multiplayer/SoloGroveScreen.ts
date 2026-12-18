// SOLO GROVE — offline practice: one player + 6 AI villagers with personalities, using the very same host rules
// engine and player code as Class Mode (wired through an in-page loopback transport). The 3D Mother Tree reacts
// behind a compact host panel; the player's device view sits on the right.
import type { Screen } from '../app';
import { app } from '../app';
import { getEngine } from '../core/engine';
import { h } from '../ui/dom';
import { createWorld } from '../world/World';
import { pickPersonas } from './bots';
import { GroveHost } from './GroveHost';
import { HostOverlay } from './HostOverlay';
import { HostVisuals } from './HostVisuals';
import { savePlayerScores, saveVotes } from './leaderboard';
import { cleanName, isProfane } from './names';
import { lastName, PlayerClient, playerId } from './PlayerClient';
import { PlayerView } from './PlayerView';
import { HOUSE_INFO } from './protocol';
import { createLoopbackPair } from './transport';
import './host.css';
import './phone.css';

const BOTS = 6;

export default class SoloGroveScreen implements Screen {
  private root!: HTMLElement;
  private visuals: HostVisuals | null = null;
  private overlay: HostOverlay | null = null;
  private host: GroveHost | null = null;
  private client: PlayerClient | null = null;
  private view: PlayerView | null = null;
  private timers: number[] = [];
  private offs: (() => void)[] = [];
  private startedAt = Date.now();
  /** leaderboard with this run's score lit up */
  private toBoard() {
    app.go('leaderboard', { highlight: { code: 'SOLO', name: this.client?.name, since: this.startedAt - 60e3 } });
  }
  private saved = false;

  async mount(root: HTMLElement) {
    this.root = root;
    root.classList.add('solo');
    const world = await createWorld();
    getEngine().renderingEnabled = true;
    this.visuals = new HostVisuals(world, { compact: true, labelsRoot: root });
    this.visuals.start();
    this.renderIntro();
  }

  private renderIntro() {
    const personas = pickPersonas(BOTS);
    const name = h('input', { maxlength: 16, placeholder: 'Your name', value: lastName() || '' }) as HTMLInputElement;
    const err = h('div.err');
    const go = (e?: Event) => {
      e?.preventDefault();
      const n = cleanName(name.value) || 'You';
      if (isProfane(n)) return void (err.textContent = 'Please choose another name.');
      try {
        localStorage.setItem('wtr_grove_name', n);
      } catch {}
      card.remove();
      this.begin(n, personas);
    };
    const card = h(
      'div.solo-intro',
      h(
        'form.pv-card',
        { onsubmit: go },
        h('div.pv-kicker', 'Solo Grove · practice'),
        h('div.pv-title', 'One tree. Seven villagers.'),
        h('div.pv-sub', 'You share the Mother Tree with six neighbours. Tungsten makes anyone grow faster — but every infusion wounds the tree you all depend on.'),
        h(
          'ul.solo-bots',
          personas.map((p) => h('li', h('b', p.name), h('span', p.title))),
        ),
        h('div.join', { style: 'position:static;background:none;padding:0;display:block' }, h('label', 'Your name'), name, err),
        h('div.pv-actions', h('button.btn.ghost', { type: 'button', onclick: () => app.go('menu') }, 'Back'), h('button.btn.primary', { type: 'submit' }, 'Enter the grove')),
      ),
    );
    this.root.appendChild(card);
    setTimeout(() => name.focus(), 50);
  }

  private async begin(name: string, personas: ReturnType<typeof pickPersonas>) {
    const pair = createLoopbackPair('SOLO');
    const host = new GroveHost({ transport: pair.host, code: 'SOLO', persistKey: null, solo: true });
    this.host = host;
    personas.forEach((p) => host.addBot(p));
    host.start();
    this.visuals!.dayLenS = host.T.dayMs / 1000;

    this.overlay = new HostOverlay(this.root, host, {
      onStart: () => {},
      onBack: () => app.go('menu'),
      onPlayAgain: () => app.go('solo-grove'),
      onLeaderboard: () => this.toBoard(),
      onToggleNames: (on) => this.visuals?.setShowNames(on),
    }, { compact: true });

    const device = h('div.solo-device');
    this.root.appendChild(device);
    const client = new PlayerClient(pair.player, 'SOLO', playerId(), name);
    this.client = client;
    await client.start();
    this.view = new PlayerView(device, client, {
      solo: true,
      endActions: [
        { label: 'Play again', primary: true, onClick: () => app.go('solo-grove') },
        { label: 'Leaderboards', onClick: () => this.toBoard() },
        { label: 'Menu', onClick: () => app.go('menu') },
      ],
    });

    const v = this.visuals!;
    this.offs.push(
      host.events.on((e) => {
        if (e.k === 'phase') v.setPhase(e.phase, e.day);
        if (e.k === 'infuse') v.pulse(e.id, e.legal ? 'infuse' : 'smuggle');
        if (e.k === 'threshold') v.closeUp(e.level);
        if (e.k === 'collapse') v.collapse();
        if (e.k === 'worthClosed') this.save();
      }),
    );
    this.timers.push(
      window.setInterval(() => {
        const s = host.state;
        v.setIntegrity(s.integrity);
        v.setFlags({ woven: s.woven, unsealed: s.legal });
        v.setPlayers(
          host.activePlayers().map((p) => ({ id: p.id, name: p.name, house: p.house, online: true, champion: s.champion === p.id, tungsten: p.infApplied, leap: p.leap })),
        );
        // begin once the player has seen their house
        if (s.phase === 'lobby' && client.status === 'joined' && !this.startQueued) {
          this.startQueued = true;
          this.timers.push(window.setTimeout(() => host.start_game(), 3600));
        }
      }, 300),
    );
    (window as any).__mpSolo = { host, client, view: this.view };
  }
  private startQueued = false;

  private async save() {
    const host = this.host;
    const client = this.client;
    if (!host || !client || this.saved) return;
    this.saved = true;
    const s = host.state;
    const f = s.final;
    const me = s.players[client.id];
    if (!f || !me) return;
    const ending = f.stood ? 'stood' : 'fell';
    await savePlayerScores([
      {
        room_code: 'SOLO',
        player_name: me.name,
        house: me.house,
        score: f.scores[me.id]?.[4] ?? 0,
        tungsten_used: me.infApplied,
        flowers_given: host.given(me),
        leapt: s.fell ? me.leap === 'ok' : null,
        ending: `solo-${ending}`,
      },
    ]);
    if (s.worth[me.id]) await saveVotes([{ source: 'solo', choice: s.worth[me.id], ending, tungsten_used: me.infApplied }]);
  }

  unmount() {
    if (this.host?.state.phase === 'ended' && !this.saved) void this.save();
    this.timers.forEach((t) => (clearInterval(t), clearTimeout(t)));
    this.offs.forEach((f) => f());
    this.view?.destroy();
    this.client?.stop();
    this.host?.dispose();
    this.overlay?.destroy();
    this.visuals?.dispose();
    delete (window as any).__mpSolo;
    void HOUSE_INFO;
  }
}
