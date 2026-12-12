-- Social layer: friends, in-game chat, quick-match queue, and direct game
-- invites. One paste, idempotent.

-- ============ FRIEND REQUESTS ============
-- The pair is stored canonically (user_a < user_b) so A→B and B→A can never
-- become two rows; requested_by records who asked, which is all the pending
-- accept/decline/cancel logic needs.
create table if not exists friend_requests (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references profiles(id) on delete cascade,
  user_b uuid not null references profiles(id) on delete cascade,
  requested_by uuid not null references profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamp with time zone not null default now(),
  constraint friend_requests_ordered_pair check (user_a < user_b),
  constraint friend_requests_requester_in_pair check (requested_by = user_a or requested_by = user_b),
  unique (user_a, user_b)
);

create index if not exists friend_requests_user_b_idx
  on friend_requests (user_b);

alter table friend_requests enable row level security;

drop policy if exists "Friend requests viewable by participants" on friend_requests;
create policy "Friend requests viewable by participants"
  on friend_requests for select using (
    auth.uid() = user_a or auth.uid() = user_b
  );

-- Backstop: client DML is revoked below, all writes go through the
-- service-role API routes.
drop policy if exists "Participants can insert friend requests" on friend_requests;
create policy "Participants can insert friend requests"
  on friend_requests for insert
  with check (auth.uid() = requested_by);

revoke insert, update, delete on table friend_requests from anon, authenticated;

-- ============ GAME MESSAGES ============
create table if not exists game_messages (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references games(id) on delete cascade,
  sender_id uuid not null references profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 300),
  created_at timestamp with time zone not null default now()
);

create index if not exists game_messages_game_created_idx
  on game_messages (game_id, created_at);

alter table game_messages enable row level security;

-- Chat stays between the two players: spectators can watch the board but
-- not read the players' conversation.
drop policy if exists "Participants can read game messages" on game_messages;
create policy "Participants can read game messages"
  on game_messages for select using (
    exists (
      select 1 from games
      where games.id = game_messages.game_id
      and (games.white_player_id = auth.uid() or games.black_player_id = auth.uid())
    )
  );

drop policy if exists "Participants can insert game messages" on game_messages;
create policy "Participants can insert game messages"
  on game_messages for insert with check (
    sender_id = auth.uid()
    and exists (
      select 1 from games
      where games.id = game_messages.game_id
      and (games.white_player_id = auth.uid() or games.black_player_id = auth.uid())
    )
  );

revoke insert, update, delete on table game_messages from anon, authenticated;

-- ============ MATCHMAKING QUEUE ============
-- Server-only (no policies at all): queued players poll POST /api/matchmaking,
-- which heartbeats their row and pops the oldest fresh opponent for the same
-- time control. claimed_game_id marks the row of a player someone already
-- paired so a concurrent poll can't match them twice; the matched player
-- reads it back to learn their room code.
create table if not exists matchmaking_queue (
  player_id uuid primary key references profiles(id) on delete cascade,
  time_control_minutes integer not null,
  time_control_increment integer not null,
  is_rated boolean not null default true,
  claimed_game_id uuid references games(id) on delete set null,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now()
);

alter table matchmaking_queue enable row level security;

revoke select, insert, update, delete on table matchmaking_queue from anon, authenticated;

-- ============ DIRECT GAME INVITES ============
-- A friend challenge sets invitee_id; the waiting room then only admits that
-- player (join route checks it, and the participant RLS policy below lets
-- them read the lobby before joining).
alter table games add column if not exists invitee_id uuid references profiles(id);

drop policy if exists "Participants can view their games" on games;
create policy "Participants can view their games"
  on games for select using (
    auth.uid() = white_player_id
    or auth.uid() = black_player_id
    or auth.uid() = invitee_id
  );

-- ============ REALTIME ============
-- Chat and friend-request updates arrive over postgres_changes; both tables
-- must be in the publication (RLS still scopes every event to the reader).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'friend_requests'
  ) then
    alter publication supabase_realtime add table friend_requests;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_messages'
  ) then
    alter publication supabase_realtime add table game_messages;
  end if;
end $$;
