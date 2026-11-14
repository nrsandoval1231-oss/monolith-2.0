-- Apply as admin after migration 009 with workers stopped. psql -v app_role=<runtime-role> -f this-file
-- Existing capture/intelligence grants remain required. No schema or immutable evidence UPDATE grants.
BEGIN;
GRANT SELECT ON github_connections,github_auth_states,github_repositories,github_sync_runs,github_documents,github_versions,github_observations TO :"app_role";
GRANT INSERT ON github_connections,github_auth_states,github_repositories,github_sync_runs,github_documents,github_versions,github_observations TO :"app_role";
GRANT UPDATE(claimed) ON github_auth_states TO :"app_role";
GRANT DELETE ON github_auth_states,github_repositories,github_sync_runs TO :"app_role";
GRANT UPDATE(active,generation,account_login,account_id) ON github_connections TO :"app_role";
GRANT UPDATE(installation_id,full_name,description,default_branch,private,selected,generation) ON github_repositories TO :"app_role";
GRANT UPDATE(status,checkpoint,calls,entries,imported,bytes,attempts,lease_token,lease_expires_at,available_at,error_code) ON github_sync_runs TO :"app_role";
GRANT UPDATE(current_observation_id,blocked) ON github_documents TO :"app_role";
COMMIT;
