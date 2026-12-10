-- 1. Reading history. Reading states no longer depend on owning the book, so
--    books read from libraries, e-readers or friends (and books given away after
--    reading) stay in each person's history, stats and taste. When the household's
--    last copy goes, only what made no sense without the book is removed: Up Next
--    entries and "unread" states with no rating. Household corrections stay while
--    anyone in the household still has the book in their history.
DROP TRIGGER trg_library_items_last_copy_removed;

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

CREATE INDEX IF NOT EXISTS idx_reading_states_finished ON reading_states(user_id, finished_at);

-- 2. Loans: a copy lent to someone outside the household. One open loan per copy.
CREATE TABLE loans (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  copy_id TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  borrower TEXT NOT NULL CHECK (length(borrower) BETWEEN 1 AND 80),
  lent_at INTEGER NOT NULL,
  returned_at INTEGER,
  lent_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  note TEXT CHECK (note IS NULL OR length(note) <= 300),
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_loans_one_open_per_copy ON loans(copy_id) WHERE returned_at IS NULL;
CREATE INDEX idx_loans_household ON loans(household_id, returned_at);

-- 3. Yearly reading goals, per person.
CREATE TABLE reading_goals (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  year INTEGER NOT NULL CHECK (year BETWEEN 1900 AND 3000),
  target INTEGER NOT NULL CHECK (target BETWEEN 1 AND 1000),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, year)
);
