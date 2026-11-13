-- A verified personal GitHub account is required before previously configured installations can be reused.
ALTER TABLE github_connections ADD COLUMN account_id text CHECK(account_id ~ '^[0-9]{1,20}$');
UPDATE github_connections SET active=false,generation=generation+1;
UPDATE github_sync_runs SET status='cancelled',checkpoint='{}',lease_token=NULL,lease_expires_at=NULL WHERE status IN('pending','running','waiting');
ALTER TABLE github_auth_states ADD COLUMN claimed boolean NOT NULL DEFAULT false;
