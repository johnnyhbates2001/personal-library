-- What each stored pick is about (its authors and subjects, as JSON), so it can be
-- weighed against a housemate's taste too: "A book you'd both like" in Discover.
-- Picks stored before this have none until they are next worked out (within a day).
ALTER TABLE recommendations ADD COLUMN facts TEXT;
