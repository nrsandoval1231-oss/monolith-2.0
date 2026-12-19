-- A generated projection is replaced atomically with the existing job's memories.
-- Owner choices have an independent lifetime and cannot be overwritten by the worker.
CREATE TABLE note_organization (
  owner_id text NOT NULL,
  capture_id uuid NOT NULL,
  note_version integer NOT NULL CHECK (note_version >= 0),
  source_revision integer NOT NULL CHECK (source_revision >= 0),
  job_id uuid NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  tags text[] NOT NULL CHECK (cardinality(tags) <= 5),
  collections jsonb NOT NULL CHECK (jsonb_typeof(collections) = 'array' AND jsonb_array_length(collections) <= 12),
  PRIMARY KEY (owner_id,capture_id),
  FOREIGN KEY (owner_id,capture_id) REFERENCES captures(owner_id,id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id,job_id) REFERENCES processing_jobs(owner_id,id) ON DELETE CASCADE
);

CREATE TABLE note_organization_overrides (
  owner_id text NOT NULL,
  capture_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  title text CHECK (length(title) BETWEEN 1 AND 120),
  tags text[] CHECK (cardinality(tags) <= 5),
  excluded_collections text[] NOT NULL CHECK (cardinality(excluded_collections) <= 128),
  PRIMARY KEY (owner_id,capture_id),
  FOREIGN KEY (owner_id,capture_id) REFERENCES captures(owner_id,id) ON DELETE CASCADE
);

-- Readers use the same source fence for note display, collection browsing and exports.
CREATE VIEW current_note_organization AS
SELECT o.* FROM note_organization o
JOIN captures c ON (c.owner_id,c.id)=(o.owner_id,o.capture_id)
WHERE c.note_version=o.note_version
  AND o.source_revision=COALESCE((SELECT max(r.version) FROM corrections r
    WHERE (r.owner_id,r.capture_id)=(o.owner_id,o.capture_id)),0);

CREATE INDEX processing_jobs_note_generation
  ON processing_jobs(owner_id,capture_id,note_version,source_revision DESC,generation DESC);
