-- Apply after migrations 011 through 013 and 021. Supply the existing runtime role explicitly.
\set ON_ERROR_STOP on
BEGIN;
GRANT SELECT, INSERT ON note_revisions TO :"app_role";
GRANT UPDATE (note_version, edited_at) ON captures TO :"app_role";
GRANT UPDATE (is_current) ON memories TO :"app_role";
GRANT SELECT ON current_note_organization, note_organization_overrides TO :"app_role";
GRANT INSERT ON note_organization_overrides TO :"app_role";
GRANT UPDATE (version, title, tags, excluded_collections, added_collections)
  ON note_organization_overrides TO :"app_role";
GRANT SELECT ON note_relationships, current_note_relationships, memory_connection_projection,
  note_relationship_reviews TO :"app_role";
GRANT INSERT ON note_relationship_reviews TO :"app_role";
COMMIT;
