-- Snapshots are independent of editable character IDs and account sessions.
CREATE TABLE IF NOT EXISTS character_shares (
  view_hash TEXT PRIMARY KEY,
  manage_hash TEXT NOT NULL UNIQUE,
  creator_bucket TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS shares_expiration ON character_shares(expires_at);
CREATE INDEX IF NOT EXISTS shares_creator ON character_shares(creator_bucket, expires_at);
