CREATE INDEX IF NOT EXISTS captures_web_original_fts
  ON captures USING gin (to_tsvector('english', original_text))
  WHERE source='web' AND note_version=0;
CREATE INDEX IF NOT EXISTS note_revisions_text_fts
  ON note_revisions USING gin (to_tsvector('english', text));
