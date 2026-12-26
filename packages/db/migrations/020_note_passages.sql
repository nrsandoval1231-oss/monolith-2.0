-- Embeddings of windows over current notes, for note-level recall. Regenerable metadata: no text is stored,
-- and rows for an older note or correction version are simply ignored until the indexer replaces them.
CREATE TABLE note_passages (
  owner_id text NOT NULL,
  capture_id uuid NOT NULL,
  note_version integer NOT NULL CHECK (note_version >= 0),
  correction_version integer NOT NULL CHECK (correction_version >= 0),
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  span_start integer NOT NULL CHECK (span_start >= 0),
  span_end integer NOT NULL CHECK (span_end >= span_start),
  model text NOT NULL,
  dimensions integer NOT NULL CHECK (dimensions BETWEEN 1 AND 4096),
  embedding vector NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, capture_id, model, ordinal),
  FOREIGN KEY (owner_id, capture_id) REFERENCES captures(owner_id, id) ON DELETE CASCADE,
  CHECK (vector_dims(embedding) = dimensions)
);
-- Failed indexing calls keep their usage reservation, so the backoff must survive restarts. No note text or
-- error detail is stored. A row is removed when its note is indexed or deleted, and replaced for a new version.
CREATE TABLE note_index_attempts (
  owner_id text NOT NULL,
  capture_id uuid NOT NULL,
  model text NOT NULL,
  note_version integer NOT NULL CHECK (note_version >= 0),
  correction_version integer NOT NULL CHECK (correction_version >= 0),
  -- Zero records a budget pause, which is not the note's fault.
  attempts integer NOT NULL CHECK (attempts >= 0),
  failed_at timestamptz NOT NULL DEFAULT now(),
  retry_after timestamptz NOT NULL,
  PRIMARY KEY (owner_id, capture_id, model),
  FOREIGN KEY (owner_id, capture_id) REFERENCES captures(owner_id, id) ON DELETE CASCADE
);
