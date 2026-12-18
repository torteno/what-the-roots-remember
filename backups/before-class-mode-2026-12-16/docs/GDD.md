# WHAT THE ROOTS REMEMBER — Game Design Document

A bio-punk dystopian game adapted from Owen MacDonald's short story *"What the Roots Remember"* (ENG3U Dystopian
Short Story summative, Part 3: interactive media). It will be presented to a university-level class with high
expectations. Quality bar: **AA**. It runs in the browser (Vite + TypeScript + Three.js), deploys on **Vercel**, and
uses **Supabase** (Realtime + Postgres) for the class-wide multiplayer mode and leaderboards.

> Copyright rule: the opening/credits music is the song "Badlands" (Mumford & Sons, Gracie Abrams) supplied by the
> user. **Never display or reproduce its lyrics anywhere** (subtitles, text, comments). All on-screen words come from
> Owen's story or are original.

---------------------------------------------------------------------------------------------------------------------
## 1. The story (source material — read this carefully)

**Setting.** A bio-punk Earth whose civilisation advanced through understanding and manipulating *biology*, not ores
and electricity. Inspired by Sequoia & Kings Canyon National Park. A large village is the "capital" of the region and
has two parts: **the forest** (giant sequoias, thousands of years old, up to 100 m) and **the canyon** (cascading
bridges along the canyon wall, homes dug into the granite). The village has a **lower phase** (huts, moss, farms, fire
pits) and an **upper phase** (platforms on the trees, built from the wood of old fallen trees, connected by bridges of
intertwined branches, linking out to the canyon). Glowing **blue moss** lights windowsills and pathways. Kings Canyon
historically has **tungsten veins** and **sulphur** compounds in its caves.

**At the centre stands the Mother Tree.** Its crown disappears into the morning haze; its roots run beneath every path
and garden. The oldest houses grew around its roots; children are taught to leave offerings at its trunk. *"The elders
said it remembered every hand that had ever touched it."*

**The three blooms.** Flowers are the village's medicine and technology:
- **Violet** — steadies a failing heart (the protagonist's medicine).
- **Red** — strengthens the builders' arms.
- **Blue** — closes wounds.
They take **months** to grow. The healers ration them.

**Protagonist.** Unnamed first-person narrator ("I"), a young cultivator. *"My heart had never been particularly
strong. Even a short climb could leave it racing painfully against my ribs."* The violet flowers' effects never last;
the healers are rationing; they've used most of their share. They've spent three weeks cultivating one flower on their
desk.

**The Elder** — *"an elder who had cared for me since childhood"*. Gentle, wary of the old seals, keeper of tradition.
(In Draft 1 he is "Grandfather" who carries a little wooden cup and, at the end, presses a small worn **blue seed** into a
crack between two roots — we use this as the epilogue's note of hope.)

**Plot (Draft 2, the canonical version):**
1. *Exposition* — "The morning light arrived before the sun." Blue moss brightens on the windowsill. Women gather flowers
   from the Mother Tree's roots; children cross branch bridges; homes cling to the canyon walls.
2. *Inciting incident* — Tungsten from **the sealed eastern caves** beneath the canyon: a little of its dust mixed into
   the soil makes the flower grow much faster and stronger. One petal settled the narrator's heartbeat for nearly a day.
3. The Elder finds them working. Key dialogue (use verbatim):
   - Elder: "You haven't eaten." — Narrator: "I'll eat when it's finished."
   - Elder: "Where did you get that?" — "The eastern caves." — Elder: "Those tunnels were sealed for a reason."
   - "They've been sealed for generations." — Elder: "And perhaps there's a reason for that, too."
   - Narrator: "Look. It took three weeks. Normally, it would take months."
   - Elder: "Just because something grows quickly doesn't mean it can sustain itself."
   - Narrator (feeling the tightness in their chest): "Neither can I." — He said nothing.
4. By sunset the flower opens; pressed to the chest, the pounding eases. "For the first time, I wondered what else it
   could do."
5. *Rising action* — The following morning the narrator weaves **tungsten strands around the Mother Tree's roots** with a
   small apparatus. "If the metal could strengthen one flower, perhaps the tree itself could sustain hundreds."
   Elder: **"Be careful what you ask of it."** The flower is pressed into the exposed roots.
6. The ground trembles. Silver light travels beneath the bark "like veins beneath skin". Flowers burst from the soil,
   vines climb the trunk toward the canyon; a low groan beneath the ground is ignored. The village gathers: red blossoms
   strengthen builders, blue close wounds, children leap between platforms. By evening silver vines reach the canyon
   walls; their flowers glow "as though the canyon had grown its own stars".
7. *Climax* — The narrator climbs to the highest platform and, for the first time, **runs**. Then the platform shudders;
   the trunk **splits down its centre**; the whole tree begins to fall. The narrator sprints and **leaps to the
   neighbouring tree** they had never dared jump to, catches the branch, pulls up as the Mother Tree strikes the earth.
   Platforms shatter, roofs collapse, dust swallows the village.
8. *Denouement* — The Mother Tree lies across the village; its roots twist out of the earth, motionless. "Behind the
   fallen tree, silver flowers shone like stars along the canyon walls. My shadow stretched between them and the roots."

**Theme (author's message).** Humanity's inability to restrain itself in the face of innovation, despite not knowing the
consequences — and whether we should pursue our dreams when those who came before us warned against it (generational
divide). Real-world connections the author named: **the rise of AI, generational divides, Pandora's box, the internet.**
The ending must leave the player asking: *was the world left better than it started, or was our idea of success
misguided?* There is no right answer. Tone: **cautionary, hopeful, warm**. Mood: peaceful and slow → uncertain and eerie
→ awe → catastrophe → quiet ambiguity.

**Dystopian characteristics to make recognisable (rubric needs ≥2; we show all of these explicitly via the Codex):**
- **The Illusion of a Utopian World** — the lush glowing village depends on scarce, rationed flowers.
- **Restricted Freedom** — healers ration violet blooms; the caves are sealed by law.
- **Fear of the Outside World** — the sealed eastern caves; warning carvings left by ancestors.
- **Figurehead Worship** — the Mother Tree; offerings at its trunk.
- **Constant Surveillance** — "it remembers every hand that ever touched it" (and in class mode, the projector names
  everyone who feeds tungsten to the tree).
- **Propaganda** — after tungsten arrives, criers celebrate "silver progress" while the forest quietly dies.
- **Conformity vs. individuality / generational divide** — the elders' rules vs. the young cultivator's dream.

**Owen's own critique of his draft (our game should fix it):** "the reader doesn't have enough reason to care for the
world before or the protagonist" and "the tree breaking … kind of just happens." → Our game makes players **live in the
village first** (heart condition, rationing, people they meet), lets them **feel the benefits** of tungsten (the heart
limit vanishes — they can finally run), and **foreshadows** the collapse (low groans, falling leaves, moss going dark,
warning carvings, a bird that stops singing) so the fall is earned.

---------------------------------------------------------------------------------------------------------------------
## 2. Assignment constraints (the rubric we are graded on)

- A classmate who never read the story must understand the world, the central conflict and the theme.
- **Meaningful interaction** (not click-through): choices and gameplay must *teach* the theme.
- Theme + ≥2 dystopian characteristics must be recognisable.
- Purposeful media techniques (visuals, sound, language, structure, atmosphere).
- **Accessible, easy to navigate, works reliably.** A classmate should be able to meaningfully experience it in
  **3–5 minutes**. "A technically simple but highly engaging experience can earn a higher grade than a visually
  impressive experience that is confusing." → Every screen must be self-explanatory; always show the objective; skip
  buttons on cinematics; works on school laptops (Intel iGPU) and phones (class mode).

---------------------------------------------------------------------------------------------------------------------
## 3. Modes & flow

```
Boot (build world, progress bar) ─► "Begin" (audio unlock) ─► MAIN MENU (live 3D vista behind)
   ├─ Story Mode ─► Opening Cinematic (Badlands, ~84 s, skippable) ─► seamless handoff ─► Ch. I … Epilogue ─► Credits
   ├─ Class Mode: Host a Grove (projector) ─► lobby with QR/code ─► optional intro cinematic ─► 5 Days ─► results/vote
   ├─ Join a Grove (phones/laptops: ?join=CODE) ─► name ─► house ─► play on device
   ├─ Solo Grove (practice vs. AI villagers)
   ├─ Codex (dystopian traits, lore, characters — unlocked through play)
   ├─ Leaderboards (class hall of fame, top cultivators, "Was it worth it?" results)
   ├─ Settings (quality, volumes, subtitles, reduce motion, sensitivity)
   └─ Credits
```

---------------------------------------------------------------------------------------------------------------------
## 4. Story Mode (single player, ~12–18 min full; every chapter has a clear objective)

Core mechanic: **the heart.** BPM shown as a small pulsing heart + number (HUD bottom-left). Sprinting/climbing raises
BPM; resting lowers it. ≥130 BPM: heavy heartbeat audio, red tunnel vignette (engine.post.setStress), slower movement;
≥165: the narrator stumbles to one knee and must recover (a "heart episode"). Violet flowers lower BPM. **After the
tungsten flower (Ch. III) the limit disappears — the player can finally run.** That freedom is the temptation the game
wants the player to *feel*.

Second mechanic: **Prosperity vs. Forest.** From Ch. III, the HUD prominently shows *Village Prosperity* (rises as you
hand out silver blooms). A faint second bar, *Forest*, falls — and the world visibly degrades (world.setCorruption):
moss dims, leaves fall, birds go quiet, silver veins spread. Players who look will notice.

### Prologue — Opening cinematic (owned by Cinematic). Ends at the Home Tree bedroom window at blue hour.

### Chapter I — "The Morning Light" (Exposition). Time 5.6 → 7.2 (blue hour → sunrise)
1. Bedroom on the Home Tree platform. Narration: "The morning light arrived before the sun." Interact: draw the curtains →
   blue moss on the sill brightens. Desk: the wilting violet flower — "Three weeks." Look out over the village.
2. Walk down the spiral stairs. Tutorial prompts: move, look, sprint (watch your heart), interact.
3. Village vignettes (each optional but signposted; each unlocks a Codex entry and makes us care):
   - **Flower gatherers** at the roots → the three blooms; "they take months to grow."
   - **Child at the offering shrine** → offerings; "it remembers every hand that ever touched it." (Figurehead worship,
     surveillance)
   - **Two healers arguing over the last violet basket** → rationing. Choice: take your last ration, or leave it for
     someone else (restraint +1). (Restricted freedom)
   - **Builders at the fallen beam** waiting for red blossoms that haven't grown.
   - **A mother pressing blue petals on her son's scraped knee.** (Illusion of utopia: everything depends on scarcity)
   - **The Elder** near the farms: "The eastern caves were sealed for a reason." (Fear of the outside world)
4. Objective: gather wild blooms from the farms — they grow *agonisingly* slowly. While gathering, a **heart episode**
   strikes; there's no violet left. A child whispers a rumour: a silver stone from the sealed tunnels made a dead flower
   open. Objective → "Go to the eastern caves."
5. Walk to the canyon overlook → short camera move down the cascading bridges → Chapter II.

### Chapter II — "The Sealed Caves" (Inciting incident). Canyon floor → cave interior (separate scene)
- At the canyon floor by the river: the sealed stone door, roots grown over it, ancestral **warning carvings** (a tree
  falling, silver veins) → Codex: The Warning (generational divide). Hold-to-pry the seal (BPM rises).
- Inside: darkness, sulphur pools (yellow glow, hiss), dripping water, faint whispers, glowing **tungsten veins**.
- **Resonance minigame** (2D): chip fragments from veins without shattering them. Collect 3.
- Exit → Chapter III.

### Chapter III — "Three Weeks" (Rising action). Time 15 → 18.8 (afternoon → sunset)
- At the desk: **Cultivation minigame** (2D). Grind tungsten; choose a dose (more = faster/stronger + more silver);
  tend through growth stages; a silver thread appears in the stem; bloom. Dose is recorded.
- **The Elder scene** (verbatim dialogue above) with 2–3 response choices that colour the conversation (not the plot).
- Press the flower to your chest: BPM settles, music swells, **sprint unlocked**. "For the first time, I wondered what
  else it could do."
- **Village distribution** (3D, ~2 min): grow silver blooms and deliver them to builders (they lift the beam), healers
  (wounds close), children (they leap between platforms). Prosperity climbs; the world quietly corrodes (corruption to
  ~0.35); a crier shouts "Silver is the future!" (Codex: Propaganda). Sunset.

### Chapter IV — "Be Careful What You Ask of It" (Climax, part 1). Time 6.5 (the following morning)
- At the Mother Tree's exposed roots: **RootWeave minigame** (2D connection puzzle): route tungsten strands from the
  apparatus to the root nodes feeding the violet/red/blue clusters — wiring nature like electricity.
- The Elder: "Be careful what you ask of it."  **Final choice:** *Press the flower into the roots* / *Step back*.
  - **Step back → Restraint ending** ("Some Things Grow Slowly"): you unwind the strands; the tree stands; your heart is
    still weak; the Elder sits with you; the silver flower wilts in your hand. → reflection + credits.
  - **Press it →** Bloom cutscene: trembling ground, silver light under bark, flowers bursting, vines racing to the
    canyon, the village gathering, children leaping; time-lapse to evening; canyon walls glow like stars
    (world.setCanyonStars(1)). A low groan nobody heeds.

### Chapter V — "The Fall" (Climax, part 2). Time 19.5 (evening, canyon stars)
- Climb the Mother Tree's platforms to the highest one — **running freely** ("For years, I had stopped halfway…
  Now I ran."). Gorgeous view of the glowing canyon.
- The platform shudders; the trunk splits; the tree tips (motherTree.playCollapse). **Escape:** sprint up the tilting
  branch walkway toward the Home Tree as debris falls; at the edge, a slow-motion **LEAP** QTE (press Space/tap in the
  window); catch the branch; pull up as the Mother Tree strikes the earth. Failing the leap restarts from the top of the
  walkway ("Not yet.").

### Epilogue — "What the Roots Remember" (Denouement). Night after, dust in the air
- The fallen trunk lies across the village; roofs crushed; roots torn from the earth. Villagers still collect silver
  flowers, unconcerned ("The new blooms work better anyway."). Irony.
- The Elder presses a worn **blue seed** into a crack between two roots and walks away. Interact: the soil around it
  begins to glow, faintly blue.
- Final shot: "Behind the fallen tree, silver flowers shone like stars along the canyon walls. My shadow stretched
  between them and the roots."
- **Reflection screen:** stats (days, flowers grown, tungsten used, prosperity vs. forest, restraint) and the question
  **"Was it worth it?"** [Yes] [No] [I'm not sure] → stored (Supabase `wtr_votes`) and global results shown.
- Credits over the Badlands outro clip.

---------------------------------------------------------------------------------------------------------------------
## 5. Class Mode — "The Grove" (the whole class plays together, ~6 min)

The teacher/presenter **hosts** on the projector; every student **joins** on a phone or laptop with a 4-letter code or
QR. Everyone shares **one Mother Tree**. The design is a **tragedy of the commons** that makes the theme *happen* to the
class: tungsten makes *you* score faster, but every infusion damages *everyone's* tree.

- **Houses** (auto-balanced teams): **House of the Violet Heart** (healers of hearts), **House of the Red Span**
  (builders), **House of the Blue Mend** (healers). Team totals on the projector.
- **On each device:** a 2D **Grove** — a bed of 6–9 root plots growing violet/red/blue blooms. Tap ripe blooms
  (perfect-timing bonus), fulfil **village requests** (e.g. "Builders need 3 red") for points, manage your **heart**
  (violet blooms steady it; a failing heart = 4 s rest). **Infuse with Tungsten**: 10 s of 3× growth and 2× points —
  but it adds corrosion to the shared Mother Tree.
- **Projector:** the 3D Mother Tree slowly orbited, live: silver veins spread, leaves fall, cracks appear as integrity
  drops; joining players appear as glowing lanterns in its branches; an event feed ("**Ava** fed tungsten to the roots"
  — *the roots remember*); live leaderboard; house totals; timer; integrity bar.
- **Days:** 5 days × ~50 s (40 s grow + 10 s night/council). Each night a **Council vote** (majority rules, results
  animated on the projector):
  1. "Unseal the eastern caves?" — Yes: tungsten becomes legal. No: tungsten is still possible but *smuggled*, and the
     projector publicly flags smugglers. (Restricted freedom, surveillance)
  2. "Weave tungsten into the Mother Tree's roots?" — Yes: everyone grows 2× for the rest of the game, the tree corrodes
     passively. (Pandora's box)
  3. Propaganda night: the top tungsten user is crowned **Silver Champion** (figurehead) with a score bonus; vote:
     "Celebrate the Silver Champion?"
  4. "The tree groans. Keep feeding it?"
- **If integrity hits 0: THE MOTHER TREE FALLS** — the projector plays the collapse; every device gets a **LEAP** QTE
  (success keeps your score; failure loses 30%). Dramatic shared moment.
- **End:** final leaderboard (score, tungsten used, flowers given), house standings, the class outcome ("The Tree Stands"
  → +25% harmony bonus to everyone / "The Tree Fell"), then a class-wide **"Was it worth it?"** vote with live results.
  Results saved to Supabase (class hall of fame + top cultivators).
- Transport: Supabase Realtime (broadcast + presence) with a host-authoritative loop, low message rates (free tier:
  ≤ ~100 msgs/s total). Fallback: BroadcastChannel (multiple tabs on one computer) for demo/offline/dev.

---------------------------------------------------------------------------------------------------------------------
## 6. Art direction

- **Reference:** Sequoia & Kings Canyon at blue hour and golden hour. Enormous cinnamon-red fibrous sequoia trunks;
  dark green crowns high above; ferns and moss on the floor; grey-white granite canyon walls with warm strata; a river
  far below; layered mountains fading into haze.
- **Bio-punk:** no metal, no electricity in the old world. Lanterns are glowing fungi / moss; bridges are woven living
  branches; houses grown around roots; platforms from fallen-tree wood; homes carved into granite with round doors
  glowing amber.
- **Palette:** ink `#070b09`, bark `#6b3a26`/`#2a201a`, moss light `#7ff0dc`, amber `#f3c477`, violet `#b79cff`, red
  `#ff7a6b`, blue `#6fb6ff`, **silver/tungsten `#e6f2ff` / glow `#a5f3fc`** (cold, metallic, slightly sick).
- **Corruption progression:** warm organic → cold silver. Moss fades, leaves drop, bark grows silver veins that pulse,
  colour grade cools and desaturates (engine.post.setSilver).
- **UI:** Cinzel titles (letter-spaced caps), Lora italic narration, Inter UI; glassy bark-dark panels with thin amber
  borders; silver variants for tungsten UI. Cinematic letterboxing for cutscenes. Subtitles always on for narration.
- **Performance target:** 60 fps "medium" on Intel Iris Xe laptops, 30+ fps "low" on old UHD; phones only run the 2D
  class-mode client.

## 7. Audio direction

- Opening + credits: the supplied Badlands clips (`/audio/badlands_opening.mp3` = song 0–90 s;
  `/audio/badlands_credits.mp3` = song 138 s–end). Beat map in `src/badlandsMap.ts`.
- Everything else is **original and procedural** (WebAudio): forest ambience (wind in high canopy, distant birds,
  creaks), village (fire crackle, distant voices hum), canyon (wind gusts, river), cave (drips, sulphur hiss, low drones,
  whispers), corrupted (birds absent, metallic shimmer). Adaptive score: warm plucked/pad motifs that detune, go metallic
  and minor as corruption rises. Heartbeat layer driven by BPM. Big set-piece SFX: tree groan, crack, fall impact, debris.

## 8. Codex (unlockable entries; ids are stable)
`blooms` The Three Blooms · `mother_tree` The Mother Tree (Figurehead Worship) · `roots_remember` "It Remembers Every
Hand" (Constant Surveillance) · `rationing` The Rationing (Restricted Freedom) · `utopia` The Glowing Village (Illusion
of Utopia) · `sealed_caves` The Sealed Caves (Fear of the Outside World) · `warning` The Warning Carvings (Generational
Divide) · `tungsten` Tungsten · `propaganda` "Silver Is the Future" (Propaganda) · `heart` The Narrator's Heart ·
`elder` The Elder · `canyon_stars` The Canyon's Stars · `the_fall` The Fall · `blue_seed` The Blue Seed ·
`real_world` Real-World Connections (AI, the internet, Pandora's box, generational divides) · `theme` The Question
("Was it worth it?").
Codex data lives in `src/story/codex.ts` (owned by Story) and is read by the Codex screen.
