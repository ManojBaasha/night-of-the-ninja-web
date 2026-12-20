-- Night of the Ninja: Accounts, Sessions, Rate Limits, and Player Statistics
-- SQLite / Cloudflare D1 migration

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  avatar_standee INTEGER NOT NULL DEFAULT 1 CHECK (avatar_standee >= 1 AND avatar_standee <= 11),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS login_rate_limits (
  rate_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS player_stats (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  games_played INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  rounds_played INTEGER NOT NULL DEFAULT 0,
  rounds_survived INTEGER NOT NULL DEFAULT 0,
  kills INTEGER NOT NULL DEFAULT 0,
  lotus_rounds INTEGER NOT NULL DEFAULT 0,
  lotus_wins INTEGER NOT NULL DEFAULT 0,
  crane_rounds INTEGER NOT NULL DEFAULT 0,
  crane_wins INTEGER NOT NULL DEFAULT 0,
  ronin_rounds INTEGER NOT NULL DEFAULT 0,
  ronin_wins INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_player_stats_wins ON player_stats(wins DESC, games_played ASC);
CREATE INDEX IF NOT EXISTS idx_player_stats_games ON player_stats(games_played DESC);

CREATE TABLE IF NOT EXISTS player_card_stats (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_kind TEXT NOT NULL,
  play_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, card_kind)
);

CREATE INDEX IF NOT EXISTS idx_player_card_stats_user_count
  ON player_card_stats(user_id, play_count DESC);
