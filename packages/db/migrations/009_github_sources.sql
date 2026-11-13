-- Read-only connector metadata; originals and model work remain in existing tables.
CREATE TABLE github_connections (
 owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 installation_id text NOT NULL CHECK(installation_id ~ '^[0-9]{1,20}$'),
 account_login text NOT NULL,
 active boolean NOT NULL DEFAULT true,
 generation integer NOT NULL DEFAULT 1,
 PRIMARY KEY(owner_id,installation_id)
);
CREATE TABLE github_auth_states (
 id uuid PRIMARY KEY,
 owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes'
);
CREATE TABLE github_repositories (
 owner_id text NOT NULL,
 repository_id text NOT NULL CHECK(repository_id ~ '^[0-9]{1,20}$'),
 installation_id text NOT NULL,
 full_name text NOT NULL,
 description text NOT NULL DEFAULT '',
 default_branch text NOT NULL,
 private boolean NOT NULL,
 selected boolean NOT NULL DEFAULT true,
 generation integer NOT NULL DEFAULT 1,
 PRIMARY KEY(owner_id,repository_id),
 FOREIGN KEY(owner_id,installation_id) REFERENCES github_connections(owner_id,installation_id) ON DELETE CASCADE
);
CREATE TABLE github_sync_runs (
 id uuid PRIMARY KEY,
 owner_id text NOT NULL,
 repository_id text NOT NULL,
 generation integer NOT NULL,
 connection_generation integer NOT NULL,
 request_key uuid NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','running','waiting','completed','partial','failed','cancelled')),
 checkpoint jsonb NOT NULL DEFAULT '{}',
 calls integer NOT NULL DEFAULT 0 CHECK(calls BETWEEN 0 AND 200),
 entries integer NOT NULL DEFAULT 0 CHECK(entries BETWEEN 0 AND 10000),
 imported integer NOT NULL DEFAULT 0 CHECK(imported BETWEEN 0 AND 20),
 bytes integer NOT NULL DEFAULT 0 CHECK(bytes BETWEEN 0 AND 204800),
 attempts integer NOT NULL DEFAULT 0,
 lease_token uuid,
 lease_expires_at timestamptz,
 available_at timestamptz NOT NULL DEFAULT now(),
 error_code text,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner_id,id), UNIQUE(owner_id,request_key),
 FOREIGN KEY(owner_id,repository_id) REFERENCES github_repositories(owner_id,repository_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX github_one_sync ON github_sync_runs(owner_id,repository_id) WHERE status IN('pending','running','waiting');
CREATE TABLE github_documents (
 owner_id text NOT NULL,
 repository_id text NOT NULL,
 path text NOT NULL,
 current_observation_id uuid,
 blocked boolean NOT NULL DEFAULT false,
 PRIMARY KEY(owner_id,repository_id,path),
 FOREIGN KEY(owner_id,repository_id) REFERENCES github_repositories(owner_id,repository_id) ON DELETE CASCADE
);
CREATE TABLE github_versions (
 id uuid PRIMARY KEY,
 owner_id text NOT NULL,
 repository_id text NOT NULL,
 path text NOT NULL,
 document_type text NOT NULL CHECK(document_type IN('overview','requirements','architecture','decision','plan','manifest')),
 content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[a-f0-9]{64}$'),
 capture_id uuid NOT NULL,
 imported_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner_id,id), UNIQUE(owner_id,capture_id), UNIQUE(owner_id,repository_id,path,content_sha256),
 FOREIGN KEY(owner_id,capture_id) REFERENCES captures(owner_id,id) ON DELETE CASCADE,
 FOREIGN KEY(owner_id,repository_id,path) REFERENCES github_documents(owner_id,repository_id,path) ON DELETE CASCADE
);
CREATE TABLE github_observations (
 id uuid PRIMARY KEY,
 owner_id text NOT NULL,
 version_id uuid NOT NULL,
 commit_sha text NOT NULL CHECK(commit_sha ~ '^[a-f0-9]{40}$'),
 blob_sha text NOT NULL CHECK(blob_sha ~ '^[a-f0-9]{40}$'),
 source_url text NOT NULL,
 observed_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner_id,id), UNIQUE(owner_id,version_id,commit_sha),
 FOREIGN KEY(owner_id,version_id) REFERENCES github_versions(owner_id,id) ON DELETE CASCADE
);
ALTER TABLE github_documents ADD FOREIGN KEY(owner_id,current_observation_id) REFERENCES github_observations(owner_id,id) ON DELETE SET NULL(current_observation_id);
CREATE FUNCTION immutable_github_evidence() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'GitHub evidence is immutable'; END $$;
CREATE TRIGGER github_versions_immutable BEFORE UPDATE ON github_versions FOR EACH ROW EXECUTE FUNCTION immutable_github_evidence();
CREATE TRIGGER github_observations_immutable BEFORE UPDATE ON github_observations FOR EACH ROW EXECUTE FUNCTION immutable_github_evidence();
-- Keep a disabled path selection (no text/hash) after an individual source deletion.
-- Explicit repository removal clears this configuration as well.
CREATE FUNCTION block_deleted_github_document() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 UPDATE github_documents d SET blocked=true,current_observation_id=NULL WHERE d.owner_id=OLD.owner_id AND EXISTS(SELECT 1 FROM github_versions v WHERE v.owner_id=d.owner_id AND v.repository_id=d.repository_id AND v.path=d.path AND v.capture_id=OLD.id);
 RETURN OLD;
END $$;
CREATE TRIGGER github_capture_deleted BEFORE DELETE ON captures FOR EACH ROW EXECUTE FUNCTION block_deleted_github_document();
ALTER TABLE memories ADD COLUMN claim_status text NOT NULL DEFAULT 'uncertain' CHECK(claim_status IN('proposed','reported_implemented','uncertain'));
