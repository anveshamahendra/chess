-- Race guards for live games (2026-12-06)
--
-- 0. Repair first: games finished before this migration existed could have
--    Elo applied twice (retry / racing completion paths), which leaves
--    duplicate (player, game) history rows the unique index below rejects,
--    plus inflated W/L/D counters. Dedup keeps the most recent row — the one
--    whose rating_after matches how the chain actually continued — and then
--    rebuilds the counters from the surviving history.
-- 1. One row per (game, move number): a backstop against two simultaneous
--    move requests recording the same ply (the API also guards on
--    fen_current, this makes it a hard database invariant).
-- 2. One rating-history row per (player, game): makes apply_elo_update
--    idempotent so a retry after a transient failure — or a double call from
--    racing completion paths — can never double-count a result.

-- 0a. Drop duplicate history rows, keep the newest per (player, game).
delete from public.rating_history
where id in (
  select id from (
    select id,
           row_number() over (
             partition by player_id, game_id
             order by created_at desc, id desc
           ) as rn
    from public.rating_history
  ) ranked
  where rn > 1
);

-- 0b. Rebuild games_played / W / L / D from the surviving history so a
--     doubly-applied game counts once. Players with no history keep their
--     current counters untouched.
with agg as (
  select
    rh.player_id,
    count(*) as games_played,
    sum(case when (rh.player_id = g.white_player_id and g.result = '1-0')
              or (rh.player_id = g.black_player_id and g.result = '0-1')
             then 1 else 0 end) as wins,
    sum(case when (rh.player_id = g.white_player_id and g.result = '0-1')
              or (rh.player_id = g.black_player_id and g.result = '1-0')
             then 1 else 0 end) as losses,
    sum(case when g.result = '1/2-1/2' then 1 else 0 end) as draws
  from public.rating_history rh
  join public.games g on g.id = rh.game_id
  group by rh.player_id
)
update public.profiles p
set games_played = a.games_played,
    wins = a.wins,
    losses = a.losses,
    draws = a.draws
from agg a
where p.id = a.player_id;

create unique index if not exists moves_game_move_number_key
  on public.moves (game_id, move_number);

create unique index if not exists rating_history_player_game_key
  on public.rating_history (player_id, game_id);

-- Idempotent Elo: return early when this game has already been applied, and
-- translate a concurrent double-call (unique violation on the insert) into a
-- no-op instead of an exception after profiles were already updated.
create or replace function public.apply_elo_update(
  p_game_id uuid,
  p_white_score numeric,
  p_black_score numeric
) returns void as $$
declare
  v_white_id uuid;
  v_black_id uuid;
  v_white_rating integer;
  v_black_rating integer;
  v_white_games integer;
  v_black_games integer;
  v_white_k integer;
  v_black_k integer;
  v_white_expected numeric;
  v_black_expected numeric;
  v_white_new integer;
  v_black_new integer;
begin
  if p_white_score is null
     or p_black_score is null
     or p_white_score not in (0, 0.5, 1)
     or p_black_score not in (0, 0.5, 1)
     or p_white_score + p_black_score <> 1 then
    raise exception 'apply_elo_update: invalid scores';
  end if;

  -- Already applied for this game — nothing to do.
  if exists (
    select 1 from public.rating_history
    where game_id = p_game_id
    limit 1
  ) then
    return;
  end if;

  select white_player_id, black_player_id into v_white_id, v_black_id
  from public.games where id = p_game_id;

  select rating, games_played into v_white_rating, v_white_games
  from public.profiles where id = v_white_id;

  select rating, games_played into v_black_rating, v_black_games
  from public.profiles where id = v_black_id;

  v_white_k := case when v_white_games < 30 then 32 else 16 end;
  v_black_k := case when v_black_games < 30 then 32 else 16 end;

  v_white_expected := 1.0 / (1 + power(10, (v_black_rating - v_white_rating) / 400.0));
  v_black_expected := 1.0 / (1 + power(10, (v_white_rating - v_black_rating) / 400.0));

  v_white_new := round(v_white_rating + v_white_k * (p_white_score - v_white_expected));
  v_black_new := round(v_black_rating + v_black_k * (p_black_score - v_black_expected));

  begin
    insert into public.rating_history (player_id, game_id, rating_before, rating_after)
    values (v_white_id, p_game_id, v_white_rating, v_white_new),
           (v_black_id, p_game_id, v_black_rating, v_black_new);
  exception when unique_violation then
    -- A concurrent call won the race; profiles are being (or already were)
    -- updated by that call — do not apply twice.
    return;
  end;

  update public.profiles set
    rating = v_white_new,
    games_played = games_played + 1,
    wins = wins + (case when p_white_score = 1 then 1 else 0 end),
    losses = losses + (case when p_white_score = 0 then 1 else 0 end),
    draws = draws + (case when p_white_score = 0.5 then 1 else 0 end)
  where id = v_white_id;

  update public.profiles set
    rating = v_black_new,
    games_played = games_played + 1,
    wins = wins + (case when p_black_score = 1 then 1 else 0 end),
    losses = losses + (case when p_black_score = 0 then 1 else 0 end),
    draws = draws + (case when p_black_score = 0.5 then 1 else 0 end)
  where id = v_black_id;
end;
$$ language plpgsql security definer set search_path = '';

-- SECURITY DEFINER + default EXECUTE for PUBLIC would let any anon caller
-- forge ratings; only the service-role API routes may call this.
revoke execute on function public.apply_elo_update(uuid, numeric, numeric)
  from public, anon, authenticated;
grant execute on function public.apply_elo_update(uuid, numeric, numeric)
  to service_role;
