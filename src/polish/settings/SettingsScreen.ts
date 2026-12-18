// SETTINGS: tabbed options screen (Graphics · Audio · Accessibility · Controls · Game).
// Works as a routed screen (from the main menu) and as an overlay (from the story's pause menu via
// src/ui/overlayScreens.ts), with the same params as before: { back?, backParams?, onBack? }.
//
// Every row can be driven by mouse, keyboard (↑↓ choose · ←→ change · Enter toggle · Q/E or [ ] tabs)
// and gamepad (via gamepadNav, which sends the same keys). The right-hand pane explains the focused
// option and shows a live preview where it helps (subtitles, colour filters, brightness, fonts).
import type { Screen, ScreenId } from '../../app';
import { audio } from '../../audio';
import { getEngine } from '../../core/engine';
import { input } from '../../core/input';
import { PRESETS, type QualityLevel } from '../../core/quality';
import { DEFAULT_SETTINGS, save, setSetting, type Settings } from '../../core/save';
import { h } from '../../ui/dom';
import { toggleFps } from '../../ui/fps';
import { pageShell } from '../../ui/screens/shell';
import { ensureFilterSvg } from '../a11y';
import { effective, GFX_KEYS, gpuLabel, hasOverrides, recommendedQuality } from '../graphics';
import { currentVoice, onVoicesChanged, testVoice, ttsSupported, voices } from '../narrator';
import { listPads, padName } from '../padPlay';
import { DEFAULT_PREFS, prefs, resetPrefs, setGfx, setPref, type GfxKey } from '../prefs';
import { beat, clearRumble, rumbleSupported } from '../rumble';
import { RINGS } from '../rings/data';
import { rings } from '../rings/rings';
import { action, impact, segmented, select, slider, toggle, type Control, type SegOption } from '../ui/kit';
import { allMgVersion, MG_LIST, mgVersion, resetMgVersions, setAllMgVersions, setMgVersion, type MgId, type MgVersion } from '../../minigames/prefs';
import { isRealHover, markKeyNav } from '../ui/pointer';
import { controlsReference } from '../help';

interface Detail {
  title: string;
  body: string | string[];
  impact?: 0 | 1 | 2 | 3;
  preview?: () => HTMLElement;
}
type Row =
  | { kind: 'section'; label: string }
  | { kind: 'row'; id: string; label: string; hint?: string | (() => string); control: Control; detail?: () => Detail; when?: () => boolean };

interface Tab {
  id: string;
  label: string;
  intro: Detail;
  rows: () => Row[];
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

export default class SettingsScreen implements Screen {
  private dispose?: () => void;
  private tabs: Tab[] = [];
  private tabIdx = 0;
  private rows: Row[] = [];
  private focusables: { row: Extract<Row, { kind: 'row' }>; el: HTMLElement }[] = [];
  private focus = -1;
  private tabsEl!: HTMLElement;
  private indEl!: HTMLElement;
  private listEl!: HTMLElement;
  private detailEl!: HTMLElement;
  private bodyEl!: HTMLElement;
  private modalHost!: HTMLElement;
  private offVoices: (() => void) | null = null;
  private gpTimer: number | undefined;

  mount(root: HTMLElement, params?: { back?: ScreenId; backParams?: Record<string, any>; onBack?: () => void; tab?: string }) {
    ensureFilterSvg();
    this.tabs = this.buildTabs();
    const start = this.tabs.findIndex((t) => t.id === params?.tab);
    this.tabIdx = start >= 0 ? start : 0;

    this.indEl = h('div.wp-tab-ind');
    this.tabsEl = h('div.wp-tabs', { role: 'tablist' },
      ...this.tabs.map((t, i) => h('button.wp-tab', { type: 'button', role: 'tab', onclick: () => this.setTab(i) }, t.label)),
      this.indEl,
    );
    this.listEl = h('div.wp-rows');
    this.detailEl = h('div.wp-detail');
    this.bodyEl = h('div.wp-set-body', this.listEl, this.detailEl);
    this.modalHost = h('div.wp-modal-host');

    const shell = pageShell(
      { title: 'Settings', kicker: 'Options', back: params?.back ?? 'menu', backParams: params?.backParams, onBack: params?.onBack },
      h('div.wp-set',
        this.tabsEl,
        this.bodyEl,
        h('div.wp-set-foot',
          h('span', h('span.key', 'Q'), h('span.key', 'E'), ' tabs  ·  ', h('span.key', '↑'), h('span.key', '↓'), ' choose  ·  ', h('span.key', '←'), h('span.key', '→'), ' change'),
          h('button.btn.ghost.wp-mini', { type: 'button', onclick: () => this.resetTab() }, 'Reset this tab'),
        ),
        this.modalHost,
      ),
    );
    shell.el.classList.add('wp-settings-page');
    root.appendChild(shell.el);
    window.addEventListener('keydown', this.onKey);
    this.offVoices = onVoicesChanged(() => this.refreshAll());
    // gamepad status refresh
    this.gpTimer = window.setInterval(() => this.refreshGamepad(), 1000);
    this.dispose = () => {
      shell.dispose();
      window.removeEventListener('keydown', this.onKey);
      this.offVoices?.();
      clearInterval(this.gpTimer);
    };
    this.setTab(this.tabIdx, false);
  }

  unmount() {
    this.dispose?.();
  }

  // ------------------------------------------------------------------------------------ tabs

  private setTab(i: number, sound = true) {
    this.tabIdx = (i + this.tabs.length) % this.tabs.length;
    const btns = Array.from(this.tabsEl.querySelectorAll<HTMLElement>('.wp-tab'));
    btns.forEach((b, j) => {
      b.classList.toggle('on', j === this.tabIdx);
      b.setAttribute('aria-selected', String(j === this.tabIdx));
    });
    const b = btns[this.tabIdx];
    requestAnimationFrame(() => {
      this.indEl.style.left = `${b.offsetLeft + 14}px`;
      this.indEl.style.width = `${b.offsetWidth - 28}px`;
    });
    if (sound) audio.sfx('page_turn', { volume: 0.45 });
    this.rows = this.tabs[this.tabIdx].rows();
    this.focus = -1;
    this.renderRows();
    this.listEl.scrollTop = 0;
    this.showDetail(this.tabs[this.tabIdx].intro);
    this.bodyEl.classList.remove('swap');
    void this.bodyEl.offsetWidth;
    this.bodyEl.classList.add('swap');
  }

  private renderRows() {
    this.focusables = [];
    const els: HTMLElement[] = [];
    for (const r of this.rows) {
      if (r.kind === 'section') {
        els.push(h('div.wp-sec', r.label));
        continue;
      }
      if (r.when && !r.when()) continue;
      const hint = typeof r.hint === 'function' ? r.hint() : r.hint;
      const el = h('div.wp-row', { 'data-id': r.id },
        h('div.wp-row-l', h('label', r.label), hint ? h('small', hint) : null),
        h('div.wp-row-c', r.control.el),
      );
      const idx = this.focusables.length;
      el.addEventListener('mouseenter', (e) => isRealHover(e) && this.setFocus(idx, false));
      el.addEventListener('focusin', () => this.setFocus(idx, false));
      this.focusables.push({ row: r, el });
      els.push(el);
    }
    this.listEl.replaceChildren(...els);
  }

  private setFocus(i: number, scroll = true) {
    if (!this.focusables.length) return;
    const n = Math.max(0, Math.min(this.focusables.length - 1, i));
    if (n === this.focus) return;
    this.focus = n;
    this.focusables.forEach((f, j) => f.el.classList.toggle('focus', j === n));
    const f = this.focusables[n];
    if (scroll) f.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    this.showDetail(f.row.detail?.() ?? { title: f.row.label, body: (typeof f.row.hint === 'function' ? f.row.hint() : f.row.hint) ?? '' });
  }

  private showDetail(d: Detail) {
    const body = Array.isArray(d.body) ? d.body : [d.body];
    const parts: (HTMLElement | null)[] = [
      h('h4', d.title),
      ...body.filter(Boolean).map((p) => h('p', p)),
      d.impact !== undefined ? impact(d.impact) : null,
      d.preview ? h('div.wp-prev', d.preview()) : null,
    ];
    this.detailEl.replaceChildren(...parts.filter((x): x is HTMLElement => !!x));
  }

  private refreshAll() {
    for (const f of this.focusables) f.row.control.refresh?.();
    // hints may depend on other values (e.g. "Custom" preset)
    for (const f of this.focusables) {
      const hint = typeof f.row.hint === 'function' ? f.row.hint() : f.row.hint;
      const sm = f.el.querySelector('.wp-row-l small');
      if (sm && hint) sm.textContent = hint;
    }
    const f = this.focusables[this.focus];
    if (f?.row.detail) this.showDetail(f.row.detail());
  }

  private onKey = (e: KeyboardEvent) => {
    if (this.modalHost.childElementCount) return;
    if (document.querySelector('.mg-root, .m2-root, .lp-root, .l2-root')) return; // a mini game is being tried from here
    const t = e.target as HTMLElement | null;
    if (t?.tagName === 'SELECT' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return;
    const k = e.key;
    if (k === 'q' || k === 'Q' || k === '[' || k === 'PageUp') {
      this.setTab(this.tabIdx - 1);
    } else if (k === 'e' || k === 'E' || k === ']' || k === 'PageDown') {
      this.setTab(this.tabIdx + 1);
    } else if (k === 'ArrowDown') {
      e.preventDefault();
      markKeyNav();
      this.setFocus(this.focus < 0 ? 0 : this.focus + 1);
      audio.sfx('ui_hover', { volume: 0.3 });
    } else if (k === 'ArrowUp') {
      e.preventDefault();
      markKeyNav();
      this.setFocus(this.focus < 0 ? 0 : this.focus - 1);
      audio.sfx('ui_hover', { volume: 0.3 });
    } else if (k === 'ArrowLeft' || k === 'ArrowRight') {
      const f = this.focusables[this.focus];
      if (!f) return;
      e.preventDefault();
      if (k === 'ArrowLeft') f.row.control.left?.();
      else f.row.control.right?.();
      this.refreshAll();
    } else if (k === 'Enter' || k === ' ') {
      const f = this.focusables[this.focus];
      if (!f) return;
      if (t && (t.tagName === 'BUTTON' || t.tagName === 'SELECT') && f.el.contains(t)) return; // native activation
      e.preventDefault();
      (f.row.control.activate ?? f.row.control.right)?.();
      this.refreshAll();
    } else return;
  };

  // ------------------------------------------------------------------------------------ modal

  private confirm(title: string, body: string, yes: string, onYes: () => void) {
    const close = () => this.modalHost.replaceChildren();
    const card = h('div.wp-modal.panel',
      h('h4', title),
      h('p', body),
      h('div.wp-modal-btns',
        h('button.btn.ghost', { type: 'button', onclick: () => { audio.sfx('ui_back'); close(); } }, 'Cancel'),
        h('button.btn.primary', { type: 'button', onclick: () => { audio.sfx('ui_confirm'); close(); onYes(); } }, yes),
      ),
    );
    const onKey = (e: KeyboardEvent) => {
      if (!this.modalHost.contains(card)) return window.removeEventListener('keydown', onKey, true);
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        close();
        window.removeEventListener('keydown', onKey, true);
      }
    };
    window.addEventListener('keydown', onKey, true);
    this.modalHost.replaceChildren(h('div.wp-modal-back', card));
    setTimeout(() => (card.querySelector('.btn.ghost') as HTMLElement | null)?.focus(), 30);
  }

  private resetTab() {
    const tab = this.tabs[this.tabIdx];
    const run = () => {
      switch (tab.id) {
        case 'graphics':
          resetPrefs(['gfx', 'renderScale', 'adaptiveRes', 'filmGrain', 'brightness']);
          getEngine().setQuality(recommendedQuality());
          setSetting('showFps', DEFAULT_SETTINGS.showFps);
          toggleFps();
          break;
        case 'audio':
          (['masterVolume', 'musicVolume', 'sfxVolume'] as (keyof Settings)[]).forEach((k) => setSetting(k, DEFAULT_SETTINGS[k] as never));
          applyVolumes();
          resetPrefs(['narrate', 'narrateDialogue', 'narrateChoices', 'voiceURI', 'voiceRate', 'voiceVolume', 'muteInBackground']);
          break;
        case 'access':
          setSetting('subtitles', DEFAULT_SETTINGS.subtitles);
          setSetting('reduceMotion', DEFAULT_SETTINGS.reduceMotion);
          resetPrefs(['subSize', 'subBg', 'readableFont', 'textScale', 'colorFilter', 'colorStrength', 'highContrast', 'ringToasts', 'autoAdvance', 'autoPace', 'pressOnce']);
          break;
        case 'controls':
          setSetting('mouseSensitivity', DEFAULT_SETTINGS.mouseSensitivity);
          setSetting('invertY', DEFAULT_SETTINGS.invertY);
          input.mouseSensitivity = 0.0022 * save.settings.mouseSensitivity;
          input.invertY = save.settings.invertY;
          resetPrefs(['rumble', 'padLook', 'padSprint']);
          break;
        default:
          return;
      }
      this.setTab(this.tabIdx, false);
    };
    if (tab.id === 'game') return;
    this.confirm(`Reset ${tab.label}?`, `Every ${tab.label.toLowerCase()} option goes back to its default.`, 'Reset', run);
  }

  private refreshGamepad() {
    const f = this.focusables.find((x) => x.row.id === 'gamepad');
    if (!f) return;
    f.row.control.refresh?.();
    // the line under the label and the detail panel say whether a pad was found, so keep them in step
    const hint = typeof f.row.hint === 'function' ? f.row.hint() : f.row.hint;
    const sm = f.el.querySelector('.wp-row-l small');
    if (!sm || !hint || sm.textContent === hint) return;
    sm.textContent = hint;
    if (this.focusables[this.focus] === f && f.row.detail) this.showDetail(f.row.detail());
  }

  // ------------------------------------------------------------------------------------ content

  private buildTabs(): Tab[] {
    return [
      { id: 'graphics', label: 'Graphics', intro: { title: 'Graphics', body: [`Detected graphics: ${gpuLabel()}.`, `Recommended preset for this device: ${cap(recommendedQuality())}. If the forest stutters on a school laptop, try Low or lower the render scale.`] }, rows: () => this.graphicsRows() },
      { id: 'audio', label: 'Audio', intro: { title: 'Audio', body: ['The story is scored with procedural music and sound, and the opening is cut to a song. Headphones are recommended.'] }, rows: () => this.audioRows() },
      { id: 'access', label: 'Accessibility', intro: { title: 'Accessibility', body: ['Make the story easier to read, see and follow. Changes apply immediately, including in the middle of a chapter.'] }, rows: () => this.accessRows() },
      { id: 'controls', label: 'Controls', intro: { title: 'Controls', body: ['Keyboard and mouse, touch, and controllers are all supported.'], preview: () => controlsReference() }, rows: () => this.controlRows() },
      { id: 'game', label: 'Game', intro: { title: 'Your Game', body: ['Progress is saved on this device at the start of every chapter.'] , preview: () => this.progressCard() }, rows: () => this.gameRows() },
    ];
  }

  private graphicsRows(): Row[] {
    const engine = getEngine();
    const levels = Object.keys(PRESETS) as QualityLevel[];
    const fx = (key: GfxKey, label: string, d: Detail): Row => ({
      kind: 'row', id: key, label,
      control: toggle(() => effective(key), (v) => { setGfx(key, v === (PRESETS[engine.quality.level] as any)[key] ? null : v); this.refreshAll(); }),
      detail: () => d,
    });
    return [
      { kind: 'section', label: 'Quality' },
      {
        kind: 'row', id: 'quality', label: 'Preset',
        hint: () => (hasOverrides() ? 'Custom: individual options changed' : `Recommended: ${cap(recommendedQuality())}`),
        control: segmented(levels.map((l) => ({ value: l, label: cap(l) })), () => engine.quality.level, (v) => {
          setPref('gfx', {});
          engine.setQuality(v as QualityLevel);
          this.refreshAll();
        }),
        detail: () => ({ title: 'Quality preset', body: ['Presets balance beauty and speed. Low suits older laptops, Medium suits most Intel Iris Xe laptops, and High or Ultra suit gaming graphics cards.', 'Choosing a preset resets the individual effects below.'], preview: () => presetTable(engine.quality.level) }),
      },
      {
        kind: 'row', id: 'renderScale', label: 'Render scale',
        control: slider({ min: 0.5, max: 1, step: 0.05, get: () => prefs.renderScale, set: (v) => setPref('renderScale', v), format: pct }),
        detail: () => ({ title: 'Render scale', body: ['Draws the 3D world at a lower resolution and scales it up. This is the single biggest speed boost on slow machines; the interface stays sharp.'], impact: 3 }),
      },
      {
        kind: 'row', id: 'adaptive', label: 'Adaptive resolution',
        control: toggle(() => prefs.adaptiveRes, (v) => setPref('adaptiveRes', v)),
        detail: () => ({ title: 'Adaptive resolution', body: ['Lowers the resolution for a moment when the frame rate drops below about 32 fps, then raises it again when there is headroom. Keeps the story smooth during big moments.'] }),
      },
      {
        kind: 'row', id: 'brightness', label: 'Brightness',
        control: slider({ min: 0, max: 10, step: 1, get: () => prefs.brightness, set: (v) => setPref('brightness', v), format: (v) => (v === 5 ? 'Default' : `${v > 5 ? '+' : ''}${v - 5}`) }),
        detail: () => ({ title: 'Brightness', body: ['Adjust until the left emblem is barely visible. Useful on dim projectors and bright classrooms. Only the 3D world changes; text stays the same.'], preview: () => brightnessPreview() }),
      },
      { kind: 'section', label: 'Effects' },
      fx('shadows', 'Shadows', { title: 'Shadows', body: ['Soft sun shadows from the sequoias, platforms, huts and people.'], impact: 3 }),
      fx('godRays', 'Light shafts', { title: 'Light shafts', body: ['Beams of sunlight through the canopy at dawn and dusk.'], impact: 2 }),
      fx('dof', 'Depth of field', { title: 'Depth of field', body: ['Blurs the background in close-ups and cutscenes, like a camera lens.'], impact: 2 }),
      fx('bloom', 'Bloom', { title: 'Bloom', body: ['The glow around bright light: moss, lanterns, the sun and the silver flowers. Much of the bio-punk look comes from it.'], impact: 1 }),
      fx('smaa', 'Anti-aliasing', { title: 'Anti-aliasing', body: ['Smooths jagged edges on branches, railings and rooftops.'], impact: 1 }),
      fx('chromatic', 'Chromatic aberration', { title: 'Chromatic aberration', body: ['Colour fringing at the edges of the screen, used when your heart races and when tungsten spreads. Turn it off if it strains your eyes.'], impact: 1 }),
      {
        kind: 'row', id: 'grain', label: 'Film grain',
        control: toggle(() => prefs.filmGrain, (v) => setPref('filmGrain', v)),
        detail: () => ({ title: 'Film grain', body: ['A faint, moving grain over the image, like film.'], impact: 0 }),
      },
      { kind: 'section', label: 'Display' },
      {
        kind: 'row', id: 'fps', label: 'Show frame rate',
        control: toggle(() => save.settings.showFps, (v) => { setSetting('showFps', v); toggleFps(); }),
        detail: () => ({ title: 'Show frame rate', body: ['Shows frames per second, draw calls and the current resolution in the corner. Aim for 40 to 60 fps.'] }),
      },
    ];
  }

  private audioRows(): Row[] {
    const vol = (key: 'masterVolume' | 'musicVolume' | 'sfxVolume', label: string, body: string, test: boolean): Row => ({
      kind: 'row', id: key, label,
      control: slider({ min: 0, max: 1, step: 0.05, get: () => save.settings[key], set: (v) => { setSetting(key, v); applyVolumes(); }, format: pct, commit: () => test && audio.sfx('ui_confirm', { volume: 0.8 }) }),
      detail: () => ({ title: label, body }),
    });
    const voiceOpts = () => {
      const vs = voices();
      if (!vs.length) return [{ value: '', label: ttsSupported ? 'Loading voices…' : 'Not supported in this browser' }];
      return vs.map((v) => ({ value: v.voiceURI, label: `${v.name.replace(/^Microsoft |^Google /, '').replace(/ - English.*$| Online \(Natural\)/, (m) => (m.includes('Natural') ? ' (natural)' : ''))} · ${v.lang}` }));
    };
    const ttsBody = ttsSupported
      ? 'Reads the narration and dialogue aloud with the voices built into your device. Nothing is downloaded or sent anywhere. Characters get their own pitch, so you can tell the Elder from a child.'
      : 'Your browser does not support speech synthesis. Try Chrome or Edge.';
    return [
      { kind: 'section', label: 'Volume' },
      vol('masterVolume', 'Master volume', 'Everything at once.', true),
      vol('musicVolume', 'Music', 'The score, and the song in the opening and the credits.', false),
      vol('sfxVolume', 'Sound effects', 'Footsteps, the heartbeat, the forest, the tree.', true),
      {
        kind: 'row', id: 'muteBg', label: 'Mute in background',
        control: toggle(() => prefs.muteInBackground, (v) => { setPref('muteInBackground', v); }),
        detail: () => ({ title: 'Mute in background', body: ['Silences the game when you switch to another tab or window. Leave this off when presenting from slides.'] }),
      },
      { kind: 'section', label: 'Read aloud' },
      {
        kind: 'row', id: 'narrate', label: 'Read narration aloud',
        hint: ttsSupported ? undefined : 'Not supported in this browser',
        control: toggle(() => prefs.narrate, (v) => { setPref('narrate', v); if (v) testVoice(); }),
        detail: () => ({ title: 'Read aloud', body: ttsBody }),
      },
      {
        kind: 'row', id: 'narrateDialogue', label: 'Read dialogue too', when: () => ttsSupported,
        control: toggle(() => prefs.narrateDialogue, (v) => setPref('narrateDialogue', v)),
        detail: () => ({ title: 'Read dialogue', body: 'Also read what the villagers and the Elder say, not only the narration.' }),
      },
      {
        kind: 'row', id: 'narrateChoices', label: 'Read choices', when: () => ttsSupported,
        control: toggle(() => prefs.narrateChoices, (v) => setPref('narrateChoices', v)),
        detail: () => ({ title: 'Read choices', body: 'Reads your options aloud when you have to decide. Press 1, 2 or 3 to choose.' }),
      },
      {
        kind: 'row', id: 'voice', label: 'Voice', when: () => ttsSupported,
        control: select(voiceOpts, () => currentVoice()?.voiceURI ?? '', (v) => { setPref('voiceURI', v); testVoice(); }),
        detail: () => ({ title: 'Voice', body: ['Voices marked “natural” sound the most human (Edge has the best ones on Windows; Chrome adds Google voices when online).', `Current: ${currentVoice()?.name ?? 'none'}`] }),
      },
      {
        kind: 'row', id: 'rate', label: 'Reading speed', when: () => ttsSupported,
        control: slider({ min: 0.7, max: 1.4, step: 0.05, get: () => prefs.voiceRate, set: (v) => setPref('voiceRate', v), format: (v) => `${v.toFixed(2)}×`, commit: () => testVoice() }),
        detail: () => ({ title: 'Reading speed', body: 'How fast lines are read.' }),
      },
      {
        kind: 'row', id: 'voiceVol', label: 'Voice volume', when: () => ttsSupported,
        control: slider({ min: 0.2, max: 1, step: 0.05, get: () => prefs.voiceVolume, set: (v) => setPref('voiceVolume', v), format: pct, commit: () => testVoice() }),
        detail: () => ({ title: 'Voice volume', body: 'Music and ambience dip automatically while a line is read.' }),
      },
      {
        kind: 'row', id: 'testVoice', label: 'Test the voice', when: () => ttsSupported,
        control: action('Play sample', () => testVoice()),
        detail: () => ({ title: 'Test the voice', body: '“The morning light arrived before the sun.”' }),
      },
    ];
  }

  private accessRows(): Row[] {
    return [
      { kind: 'section', label: 'Subtitles' },
      {
        kind: 'row', id: 'subtitles', label: 'Dialogue subtitles', hint: 'Narration is always shown',
        control: toggle(() => save.settings.subtitles, (v) => setSetting('subtitles', v)),
        detail: () => ({ title: 'Dialogue subtitles', body: 'Shows spoken lines in cutscenes. The narrator’s lines are always on screen.', preview: () => subtitlePreview() }),
      },
      {
        kind: 'row', id: 'subSize', label: 'Text size',
        control: segmented([{ value: 's', label: 'S' }, { value: 'm', label: 'M' }, { value: 'l', label: 'L' }, { value: 'xl', label: 'XL' }], () => prefs.subSize, (v) => { setPref('subSize', v as any); this.refreshAll(); }),
        detail: () => ({ title: 'Subtitle size', body: 'Larger text is easier to read from the back of a classroom.', preview: () => subtitlePreview() }),
      },
      {
        kind: 'row', id: 'subBg', label: 'Background',
        control: segmented([{ value: 'none', label: 'None' }, { value: 'soft', label: 'Soft' }, { value: 'solid', label: 'Solid' }], () => prefs.subBg, (v) => { setPref('subBg', v as any); this.refreshAll(); }),
        detail: () => ({ title: 'Subtitle background', body: 'A box behind subtitles keeps them readable over bright skies and glowing moss.', preview: () => subtitlePreview() }),
      },
      { kind: 'section', label: 'Reading' },
      {
        kind: 'row', id: 'autoAdvance', label: 'Auto-advance dialogue', hint: 'Lines move on by themselves',
        control: toggle(() => prefs.autoAdvance, (v) => { setPref('autoAdvance', v); this.refreshAll(); }),
        detail: () => ({
          title: 'Auto-advance dialogue',
          body: ['Each line moves on by itself once you have had time to read it. With Read aloud on, it waits for the voice to finish.', 'Choices always wait for you. Pressing E, Space or clicking still moves on straight away.', 'Handy for presenting: the story plays while you talk.'],
        }),
      },
      {
        kind: 'row', id: 'autoPace', label: 'Reading pace', hint: () => (prefs.autoAdvance ? '' : 'Used when auto-advance is on'),
        control: segmented([{ value: 'slow', label: 'Slow' }, { value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Fast' }], () => prefs.autoPace, (v) => setPref('autoPace', v as any)),
        detail: () => ({ title: 'Reading pace', body: 'How long auto-advance waits on each line, based on its length. A ten-word line waits about 5.5 seconds on Slow, 4 on Normal and 2.5 on Fast.' }),
      },
      { kind: 'section', label: 'Text & colour' },
      {
        kind: 'row', id: 'readable', label: 'Readable font',
        control: toggle(() => prefs.readableFont, (v) => { setPref('readableFont', v); this.refreshAll(); }),
        detail: () => ({ title: 'Readable font', body: 'Swaps the story font for Atkinson Hyperlegible, designed for low-vision readers, with letters that are hard to confuse.', preview: () => fontPreview() }),
      },
      {
        kind: 'row', id: 'textScale', label: 'Interface text size',
        control: slider({ min: 0.9, max: 1.3, step: 0.05, get: () => prefs.textScale, set: (v) => setPref('textScale', v), format: pct }),
        detail: () => ({ title: 'Interface text size', body: 'Scales menus, objectives, prompts and the Codex.' }),
      },
      {
        kind: 'row', id: 'contrast', label: 'Stronger contrast',
        control: toggle(() => prefs.highContrast, (v) => setPref('highContrast', v)),
        detail: () => ({ title: 'Stronger contrast', body: 'Darker panels, brighter secondary text and heavier text shadows.' }),
      },
      {
        kind: 'row', id: 'colorFilter', label: 'Colour vision',
        control: segmented([{ value: 'off', label: 'Off' }, { value: 'protan', label: 'Protan' }, { value: 'deutan', label: 'Deutan' }, { value: 'tritan', label: 'Tritan' }], () => prefs.colorFilter, (v) => { setPref('colorFilter', v as any); this.refreshAll(); }),
        detail: () => ({ title: 'Colour vision', body: ['Recolours the world so the violet, red and blue blooms, the silver tungsten and the moss stay distinct.', 'Protan: red-weak. Deutan: green-weak (most common). Tritan: blue-weak.'], preview: () => colourPreview() }),
      },
      {
        kind: 'row', id: 'colorStrength', label: 'Filter strength', when: () => prefs.colorFilter !== 'off',
        control: slider({ min: 0.2, max: 1, step: 0.05, get: () => prefs.colorStrength, set: (v) => setPref('colorStrength', v), format: pct }),
        detail: () => ({ title: 'Filter strength', body: 'How strongly colours are shifted.', preview: () => colourPreview() }),
      },
      { kind: 'section', label: 'Comfort' },
      {
        kind: 'row', id: 'reduceMotion', label: 'Reduce motion', hint: 'Less camera shake and fewer flashes',
        control: toggle(() => save.settings.reduceMotion, (v) => setSetting('reduceMotion', v)),
        detail: () => ({ title: 'Reduce motion', body: 'Softens camera shake, cuts the brightest flashes and calms the title animations. Recommended if you get motion sick.' }),
      },
      {
        kind: 'row', id: 'pressOnce', label: 'Press once instead of holding',
        control: toggle(() => prefs.pressOnce, (v) => setPref('pressOnce', v)),
        detail: () => ({ title: 'Press once instead of holding', body: ['Sprinting and “hold” actions, such as prying open the old door, start with one press and stop with another. Works with the keyboard and a controller.', 'Sprint also stops when you stand still. If your heart races while you are prying the door, press again to let go.'] }),
      },
      {
        kind: 'row', id: 'ringToasts', label: 'Ring pop-ups',
        control: toggle(() => prefs.ringToasts, (v) => setPref('ringToasts', v)),
        detail: () => ({ title: 'Ring pop-ups', body: 'Shows a small notice when you earn a Ring. Rings are still recorded when this is off.' }),
      },
    ];
  }

  private controlRows(): Row[] {
    const gpStatus = () => {
      const pads = listPads();
      return pads.length ? `Connected: ${padName(pads[0])}` : 'No controller detected. Connect one and press any button.';
    };
    const gpEl = h('span.wp-pill');
    const gp: Control = { el: gpEl, refresh: () => { const s = gpStatus(); gpEl.textContent = s.startsWith('Connected') ? 'Connected' : 'Not connected'; gpEl.classList.toggle('ok', s.startsWith('Connected')); } };
    gp.refresh!();
    return [
      { kind: 'section', label: 'Camera' },
      {
        kind: 'row', id: 'sens', label: 'Look sensitivity',
        control: slider({ min: 0.3, max: 2.5, step: 0.05, get: () => save.settings.mouseSensitivity, set: (v) => { setSetting('mouseSensitivity', v); input.mouseSensitivity = 0.0022 * v; }, format: (v) => `${v.toFixed(2)}×` }),
        detail: () => ({ title: 'Look sensitivity', body: 'How fast the camera turns with the mouse or a finger. The controller has its own setting below.' }),
      },
      {
        kind: 'row', id: 'invert', label: 'Invert look up/down',
        control: toggle(() => save.settings.invertY, (v) => { setSetting('invertY', v); input.invertY = v; }),
        detail: () => ({ title: 'Invert look', body: 'Pushing forward looks down, like a flight stick.' }),
      },
      { kind: 'section', label: 'Controller' },
      {
        kind: 'row', id: 'gamepad', label: 'Gamepad', hint: () => gpStatus(), control: gp,
        detail: () => ({ title: 'Controllers', body: ['Xbox, PlayStation and most USB or Bluetooth controllers work in the story and in every menu.', gpStatus(), listPads().length ? '' : 'Paired but not detected? Turn the controller off and on again, or plug it in with a USB cable. If other games can’t see it either, remove it in Windows Bluetooth settings and pair it again.'], preview: () => controlsReference('pad') }),
      },
      {
        kind: 'row', id: 'rumble', label: 'Vibration', hint: () => (listPads().length && !rumbleSupported() ? 'This browser can’t vibrate this controller' : ''),
        control: segmented([{ value: 'off', label: 'Off' }, { value: 'low', label: 'Low' }, { value: 'full', label: 'Full' }], () => prefs.rumble, (v) => {
          setPref('rumble', v as any);
          clearRumble();
          for (let i = 0; i < 3; i++) beat(96, 0.7, 60 + i * 625, true);
        }),
        detail: () => ({ title: 'Vibration', body: ['Feel the narrator’s heartbeat as it rises, in time with the sound. It goes quiet when the heart does. The ground shaking, hard landings and the caves can be felt too.', 'Choosing a level plays three heartbeats. Works in Chrome and Edge.'] }),
      },
      {
        kind: 'row', id: 'padLook', label: 'Stick look speed',
        control: slider({ min: 0.4, max: 2, step: 0.1, get: () => prefs.padLook, set: (v) => setPref('padLook', v), format: (v) => `${v.toFixed(1)}×` }),
        detail: () => ({ title: 'Stick look speed', body: 'How fast the right stick turns the camera. Small tilts stay slow for careful aiming, and the speed is the same on every screen, whatever its refresh rate.' }),
      },
      {
        kind: 'row', id: 'padSprint', label: 'Sprint',
        control: segmented([{ value: 'click', label: 'Click on / off' }, { value: 'hold', label: 'Hold' }], () => prefs.padSprint, (v) => setPref('padSprint', v as any)),
        detail: () => ({ title: 'Controller sprint', body: 'Click the left stick once to sprint until you stop or click again, or hold it down the whole time.' }),
      },
    ];
  }

  private gameRows(): Row[] {
    return [
      { kind: 'section', label: 'Your journey' },
      {
        kind: 'row', id: 'rings', label: 'Rings', hint: () => `${rings.count()} of ${RINGS.length} earned`,
        control: action('View', () => void import('../rings/RingsScreen').then((m) => m.openRings()).then(() => this.refreshAll())),
        detail: () => ({
          title: 'Rings',
          body: ['A tree keeps a ring for every year it lives. The game keeps one for each thing you have done: chapters reached, choices made, Codex entries found, and time spent in a class grove.', 'Some rings are secret until you earn them.'],
          preview: () => this.progressCard(),
        }),
      },
      {
        kind: 'row', id: 'journal', label: 'Journal', hint: 'Every line you have read, and every choice',
        control: action('Open', () => void import('../journal/JournalScreen').then((m) => m.openJournal()).then(() => this.refreshAll())),
        detail: () => ({
          title: 'Journal',
          body: ['“The Story So Far” keeps every line of the story you have read, chapter by chapter, with the choices you were offered. Hear any line again, copy a chapter for an essay, or turn a line into a quote card for your slides.', '“Your Choices” shows what you did at each moment that mattered, and the ending it led to. In the story, press J.'],
        }),
      },
      {
        kind: 'row', id: 'choiceNotes', label: 'Choice notes',
        control: toggle(() => prefs.choiceNotes, (v) => setPref('choiceNotes', v)),
        detail: () => ({ title: 'Choice notes', body: ['After a choice that matters, a quiet note appears: “The roots will remember that.”', 'Turn it off if you would rather not know which choices count.'] }),
      },
      {
        kind: 'row', id: 'recaps', label: 'Story recaps', hint: '“Previously…” when you come back part-way through',
        control: toggle(() => prefs.recaps, (v) => setPref('recaps', v)),
        detail: () => ({ title: 'Story recaps', body: ['When you continue a saved story or start from a later chapter, a few lines tell you what has happened so far, including the choices you made.', 'You won’t see one when you play straight from one chapter into the next. Press Esc, or B on a controller, to skip it.'] }),
      },
      {
        kind: 'row', id: 'idleTitle', label: 'Idle title screen', hint: 'After a minute on the main menu',
        control: toggle(() => prefs.idleTitle, (v) => setPref('idleTitle', v)),
        detail: () => ({ title: 'Idle title screen', body: 'Leave the main menu alone for a minute and it fades to the title and lines from the story over the forest. Good for a projector while people arrive. Any key brings the menu back.' }),
      },
      {
        kind: 'row', id: 'help', label: 'How to play', hint: 'Tips and every control, any time with F1',
        control: action('Open', () => void import('../help').then((m) => m.openHelp())),
        detail: () => ({ title: 'How to play', body: 'Four short tips for the story, and the full list of keyboard, touch and controller controls.' }),
      },
      { kind: 'section', label: 'Class Mode' },
      {
        kind: 'row', id: 'classChat', label: 'Class chat', hint: 'Messages from your class in Story Together',
        control: toggle(() => prefs.classChat, (v) => setPref('classChat', v)),
        detail: () => ({
          title: 'Class chat',
          body: [
            'In Story Together, your class can talk while everyone plays. Press T to write a message, or pick a quick phrase such as “On my way” or “I’m stuck”. Your teacher can limit chat to quick phrases or turn it off, and can hide any message.',
            'Turn this off to play without seeing the chat. You won’t be able to send messages either. Emotes still work.',
          ],
        }),
      },
      {
        kind: 'row', id: 'classBubbles', label: 'Speech bubbles', hint: 'Show messages above classmates’ lanterns',
        control: toggle(() => prefs.classBubbles, (v) => setPref('classBubbles', v)),
        detail: () => ({ title: 'Speech bubbles', body: 'When a classmate near you says something, it also appears for a few seconds in a bubble above their lantern, and your own messages appear above your head.' }),
      },
      {
        kind: 'row', id: 'classSounds', label: 'Chat and emote sounds',
        control: toggle(() => prefs.classSounds, (v) => setPref('classSounds', v)),
        detail: () => ({ title: 'Chat and emote sounds', body: 'A soft sound when a message or an emote arrives. Emotes are the eight reactions on the wheel: hold B, or D-pad up on a controller, and point at one.' }),
      },
      ...this.minigameRows(),
      { kind: 'section', label: 'Reset' },
      {
        kind: 'row', id: 'resetSettings', label: 'Reset all settings',
        control: action('Reset', () => this.confirm('Reset all settings?', 'Graphics, audio, accessibility and controls go back to their defaults. Your progress is kept.', 'Reset settings', () => {
          for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) setSetting(k, DEFAULT_SETTINGS[k] as never);
          applyVolumes();
          toggleFps();
          input.mouseSensitivity = 0.0022 * save.settings.mouseSensitivity;
          input.invertY = save.settings.invertY;
          resetPrefs();
          resetMgVersions();
          getEngine().setQuality(recommendedQuality());
          this.setTab(this.tabIdx, false);
        })),
        detail: () => ({ title: 'Reset all settings', body: 'Restores every option to its default. Story progress, the Codex and your Rings are kept.' }),
      },
      {
        kind: 'row', id: 'erase', label: 'Erase all progress', hint: 'Story, Codex, endings, Rings and Journal',
        control: action('Erase…', () => this.confirm('Erase all progress?', 'This deletes your story progress, choices, Codex discoveries, endings, Rings and Journal on this device. It cannot be undone. The game will restart.', 'Erase everything', () => eraseProgress()), '.ghost.wp-danger'),
        detail: () => ({ title: 'Erase all progress', body: ['Useful before a class presentation, so the story starts fresh.', 'Settings are kept. This cannot be undone.'] }),
      },
    ];
  }

  /** Mini games: pick the new overhaul or the classic original for each story minigame, and try either now. */
  private minigameRows(): Row[] {
    const verOpts: SegOption<MgVersion>[] = [{ value: 'new', label: 'New' }, { value: 'classic', label: 'Classic' }];
    const tryCard = (id: MgId) =>
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:4px' },
        h('button.btn.primary', { type: 'button', style: 'padding:8px 16px;font-size:0.82rem', onclick: () => this.tryMinigame(id, 'new') }, 'Play the new one'),
        h('button.btn.ghost', { type: 'button', style: 'padding:8px 16px;font-size:0.82rem', onclick: () => this.tryMinigame(id, 'classic') }, 'Play the classic'),
      );
    return [
      { kind: 'section', label: 'Mini games' },
      {
        kind: 'row', id: 'mgAll', label: 'All mini games',
        hint: () => (allMgVersion() === 'mixed' ? 'Mixed: chosen one by one below' : allMgVersion() === 'new' ? 'Every mini game uses the new version' : 'Every mini game uses the classic version'),
        control: segmented(verOpts, () => (allMgVersion() === 'classic' ? 'classic' : allMgVersion() === 'new' ? 'new' : ('' as MgVersion)), (v) => {
          setAllMgVersions(v);
          this.refreshAll();
        }),
        detail: () => ({
          title: 'Mini games',
          body: ['Every story mini game has a new version and the classic original. The new versions are longer, with more to do in each one. The classic versions are short single-skill challenges.', 'Changes apply to the next mini game, even in the middle of a chapter. In a new mini game you can also press Esc, or the pause button, and choose to play the classic version instead.'],
        }),
      },
      ...MG_LIST.map<Row>((m) => ({
        kind: 'row', id: `mg-${m.id}`, label: m.name, hint: () => `${m.chapter} · ${mgVersion(m.id) === 'new' ? 'new version' : 'classic version'}`,
        control: segmented(verOpts, () => mgVersion(m.id), (v) => {
          setMgVersion(m.id, v);
          this.refreshAll();
        }),
        detail: () => ({
          title: `${m.chapter} · ${m.name}`,
          body: [`New: ${m.newBlurb}`, `Classic: ${m.classicBlurb}`],
          preview: () => tryCard(m.id),
        }),
      })),
    ];
  }

  private async tryMinigame(id: MgId, v: MgVersion) {
    audio.sfx('ui_confirm', { volume: 0.5 });
    try {
      const m = await import('../../minigames');
      await m.playMinigame(id, v);
    } catch (e) {
      console.error('[settings] could not start the mini game', e);
    }
  }

  private progressCard() {
    const reached = Math.min(6, save.chapter + 1);
    const names = ['I', 'II', 'III', 'IV', 'V', 'Epilogue'];
    return h('div.wp-progress',
      stat('Furthest chapter', save.chapter <= 0 && !save.codex.length ? 'Not started' : `${names[reached - 1]}`),
      stat('Codex', `${save.codex.length} discovered`),
      stat('Rings', `${rings.count()} / ${RINGS.length}`),
      stat('Endings seen', save.endingsSeen.length ? save.endingsSeen.length === 2 ? 'Both' : '1 of 2' : 'None yet'),
      stat('Time in the village', fmtTime(save.stats.timePlayed ?? 0)),
    );
  }
}

// ------------------------------------------------------------------------------------ helpers

function applyVolumes() {
  audio.setVolumes({ master: save.settings.masterVolume, music: save.settings.musicVolume, sfx: save.settings.sfxVolume });
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function stat(label: string, value: string) {
  return h('div.wp-stat', h('span', label), h('b', value));
}

function fmtTime(s: number) {
  const m = Math.round(s / 60);
  if (m < 1) return 'Under a minute';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

function eraseProgress() {
  try {
    for (const k of ['wtr_save_v1', 'wtr_story_state_v1', 'wtr_rings_v1', 'wtr_polish_journal_v1']) {
      if (k === 'wtr_save_v1') {
        // keep settings
        const raw = localStorage.getItem(k);
        const settings = raw ? JSON.parse(raw)?.settings : null;
        localStorage.removeItem(k);
        if (settings) localStorage.setItem(k, JSON.stringify({ settings }));
      } else localStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
  setTimeout(() => location.reload(), 250);
}

function presetTable(cur: QualityLevel) {
  const levels = Object.keys(PRESETS) as QualityLevel[];
  const yes = (b: boolean) => (b ? '●' : '·');
  const rowsDef: [string, (q: (typeof PRESETS)['low']) => string][] = [
    ['Shadows', (q) => yes(q.shadows)],
    ['Light shafts', (q) => yes(q.godRays)],
    ['Depth of field', (q) => yes(q.dof)],
    ['Anti-aliasing', (q) => yes(q.smaa)],
    ['Forest density', (q) => `${Math.round(q.density * 100)}%`],
    ['Draw distance', (q) => `${(q.drawDistance / 1000).toFixed(1)} km`],
  ];
  return h('table.wp-table',
    h('tr', h('th', ''), ...levels.map((l) => h(`th${l === cur ? '.on' : ''}`, cap(l)))),
    ...rowsDef.map(([name, f]) => h('tr', h('td', name), ...levels.map((l) => h(`td${l === cur ? '.on' : ''}`, f(PRESETS[l]))))),
  );
}

function brightnessPreview() {
  const emblem = (l: number) => h('div.wp-emblem', { style: `--l:${l}` }, h('i'), h('i'), h('i'));
  return h('div.wp-bright', h('div.wp-bright-row', emblem(0.035), emblem(0.11), emblem(0.3)), h('div.wp-cap', 'Barely visible  ·  Visible  ·  Clear'));
}

function subtitlePreview() {
  return h('div.wp-scene',
    h('div.wp-scene-sky'),
    h('div.wp-scene-sub', h('div.sub-line.story.show', 'The morning light arrived before the sun.')),
    h('div.wp-scene-sub.second', h('div.sub-line.dialogue.show', h('span.speaker', 'The Elder'), 'Those tunnels were sealed for a reason.')),
  );
}

function fontPreview() {
  return h('div.wp-fontprev',
    h('p', '“Just because something grows quickly doesn’t mean it can sustain itself.”'),
    h('small', 'Il1 · O0 · rn m · 6 b · 9 g'),
  );
}

function colourPreview() {
  const sw = [
    ['Violet', '#b79cff'], ['Red', '#ff7a6b'], ['Blue', '#6fb6ff'], ['Silver', '#a5f3fc'], ['Moss', '#7ff0dc'], ['Amber', '#f3c477'], ['Leaf', '#4f8a3c'], ['Bark', '#6b3a26'],
  ];
  const row = (filtered: boolean) => h(`div.wp-swatches${filtered ? '.filtered' : ''}`, ...sw.map(([n, c]) => h('div.wp-sw', h('i', { style: `background:${c}` }), h('span', n))));
  return h('div', h('div.wp-cap', 'Original'), row(false), h('div.wp-cap', 'With filter'), row(true));
}
