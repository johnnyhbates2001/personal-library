-- Recommendations ("Discover").
--
-- Open Library subjects for each work (a JSON array of strings, as Open Library
-- gives them). They describe what a book is about and drive each person's taste.
ALTER TABLE works ADD COLUMN subjects TEXT;
ALTER TABLE works ADD COLUMN subjects_fetched_at INTEGER;

-- Each person's current picks, recomputed about once a day or when their ratings
-- and lists change. Books are Open Library works, not yet in Folio.
CREATE TABLE recommendations (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ol_work_id TEXT NOT NULL,
  rank INTEGER NOT NULL,
  title TEXT NOT NULL,
  authors TEXT,
  cover_url TEXT,
  first_publish_year INTEGER,
  ol_edition_id TEXT,
  reason TEXT NOT NULL,
  badge TEXT CHECK (badge IN ('trending', 'bestseller')),
  score REAL NOT NULL,
  PRIMARY KEY (user_id, ol_work_id)
);

CREATE TABLE recommendation_runs (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  computed_at INTEGER,
  started_at INTEGER,
  fingerprint TEXT,
  personalised INTEGER NOT NULL DEFAULT 0
);

-- "Not for me": never suggest this work to this person again.
CREATE TABLE recommendation_dismissals (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ol_work_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, ol_work_id)
);
