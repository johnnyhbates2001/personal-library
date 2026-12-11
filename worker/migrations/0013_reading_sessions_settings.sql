-- Reading sessions, and where stories are set.

-- 1. A reading session: a day you read a book, and how far you got. One row per
--    person, book and day (in the reader's own time zone, as YYYY-MM-DD), so a day
--    with several sittings is one session. start_page is where you began that day
--    (null when unknown); end_page is where you stopped. Minutes are optional.
--    Sessions are your own history: they stay when you finish the book, and go if
--    you set it back to unread.
CREATE TABLE reading_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  start_page INTEGER CHECK (start_page IS NULL OR start_page >= 0),
  end_page INTEGER NOT NULL CHECK (end_page >= 0),
  minutes INTEGER CHECK (minutes IS NULL OR minutes BETWEEN 1 AND 1440),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (start_page IS NULL OR start_page <= end_page),
  UNIQUE (user_id, edition_id, day)
);
CREATE INDEX idx_reading_sessions_user_day ON reading_sessions(user_id, day);

-- 2. Where a work's story is set, from Wikidata's "narrative location" (P840): a
--    JSON array of {code, name, place} (ISO 3166-1 numeric country, its English
--    name, and the place as Wikidata names it, e.g. "London"). Places with no
--    country (Middle-earth) are left out. Checked about once a month, separately
--    from series so works already looked up get their settings straight away.
ALTER TABLE works ADD COLUMN settings TEXT;
ALTER TABLE works ADD COLUMN settings_checked_at INTEGER;
