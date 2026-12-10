-- When a book (the work, not this edition) was first published, from Open Library.
-- Lets the library sort Pride and Prejudice under 1813, not under its 1991 reprint.
ALTER TABLE works ADD COLUMN first_publish_year INTEGER CHECK (first_publish_year IS NULL OR first_publish_year BETWEEN -3000 AND 3000);

-- Look every work up again so the year is filled in for books already on shelves.
UPDATE works SET enriched_at = NULL WHERE ol_work_id IS NOT NULL;
