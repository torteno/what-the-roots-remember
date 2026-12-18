# Presenter Guide: running *What the Roots Remember* in class

## One-time setup (about 10 minutes, any time before)
1. **Deploy to Vercel**: import the project, then add the environment variables `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` (copy them from `.env.local`), and optionally `VITE_PUBLIC_URL` (your Vercel address, used
   in the QR code). Details are in the README.
2. **Leaderboards**: in the Supabase dashboard, open **SQL Editor → New query**, paste all of
   `supabase/migrations/001_wtr_tables.sql` and press **Run**. It's safe to run twice. The live phone connection
   needs no setup; only the leaderboards and the "Was it worth it?" vote use these tables.
3. **Keep the link private**: the opening uses a copyrighted song, so share the Vercel link only with the class.
   Don't post it publicly.

## Before class (10 minutes, the day before)
1. Open the deployed site on the presentation laptop and click **Begin** once, so fonts, audio and the world
   are cached. Plug in speakers. The opening is built around the music.
2. Open **Settings**. On an older laptop, choose **Medium** or **Low** quality. Turn on *Show FPS* to check
   for a smooth 40–60 fps, then turn it back off.
3. Test Class Mode with your own phone: **Class Mode** on the laptop, pick a mode, then scan the QR code with the phone.
4. Make sure the school Wi-Fi allows the site. If it doesn't, phones can use mobile data, since only the code is needed.

## Suggested 8–10 minute showcase
(For a full lesson, run **Story Together** instead. See *Class Mode* below.)

| Time | What to do | What it shows (rubric) |
|---|---|---|
| 0:00 | Start **Story Mode** and let the **opening cinematic** play (≈80 s) | Hook; setting; the premise of a world built on biology instead of electricity; foreshadowing |
| 1:30 | Play the first minutes of Chapter I: open the curtains, walk down, talk to the healers (rationing) and the child at the shrine | Illusion of utopia, restricted freedom, figurehead worship, constant surveillance; the heart mechanic makes us care about the narrator |
| 3:00 | Back to the menu, then **Class Mode → The Grove**. Everyone scans the QR or types the code | Audience participation |
| 3:30 | Play **The Grove** (about 5 minutes): tungsten scores faster but cracks *everyone's* Mother Tree; vote each night | The theme *happens to the class*: humanity can't restrain itself in the face of innovation (tragedy of the commons, Pandora's box) |
| 8:30 | Results: leaderboard, then "Was it worth it?" | Ambiguous ending; reflection |
| 9:00 | Open the **Codex** and press *Presenter: reveal all* to walk through the dystopian traits | Knowledge of dystopian characteristics and real-world connections (AI, the internet, generational divides) |

## How long things take
| Part | First-time player |
|---|---|
| Opening cinematic | 1.5 min (hold Space to skip) |
| Chapter I: The Morning Light | about 6.5 min |
| Chapter II: The Sealed Caves | about 3 min |
| Chapter III: Three Weeks | about 11–14 min (6 for the chapter, 5–8 for the Silver Festival) |
| Chapter IV: Be Careful What You Ask of It | about 2.5–3 min |
| Chapter V: The Fall | about 2.5 min |
| Epilogue and reflection | about 2 min |
| **Whole story** | **about 25–30 min** |

These are estimates from timed test runs plus normal reading speed. Chapters I and III are the long ones, so for
a short demo jump past them.

**The Silver Festival** (Chapter III, after the flowers are delivered) is as long as the player makes it. The carriage
ride and speeches take about 2 minutes and the lantern release about 1; in between, the player can eat, play and talk
for as long as they like. Light the **first lantern** to end the night, or press **F2** a few times to go straight through.

## Jumping straight to the best moments
Once any chapter is running (start one from **Chapter Select**), these keys jump instantly:

| Keys | Jumps to | Why show it |
|---|---|---|
| **Alt+Shift+4** | Chapter V: the summit. The Mother Tree splits, you run the branch, leap, and watch her fall | The big spectacle and the theme's payoff: this is what the village's greed leads to |
| **Alt+Shift+3** | Chapter IV: the Elder at the roots. Press the silver flower in, or step back | The decision moment; ask the class which they'd choose before pressing |
| **Alt+Shift+2** | Chapter I: the healers ration the last basket | Village life, rationing and the first choice |
| Alt+Shift+1 | Chapter I from the start (waking in the Home Tree) | |
| Alt+Shift+5 | Epilogue: the ruins and the blue seed | The ambiguous ending |

**A 3–5 minute version:** let the opening cinematic play, then Chapter Select → any chapter → **Alt+Shift+3**,
make the choice, then **Alt+Shift+4** for the fall.

Other presenter keys while playing: **F2** skips the current scene or line, **F8** jumps to the next chapter.

## Class Mode: choose how the class plays
**Class Mode** on the main menu opens a chooser:

- **Story Together** (recommended for a full lesson, about 25–35 minutes). Every student plays the whole story on their
  own laptop or tablet (phones work too). Nothing in the story is cut or changed. Classmates appear in the village as
  small lanterns in the colour they picked, with their names. A few optional shared moments are woven in, and nobody
  ever has to wait for anyone:
  - **Many Hands** (Chapter I): the builders' fallen beam. Whoever is nearby can put their hands to it together. One
    student can't move it; a crowd lifts it *without a single flower*.
  - **Names in the stone** (Chapter II): beneath the ancestors' warning, students see who came before them, and choose
    whether to scratch their own name.
  - **Greetings and silver** (any time): walk up to a classmate's lantern and press E to wave. In Chapter III, you can
    share a silver bloom instead.
  - **The Silver Festival** (Chapter III): classmates who are at the festival at the same time can play the Drum Circle,
    Lantern Toss and Tug-of-Vine together. Walk up to a booth and choose *Play with classmates*; everyone else at the
    festival gets an invitation. The round starts 15 seconds after a second player sits down, and the projector feed
    announces the winners. Each game can also be played alone.
  - **A light for the Mother Tree** (Epilogue): each student leaves a light, and the path fills with the class's names.
  - After the ration choice, a short card shows how the rest of the class chose.
  - **Things to do together, any time**: see *Optional things to do together* below.

  **Who decides the ending?** Pick one when you open the room. You can change it while the class plays.
  - **The class** (the default): at the Mother Tree's roots each student gives the Elder their answer, then keeps
    wandering, playing and talking while the rest catch up. When the count closes, everyone is called back to the roots,
    sees one light for every answer, and the class's decision becomes the ending of everybody's story.
  - **Each student**: everyone's own choice is their own ending, and nobody waits. The reveal shows how the class split.

  Other options: **Lanterns, games & shared moments** (turn it off to have everyone play the original story while the projector still
  follows along), **Names above lanterns**, and **Opening cinematic** (it plays on every device when you begin).
- **The Grove** (classic, about 10 minutes): the original Class Mode. One shared Mother Tree on the projector, phones as
  controllers, houses, council votes and a leaderboard.

### Running Story Together
1. **Class Mode → Open a Story room.** The projector shows a QR code and a 4-letter code. Students scan it (or choose
   **Join a Class** on the main menu and type the code), enter their name and pick a lantern colour.
2. Press **Begin the story**. It starts on every device at once. Students who arrive late can still join; they start
   from the beginning.
3. While they play, the projector shows the village from above with everyone's lantern, a chapter track showing who is
   where, the class feed ("Ava, Ben and Cal lifted the fallen beam together…") and running tallies.
4. **If the class decides the ending**, the side panel counts the answers as they come in. The split stays secret until it
   closes. It closes by itself a few seconds after the last student has answered, or whenever you choose:
   - **Call for the last voices** gives everyone 45 seconds. Students who are still in an earlier chapter are offered a way
     straight to the roots. They can also carry on, and their story will pick up the class's answer when it gets there.
   - **Decide now** closes it at once. **Cancel** takes the call back.
   - Pressing the flower in needs *more than half*. An even split steps back.
   - Short of time? Call for the last voices about 10 minutes before the end of the lesson.
5. Students who finish, or who quit from the pause menu, land in the class waiting room. Students still playing can
   finish first or quit to join.
6. Press **Begin the class reveal** when you're ready. Every device plays the same reveal at the same time: how many
   took their ration, how many hands lifted the beam, the names in the stone, what the class made together, the sky they
   drew, the Mother Tree's fate and the reasons they gave, the lights, and the "Was it worth it?" split. It ends on the story's line and a discussion question. **Replay** plays it again.
7. **End class** closes the room. Refreshing the projector is safe: the room comes back, and students reconnect on
   their own.

### Optional things to do together
None of this is needed to finish the story, and it all waits. Students press **G**, or tap the class badge at the top
right, to see everything at once.

- **Five short games**, about a minute each, alone or with up to eight classmates from anywhere in the story. They're
  also in the class lobby and the waiting room, so early finishers and early arrivals have something to do.
  - *Together:* **Stack the Cairn** (every stone left standing goes on the class cairn), **Echo Stones** (the cave sings
    a phrase, you sing it back) and **One Breath** (breathe in time with the Mother Tree).
  - *Against each other:* **Skipping Stones** and **Firefly Lanterns**.
- **Places in the village** for each game, marked in the world. **Show me** in the panel leads the way.
- **19 hidden wind-bells** across the chapters. When one student finds a bell, the whole class has found it.
- **The class sky**: each student draws a constellation and names it. It hangs in everyone's night sky.
- **Ribbons on the Mother Tree** (Chapter V), and **telling the tree why** you answered as you did (Chapter IV).

To keep everyone on the story alone, turn off **Lanterns, games & shared moments** when you open the room.

### Playing on an iPad

- **Move:** left thumb anywhere on the left side. **Look:** drag on the right side.
- **Run:** tap the Run button; tap again to walk. It switches off when you stand still.
- **Doors, people, objects:** the round button at the bottom right says Tap or Hold.
- **Pause:** the two-bar button, top right. **Lost?** After about half a minute a *Take me there* button appears.
- Hold the iPad sideways, and close other apps first. Try the canyon (Chapter II) on one real iPad before class.

## Talking points
- **Theme**: "Just because something grows quickly doesn't mean it can sustain itself." In the story, tungsten
  works like AI or the internet: it brings real benefits (the narrator can finally *run*) and also consequences
  nobody can reverse.
- **Why a game**: the player *feels* the temptation. Your heart limit disappears with tungsten, so the game
  makes you want it. In Class Mode the leaderboard rewards greed while the shared tree dies, and the class
  usually repeats the narrator's mistake.
- **Media techniques**: the music-synced opening; colour grading that goes from warm and organic to cold silver
  as tungsten spreads; the heartbeat sound design; letterboxed cutscenes; a Codex for the dystopian traits.
- **Generational divide**: the Elder's warnings, the ancestral carvings on the sealed door, and the blue seed in
  the epilogue.
- **No right answer**: the closing vote shows how the class split.

## Helpful extras
- **Auto-advance dialogue** (Settings → Accessibility → Reading) lets the story play while you talk. Choices still
  wait for you. With **Read aloud** on (Settings → Audio), each line is spoken before it moves on.
- **Journal** (J in the story, or from the main menu) → **Your Choices** shows what was chosen at each moment, the
  ending, and one discussion question per chapter. **The Story So Far** can turn any line into a quote card for slides.
- **Chapter Select** on the main menu jumps straight to any chapter. Use *Presenter: unlock all* if this laptop
  hasn't played through yet. Starting from a later chapter plays a short "Previously…" recap, so the class isn't lost.
  Press Esc to skip it.
- **Idle title**: leave the main menu alone for a minute and it turns into a title screen with lines from the story.
  Put it on the projector while people arrive. Any key brings the menu back.

## If something goes wrong
- Black screen or low fps: Settings → Quality → Low, or add `?q=low` to the URL.
- No sound: click once anywhere (browsers need a click), and check the volume in Settings.
- A phone can't join: check the 4-letter code, or open the join link shown under the QR. If Supabase is down, the
  room can't sync over the internet. Use **Solo Grove** on the projector instead.
- The opening can be skipped by holding Space.
- Story Together: a student who closed the tab can open the same link again. They come back as the same lantern and
  continue from their chapter, even while the class is deciding. If the projector drops out during the decision,
  waiting students can go on with their own answer. A slow laptop can use Settings → Quality → Low from the pause menu.
