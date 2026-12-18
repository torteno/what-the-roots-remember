# Engineering contracts & team rules

Read `docs/GDD.md` first. This file explains the shared code everyone builds on and who owns what.

## Stack
Vite 8 + TypeScript (strict) · three r187 · postprocessing 6.39 · gsap 3 · @supabase/supabase-js 2 · tone 15 (optional)
· qrcode · simplex-noise. **Do not add npm dependencies** (parallel installs collide). If you truly need one, say so in
your final report.

## Ownership (edit ONLY files you own; create anything you like inside your own directories)
| Area | Owner | Paths |
|---|---|---|
| Core engine, post FX, input, save, events, math, quality, app router, boot, overlay/HUD primitives, styles, menu/settings/codex/credits screens | Lead | `src/core/**`, `src/app.ts`, `src/main.ts`, `src/config.ts`, `src/ui/**`, `index.html` |
| Shared contracts (read-only for agents) | Lead | `src/world/layout.ts`, `src/world/types.ts`, `src/world/collision.ts`, `src/world/uniforms.ts`, `src/audio/types.ts`, `src/minigames/types.ts` |
| World environment & assembly | World-Env agent | `src/world/World.ts`, `src/world/env/**`, `src/world/cave/**`, `sandbox/world*.{html,ts}` |
| Hero content (Mother Tree, Home Tree + house, village structures, canyon homes/bridges, flowers, props) | World-Hero agent | `src/world/hero/**` except `characters/`, `sandbox/hero*.{html,ts}` |
| Characters (procedural humanoids, animation, ambient crowd) | Characters agent | `src/world/hero/characters/**`, `sandbox/chars*.{html,ts}` |
| Audio | Audio agent | `src/audio/**` (except types.ts), `sandbox/audio*.{html,ts}` |
| Minigames + Grove 2D game | Minigames agent | `src/minigames/**` (except types.ts), `sandbox/minigames*.{html,ts}` |
| Class mode, leaderboards, Supabase | Multiplayer agent | `src/multiplayer/**`, `supabase/**`, `sandbox/mp*.{html,ts}` |
| Story mode | Story agent | `src/story/**`, `sandbox/story*.{html,ts}` |
| Opening cinematic, credits, cutscene polish | Cinematic agent | `src/cinematic/**`, `sandbox/cine*.{html,ts}` |
| Polish layer: settings, accessibility, read-aloud, journal, recaps, rings, photo mode, chapter select, help, controller support and vibration | Polish agent | `src/polish/**`, `scripts/polish-shot.mjs` |
| Story Together: Class Mode where every student plays the story on their own device, with shared moments; the Class Mode chooser and join router | Together agent | `src/together/**`, `sandbox/together*.mjs` |

Need a change in a file you don't own? Don't edit it. Work around it inside your own files and list the request in your
final report. (Contracts can be *extended* by the Lead later.)

## Dev workflow
- Each agent runs its **own** Vite server on its assigned port, in the background:
  `npx vite --port <PORT> --strictPort` (World-Env 5174, World-Hero 5175, Audio 5176, Minigames 5177,
  Multiplayer 5178, Story 5179, Cinematic 5180, Characters 5181). Kill it (by PID) when you finish.
- Build a **sandbox page** for your module: `sandbox/<name>.html` containing
  `<script type="module" src="/sandbox/<name>.ts"></script>` (import `../src/ui/styles.css` in the TS). Visit
  `http://localhost:<PORT>/sandbox/<name>.html`.
- **Screenshots:** `node scripts/shot.mjs <url> shots/<you>/<name>.png [waitMs] [w] [h] [--click] [--eval "js"]`
  then open the PNG with the Read tool to *look at it*. Iterate on visuals until they look genuinely great. Console
  logs/errors from the page are printed. (Uses local Chrome with GPU; don't use the shared browser pane.)
- Typecheck: `npx tsc --noEmit 2>&1 | grep -E "src/<your-dir>|sandbox/<your-prefix>"` — fix everything in your files;
  ignore errors in files other agents are mid-way through editing.
- No lyrics of the licensed song anywhere. No external asset downloads: everything is procedural/code-generated
  (geometry, textures via canvas/shaders, sounds via WebAudio).

## Core APIs (src/core)
- `getEngine()` → singleton `Engine`: `renderer`, `scene`, `camera`, `post` (PostFX), `quality` (QualitySettings),
  `time`, `timeScale` (slow-mo), `onUpdate(fn(dt,t), priority) → unsubscribe`, `setView(scene, camera)`,
  `setQuality(level)`, `renderingEnabled`, `start()`. One render per frame happens automatically after updates.
- `engine.post` (PostFX): `setGrade('dawn'|'day'|'dusk'|'night'|'cave'|'silver'|'memory'|'ruin'|'neutral'|{…})`,
  `setStress(0..1, bpm)`, `setSilver(0..1)`, `setBloom(intensity)`, `setChromatic(px)`, `setVignette(darkness)`,
  `setDOF(focusDist, range, bokeh)`, `fadeTo(v, color, speed)`, `setFade(v,color)`, `flash(color, strength)`,
  `setGodRaysSource(mesh)` (bright transparent sun disc), `setGodRaysStrength(weight, exposure)`. All damped.
- `input` (core/input.ts): call `input.poll()` at frame start and `input.endFrame()` at frame end **only in the module
  that owns gameplay** (Story). Read `input.move` (Vector2), `input.look` (px delta), `input.pressed('interact'|'jump'|
  'sprint'|'pause'|'skip'|'codex'|'confirm'|'back')`, `input.held(...)`, `requestPointerLock()`, `setTouchControls()`.
- `save` / `persist()` / `setSetting()` (core/save.ts): settings, story progress, codex unlocks, stats.
- `bus` (core/events.ts): `bus.emit('codex:unlocked', {id, title})` etc.
- `math.ts`: `clamp, lerp, damp, smoothstep, Rng, noise2, noise3, fbm2, ease.*`.

## UI primitives (src/ui)
- `h(tag, props, ...children)` DOM helper, `esc()`, `sleep()`, `uiRoot()`.
- `overlay.ts`: `fade.to(opacity, ms, color)`, `letterbox.show(bool)`, `subtitles.show(text, {speaker, duration,
  style:'story'|'dialogue'})`, `subtitles.clear()`, `chapterCard(num, title, sub, holdMs)`, `toast(text, kind)`,
  `objective.set(text|null)`, `prompt.show(key, label)` / `prompt.hide()`.
- Styles: `.panel`, `.panel.silver`, `.btn`, `.btn.primary`, `.btn.silver`, `.btn.ghost`, `.btn.big`, `.t-title`,
  `.t-story`, `.t-muted`, `.key`, CSS vars in `src/ui/styles.css` (`--amber`, `--moss`, `--silver-glow`, …).
- App router (`src/app.ts`): `app.go('menu'|'story'|'opening'|'host'|'join'|'solo-grove'|'codex'|'leaderboard'|
  'settings'|'credits', params)`. A screen module default-exports a class with `mount(root, params)` / `unmount()`.
  `main.ts` already registers these screen paths: `src/story/StoryScreen.ts`, `src/cinematic/OpeningScreen.ts`,
  `src/multiplayer/{HostScreen,JoinScreen,SoloGroveScreen,LeaderboardScreen}.ts` (currently placeholders — owners
  replace them).

## World (src/world) — see `types.ts` for the full interface
- `createWorld(onProgress) → Promise<World>` (singleton; built once at boot in main.ts and attached to the engine).
- `layout.ts`: `heightAt(x,z)`, `normalAt`, `canyonCenterX(z)`, `canyonWallX(z, y, side)`, `RIVER_Y`, `MOTHER_TREE`
  (pos, height 150, radiusAt(y), platforms at y 14/32/58, fallDir, splitHeight), `HOME_TREE` (pos (-38,0,22),
  homePlatformY 24, upperPlatformY 54), `TO_HOME`, `LEAP` (branchStart/branchEnd/landing), `ANCHORS` (playerSpawn,
  homeWindow, homeDesk, homeStairsBase, flowerGatherers, offeringShrine, healersHut, healersArgument, fallenBeam,
  scrapedKnee, firePits[], farms, canyonPathStart, canyonOverlook, cascadeTop, canyonFloor, caveEntrance, eastVista),
  `VILLAGE` (hut ring + keep-clear circles).
- `collision.ts`: `CollisionWorld` with walkables (`disc`, `annulus`, `rect`, `ramp`, `custom`) + blockers
  (`circle`, `box`, `segment`), `groundAt`, `groundInfo` (with footstep material), `collide`, `setTagEnabled(tag)`.
  Everything you build that can be walked on or bumped into MUST be registered here.
- `uniforms.ts`: global `U` uniforms (uTime, uCorruption, uMossGlow, uWind, uCanyonStars, uBloom, uDust, uSunDir,
  uSunColor, uSkyColor, uFogColor, uFogDensity, uDaylight). Reference these objects in every world shader so effects are
  global.
- Hero content API (`src/world/hero/index.ts`): `buildHero(ctx, onProgress) → HeroContent` (motherTree handle,
  createCharacter, createFlower, setAmbientVillagers, update, anchors, props).
- Characters API (`src/world/hero/characters/index.ts`): `createCharacter(opts) → CharacterRig`,
  `createAmbientCrowd(ctx) → AmbientCrowd`.
- Story props: `world.props[name].set(v)` — names & meanings documented on `PropHandle` in `types.ts`.

## Audio (src/audio) — see `types.ts`
`import { audio } from '../audio'` → `unlock()`, `playMusic(url, opts) → MusicHandle {currentTime, at(t, fn), fadeTo,
stop, onEnded}`, `sfx(name, opts)`, `setAmbience(profile, xfade)`, `setScore({intensity, corruption, mood})`,
`setHeartbeat(bpm, vol)`, `duck(amount, s)`, `setVolumes`, `setListener(camera)`. Currently a stub (music works,
everything else silent) until the Audio agent lands the real one — code against the interface.

## Minigames (src/minigames) — see `types.ts`
`import { minigames } from '../minigames'` (MinigameApi: runResonance, runCultivation, runRootWeave, runLeapPrompt)
and `GroveGame` class (`src/minigames/grove/GroveGame.ts`, implements GroveGameApi). Stubs exist until the Minigames
agent lands them.

## Config
`src/config.ts`: `HAS_SUPABASE`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `PUBLIC_URL`, `AUDIO.opening`, `AUDIO.credits`.
`src/badlandsMap.ts`: beat times + section landmarks for the two Badlands clips.

## Polish layer (src/polish) — player-facing extras, kept apart from the core
Everything is in `src/polish/` and is loaded **after** boot by one dynamic import in `src/main.ts`
(`import('./polish').then(m => m.initPolish(...))`). If it fails to load, the game runs exactly as before. The polish
layer has only two hook points in Lead files:
- `src/main.ts`: the dynamic import above, which runs after `toggleFps()`.
- `src/ui/screens/SettingsScreen.ts`: now a one-line re-export of `src/polish/settings/SettingsScreen.ts`. It keeps the
  same default export and mount params, so `app.go('settings')` and the pause-menu overlay are unchanged. **New
  settings go in a row in `src/polish/settings/SettingsScreen.ts`.** Core settings still live in `save.settings`, and
  polish-only settings live in `src/polish/prefs.ts`. Its localStorage keys are `wtr_polish_prefs_v1`, `wtr_rings_v1`
  and `wtr_polish_journal_v1`.

What it adds, and what it reads from other areas. It never edits another area's files. It uses public APIs and bus
events, except that it wraps a few methods on live instances at runtime. Those are described under **Line feed**,
**Controller play** and **Vibration** below.
- **Settings** (Graphics / Audio / Accessibility / Controls / Game tabs).
- **Accessibility**: subtitle size and background, a readable font, a UI text scale, stronger contrast, colour-vision
  filters, brightness, and reduce motion. These are applied as classes and CSS variables on `<html>` and an SVG
  filter on `#gl`.
- **Line feed** (`lines.ts`): every line the player reads, as events. The read-aloud narrator and the Journal both use
  it. It watches `#subtitles` for added `.sub-line` elements. It also wraps `say()` and `choose()` on the live
  `window.__story.dlg` instance as pass-throughs: the story behaves the same, and the feed gets each line's full text
  and the picked choice.
- **Read-aloud narration**: browser speech synthesis, fed by the line feed.
- **Journal** (`journal/`): "The Story So Far" keeps every line read, per chapter. A chapter's page restarts on each
  `story:chapter`. The Journal can read a line aloud, copy a chapter as text, or turn a line into a quote card (PNG).
  "Your Choices" lists each choice point, the ending, a held-back/took-more meter and one discussion question per
  chapter. It opens from J in the story, from a "Journal" button added to the pause menu, from the main menu, and
  from Settings → Game.
- **Choice notes**: "The roots will remember that." appears after the choices marked `memorable` in
  `journal/choices.ts`, triggered by `story:choice`.
- **Auto-advance dialogue** (`autoAdvance.ts`, Settings → Accessibility → Reading): once a line is typed and has had
  time to be read, or once read-aloud finishes, it sets the Dialogue's own `clicked` flag, which is what a click does.
  It never picks a choice.
- **Story agent: dialogue fields.** The line feed and auto-advance read these fields of the `Dialogue` class:
  `say`, `choose`, `active`, `typing`, `full`, `resolveLine`, `resolveChoice`, `clicked` and `el` (with
  `.sx-dlg-box`). If you rename any of them, update `src/polish/lines.ts` and `src/polish/autoAdvance.ts`. Both
  fail safe: the feature stops working, but nothing else breaks.
- **Rings**: 26 achievements, with a toast and a Rings screen. They are awarded from `story:chapter`, `story:choice`,
  `codex:unlocked` and `screen:changed`, plus `save.stats` and `save.endingsSeen`.
  - **Story agent:** rings and the Journal use these choice ids and values, so keep them or update
    `src/polish/journal/choices.ts` and `src/polish/rings/rings.ts`: `ration` (`took`/`left`),
    `ch1_elder` (`asked`/`knew`/`silent`), `fragments`, `shattered`, `dose` (0–1), `elder_eat`
    (`finished`/`not_hungry`/`silent`), `elder_source` (`honest`/`defiant`/`lie`), `elder_heart` (`spoke`/`silent`),
    `press_flower` (`press`/`step_back`), `leap_attempts`, `worth_it` (`yes`/`no`/`unsure`). They also use the
    chapter ids `ch1`…`ch5` and `epilogue`.
  - Anyone may call `rings.award('id')` from `src/polish/rings/rings.ts`.
- **Photo Mode**: a free camera with looks, a lens, depth of field, time of day, aspect masks and a PNG capture. It
  opens from the main menu and from a "Photo Mode" button that the polish layer adds to the story pause menu. It
  drives `window.__world` and `window.__engine` and restores both on exit.
- **Chapter Select**: on the main menu. It runs `app.go('story', { chapter })` and uses `world/layout` anchors for its
  camera vistas.
- **Help / controls** card (F1 or Select), **main-menu corner links** (Chapters, Rings, Journal, Photo, Help), and
  **mute when the tab is in the background**.
- **Controller menus** (`gamepadNav.ts`): the D-pad and stick move a focus ring through any menu, A clicks, and B
  goes back. In the story's dialogue choices, the D-pad moves between choices and A picks one when released. The core
  input does not map the D-pad, so these do not conflict.
- **Controller play** (`padPlay.ts`, `gamepadNav.ts`): A or Start presses Begin on the start screen, holding A skips the
  opening (it holds the Space key), and holding Y holds H ("Lost?"). On-screen key hints are renamed while a controller
  is in use (`#prompt`, `.sx-hint`, `.sx-controls`, `.sx-skip`, `.cine-skip`). Connecting and disconnecting show a
  toast, and unplugging during play pauses the story.
  - **Lead:** `padPlay.ts` wraps `input.poll()` and `input.held()` on the instance. It corrects two bugs in `poll()` in
    `src/core/input.ts`. (1) It releases an action whenever the pad being read isn't pressing it, so with a pad connected
    keyboard holds (Shift, hold E) drop, and with two pads the idle one cancels the other. (2) The right stick adds a
    fixed 14 px per frame, so the camera turns faster at higher frame rates. If you fix these there, remove the matching
    parts of `wrapInput()`: it subtracts the core's stick step (`CORE_LOOK`, `CORE_DEAD`) before adding its own, so
    changing those numbers in the core without changing them here would break the stick camera. It reads the private
    sets `down`, `justDown` and `justUp`, and falls back to the core behaviour if they are missing.
  - The wrapped `held()` also returns true for actions kept on by one press: sprint after a stick click, and, with
    "Press once instead of holding" on, sprint and `hold` interactions (it reads `__story.interact.current.hold`).
- **Vibration** (`rumble.ts`): plays through the Gamepad API's `vibrationActuator`, only while a controller is in use. It
  wraps `HeartbeatLayer.onBeat` (so beats match the sound), `world.shake()` and `audio.sfx()` on the live instances as
  pass-throughs. The sounds you can feel are listed in `FEEL`. Anyone may call `feel(strong, weak, ms)`.
- **Story recaps** (`recap.ts`): "Previously…" lines before the story opens from Continue or Chapter Select. It runs
  over the main menu: it catches the press on the `.menu-item` labelled `Continue`, then presses it again afterwards.
  `app.go('story', …)` called directly never shows one, so tests and dev jumps are unaffected. **Story agent:** the text
  in `BEFORE` describes what each chapter shows, so update it if a chapter's events change.
- **Idle title** (`idleTitle.ts`): after 60 seconds without input on the main menu, the menu hides and the title and story
  lines show over the live forest. Any input brings the menu back.
- Esc on a pause-menu Settings or Codex overlay closes only that overlay. Before this, the same key press also
  unpaused the game (`storyHooks.ts`, handled in the capture phase).
- **Class chat & emotes** (`social/`, Story Together only). Students hold **B** (D-pad up on a controller, a button on
  touch) for an emote wheel of eight reactions, and press **T** to chat: typed lines plus ten quick phrases ("On my way",
  "I'm stuck"…). In the story, emotes and lines hang above the sender's lantern for classmates nearby and above your own
  head for you, and recent lines fade in a dock bottom-left. An emote from a classmate within 30 m who is off screen
  sticks to the screen's edge with their name and an arrow. In the class lobby and waiting room there's a chat panel with
  an emote bar, and emotes rise up the screen. The projector shows the chat (centre column in the lobby, above the
  controls in the live view) and the same bubbles above lanterns in its overview. The teacher sets chat to Open /
  Phrases / Off, turns emotes on or off, and hides a line with two clicks.
  - **Network:** its own channels, `createTransport('social-' + CODE)` → `wtr-grove-social-CODE` (+ `-up`), on the same
    transports. The projector relays and moderates: it checks each line against its roster (names and lantern colours
    come from the roster, not the sender), rate limits, a word-level filter (`social/filter.ts`: swearing and slurs,
    links and e-mail addresses, long numbers) and the teacher's setting, then broadcasts batches every 0.4–0.85 s, only
    when something happened, plus a state beat every 10 s. Budget notes are in `social/protocol.ts`.
  - **Together agent:** it reads `currentClient()` from `src/together/session.ts` (code, id, name, bloom, status),
    `window.__together.layer.wisps` (`lightOf(id)`, `pulse(id)`) for the lanterns in the story, `window.__tgHost`
    (`code`, `host.activePlayers()`, `projector.wisps`) on the projector, `.tg-proj[data-view]` for the projector's
    view, and lays itself out around `.tg-pl-join`, `.tg-pl-title`, `.tg-pl-roster`, `.tg-pl-bar`, `.tg-pv-track` and
    `.tg-pv-ctl`, and shows its lobby panel while `.tg-jcard.lobby`, `.tg-jcard.room` or `.tg-join.revealing` is on
    screen. All reads are guarded: if one changes, that part stops and the class carries on.
  - **Story agent:** it uses `Story.unlock()` / `lock()` (to free the mouse for typing), `player.headPos()`,
    `world.burst()`, `space.camera`, and the same "free" test as the class layer (`paused`, `dir.inCutscene`,
    `dlg.active`, `minigameActive`, `hud.visible`). While the wheel is open it zeroes `input.look` at engine priority
    −50, between `input.poll()` (−100) and the camera, and swallows that click.
    The chat, wheel and touch buttons sit on `<body>` at `--z-hud` + 1 (the objective is on `<body>` too); bubbles sit
    in `Story.root`, under the HUD. On touch, `body.ws-busy` hides `.touch-stick` while the chat or wheel is open.
  - Settings → Game → Class Mode: Class chat (show/hide), Speech bubbles, Chat and emote sounds. Storage:
    `wtr_social_mode_v1` (the teacher's last setting, localStorage) and `wtr_social_host_v1` (the room's recent lines,
    sessionStorage, so a refreshed projector keeps them).
  - Testing: `node scripts/social-e2e.mjs --port <dev port>` (one projector, two students, local transport: automated
    browsers are kept off Supabase by `flags.ts`, so check the real connection by hand with two devices).

Testing: `node scripts/polish-shot.mjs <steps.json>` drives a headless Chrome against a dev server and takes
screenshots (steps: begin / wait / eval / key / down / up / type / click / move / sel / shot).

## Story Together (src/together) — the class plays the story together
Class Mode now opens on a chooser. **Story Together** (recommended) has every student play the full story on their own
device. The story is unchanged; optional shared moments are added on top. **The Grove** is the original class game and
is untouched: it runs the same `src/multiplayer` screens as before.

Hook points in other areas' files (all small):
- `src/main.ts`: `registerScreen('host' | 'join')` point at `src/together/ClassHostScreen.ts` and
  `src/together/ClassJoinScreen.ts`. Both are routers that mount the original `multiplayer/HostScreen` /
  `multiplayer/JoinScreen` unchanged for a Grove. `begin()` also routes `?together=CODE` to
  `app.go('join', { code, together: true })`.
- `src/ui/screens/MenuScreen.ts`: the Class Mode / "Join a Class" labels. The join box calls `app.go('join', { code })`
  instead of reloading as `?join=`. The join router asks the room what it is: a Grove reloads as `?join=CODE` (the light
  phone boot, as before), and a Story Together room continues on the same page.

Routes: `?host` or `?host=grove` → the Grove (as before; `sandbox/mp-*.mjs` rely on it). `?host=story` → the Story
Together projector (refreshing it resumes the room). The menu's Class Mode → the chooser. `?join=CODE` → probe; a Grove
goes to the phone screen, Story Together reloads as `?together=CODE`. `?together=CODE` (the projector's QR) → full boot →
name and lantern colour → lobby → story. The Grove's own round trips (`{ resume }` from the opening, `{ fresh }`) go
straight to the Grove host.

How it rides on the story. One small hook in `src/story`: `Story.decideTogether` (runtime.ts) and the `council` step in
`ch4.ts` let the class layer answer the choice at the roots; unset (solo, or 'each'), Chapter IV runs as before. It uses the public `Story` API on `window.__story`
(`addInteract`, `talk`, `say`, `sayNarration`, `choose`, `dir.*`, `prop`/`propPos`, `A`, `player.teleport/setPose`,
`world.burst`, `addProsperity`, `hud.visible`, `paused`, `dlg.active`, `minigameActive`, `interact.has/remove`), the
bus events `screen:changed`, `story:chapter` and `story:choice`, and `storyState.step`. If the layer fails, the story runs
as single player. It wraps `app.go` once at runtime: while a student is in a live class, `app.go('menu')` (the end of the
credits, or Quit) opens the class waiting room instead. With no live class it passes straight through.
- **Story agent:** the shared moments use these step ids, so keep them or update `src/together/story/moments.ts`:
  ch1 `wake/curtains/desk/view` (the beam opens after these), ch2 `pry/enter` (names in the stone), epilogue `ruins`
  (the lantern path). They also use the anchors `fallenBeam`, `caveCarvings`, `caveDoorFront`, `seedCrack` and
  `homeStairsBase`, the prop `fallenBeam` (0 → 1 lifted), and the choice ids `ration`, `press_flower` and `worth_it`.
  The echo cards after `ration` and `press_flower` describe the class's split.
- Network: its own channels `wtr-grove-story-CODE` (and `-up`) on the same transports as the Grove. The host is
  authoritative and snapshots every 1–1.5 s; students report every 2–3 s, inside the free-tier budget for about 40
  students.
- Storage: `wtr_together_host_v1` (sessionStorage: the projector's room), `wtr_together_room_v1` (the student's room, name,
  lantern colour and progress) and `wtr_together_opts_v1` (the chooser's options).
- **Who decides the ending** (`TOpts.outcome`, `'class'` by default or `'each'`): `decision.ts` is the host's count
  (open → called → closed; more than half presses, a tie steps back; the split leaves the host only once it's closed).
  `story/council.ts` is the student's side: the wait, the answer scene and the late arrival. A student is never stuck:
  if the room is lost, the student is removed or the setting changes to `'each'`, their own answer stands.
- **Optional activities.** Games: `play/*.ts` on `src/minigames/v2/kit/RoundStage.ts` (the round frame the festival
  booths use too), gathered by `play/circle.ts` and listed in `play/info.ts`. To add a game: a file in `play/`, an entry
  in `info.ts` and `games.ts`, and its id in `fest.ts`. Things in the world: `story/places.ts` (game spots, wind-bells,
  ribbons, reasons; positions are in that file), `story/props.ts` and `story/stars.ts`. What the class has made lives in
  `commons.ts` on the host. The Together panel (G) is `panel.ts`; constellations are `skyEditor.ts` and `skyArt.ts`.
- Cost, measured with 34 students who had made everything: the host sends about 0.75 messages a second, under 4 KB each.
- Testing the above (local transport, against a build or dev server on the given port): `sandbox/together-class.mjs
  --port N --stage setup,lobby,panel,council,each,reveal`, `tg-edges.mjs` (refresh, a student who is behind, a late
  arrival), `tg-switch.mjs` (setting changed, projector gone), `tg-made.mjs` (bells, ribbons, a tie), `tg-games.mjs
  [--pair]`, `tg-places.mjs` and `tg-small.mjs` (phones and a small laptop). `festival-class.mjs` needs a dev server.
- Testing: `node sandbox/together-e2e.mjs --port <dev port> [--stage lobby|story|beam|marks|lights|reveal|all]` runs one
  projector and two students over the local transport and takes screenshots into `shots/together/`.

