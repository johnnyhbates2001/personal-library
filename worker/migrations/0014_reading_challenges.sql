-- Optional reading challenges. Nobody has any until they choose one for a year;
-- progress is worked out from what they read, so only the choice is stored.
CREATE TABLE reading_challenges (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  year INTEGER NOT NULL CHECK (year BETWEEN 1900 AND 3000),
  challenge TEXT NOT NULL CHECK (length(challenge) BETWEEN 1 AND 40),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, year, challenge)
);
