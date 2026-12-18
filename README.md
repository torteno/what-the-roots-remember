# What the Roots Remember

A bio-punk dystopian game adapted from Owen MacDonald's short story *"What the Roots Remember"*
(ENG3U Dystopian Short Story, Part 3 media component). It runs in the browser, deploys on **Vercel**,
and uses **Supabase** for the class-wide multiplayer mode and leaderboards.

- **Story Mode**: an opening cinematic cut to *Badlands*, then five chapters and an epilogue in a 3D sequoia
  village on the edge of a canyon. You play the young cultivator with a weak heart who brings tungsten out of
  the sealed caves. There are minigames for mining, cultivation and root-weaving, a set-piece escape when the
  Mother Tree falls, two endings, and a closing "Was it worth it?" vote.
- **Class Mode**: the presenter hosts on the projector and everyone joins with a 4-letter code or QR. Two ways to play:
  - **Story Together** (recommended): every student plays the full story on their own device. Classmates appear as
    lanterns in the village, and a few optional shared moments are woven in: lifting the fallen beam together, names
    beneath the warning carvings, sharing silver, a light for the Mother Tree. There are also five short games and other
    things to make together, all optional. The presenter picks who decides the ending: the whole class, or each
    student. The projector follows the class and ends with a synced reveal of how everyone chose.
  - **The Grove** (classic): the whole class shares one Mother Tree. Tungsten makes *you* score faster but
    damages *everyone's* tree. There are council votes each night, live leaderboards and house teams, and if
    the tree falls, everyone has to LEAP.
- **Codex**: every dystopian characteristic, plus lore and real-world connections, unlocked through play.
  It has a presenter "reveal all" button.

## Run locally

```bash
npm install
npm run dev          # http://localhost:5173  (LAN URL is printed too, so phones on the same Wi-Fi can join)
npm run build        # typecheck + production build into dist/
npm run preview      # serve the production build
```

Useful URL flags: `?q=low|medium|high|ultra` (graphics quality), `?join=ABCD` (join any class room),
`?together=ABCD` (join a Story Together room), `?host` (go straight to hosting a Grove), `?host=story` (host Story
Together), `?transport=local` (class mode over tabs on one computer, no Supabase).

## Deploy to Vercel

1. Push this folder to a GitHub repository.
2. On vercel.com: **Add New… → Project → Import** the repository. Vercel detects Vite automatically
   (`vercel.json` is included: build `npm run build`, output `dist`).
3. Under **Settings → Environment Variables**, add:
   - `VITE_SUPABASE_URL` = your Supabase project URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase anon / publishable key
   - optionally `VITE_PUBLIC_URL` = your final URL (used in join links and QR codes; defaults to the current site)
4. Deploy. Re-deploy after changing environment variables.

## Supabase setup (one time, about 2 minutes)

Class Mode's live play uses **Supabase Realtime broadcast and presence**, which need no tables. Saved
leaderboards and "Was it worth it?" results need three small tables:

1. Open your project on supabase.com and go to **SQL Editor → New query**.
2. Paste the contents of `supabase/migrations/001_wtr_tables.sql` and click **Run**.
3. Done. If Supabase is unreachable, the game falls back to local storage automatically.

See `supabase/README.md` for details and free-tier limits.

## Controls

| Action | Keyboard / mouse | Touch |
|---|---|---|
| Move | WASD / arrows | left thumb stick |
| Look | mouse (click to capture) | drag right side |
| Sprint | Shift | (auto on full stick) |
| Interact / talk | E or click | tap the prompt |
| Pause | Esc | pause button |
| Codex | Tab | from pause |
| Skip cinematic | hold Space / Enter | hold Skip |
| Choose in dialogue | 1 / 2 / 3 or click | tap the choice |
| Journal (reread lines, your choices) | J | from the main menu |
| Help / all controls | F1 | — |
| Photo Mode | main menu corner, or Pause → Photo Mode | — |

A controller also works: the stick moves and looks, A jumps or confirms, X interacts, Start pauses. In menus and
dialogue choices, the D-pad or stick moves a focus ring, A selects, and B goes back. Settings has tabs for
accessibility (subtitle size, readable font, colour-vision filters, read-aloud narration, auto-advance dialogue,
reduce motion) and graphics.

## Project structure

```
src/core        engine, post-processing, input, save, quality tiers
src/world       layout contract, terrain/sky/forest/canyon/cave (env), Mother Tree, village, characters (hero)
src/audio       procedural SFX, ambience, adaptive score, heartbeat, music player
src/cinematic   the Badlands opening cinematic (song-synced timeline)
src/story       story mode: player, heart, dialogue, chapters, codex data
src/minigames   resonance mining, cultivation, root-weave puzzle, leap prompt, the Grove (class-mode device game)
src/multiplayer class mode host/join/solo, transports (Supabase + local), rules, leaderboards
src/ui          design system, menu, settings, codex, credits
src/polish      settings, accessibility, read-aloud, journal, rings (achievements), photo mode, chapter select, help, controller menus
docs/           GDD (design), CONTRACTS (architecture), PRESENTER_GUIDE (for the class showcase)
```

## Credits & notes

Original story and creative direction: **Owen MacDonald**. Built with AI assistance (AI Level 3, as the
assignment permits). The opening and credits use short clips of *"Badlands"* by Mumford & Sons and Gracie
Abrams, supplied for an educational class presentation. The song is copyrighted: keep the deployment
unlisted or swap the clips in `public/audio/` before sharing publicly. All other audio, models and textures
are generated procedurally in code.
