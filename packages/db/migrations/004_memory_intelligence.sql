ALTER TABLE processing_jobs DROP CONSTRAINT processing_jobs_capture_id_processor_version_key;
ALTER TABLE processing_jobs ADD COLUMN source_revision integer NOT NULL DEFAULT 0 CHECK(source_revision>=0),
  ADD COLUMN generation integer NOT NULL DEFAULT 1 CHECK(generation>0),
  ADD COLUMN lease_token uuid,
  ADD COLUMN lease_expires_at timestamptz,
  ADD COLUMN available_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN finished_at timestamptz,
  ADD COLUMN request_key uuid,
  ADD UNIQUE(owner_id,id),
  ADD UNIQUE(owner_id,request_key),
  ADD UNIQUE(capture_id,processor_version,source_revision,generation);
CREATE INDEX jobs_ready ON processing_jobs(owner_id,available_at) WHERE status IN ('pending','failed','running');
ALTER TABLE corrections ADD UNIQUE(owner_id,id);
ALTER TABLE memories ADD UNIQUE(owner_id,id),
  ADD COLUMN memory_type text NOT NULL DEFAULT 'fact' CHECK(memory_type IN ('fact','preference','person','project','decision','goal','commitment','event','relationship')),
  ADD COLUMN source_kind text NOT NULL DEFAULT 'capture' CHECK(source_kind IN ('capture','correction')),
  ADD COLUMN correction_id uuid,
  ADD COLUMN subject text NOT NULL DEFAULT '',
  ADD COLUMN predicate text NOT NULL DEFAULT '',
  ADD COLUMN value text NOT NULL DEFAULT '',
  ADD COLUMN entities text[] NOT NULL DEFAULT '{}',
  ADD COLUMN temporal_state text NOT NULL DEFAULT 'uncertain' CHECK(temporal_state IN ('current','historical','uncertain')),
  ADD COLUMN attribution text NOT NULL DEFAULT 'uncertain' CHECK(attribution IN ('owner','third_party','uncertain')),
  ADD COLUMN processing_version text NOT NULL DEFAULT 'legacy',
  ADD COLUMN source_revision integer NOT NULL DEFAULT 0,
  ADD COLUMN job_id uuid,
  ADD COLUMN is_current boolean NOT NULL DEFAULT false,
  ADD COLUMN candidate_key text,
  ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (to_tsvector('english',text)) STORED,
  ADD FOREIGN KEY(owner_id,correction_id) REFERENCES corrections(owner_id,id) ON DELETE CASCADE,
  ADD FOREIGN KEY(owner_id,job_id) REFERENCES processing_jobs(owner_id,id) ON DELETE CASCADE,
  ADD UNIQUE(owner_id,job_id,candidate_key);
CREATE INDEX memories_search ON memories USING gin(search_vector);
CREATE TABLE memory_embeddings(id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  memory_id uuid NOT NULL,
  embedding vector NOT NULL,
  model text NOT NULL,
  dimensions integer NOT NULL CHECK(dimensions BETWEEN 1 AND 4096),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(owner_id,memory_id) REFERENCES memories(owner_id,id) ON DELETE CASCADE,
  UNIQUE(owner_id,memory_id),
  CHECK(vector_dims(embedding)=dimensions)
);
CREATE TABLE memory_relationships(id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  from_memory_id uuid NOT NULL,
  to_memory_id uuid NOT NULL,
  type text NOT NULL CHECK(type IN ('shared_project','related','potential_conflict','potential_supersedes')),
  rationale text NOT NULL,
  confidence real NOT NULL CHECK(confidence BETWEEN 0 AND 1),
  status text NOT NULL CHECK(status IN ('suggested','accepted','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(owner_id,from_memory_id) REFERENCES memories(owner_id,id) ON DELETE CASCADE,
  FOREIGN KEY(owner_id,to_memory_id) REFERENCES memories(owner_id,id) ON DELETE CASCADE,
  UNIQUE(owner_id,from_memory_id,to_memory_id,type),
  CHECK(from_memory_id<>to_memory_id)
);
CREATE TABLE memory_reviews(id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  memory_id uuid NOT NULL,
  version integer NOT NULL CHECK(version>0),
  decision text NOT NULL CHECK(decision IN ('accepted','rejected','active','superseded')),
  idempotency_key uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(owner_id,memory_id) REFERENCES memories(owner_id,id) ON DELETE CASCADE,
  UNIQUE(memory_id,version),
  UNIQUE(owner_id,idempotency_key)
);
CREATE FUNCTION immutable_memory_review() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'memory reviews are immutable'; END $$;
CREATE TRIGGER memory_review_immutable BEFORE UPDATE ON memory_reviews FOR EACH ROW EXECUTE FUNCTION immutable_memory_review();
-- Content-free reservation ledger intentionally survives source deletion, preventing quota reset.
CREATE TABLE model_usage(id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  operation text NOT NULL,
  status text NOT NULL CHECK(status IN ('reserved','completed','failed')),
  reserved_tokens integer NOT NULL CHECK(reserved_tokens>=0),
  reserved_cost bigint NOT NULL CHECK(reserved_cost>=0),
  input_tokens integer,
  output_tokens integer,
  embedding_tokens integer,
  cost_microusd bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX model_usage_owner_day ON model_usage(owner_id,created_at);
CREATE FUNCTION enqueue_correction_processing() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM processing_jobs WHERE owner_id=NEW.owner_id AND capture_id=NEW.capture_id) THEN
 INSERT INTO processing_jobs(id,owner_id,capture_id,processor_version,status,source_revision,generation)
 SELECT gen_random_uuid(),NEW.owner_id,NEW.capture_id,processor_version,'pending',NEW.version,1 FROM processing_jobs WHERE owner_id=NEW.owner_id AND capture_id=NEW.capture_id GROUP BY processor_version ON CONFLICT DO NOTHING;
 UPDATE captures SET state='queued' WHERE owner_id=NEW.owner_id AND id=NEW.capture_id AND EXISTS(SELECT 1 FROM processing_jobs WHERE owner_id=NEW.owner_id AND capture_id=NEW.capture_id);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER corrections_enqueue AFTER INSERT ON corrections FOR EACH ROW EXECUTE FUNCTION enqueue_correction_processing();
