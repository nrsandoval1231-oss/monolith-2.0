ALTER TABLE processing_jobs ADD COLUMN reprocessing_version text;

CREATE TABLE memory_reprocessing_runs (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_version text NOT NULL CHECK (length(target_version) BETWEEN 1 AND 200),
  input_price_micro_usd integer CHECK (input_price_micro_usd >= 0),
  output_price_micro_usd integer CHECK (output_price_micro_usd >= 0),
  embedding_price_micro_usd integer CHECK (embedding_price_micro_usd >= 0),
  state text NOT NULL CHECK (state IN ('prepared','running','paused','completed','rolled_back')),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE (owner_id,id)
);

CREATE TABLE memory_reprocessing_items (
  owner_id text NOT NULL,
  run_id uuid NOT NULL,
  capture_id uuid NOT NULL,
  note_version integer NOT NULL CHECK (note_version >= 0),
  source_revision integer NOT NULL CHECK (source_revision >= 0),
  prior_state text NOT NULL,
  state text NOT NULL CHECK (state IN ('pending','running','completed','stale','failed','rolled_back')),
  checkpoint jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(checkpoint) = 'object'),
  error_code text,
  job_id uuid,
  updated_at timestamptz(3) NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id,run_id,capture_id),
  FOREIGN KEY (owner_id,run_id) REFERENCES memory_reprocessing_runs(owner_id,id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id,capture_id) REFERENCES captures(owner_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX memory_reprocessing_job_once ON memory_reprocessing_items(owner_id,job_id) WHERE job_id IS NOT NULL;
CREATE INDEX memory_reprocessing_pending ON memory_reprocessing_items(owner_id,run_id,state,capture_id);
