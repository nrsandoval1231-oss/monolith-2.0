-- Distinguish decisions the owner made directly from owner decisions copied onto
-- re-extracted memories during reprocessing. Existing rows were all direct.
ALTER TABLE memory_reviews
  ADD COLUMN origin text NOT NULL DEFAULT 'owner' CHECK(origin IN ('owner','carried'));
