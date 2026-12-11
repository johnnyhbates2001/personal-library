-- Re-reads: a book you've finished before and read again. reading_states keeps the
-- current (or latest) read; each earlier finished read is kept here with its own
-- dates and the rating you gave it then. Dates may be missing for a read from long
-- ago ("I read this at school").
CREATE TABLE past_reads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  started_at INTEGER,
  finished_at INTEGER,
  rating INTEGER CHECK (rating BETWEEN 1 AND 5),
  created_at INTEGER NOT NULL,
  CHECK (started_at IS NULL OR finished_at IS NULL OR started_at <= finished_at)
);
CREATE INDEX idx_past_reads_user_edition ON past_reads(user_id, edition_id, finished_at);
