-- Per-person star ratings (1–5). NULL means not rated. Stored with the reading
-- state, so it is personal and goes away with it when the household's last copy
-- of the book is removed.
ALTER TABLE reading_states ADD COLUMN rating INTEGER CHECK (rating BETWEEN 1 AND 5);
