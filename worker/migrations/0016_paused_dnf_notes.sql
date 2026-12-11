-- 1. Two more reading statuses: "paused" (put down for now, still started) and
--    "did_not_finish" (gave up; finished_at is when). SQLite can't change a CHECK,
--    so the table is rebuilt with the same columns, triggers and index. The library
--    trigger that reads reading_states is dropped first and made again after, so the
--    rename never sees a missing table.
PRAGMA defer_foreign_keys = true;

DROP TRIGGER trg_library_items_last_copy_removed;

CREATE TABLE reading_states_new (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('unread', 'reading', 'read', 'paused', 'did_not_finish')),
  started_at INTEGER,
  finished_at INTEGER,
  updated_at INTEGER NOT NULL,
  rating INTEGER CHECK (rating BETWEEN 1 AND 5),
  progress_page INTEGER CHECK (progress_page IS NULL OR progress_page >= 0),
  PRIMARY KEY (user_id, edition_id)
);
INSERT INTO reading_states_new (user_id, edition_id, status, started_at, finished_at, updated_at, rating, progress_page)
  SELECT user_id, edition_id, status, started_at, finished_at, updated_at, rating, progress_page FROM reading_states;
DROP TABLE reading_states;
ALTER TABLE reading_states_new RENAME TO reading_states;

CREATE INDEX idx_reading_states_finished ON reading_states(user_id, finished_at);

CREATE TRIGGER trg_reading_states_read_insert
AFTER INSERT ON reading_states
WHEN NEW.status IN ('read', 'did_not_finish')
BEGIN
  DELETE FROM up_next_entries WHERE user_id = NEW.user_id AND edition_id = NEW.edition_id;
END;

CREATE TRIGGER trg_reading_states_read_update
AFTER UPDATE OF status ON reading_states
WHEN NEW.status IN ('read', 'did_not_finish')
BEGIN
  DELETE FROM up_next_entries WHERE user_id = NEW.user_id AND edition_id = NEW.edition_id;
END;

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
    WHERE edition_id = OLD.edition_id AND status = 'unread' AND rating IS NULL
      AND user_id IN (SELECT id FROM users WHERE household_id = OLD.household_id);
  DELETE FROM household_edition_overrides
    WHERE household_id = OLD.household_id AND edition_id = OLD.edition_id
      AND NOT EXISTS (
        SELECT 1 FROM reading_states r JOIN users u ON u.id = r.user_id
        WHERE r.edition_id = OLD.edition_id AND u.household_id = OLD.household_id
      );
END;

-- 2. Private notes and favourite quotes on a book: yours to write, your housemate
--    can read them. A quote can say which page it's on.
CREATE TABLE book_notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('note', 'quote')),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  page INTEGER CHECK (page IS NULL OR page > 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_book_notes_edition ON book_notes(edition_id, created_at);
CREATE INDEX idx_book_notes_user ON book_notes(user_id);
