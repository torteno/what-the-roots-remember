// CLASS CHAT & EMOTES — a student's device. One SocialLink per class session, plus whichever view fits the screen:
//   StoryView  inside the story: the emote wheel, the chat dock, bubbles above classmates' lanterns and your own head
//   RoomView   the class lobby and waiting room (StudentScreen): the chat panel with an emote bar, rising reactions
// It reads Story Together only through its public pieces: the TogetherClient (code, id, name, lantern), the live Story
// on window.__story, and the class layer on window.__together (whose lanterns it hangs bubbles from).
import * as THREE from 'three';
import { app } from '../../app';
import { getEngine } from '../../core/engine';
import { input } from '../../core/input';
import type { Story } from '../../story/runtime';
import { BLOOM_INFO } from '../../together/blooms';
import type { TogetherClient } from '../../together/TogetherClient';
import { h } from '../../ui/dom';
import { prefs, prefsBus } from '../prefs';
import { anyLayerOpen } from '../ui/layer';
import { REJECT_TEXT } from './filter';
import { softSfx } from './sound';
import { icon } from './icons';
import { SocialLink, type ChatLine, type LinkEvent } from './link';
import type { EmoteId, Reject } from './protocol';
import { Bubbles, Stream } from './ui/bubbles';
import { ChatView } from './ui/chat';
import { EmoteWheel } from './ui/wheel';

/** the class layer's lanterns (StoryLayer.wisps is private in TypeScript; read at runtime, fail-safe) */
interface LanternsLike {
  lightOf?(id: string): THREE.Vector3 | null;
  pulse?(id: string): void;
}
function lanterns(): LanternsLike | null {
  return ((window as any).__together?.layer?.wisps as LanternsLike | undefined) ?? null;
}

const refusal = (why: Reject) => (why === 'off' ? 'Emotes are off for this class.' : REJECT_TEXT[why]);

export class StudentSocial {
  readonly link: SocialLink;
  private story: StoryView | null = null;
  private room: RoomView | null = null;

  constructor(readonly c: TogetherClient) {
    this.link = new SocialLink(c.code, c.id, () => ({ name: c.name, bloom: c.bloom }));
    void this.link.start().catch((e) => console.warn('[social] link failed', e));
  }

  get code() {
    return this.c.code;
  }

  /** follow the screens (called a few times a second) */
  tick() {
    const tg = (window as any).__together;
    const s = app.current === 'story' ? ((window as any).__story as Story | null) : null;
    const wantStory = !!s && !s.disposed && tg?.client === this.c && !!tg.layer;
    if (wantStory && this.story?.s !== s) {
      this.story?.dispose();
      this.story = null;
      try {
        this.story = new StoryView(this.link, this.c, s!);
      } catch (e) {
        console.warn('[social] story view failed — the story carries on without it', e);
      }
    } else if (!wantStory && this.story) {
      this.story.dispose();
      this.story = null;
    }
    const wantRoom = app.current === 'join' && !!document.querySelector('.tg-jcard.lobby, .tg-jcard.room, .tg-join.revealing');
    if (wantRoom && !this.room) this.room = new RoomView(this.link, this.c);
    else if (!wantRoom && this.room) {
      this.room.dispose();
      this.room = null;
    }
    this.room?.sync();
  }

  dispose() {
    this.story?.dispose();
    this.room?.dispose();
    this.story = this.room = null;
    this.link.stop();
  }
}

// ================================================================================================ in the story
let keysHintShown = false;

class StoryView {
  private root: HTMLElement;
  private world: HTMLElement;
  private bubbles: Bubbles;
  private chat: ChatView;
  private wheel: EmoteWheel;
  private tbtns: HTMLElement | null = null;
  private keys: HTMLElement | null = null;
  private offs: (() => void)[] = [];
  private lastFree: boolean | null = null;
  private padHeld = false;
  private bDownAt = 0;
  private said = new Map<string, { id: string; m: string }>();
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private disposed = false;

  constructor(
    private link: SocialLink,
    private c: TogetherClient,
    readonly s: Story,
  ) {
    // two layers: bubbles belong to the world, under the HUD; the chat and wheel stand over it (objective, heart…)
    this.world = h('div.ws-story');
    s.root.appendChild(this.world);
    this.root = h('div.ws-story.over');
    document.body.appendChild(this.root); // where the objective lives: anything inside #app sits under it
    this.bubbles = new Bubbles(this.world, { lift: 0, liftPx: (id) => (id === c.id ? 0 : 30), near: 9, minScale: 0.82, maxScale: 1, edge: 30 });
    this.chat = new ChatView(this.root, link, {
      kind: 'dock',
      touch: input.isTouch,
      onIncoming: () => this.chat.visible && softSfx('ui_hover', 0.3, 350),
      onOpenChange: (open, how) => {
        if (open) this.s.unlock();
        else if (how === 'send' && this.free) this.s.lock();
      },
    });
    this.chat.setSuppressed(!prefs.classChat);
    this.wheel = new EmoteWheel(this.root, c.bloom);
    this.wheel.onPick = (e) => this.sendEmote(e);
    if (input.isTouch) this.touchButtons();
    else this.keysHint();

    const engine = getEngine();
    this.offs.push(
      // the wheel takes the mouse and right stick: the camera holds still while it is open
      engine.onUpdate(() => {
        if (this.wheel.isOpen) input.look.set(0, 0);
      }, -50),
      engine.onUpdate(() => this.update(), 50),
      link.events.on((e) => this.onLink(e)),
      prefsBus.on('changed', ({ key }) => {
        if (key === 'classChat' || key === 'all') this.chat.setSuppressed(!prefs.classChat);
      }),
    );
    const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void, capture = false) => {
      window.addEventListener(type, fn as EventListener, capture);
      this.offs.push(() => window.removeEventListener(type, fn as EventListener, capture));
    };
    on('keydown', (e) => this.onKeyDown(e), true);
    on('keyup', (e) => this.onKeyUp(e), true);
    on('mousemove', (e) => {
      if (this.wheel.isOpen && input.pointerLocked) this.wheel.feed(e.movementX, e.movementY);
    });
    on('mousedown', (e) => this.onMouseDown(e), true);
    const lockChange = () => {
      // clicking back into the world recaptures the mouse: the chat steps aside
      if (document.pointerLockElement && this.chat.isOpen) this.chat.close('cancel');
    };
    document.addEventListener('pointerlockchange', lockChange);
    this.offs.push(() => document.removeEventListener('pointerlockchange', lockChange));
  }

  /** the player is free to act (no cutscene, conversation, minigame, menu or photo mode) */
  private get free() {
    const s = this.s;
    return !s.paused && !s.dir.inCutscene && !s.dlg.active && !s.minigameActive && s.hud.visible && !anyLayerOpen() && !document.body.classList.contains('wtr-photo');
  }

  private typing(e: Event) {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  }

  // ------------------------------------------------------------------ input
  private onKeyDown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || this.typing(e)) return;
    const w = this.wheel;
    if (w.isOpen) {
      const stop = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      const digit = /^(?:Digit|Numpad)([1-8])$/.exec(e.code);
      if (digit) {
        stop();
        w.select(Number(digit[1]) - 1, true);
        w.commit();
      } else if (e.code === 'Escape') {
        stop();
        w.close();
      } else if ((e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') && w.mode === 'sticky') {
        stop();
        w.sel >= 0 ? w.commit() : w.close();
      } else if (e.code === 'KeyB' && !e.repeat) {
        stop();
        if (w.mode === 'sticky') w.close();
      }
      return;
    }
    if (this.chat.isOpen && (e.code === 'Escape' || (e.code === 'KeyT' && !e.repeat))) {
      // the chat is open but the text box isn't focused (phrases only, or a chip was clicked): close it, don't pause
      e.preventDefault();
      e.stopImmediatePropagation();
      this.chat.close('cancel');
      if (e.code === 'KeyT' && this.free) this.s.lock(); // browsers refuse to recapture the mouse on Esc
      return;
    }
    if (e.repeat) return;
    if (e.code === 'KeyB') {
      if (this.openWheel('key')) e.preventDefault();
    } else if (e.code === 'KeyT') {
      if (!this.free || this.chat.isOpen) return;
      e.preventDefault();
      if (!prefs.classChat) return this.chat.note('Class chat is hidden on this device. Turn it on in Settings → Game.');
      this.chat.open();
    }
  }

  private onKeyUp(e: KeyboardEvent) {
    const w = this.wheel;
    if (e.code !== 'KeyB' || !w.isOpen || w.mode !== 'hold' || (w.source !== 'key' && w.source !== 'mouse')) return;
    if (w.sel >= 0) w.commit();
    else if (performance.now() - this.bDownAt < 280) {
      // a tap: keep it open to click or press 1–8
      w.mode = 'sticky';
      w.select(-1, true);
    } else w.close();
  }

  private onMouseDown(e: MouseEvent) {
    const w = this.wheel;
    if (!w.isOpen || !input.pointerLocked) return;
    // the click belongs to the wheel, not to the world (no "interact")
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.button === 0 && w.sel >= 0) w.commit();
    else w.close();
  }

  private openWheel(src: 'key' | 'pad' | 'touch'): boolean {
    if (!this.free || this.chat.isOpen || this.wheel.isOpen) return false;
    if (!this.link.state.emotes) {
      this.chat.note('Emotes are off for this class.');
      return true;
    }
    this.bDownAt = performance.now();
    this.keys?.classList.add('used');
    const source = src === 'key' && !input.pointerLocked ? 'mouse' : src;
    this.wheel.show(prefs.pressOnce || src === 'touch' ? 'sticky' : 'hold', source);
    return true;
  }

  private sendEmote(e: EmoteId) {
    const why = this.link.emote(e);
    if (why) return this.chat.note(refusal(why));
    softSfx('ui_confirm', 0.3, 0);
  }

  // ------------------------------------------------------------------ the class
  private lanternPos(id: string): THREE.Vector3 | null {
    try {
      const p = lanterns()?.lightOf?.(id);
      return p ? this.tmp.copy(p) : null;
    } catch {
      return null;
    }
  }
  private headPos(): THREE.Vector3 {
    return this.s.player.headPos(this.tmp2);
  }

  private onLink(e: LinkEvent) {
    const s = this.s;
    if (e.k === 'emote') {
      const hex = BLOOM_INFO[e.b]?.hex ?? 0xf3c477;
      if (e.mine) {
        this.bubbles.emote(e.id, e.e, e.b);
        if (this.free) s.world.burst('pollen', this.headPos().clone().add(new THREE.Vector3(0, 0.5, 0)), 14, hex);
        return;
      }
      const at = this.lanternPos(e.id);
      if (!at) return; // not around you: emotes are for the people nearby
      this.bubbles.emote(e.id, e.e, e.b, e.n);
      try {
        lanterns()?.pulse?.(e.id);
      } catch {
        /* ignore */
      }
      if (this.free) {
        s.world.burst('pollen', at.clone(), 12, hex);
        softSfx('sparkle', 0.2, 600);
      }
    } else if (e.k === 'line') this.onLine(e.line);
    else if (e.k === 'remove') {
      const l = this.said.get(e.key);
      if (l) this.bubbles.unsay(l.id, l.m);
    } else if (e.k === 'state') {
      if (!e.s.emotes && this.wheel.isOpen) this.wheel.close();
    }
  }

  private onLine(l: ChatLine) {
    if (!prefs.classChat || !prefs.classBubbles) return;
    this.said.set(l.key, { id: l.id, m: l.m });
    if (this.said.size > 80) this.said.delete(this.said.keys().next().value!);
    if (l.mine) this.bubbles.say(l.id, l.m, l.b);
    else if (this.lanternPos(l.id)) this.bubbles.say(l.id, l.m, l.b, l.n);
  }

  // ------------------------------------------------------------------ frame
  private update() {
    if (this.disposed) return;
    const s = this.s;
    if (s.disposed) return;
    const free = this.free;
    if (free !== this.lastFree) {
      this.lastFree = free;
      this.chat.setVisible(free);
      this.tbtns?.classList.toggle('ws-hidden', !free);
      this.keys?.classList.toggle('ws-hidden', !free);
    }
    if (!free && this.wheel.isOpen) this.wheel.close();
    this.pad();
    // touch: the thumb stick steps aside while the chat or the wheel is open
    if (input.isTouch) document.body.classList.toggle('ws-busy', this.chat.isOpen || this.wheel.isOpen);
    const myId = this.c.id;
    this.bubbles.update(
      s.space.camera,
      (id) => {
        if (id === myId) return this.headPos().add(this.tmp.set(0, 0.42, 0));
        const p = this.lanternPos(id);
        // where the lantern's name tag stands; liftPx clears the tag itself
        return p ? p.add(this.tmp2.set(0, 0.55, 0)) : null;
      },
      free,
    );
  }

  /** D-pad up holds the wheel; the right stick points */
  private pad() {
    const pads = navigator.getGamepads?.() ?? [];
    let up = false,
      rx = 0,
      ry = 0;
    for (const p of pads) {
      if (!p) continue;
      if (p.buttons[12]?.pressed) up = true;
      const ax = p.axes[2] ?? 0,
        ay = p.axes[3] ?? 0;
      if (Math.hypot(ax, ay) > Math.hypot(rx, ry)) (rx = ax), (ry = ay);
    }
    const w = this.wheel;
    if (up && !this.padHeld) {
      this.padHeld = true;
      this.openWheel('pad');
    } else if (!up && this.padHeld) {
      this.padHeld = false;
      if (w.isOpen && w.source === 'pad') w.sel >= 0 ? w.commit() : w.close();
    }
    // the last direction stays picked when the stick springs back
    if (w.isOpen && w.source === 'pad' && Math.hypot(rx, ry) > 0.45) w.aim(rx * 100, ry * 100);
  }

  // ------------------------------------------------------------------ touch + hints
  private touchButtons() {
    const emo = h('button.ws-tbtn.ui-interactive', { type: 'button', 'aria-label': 'Emotes', html: icon('emotes') });
    const chat = h('button.ws-tbtn.ui-interactive', { type: 'button', 'aria-label': 'Class chat', html: icon('chat') });
    emo.addEventListener('click', () => (this.wheel.isOpen ? this.wheel.close() : this.openWheel('touch')));
    chat.addEventListener('click', () => {
      if (!prefs.classChat) return this.chat.note('Class chat is hidden on this device. Turn it on in Settings → Game.');
      this.chat.isOpen ? this.chat.close('cancel') : this.chat.open();
    });
    this.tbtns = h('div.ws-tbtns', emo, chat);
    this.root.appendChild(this.tbtns);
  }

  private keysHint() {
    if (keysHintShown) return;
    keysHintShown = true;
    const pad = document.documentElement.classList.contains('wtr-pad');
    this.keys = h(
      'div.ws-keys',
      pad ? h('span', h('span.key', 'D-pad ↑'), ' Emotes') : h('span', h('span.key', 'B'), ' Emotes'),
      h('span', h('span.key', 'T'), ' Class chat'),
    );
    this.chat.el.appendChild(this.keys);
    requestAnimationFrame(() => this.keys?.classList.add('in'));
    setTimeout(() => this.keys?.classList.add('used'), 16000);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.chat.isOpen) this.chat.close('cancel');
    this.offs.forEach((f) => f());
    this.offs = [];
    this.wheel.dispose();
    this.chat.dispose();
    this.bubbles.dispose();
    this.world.remove();
    this.root.remove();
    document.body.classList.remove('ws-busy');
  }
}

// ================================================================================================ lobby + waiting room
class RoomView {
  private root: HTMLElement;
  private chat: ChatView;
  private stream: Stream;
  private off: () => void;

  constructor(
    private link: SocialLink,
    c: TogetherClient,
  ) {
    this.root = h('div.ws-room', { style: `--bc:${BLOOM_INFO[c.bloom].css}` });
    document.body.appendChild(this.root);
    this.stream = new Stream(this.root, '.room');
    this.chat = new ChatView(this.root, link, {
      kind: 'panel',
      touch: input.isTouch,
      emotes: true,
      onEmote: (e) => link.emote(e),
      onIncoming: () => softSfx('ui_hover', 0.3, 350),
    });
    this.chat.setSuppressed(!prefs.classChat);
    this.off = link.events.on((e) => {
      if (e.k === 'emote') {
        this.stream.emote(e.e, e.b, e.n, e.mine);
        if (!e.mine) softSfx('sparkle', 0.16, 700);
      }
    });
    this.sync();
    requestAnimationFrame(() => this.root.classList.add('in'));
  }

  sync() {
    const revealing = !!document.querySelector('.tg-join.revealing');
    const narrow = window.innerWidth < 1180;
    this.root.classList.toggle('revealing', revealing);
    this.root.classList.toggle('narrow', narrow);
    this.chat.setSheet(revealing || narrow);
  }

  dispose() {
    this.off();
    this.chat.dispose();
    this.stream.dispose();
    this.root.remove();
  }
}
