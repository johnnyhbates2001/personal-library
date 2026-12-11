-- 1. Books we've borrowed: from a library or a friend, by one person, with an
--    optional due date. Given back = returned_at set; kept as history.
CREATE TABLE borrowings (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  lender TEXT NOT NULL CHECK (length(lender) BETWEEN 1 AND 80),
  borrowed_at INTEGER NOT NULL,
  due_on TEXT CHECK (due_on IS NULL OR due_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  returned_at INTEGER,
  note TEXT CHECK (note IS NULL OR length(note) <= 300),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
-- At most one open borrowing of a book per person.
CREATE UNIQUE INDEX ux_borrowings_open ON borrowings(user_id, edition_id) WHERE returned_at IS NULL;
CREATE INDEX idx_borrowings_household ON borrowings(household_id, edition_id);

-- 2. "You'd like this": a book one housemate suggests to another, with a line of
--    their own. Shown in the recipient's Discover until they act on it or dismiss it.
CREATE TABLE book_suggestions (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  from_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  message TEXT CHECK (message IS NULL OR length(message) BETWEEN 1 AND 280),
  created_at INTEGER NOT NULL,
  dismissed_at INTEGER,
  CHECK (from_user_id <> to_user_id)
);
CREATE UNIQUE INDEX ux_book_suggestions_open ON book_suggestions(from_user_id, to_user_id, edition_id) WHERE dismissed_at IS NULL;
CREATE INDEX idx_book_suggestions_to ON book_suggestions(to_user_id, dismissed_at);
