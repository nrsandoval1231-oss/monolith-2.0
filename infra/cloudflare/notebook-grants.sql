-- Apply after migration 011. Supply the existing runtime role explicitly.
\set ON_ERROR_STOP on
BEGIN;
GRANT SELECT, INSERT ON note_revisions TO :"app_role";
GRANT UPDATE (note_version, edited_at) ON captures TO :"app_role";
GRANT UPDATE (is_current) ON memories TO :"app_role";
COMMIT;
