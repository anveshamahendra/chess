-- Puzzle rating/streak stats used to live in localStorage and vanished with
-- the browser. One row per player follows the account across devices; the
-- client seeds it from any existing local progress on first save.
create table if not exists puzzle_stats (
  player_id uuid primary key references profiles(id) on delete cascade,
  rating integer not null default 1200,
  solved integer not null default 0,
  failed integer not null default 0,
  streak integer not null default 0,
  best_streak integer not null default 0,
  updated_at timestamp with time zone default now()
);

alter table puzzle_stats enable row level security;

drop policy if exists "Own stats readable" on puzzle_stats;
create policy "Own stats readable"
  on puzzle_stats for select
  using (auth.uid() = player_id);

-- Backstop: client DML is revoked below, all writes go through the
-- service-role API route.
drop policy if exists "Own stats writable" on puzzle_stats;
create policy "Own stats writable"
  on puzzle_stats for insert
  with check (auth.uid() = player_id);

drop policy if exists "Own stats updatable" on puzzle_stats;
create policy "Own stats updatable"
  on puzzle_stats for update
  using (auth.uid() = player_id)
  with check (auth.uid() = player_id);

revoke insert, update, delete on table puzzle_stats from anon, authenticated;
