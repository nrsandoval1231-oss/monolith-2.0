-- Only metadata survives deletion. Never retain text, source refs or text hashes.
CREATE TABLE capture_tombstones (
  owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  capture_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  deleted_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  object_cleanup text NOT NULL CHECK (object_cleanup IN ('pending','not_applicable')),
  PRIMARY KEY(owner_id,capture_id),
  UNIQUE(owner_id,idempotency_key)
);
ALTER TABLE audit_events DROP CONSTRAINT audit_events_owner_id_capture_id_fkey;
ALTER TABLE audit_events DROP CONSTRAINT audit_events_action_check;
ALTER TABLE audit_events ADD CONSTRAINT audit_events_action_check CHECK (action IN ('capture.created','capture.deleted','capture.corrected'));
CREATE TABLE corrections (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  capture_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  text text NOT NULL CHECK (length(text) <= 10000),
  base_version integer NOT NULL CHECK (base_version >= 0),
  idempotency_key uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(capture_id,version),
  UNIQUE(owner_id,idempotency_key),
  FOREIGN KEY(owner_id,capture_id) REFERENCES captures(owner_id,id) ON DELETE CASCADE
);
CREATE FUNCTION preserve_correction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'correction versions are immutable'; END $$;
CREATE TRIGGER corrections_immutable BEFORE UPDATE ON corrections FOR EACH ROW EXECUTE FUNCTION preserve_correction();
-- Future R2 adapter must consume these intents before uploads can be enabled.
-- No object deletion is claimed just because a task exists.
CREATE TABLE object_deletion_tasks (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  capture_id uuid NOT NULL,
  object_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed')),
  created_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(owner_id,capture_id,object_key)
);
CREATE FUNCTION reject_deleted_capture() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.owner_id || ':' || NEW.idempotency_key::text,0));
  IF EXISTS(SELECT 1 FROM capture_tombstones WHERE owner_id=NEW.owner_id AND idempotency_key=NEW.idempotency_key) THEN
    RAISE EXCEPTION 'deleted submission cannot be recreated';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER captures_no_resurrection BEFORE INSERT ON captures FOR EACH ROW EXECUTE FUNCTION reject_deleted_capture();
