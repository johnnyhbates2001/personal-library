-- New books by authors each person likes, found when their Discover picks are worked
-- out (about once a day). seen_at is set once they've been shown in Discover, so the
-- app can say when there's something new. Books older than last year drop off.
CREATE TABLE new_releases (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ol_work_id TEXT NOT NULL,
  title TEXT NOT NULL,
  authors TEXT,
  cover_url TEXT,
  year INTEGER NOT NULL,
  ol_edition_id TEXT,
  reason TEXT NOT NULL,
  found_at INTEGER NOT NULL,
  seen_at INTEGER,
  PRIMARY KEY (user_id, ol_work_id)
);
