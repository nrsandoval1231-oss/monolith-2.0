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
  -- Whether the provider was at fault (network, timeout, 401, 403, 408, 429, 5xx) rather than this note.
  outage boolean NOT NULL DEFAULT false,
  -- Outage failures of this note on the day of failed_at.
  day_calls integer NOT NULL DEFAULT 0 CHECK (day_calls >= 0),
  failed_at timestamptz NOT NULL DEFAULT now(),
  retry_after timestamptz NOT NULL,
  PRIMARY KEY (owner_id, capture_id, model),
  FOREIGN KEY (owner_id, capture_id) REFERENCES captures(owner_id, id) ON DELETE CASCADE
);
