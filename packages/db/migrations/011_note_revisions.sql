ALTER TABLE captures ADD COLUMN note_version integer NOT NULL DEFAULT 0 CHECK (note_version >= 0);
ALTER TABLE captures ADD COLUMN edited_at timestamptz(3);
CREATE INDEX captures_owner_activity ON captures(owner_id, COALESCE(edited_at,created_at) DESC, id DESC);

CREATE TABLE note_revisions (
  owner_id text NOT NULL,
  capture_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  text text NOT NULL CHECK (length(btrim(text)) BETWEEN 1 AND 10000),
  created_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  operation_id uuid NOT NULL,
  PRIMARY KEY (owner_id,capture_id,version),
  UNIQUE (owner_id,operation_id),
  FOREIGN KEY (owner_id,capture_id) REFERENCES captures(owner_id,id) ON DELETE CASCADE
);
CREATE TRIGGER note_revisions_immutable BEFORE UPDATE ON note_revisions
  FOR EACH ROW EXECUTE FUNCTION preserve_correction();

ALTER TABLE processing_jobs ADD COLUMN note_version integer NOT NULL DEFAULT 0;
ALTER TABLE corrections ADD COLUMN note_version integer NOT NULL DEFAULT 0;

-- Both insert paths already serialize on the capture. Stamp jobs created by the
-- existing correction trigger as well as jobs created through the application.
CREATE FUNCTION stamp_note_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT note_version INTO NEW.note_version FROM captures
    WHERE owner_id=NEW.owner_id AND id=NEW.capture_id;
  RETURN NEW;
END $$;
CREATE TRIGGER jobs_note_version BEFORE INSERT ON processing_jobs
  FOR EACH ROW EXECUTE FUNCTION stamp_note_version();
CREATE TRIGGER corrections_note_version BEFORE INSERT ON corrections
  FOR EACH ROW EXECUTE FUNCTION stamp_note_version();
