-- Special copies: signed, first editions, sentimental ones. Per copy, since two
-- copies of one edition can be quite different. Tags are a comma-separated list of
-- known slugs (checked by the API); the note says more, e.g. "Signed at Hay, 2019".
ALTER TABLE library_items ADD COLUMN special_tags TEXT CHECK (special_tags IS NULL OR length(special_tags) BETWEEN 1 AND 200);
ALTER TABLE library_items ADD COLUMN special_note TEXT CHECK (special_note IS NULL OR length(special_note) BETWEEN 1 AND 300);
