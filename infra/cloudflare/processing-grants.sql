-- Processing grants for an existing least-privilege runtime role (see README, "Memory processing rollout").
-- Run as an ADMIN role after applying migrations, with workers stopped.
-- tests/intelligence-grants.test.ts exercises the deployed bootstrap with this script.
-- Assumes the role already has the base grants from README section 1 (USAGE on schema public; SELECT on the
-- owned tables; INSERT on users, captures, audit_events, corrections, capture_tombstones, object_deletion_tasks;
-- DELETE on captures; UPDATE(state) on captures). This script adds only the processing delta.
--
--   psql "$ADMIN_DATABASE_URL" -v app_role=monolith_staging_app -f infra/cloudflare/processing-grants.sql
--
-- It is one transaction: if any verification below fails, nothing is granted. GRANT is idempotent.
\set ON_ERROR_STOP on
\if :{?app_role}
\else
  \echo 'Pass the runtime role: -v app_role=<role>'
  \quit
\endif

BEGIN;

GRANT INSERT ON processing_jobs, memories, memory_embeddings, memory_relationships,
  memory_reviews, model_usage TO :"app_role";
GRANT DELETE ON memory_relationships TO :"app_role";
GRANT UPDATE (is_current, review_state) ON memories TO :"app_role";
-- The owner's accept/reject of a suggested connection changes its status only.
GRANT UPDATE (status) ON memory_relationships TO :"app_role";
GRANT UPDATE (processor_version, status, attempts, lease_token, lease_expires_at, available_at,
  error_code, finished_at) ON processing_jobs TO :"app_role";
GRANT UPDATE (status, input_tokens, output_tokens, embedding_tokens, cost_microusd, cached_input_tokens, reasoning_tokens, cache_write_tokens, cache_write_accounted)
  ON model_usage TO :"app_role";
GRANT UPDATE (input_price_microusd_per_million, output_price_microusd_per_million, embedding_price_microusd_per_million, cached_input_price_microusd_per_million)
  ON model_usage TO :"app_role";

-- Catch-up reads the current view. Extraction and reconciliation read saved revisions.
-- Shared provenance SQL also reads GitHub source metadata on ordinary web notes.
GRANT SELECT ON current_note_organization, note_revisions,
  github_connections, github_repositories, github_documents, github_versions,
  github_observations TO :"app_role";
GRANT SELECT, INSERT ON note_organization TO :"app_role";
GRANT UPDATE (note_version, source_revision, job_id, title, tags, collections)
  ON note_organization TO :"app_role";
GRANT UPDATE (related_job_id) ON note_organization TO :"app_role";
GRANT UPDATE (filing_job_id, filing_attempts, filing_after) ON note_organization TO :"app_role";
GRANT SELECT, INSERT ON note_relationships TO :"app_role";
GRANT UPDATE (from_memory_id, to_memory_id, type, rationale, confidence, basis, legacy_rejected, direction, provenance)
  ON note_relationships TO :"app_role";
GRANT SELECT ON memory_connection_projection, current_note_relationships TO :"app_role";
-- Publication skips links the owner reviewed, so that it never overwrites their decision.
GRANT SELECT ON reviewed_note_relationships TO :"app_role";
-- Note recall index: rows are replaced, never updated.
GRANT SELECT, INSERT, DELETE ON note_passages, note_index_attempts TO :"app_role";

-- Verify effective privileges (including inherited and PUBLIC grants); abort the transaction on any surprise.
SELECT set_config('monolith.app_role', :'app_role', true);
DO $$
DECLARE r text := current_setting('monolith.app_role'); t text; c text; bad text[] := '{}';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
    RAISE EXCEPTION 'role % does not exist', r;
  END IF;
  IF (SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls FROM pg_roles WHERE rolname = r) THEN
    bad := bad || 'role has superuser/createdb/createrole/bypassrls';
  END IF;
  -- Required base grants (README section 1).
  IF NOT has_schema_privilege(r, 'public', 'USAGE') THEN bad := bad || 'missing USAGE on schema public'; END IF;
  FOREACH t IN ARRAY ARRAY['users','captures','audit_events','corrections','capture_tombstones','object_deletion_tasks','artifacts',
    'processing_jobs','memories','memory_embeddings','memory_relationships','memory_reviews','model_usage',
    'note_organization','current_note_organization','note_revisions','github_connections','github_repositories',
    'github_documents','github_versions','github_observations','note_relationships','reviewed_note_relationships','memory_connection_projection','current_note_relationships','note_passages','note_index_attempts'] LOOP
    IF NOT has_table_privilege(r, t, 'SELECT') THEN bad := bad || ('missing SELECT on ' || t); END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['users','captures','audit_events','corrections','capture_tombstones','object_deletion_tasks'] LOOP
    IF NOT has_table_privilege(r, t, 'INSERT') THEN bad := bad || ('missing INSERT on ' || t); END IF;
  END LOOP;
  IF NOT has_table_privilege(r, 'captures', 'DELETE') THEN bad := bad || 'missing DELETE on captures'; END IF;
  -- Required processing grants.
  FOREACH t IN ARRAY ARRAY['processing_jobs','memories','memory_embeddings','memory_relationships','memory_reviews','model_usage','note_organization','note_relationships','note_passages','note_index_attempts'] LOOP
    IF NOT has_table_privilege(r, t, 'INSERT') THEN bad := bad || ('missing INSERT on ' || t); END IF;
  END LOOP;
  IF NOT has_table_privilege(r, 'memory_relationships', 'DELETE') THEN bad := bad || 'missing DELETE on memory_relationships'; END IF;
  IF NOT has_table_privilege(r, 'note_passages', 'DELETE') THEN bad := bad || 'missing DELETE on note_passages'; END IF;
  IF has_any_column_privilege(r, 'note_passages', 'UPDATE') THEN bad := bad || 'forbidden UPDATE on note_passages'; END IF;
  IF NOT has_table_privilege(r, 'note_index_attempts', 'DELETE') THEN bad := bad || 'missing DELETE on note_index_attempts'; END IF;
  IF has_any_column_privilege(r, 'note_index_attempts', 'UPDATE') THEN bad := bad || 'forbidden UPDATE on note_index_attempts'; END IF;
  FOREACH c IN ARRAY ARRAY['memories.is_current','memories.review_state','processing_jobs.status','processing_jobs.attempts',
    'processing_jobs.processor_version','processing_jobs.lease_token','processing_jobs.lease_expires_at',
    'processing_jobs.available_at','processing_jobs.error_code','processing_jobs.finished_at','model_usage.status',
    'model_usage.input_tokens','model_usage.output_tokens','model_usage.embedding_tokens','model_usage.cost_microusd','model_usage.cached_input_tokens','model_usage.reasoning_tokens',
    'captures.state','memory_relationships.status','note_organization.note_version','note_organization.source_revision',
    'note_organization.job_id','note_organization.title','note_organization.tags','note_organization.collections','note_organization.related_job_id',
    'note_organization.filing_job_id','note_organization.filing_attempts','note_organization.filing_after',
    'note_relationships.from_memory_id','note_relationships.to_memory_id','note_relationships.type','note_relationships.rationale',
    'note_relationships.confidence','note_relationships.basis','note_relationships.legacy_rejected',
    'note_relationships.direction','note_relationships.provenance'] LOOP
    IF NOT has_column_privilege(r, split_part(c,'.',1), split_part(c,'.',2), 'UPDATE') THEN
      bad := bad || ('missing UPDATE on ' || c);
    END IF;
  END LOOP;
  -- Forbidden: sources, corrections, audits, tombstones and interpreted content stay append-only.
  FOREACH c IN ARRAY ARRAY['captures.original_text','corrections.text','memories.text','memories.span_start','memories.has_rationale',
    'memory_relationships.rationale','memory_relationships.from_memory_id','memory_relationships.to_memory_id'] LOOP
    IF has_column_privilege(r, split_part(c,'.',1), split_part(c,'.',2), 'UPDATE') THEN
      bad := bad || ('forbidden UPDATE on ' || c);
    END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['audit_events','corrections','capture_tombstones','memories','processing_jobs','model_usage','memory_reviews','memory_embeddings','note_organization','note_relationships','note_relationship_reviews'] LOOP
    IF has_table_privilege(r, t, 'UPDATE') THEN bad := bad || ('forbidden table-wide UPDATE on ' || t); END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['audit_events','corrections','capture_tombstones','memories','processing_jobs','model_usage','memory_reviews','memory_embeddings','note_organization','note_relationships','note_relationship_reviews'] LOOP
    IF has_table_privilege(r, t, 'DELETE') THEN bad := bad || ('forbidden DELETE on ' || t); END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['note_revisions','current_note_organization'] LOOP
    IF has_any_column_privilege(r, t, 'UPDATE') THEN bad := bad || ('forbidden UPDATE on ' || t); END IF;
    IF has_table_privilege(r, t, 'DELETE,TRUNCATE') THEN bad := bad || ('forbidden DELETE or TRUNCATE on ' || t); END IF;
  END LOOP;
  IF has_schema_privilege(r, 'public', 'CREATE') THEN bad := bad || 'forbidden CREATE on schema public'; END IF;
  IF array_length(bad, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'privilege verification failed for %: %', r, array_to_string(bad, '; ');
  END IF;
  RAISE NOTICE 'privilege verification passed for %', r;
END $$;

COMMIT;
