-- Tags: the household's own labels for books ("Classics", "Summer reads"). Shared by
-- everyone in the household, and per book rather than per copy, so a book can be
-- tagged even when it's only in someone's reading history. A tag with its books is a
-- collection: a themed shelf. Names are matched without regard to case.
CREATE TABLE book_tags (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  tag TEXT NOT NULL COLLATE NOCASE CHECK (length(tag) BETWEEN 1 AND 40),
  added_at INTEGER NOT NULL,
  PRIMARY KEY (household_id, edition_id, tag)
);
CREATE INDEX idx_book_tags_tag ON book_tags(household_id, tag);
