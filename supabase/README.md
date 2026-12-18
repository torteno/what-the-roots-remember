# Supabase setup — What the Roots Remember

Supabase powers two things:

1. **Class Mode realtime** ("The Grove") — Supabase **Realtime Broadcast + Presence**. This needs **no tables and no
   SQL**: it works as soon as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set.
2. **Leaderboards & "Was it worth it?" votes** — three small Postgres tables + one view. Run the migration once.

If Supabase is missing or unreachable, everything still works: Class Mode falls back to *this computer only*
(BroadcastChannel between tabs) and leaderboards are kept in the browser's localStorage.

## Current project

- Project ref `ygipzkqlzrwkusrpmpyt` (URL `https://ygipzkqlzrwkusrpmpyt.supabase.co`). `001_wtr_tables.sql` was run there on
  2026-12-16, so step 2 below is already done for this project.
- The live site is built on this computer and uploaded: `npm run build`, copy `dist` into `.vercel/output/static` with a
  small `config.json`, then `vercel deploy --prebuilt --prod` (`vercel build` fails on this PC: Windows symlink permission).
  So it gets its `VITE_*` values from `.env.local` at build time. None are set on Vercel: if Vercel ever builds the site itself
  (for example from a Git repository), add them there first (step 1) or Class Mode and leaderboards will be local only.
- `.mcp.json` adds the Supabase MCP server to Claude Code for this project. Each person approves it and signs in once with
  `/mcp`. Supabase's agent skills are in `.claude/skills/`.

## 1. Environment variables

In Vercel → Project → Settings → Environment Variables (and in `.env.local` for development):

```
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon / publishable key>
VITE_PUBLIC_URL=https://<your-vercel-domain>   # optional: used in the join link + QR code
```

The anon key is safe to expose in the browser; Row Level Security limits it to inserting sane rows and reading.

## 2. Run the migration

1. Supabase dashboard → **SQL Editor** → **New query**.
2. Paste the whole of `supabase/migrations/001_wtr_tables.sql` and press **Run**. It is idempotent (safe to re-run).
3. Check **Table Editor**: `wtr_class_runs`, `wtr_player_scores`, `wtr_votes` and the view `wtr_vote_totals` exist.

What it creates:

| Object | Purpose |
|---|---|
| `wtr_class_runs` | one row per finished Grove (class hall of fame) |
| `wtr_player_scores` | one row per player per Grove / Solo Grove (top cultivators) |
| `wtr_votes` | every "Was it worth it?" answer (`source` = story / class / solo) |
| `wtr_vote_totals` (view) | aggregated counts by source, ending and choice |

RLS is enabled on all tables: `anon` may **insert** (with length / range checks, `created_at` must be "now") and
**select**; nobody may update or delete.

## 3. Realtime (no setup needed)

- Each grove uses the channel `wtr-grove-<CODE>` (host → phones; presence = who is connected) and
  `wtr-grove-<CODE>-up` (phones → host; only the host subscribes, phones post via the Realtime REST endpoint).
- Realtime → Settings: keep **"Allow public access"** enabled (the default). If your project is set to *private
  channels only*, public broadcast channels are rejected and Class Mode can't connect.

## 4. Free-tier limits (and why we're fine)

| Limit (free plan) | Value | Our usage with 35 players |
|---|---|---|
| Realtime messages / second | 100 | ≈ 50–60 steady, ≈ 70 peak (math in `src/multiplayer/protocol.ts`) |
| Concurrent realtime connections | 200 | 36 (35 phones + projector) |
| Monthly realtime messages | 2 million | a 6-minute class game ≈ 20 000 |
| Database size | 500 MB | a few KB per game |

Run one Grove per Supabase project at a time if you have more than ~40 players.

## 5. Running a class session

1. Open the game on the projector computer → **Host a Grove** (or go to `/?host`). Optionally type a class name.
2. Students scan the QR code or open the link and type the 4-letter code, then their name.
3. When everyone is in, press **Begin Day 1** (tick "Play the intro cinematic first" if you want the story intro).
4. 5 days × (40 s grow + council vote at night). Host controls (top-right, fade in on hover): pause, skip phase,
   end game, show names on lanterns, remove a villager, fullscreen.
5. At the end everyone answers **"Was it worth it?"**; press *Close the vote & save* (or wait 45 s) — the results go
   to the Hall of Fame.

A refreshed projector resumes the same grove (same code, scores, votes). A refreshed phone re-joins automatically
with the same name and keeps its score.

## 6. Troubleshooting

| Symptom | Fix |
|---|---|
| Projector shows "Live · this computer only (local)" | `VITE_SUPABASE_*` not set at build time, or the URL has `?transport=local`. Redeploy after setting the env vars. |
| Phones stay on "Finding grove ABCD…" | Wrong code; projector not on the lobby; or school Wi-Fi blocks WebSockets to `*.supabase.co` (try mobile data). |
| Projector says "Reconnecting…" | Network blip — Realtime reconnects automatically; the game state lives on the projector, nothing is lost. |
| Leaderboards say "Showing results saved on this device" | The migration hasn't been run (or the tables were renamed). Run step 2. |
| `new row violates row-level security policy` in the console | A value outside the allowed ranges (e.g. a name over 16 characters) — the client clamps these, so this indicates an outdated build. |
| `too many messages` / clients disconnecting | More than ~40 players on the free plan, or several groves at once on the same project. |

Dev / test flags (never needed in class): `?transport=local` (BroadcastChannel only, also keeps leaderboards local),
`?fast=1` (5× faster timers), `?netloss=0.1` (simulate 10% message loss). Automated browsers (`navigator.webdriver`)
never touch Supabase.
