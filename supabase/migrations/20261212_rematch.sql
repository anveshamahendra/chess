-- Rematch support (2026-12-12)
--
-- A finished game can spawn a rematch game with colors swapped. The old row
-- tracks the offer so both clients see it over the existing realtime UPDATE
-- channel — no new tables, no realtime changes.

alter table public.games
  add column if not exists rematch_game_id uuid references public.games(id);

alter table public.games
  add column if not exists rematch_requested_by uuid references public.profiles(id);

alter table public.games
  add column if not exists rematch_status text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'games_rematch_status_check'
  ) then
    alter table public.games
      add constraint games_rematch_status_check
      check (rematch_status is null or rematch_status in ('pending', 'accepted'));
  end if;
end $$;

comment on column public.games.rematch_status is
  'null = no rematch deal; pending = offer made; accepted = both players navigate to rematch_game_id';
