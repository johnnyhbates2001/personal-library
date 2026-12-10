-- Series, typical page counts and reading progress.

-- A book's series ("Mistborn") and its place in it ("1", "0.5"). Filled in from
-- Wikidata (through the work) or from an import, and correctable per household like
-- any other detail.
ALTER TABLE editions ADD COLUMN series_name TEXT;
ALTER TABLE editions ADD COLUMN series_number TEXT;
ALTER TABLE household_edition_overrides ADD COLUMN series_name TEXT;
ALTER TABLE household_edition_overrides ADD COLUMN series_number TEXT;
CREATE INDEX idx_editions_series ON editions(series_name);

-- What Wikidata says about each work, checked about once a month. page_count_median
-- is Open Library's typical page count across the work's editions, used when an
-- edition has no page count of its own.
ALTER TABLE works ADD COLUMN series_qid TEXT;
ALTER TABLE works ADD COLUMN series_name TEXT;
ALTER TABLE works ADD COLUMN series_number TEXT;
ALTER TABLE works ADD COLUMN page_count_median INTEGER CHECK (page_count_median IS NULL OR page_count_median > 0);
ALTER TABLE works ADD COLUMN enriched_at INTEGER;
CREATE INDEX idx_works_series_qid ON works(series_qid);

-- Every book in a Wikidata series, as Open Library works, for "In this series" and
-- "next in the series". Public data, shared by every household.
CREATE TABLE series_books (
  series_qid TEXT NOT NULL,
  ol_work_id TEXT NOT NULL,
  position TEXT,
  sort_key REAL,
  title TEXT NOT NULL,
  authors TEXT,
  cover_url TEXT,
  ol_edition_id TEXT,
  first_publish_year INTEGER,
  PRIMARY KEY (series_qid, ol_work_id)
);

CREATE TABLE series_fetches (
  series_qid TEXT PRIMARY KEY,
  name TEXT,
  fetched_at INTEGER NOT NULL
);

-- The page you're on while reading. Optional, and cleared when you finish.
ALTER TABLE reading_states ADD COLUMN progress_page INTEGER CHECK (progress_page IS NULL OR progress_page >= 0);
