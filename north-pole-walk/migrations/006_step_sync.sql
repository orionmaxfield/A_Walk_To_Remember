-- Migration 006: step sync (daily step totals from a walker's phone).
-- For the record only: the app creates these two tables itself on first use
-- (functions/lib/steps.js), so this does not need to be run by hand.

CREATE TABLE IF NOT EXISTS step_days (
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,                 -- YYYY-MM-DD, the walker's calendar day
  steps INTEGER NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS step_keys (
  user_id TEXT PRIMARY KEY,          -- one key per walker
  key_hash TEXT NOT NULL UNIQUE,     -- SHA-256 of the key; the key itself is never stored
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT
);
