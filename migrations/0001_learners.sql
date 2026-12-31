-- One row per learner: the merged `dawn-learner-v1` record of all their devices.
-- `owner` = <account system>:<user id>. No email here; the account system keeps it.
-- `rev` goes up by one on every write; a write names the rev it read, so no device overwrites another blindly.
CREATE TABLE IF NOT EXISTS learners (
  owner TEXT PRIMARY KEY,
  record TEXT NOT NULL,
  rev INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
