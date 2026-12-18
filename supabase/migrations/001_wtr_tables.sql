-- What the Roots Remember — leaderboards & "Was it worth it?" votes.
-- Run once in the Supabase dashboard → SQL Editor → New query → paste → Run. Safe to re-run (idempotent).
-- Realtime (Class Mode broadcast + presence) needs NO tables; these are only for persistence.

create extension if not exists pgcrypto;

-- ------------------------------------------------------------------------------------------------ class runs
create table if not exists public.wtr_class_runs (
  id             uuid primary key default gen_random_uuid(),
  room_code      text        not null,
  class_name     text        not null default '',
  players        integer     not null default 0,
  total_score    bigint      not null default 0,
  tree_survived  boolean     not null default false,
  tree_integrity integer     not null default 0,
  worth_yes      integer     not null default 0,
  worth_no       integer     not null default 0,
  worth_unsure   integer     not null default 0,
  created_at     timestamptz not null default now(),
  constraint wtr_class_runs_code    check (room_code ~ '^[A-Z]{4}$'),
  constraint wtr_class_runs_name    check (char_length(class_name) <= 40),
  constraint wtr_class_runs_players check (players between 0 and 200),
  constraint wtr_class_runs_score   check (total_score between 0 and 100000000),
  constraint wtr_class_runs_integ   check (tree_integrity between 0 and 100),
  constraint wtr_class_runs_worth   check (worth_yes between 0 and 200 and worth_no between 0 and 200 and worth_unsure between 0 and 200)
);

-- ------------------------------------------------------------------------------------------------ player scores
create table if not exists public.wtr_player_scores (
  id            uuid primary key default gen_random_uuid(),
  room_code     text        not null,
  player_name   text        not null,
  house         text        not null,
  score         integer     not null default 0,
  tungsten_used integer     not null default 0,
  flowers_given integer     not null default 0,
  leapt         boolean,
  ending        text        not null default '',
  created_at    timestamptz not null default now(),
  constraint wtr_player_scores_code  check (room_code ~ '^[A-Z]{4}$'),
  constraint wtr_player_scores_name  check (char_length(player_name) between 1 and 16),
  constraint wtr_player_scores_house check (house in ('violet', 'red', 'blue')),
  constraint wtr_player_scores_score check (score between 0 and 10000000),
  constraint wtr_player_scores_tung  check (tungsten_used between 0 and 1000),
  constraint wtr_player_scores_given check (flowers_given between 0 and 10000),
  constraint wtr_player_scores_end   check (char_length(ending) <= 24)
);

-- ------------------------------------------------------------------------------------------------ votes
create table if not exists public.wtr_votes (
  id            uuid primary key default gen_random_uuid(),
  source        text        not null,
  choice        text        not null,
  ending        text,
  tungsten_used integer,
  created_at    timestamptz not null default now(),
  constraint wtr_votes_source check (source in ('story', 'class', 'solo')),
  constraint wtr_votes_choice check (choice in ('yes', 'no', 'unsure')),
  constraint wtr_votes_ending check (ending is null or char_length(ending) <= 24),
  constraint wtr_votes_tung   check (tungsten_used is null or tungsten_used between 0 and 1000)
);

-- ------------------------------------------------------------------------------------------------ indexes
create index if not exists wtr_class_runs_rank_idx    on public.wtr_class_runs (tree_survived desc, total_score desc);
create index if not exists wtr_class_runs_created_idx on public.wtr_class_runs (created_at desc);
create index if not exists wtr_player_scores_rank_idx on public.wtr_player_scores (score desc);
create index if not exists wtr_player_scores_room_idx on public.wtr_player_scores (room_code, created_at desc);
create index if not exists wtr_votes_agg_idx          on public.wtr_votes (source, ending, choice);

-- ------------------------------------------------------------------------------------------------ row level security
-- Anyone with the public anon key may INSERT sane rows and SELECT everything. Nobody may UPDATE or DELETE
-- (no policies for those → denied). created_at must be the server default (± 5 min) so rows can't be back-dated.
alter table public.wtr_class_runs    enable row level security;
alter table public.wtr_player_scores enable row level security;
alter table public.wtr_votes         enable row level security;

drop policy if exists wtr_class_runs_insert on public.wtr_class_runs;
create policy wtr_class_runs_insert on public.wtr_class_runs for insert to anon, authenticated
  with check (
    room_code ~ '^[A-Z]{4}$' and char_length(class_name) <= 40
    and players between 0 and 200 and total_score between 0 and 100000000 and tree_integrity between 0 and 100
    and worth_yes between 0 and 200 and worth_no between 0 and 200 and worth_unsure between 0 and 200
    and created_at between now() - interval '5 minutes' and now() + interval '5 minutes'
  );
drop policy if exists wtr_class_runs_select on public.wtr_class_runs;
create policy wtr_class_runs_select on public.wtr_class_runs for select to anon, authenticated using (true);

drop policy if exists wtr_player_scores_insert on public.wtr_player_scores;
create policy wtr_player_scores_insert on public.wtr_player_scores for insert to anon, authenticated
  with check (
    room_code ~ '^[A-Z]{4}$' and char_length(player_name) between 1 and 16 and house in ('violet', 'red', 'blue')
    and score between 0 and 10000000 and tungsten_used between 0 and 1000 and flowers_given between 0 and 10000
    and char_length(ending) <= 24
    and created_at between now() - interval '5 minutes' and now() + interval '5 minutes'
  );
drop policy if exists wtr_player_scores_select on public.wtr_player_scores;
create policy wtr_player_scores_select on public.wtr_player_scores for select to anon, authenticated using (true);

drop policy if exists wtr_votes_insert on public.wtr_votes;
create policy wtr_votes_insert on public.wtr_votes for insert to anon, authenticated
  with check (
    source in ('story', 'class', 'solo') and choice in ('yes', 'no', 'unsure')
    and (ending is null or char_length(ending) <= 24)
    and (tungsten_used is null or tungsten_used between 0 and 1000)
    and created_at between now() - interval '5 minutes' and now() + interval '5 minutes'
  );
drop policy if exists wtr_votes_select on public.wtr_votes;
create policy wtr_votes_select on public.wtr_votes for select to anon, authenticated using (true);

grant select, insert on public.wtr_class_runs, public.wtr_player_scores, public.wtr_votes to anon, authenticated;
revoke update, delete, truncate on public.wtr_class_runs, public.wtr_player_scores, public.wtr_votes from anon, authenticated;

-- ------------------------------------------------------------------------------------------------ aggregated votes view
-- security_invoker: the view runs with the caller's rights, so the table's RLS select policy applies.
create or replace view public.wtr_vote_totals
  with (security_invoker = true) as
  select source,
         coalesce(ending, '') as ending,
         choice,
         count(*)::integer    as votes
    from public.wtr_votes
   group by source, coalesce(ending, ''), choice;

grant select on public.wtr_vote_totals to anon, authenticated;
