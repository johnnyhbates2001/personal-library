-- The virtual bookshelf: rooms hold bookcases, bookcases hold shelves (numbered
-- from the top), and each copy can stand on one shelf in a left-to-right order.
-- A shelved copy's `location` text is kept as "Room · Bookcase · Shelf 2", so the
-- Where filter, search and Pick by place carry on working unchanged.
CREATE TABLE rooms (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 30),
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_rooms_household ON rooms(household_id, position);

CREATE TABLE bookcases (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 30),
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_bookcases_room ON bookcases(room_id, position);

CREATE TABLE shelves (
  id TEXT PRIMARY KEY,
  bookcase_id TEXT NOT NULL REFERENCES bookcases(id) ON DELETE CASCADE,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_shelves_bookcase ON shelves(bookcase_id, position);

ALTER TABLE library_items ADD COLUMN shelf_id TEXT REFERENCES shelves(id) ON DELETE SET NULL;
ALTER TABLE library_items ADD COLUMN shelf_position INTEGER;
CREATE INDEX idx_library_items_shelf ON library_items(shelf_id, shelf_position);
