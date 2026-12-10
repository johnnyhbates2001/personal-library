-- Wishing for a book rather than one edition of it. The item still points at an
-- edition (a typical one, for the cover and details), but buying any edition of the
-- same work fulfils it.
ALTER TABLE wishlist_items ADD COLUMN any_edition INTEGER NOT NULL DEFAULT 0 CHECK (any_edition IN (0, 1));
