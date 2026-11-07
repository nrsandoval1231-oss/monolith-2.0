CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE users (
  id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE captures (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('text','image','audio')),
  original_text text,
  original_ref text,
  captured_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL DEFAULT 'web',
  idempotency_key uuid NOT NULL,
  state text NOT NULL DEFAULT 'stored' CHECK (state IN ('stored','queued','processing','failed','ready')),
  UNIQUE (owner_id, idempotency_key),
  UNIQUE (owner_id, id),
  CHECK ((type = 'text' AND original_text IS NOT NULL AND length(btrim(original_text)) > 0 AND length(original_text) <= 10000 AND original_ref IS NULL)
    OR (type IN ('image','audio') AND original_ref IS NOT NULL AND original_text IS NULL))
);
CREATE INDEX captures_owner_chronology ON captures(owner_id, created_at DESC, id DESC);
CREATE FUNCTION preserve_capture_original() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.id, NEW.owner_id, NEW.type, NEW.original_text, NEW.original_ref, NEW.captured_at, NEW.created_at, NEW.source, NEW.idempotency_key)
     IS DISTINCT FROM ROW(OLD.id, OLD.owner_id, OLD.type, OLD.original_text, OLD.original_ref, OLD.captured_at, OLD.created_at, OLD.source, OLD.idempotency_key) THEN
    RAISE EXCEPTION 'capture originals are immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER captures_immutable BEFORE UPDATE ON captures FOR EACH ROW EXECUTE FUNCTION preserve_capture_original();
CREATE TABLE audit_events (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  capture_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('capture.created')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, capture_id) REFERENCES captures(owner_id, id) ON DELETE CASCADE
);
-- Storage foundations only: no processor or upload endpoint writes these yet.
CREATE TABLE artifacts (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  capture_id uuid NOT NULL,
  object_key text NOT NULL UNIQUE,
  media_type text NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size > 0),
  sha256 text NOT NULL,
  FOREIGN KEY (owner_id, capture_id) REFERENCES captures(owner_id, id) ON DELETE CASCADE
);
CREATE TABLE processing_jobs (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  capture_id uuid NOT NULL,
  processor_version text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending','running','failed','completed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  error_code text,
  UNIQUE (capture_id, processor_version),
  FOREIGN KEY (owner_id, capture_id) REFERENCES captures(owner_id, id) ON DELETE CASCADE
);
CREATE TABLE memories (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  capture_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('idea','decision','claim','entity')),
  text text NOT NULL,
  evidence_kind text NOT NULL CHECK (evidence_kind IN ('quotation','inference')),
  span_start integer NOT NULL CHECK (span_start >= 0),
  span_end integer NOT NULL CHECK (span_end > span_start),
  source_sha256 text NOT NULL,
  model text NOT NULL,
  prompt_version text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  confidence real NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  review_state text NOT NULL CHECK (review_state IN ('unreviewed','accepted','rejected','corrected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, capture_id) REFERENCES captures(owner_id, id) ON DELETE CASCADE
);
