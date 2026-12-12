-- Vs-bot games: the bot has no profile, so the human is the only participant
-- and the bot side stays null. bot_difficulty records which engine level was
-- played so the dashboard and analysis can label the opponent.
alter table games add column if not exists bot_difficulty text;

comment on column games.bot_difficulty is
  'Set for vs-bot games (easy | medium | hard | master); null for human games.';
