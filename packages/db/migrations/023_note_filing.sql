-- Labels and pair checks are asked for after a note is published. A row stays marked until both have
-- happened, so that a failed or interrupted call is tried again, a limited number of times.
ALTER TABLE note_organization
  ADD COLUMN IF NOT EXISTS filing_job_id uuid,
  ADD COLUMN IF NOT EXISTS filing_attempts integer NOT NULL DEFAULT 0 CHECK (filing_attempts >= 0),
  ADD COLUMN IF NOT EXISTS filing_after timestamptz;
