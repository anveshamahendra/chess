-- Spectator access: any signed-in player may watch a game that has started.
-- Waiting rooms stay participant-only — the room code is the invite secret,
-- and listing lobbies would hand it to everyone. Chat stays player-private
-- (game_messages keeps its participants-only policy from 20261212_social).

drop policy if exists "Games viewable by spectators" on games;
create policy "Games viewable by spectators"
  on games for select using (
    auth.uid() is not null
    and status <> 'waiting'
  );

drop policy if exists "Moves viewable by game spectators" on moves;
create policy "Moves viewable by game spectators"
  on moves for select using (
    exists (
      select 1 from games
      where games.id = moves.game_id
      and games.status <> 'waiting'
    )
  );
