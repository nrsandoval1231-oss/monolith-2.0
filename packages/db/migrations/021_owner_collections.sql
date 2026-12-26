-- Owner-set collection memberships and names, kept beside the other owner choices so that
-- machine organisation can be rebuilt without touching them. Entries are
-- {id,kind,label} with an optional owner `name`, and `byRename` when only a rename added it.
ALTER TABLE note_organization_overrides
  ADD COLUMN added_collections jsonb NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(added_collections) = 'array' AND jsonb_array_length(added_collections) <= 32);

-- Links whose stored judgement the owner confirmed or rejected. The processor reads this
-- to leave them alone, without reading the review history itself.
CREATE VIEW reviewed_note_relationships AS
SELECT n.id,n.owner_id,n.capture_low_id,n.capture_high_id,n.from_memory_id,n.to_memory_id
FROM note_relationships n
LEFT JOIN LATERAL (
  SELECT status,basis FROM note_relationship_reviews
  WHERE (owner_id,relationship_id)=(n.owner_id,n.id) ORDER BY version DESC LIMIT 1
) r ON true
WHERE r.status='rejected' OR (r.status='accepted' AND r.basis=n.basis)
  OR (r.status IS NULL AND n.legacy_rejected);
