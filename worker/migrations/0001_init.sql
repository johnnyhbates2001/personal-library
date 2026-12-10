-- Folio initial schema.
--
-- Three layers:
--   1. Bibliographic data shared by everyone: works, editions, authors.
--      An ISBN identifies an EDITION (a specific printing you can hold), never a work.
--   2. Households: the people who share a bookshelf. Every user belongs to exactly one.
--   3. Personal and household data: library copies, reading states, Up Next,
--      wishlists, household edits to book details.
--
-- Rows in layer 1 are never deleted as a side effect of someone removing a book, so
-- one household's actions can't affect another's.

-- ─── Accounts ────────────────────────────────────────────────────────────────────

CREATE TABLE households (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_iterations INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_users_household ON users(household_id);

-- `id` is the SHA-256 of the cookie token, so a copy of this table can't be used to
-- sign in as anyone.
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  renewed_at INTEGER NOT NULL
);

CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- Fixed-window counters for login attempts and metadata lookups.
CREATE TABLE rate_limits (
  key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (key, window_start)
);

-- ─── Bibliographic data (shared) ─────────────────────────────────────────────────

-- Only created when a provider tells us which work an edition belongs to. Folio
-- never guesses a work from a matching title.
CREATE TABLE works (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  ol_work_id TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE authors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  ol_author_id TEXT UNIQUE,
  created_at INTEGER NOT NULL
);

-- Authors without an Open Library id are matched by name, so manual entries by the
-- same author share a row.
CREATE UNIQUE INDEX ux_authors_unlinked_name ON authors(name COLLATE NOCASE) WHERE ol_author_id IS NULL;

CREATE TABLE editions (
  id TEXT PRIMARY KEY,
  work_id TEXT REFERENCES works(id) ON DELETE SET NULL,
  isbn_13 TEXT UNIQUE CHECK (isbn_13 IS NULL OR length(isbn_13) = 13),
  isbn_10 TEXT CHECK (isbn_10 IS NULL OR length(isbn_10) = 10),
  title TEXT NOT NULL CHECK (length(title) > 0),
  subtitle TEXT,
  -- Display form of the authors ("Ursula K. Le Guin, Charles Vess"), kept in step
  -- with edition_authors. Denormalised so listing, searching and sorting need no join.
  authors_text TEXT,
  -- "Tolkien, J. R. R.": surname-first key for sorting by author.
  author_sort TEXT,
  publisher TEXT,
  -- As the provider gives it: "1937", "September 1937", "1937-09-21".
  published_date TEXT,
  page_count INTEGER CHECK (page_count IS NULL OR page_count > 0),
  description TEXT,
  language TEXT,
  edition_name TEXT,
  physical_format TEXT,
  cover_url TEXT,
  ol_edition_id TEXT UNIQUE,
  google_volume_id TEXT UNIQUE,
  source TEXT NOT NULL CHECK (source IN ('openlibrary', 'google', 'manual')),
  created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  fetched_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_editions_work ON editions(work_id);
CREATE INDEX idx_editions_isbn_10 ON editions(isbn_10);

CREATE TABLE edition_authors (
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES authors(id) ON DELETE RESTRICT,
  position INTEGER NOT NULL,
  PRIMARY KEY (edition_id, author_id)
);

CREATE INDEX idx_edition_authors_author ON edition_authors(author_id);

-- ISBNs no provider recognised, so repeated scans of an unknown barcode don't hit
-- the providers every time. Entries are retried after a few days.
CREATE TABLE isbn_misses (
  isbn_13 TEXT PRIMARY KEY,
  checked_at INTEGER NOT NULL
);

-- ─── Household library ───────────────────────────────────────────────────────────

-- One row per physical copy. owner_user_id NULL means the household owns it jointly
-- ("Ours"). Two people can each own a copy of the same edition, but nobody can own
-- the same edition twice (enforced by the unique index below).
CREATE TABLE library_items (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE RESTRICT,
  owner_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  added_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  added_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX ux_library_items_copy ON library_items(household_id, edition_id, IFNULL(owner_user_id, ''));
CREATE INDEX idx_library_items_household_edition ON library_items(household_id, edition_id);
CREATE INDEX idx_library_items_owner ON library_items(owner_user_id);

-- Corrections to book details made by someone in the household. They apply to every
-- member's view of the edition and never touch the shared `editions` row.
-- NULL means "not corrected". An empty string (or 0 for page_count) means "cleared":
-- the household removed a value the provider supplied.
CREATE TABLE household_edition_overrides (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  title TEXT,
  subtitle TEXT,
  authors_text TEXT,
  author_sort TEXT,
  publisher TEXT,
  published_date TEXT,
  page_count INTEGER CHECK (page_count IS NULL OR page_count >= 0),
  description TEXT,
  language TEXT,
  edition_name TEXT,
  cover_url TEXT,
  updated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (household_id, edition_id)
);

-- Per person, per edition: either of you can read any book on the shared shelf.
-- No row means "unread".
CREATE TABLE reading_states (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('unread', 'reading', 'read')),
  started_at INTEGER,
  finished_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, edition_id)
);

CREATE TABLE up_next_entries (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, edition_id)
);

CREATE INDEX idx_up_next_user_position ON up_next_entries(user_id, position);

CREATE TABLE wishlist_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE RESTRICT,
  added_at INTEGER NOT NULL,
  UNIQUE (user_id, edition_id)
);

CREATE INDEX idx_wishlist_user_added ON wishlist_items(user_id, added_at);

-- ─── Integrity rules ─────────────────────────────────────────────────────────────
-- These live in the database so no code path can get them wrong.

-- Up Next may only hold books on the reader's household shelf.
CREATE TRIGGER trg_up_next_requires_library
BEFORE INSERT ON up_next_entries
WHEN NOT EXISTS (
  SELECT 1 FROM library_items li
  JOIN users u ON u.household_id = li.household_id
  WHERE u.id = NEW.user_id AND li.edition_id = NEW.edition_id
)
BEGIN
  SELECT RAISE(ABORT, 'up_next_requires_library');
END;

-- Finishing a book takes it off that reader's Up Next.
CREATE TRIGGER trg_reading_states_read_insert
AFTER INSERT ON reading_states
WHEN NEW.status = 'read'
BEGIN
  DELETE FROM up_next_entries WHERE user_id = NEW.user_id AND edition_id = NEW.edition_id;
END;

CREATE TRIGGER trg_reading_states_read_update
AFTER UPDATE OF status ON reading_states
WHEN NEW.status = 'read'
BEGIN
  DELETE FROM up_next_entries WHERE user_id = NEW.user_id AND edition_id = NEW.edition_id;
END;

-- When the household's last copy of an edition goes, everything personal that hung
-- off it goes too: Up Next entries, reading states and household edits. The shared
-- edition row stays.
CREATE TRIGGER trg_library_items_last_copy_removed
AFTER DELETE ON library_items
WHEN NOT EXISTS (
  SELECT 1 FROM library_items WHERE household_id = OLD.household_id AND edition_id = OLD.edition_id
)
BEGIN
  DELETE FROM up_next_entries
    WHERE edition_id = OLD.edition_id
      AND user_id IN (SELECT id FROM users WHERE household_id = OLD.household_id);
  DELETE FROM reading_states
    WHERE edition_id = OLD.edition_id
      AND user_id IN (SELECT id FROM users WHERE household_id = OLD.household_id);
  DELETE FROM household_edition_overrides
    WHERE household_id = OLD.household_id AND edition_id = OLD.edition_id;
END;
