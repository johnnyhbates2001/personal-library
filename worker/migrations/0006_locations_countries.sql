-- Where each copy lives, and where each author is from.

-- Free text, e.g. "Living room · shelf 2". Per copy: two copies can be in different rooms.
ALTER TABLE library_items ADD COLUMN location TEXT CHECK (location IS NULL OR length(location) BETWEEN 1 AND 80);
CREATE INDEX idx_library_items_location ON library_items(household_id, location);

-- From Wikidata: the author's country (ISO 3166-1 numeric, as world maps use, and an
-- English name). Their citizenship, or where they were born when Wikidata gives no
-- current country. Checked about once a month.
ALTER TABLE authors ADD COLUMN country_code TEXT;
ALTER TABLE authors ADD COLUMN country_name TEXT;
ALTER TABLE authors ADD COLUMN wikidata_checked_at INTEGER;
