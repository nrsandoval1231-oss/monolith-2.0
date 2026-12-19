-- Grounded links share existing memory passages, with one stable identity per note pair.
CREATE TABLE note_relationships (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  capture_low_id uuid NOT NULL,
  capture_high_id uuid NOT NULL,
  from_memory_id uuid NOT NULL,
  to_memory_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('shared_project','shared_entity','temporal_follow_up')),
  rationale text NOT NULL CHECK (length(rationale) BETWEEN 1 AND 500),
  confidence real NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  basis text NOT NULL CHECK (basis ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  legacy_rejected boolean NOT NULL DEFAULT false,
  UNIQUE (owner_id,id),
  UNIQUE (owner_id,capture_low_id,capture_high_id),
  CHECK (capture_low_id < capture_high_id AND from_memory_id <> to_memory_id),
  FOREIGN KEY (owner_id,capture_low_id) REFERENCES captures(owner_id,id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id,capture_high_id) REFERENCES captures(owner_id,id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id,from_memory_id) REFERENCES memories(owner_id,id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id,to_memory_id) REFERENCES memories(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX note_relationships_by_high ON note_relationships(owner_id,capture_high_id);
CREATE INDEX note_relationships_from_memory ON note_relationships(owner_id,from_memory_id);
CREATE INDEX note_relationships_to_memory ON note_relationships(owner_id,to_memory_id);

CREATE TABLE note_relationship_reviews (
  owner_id text NOT NULL,
  relationship_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  operation_id uuid NOT NULL,
  capture_id uuid NOT NULL,
  note_version integer NOT NULL CHECK (note_version >= 0),
  requested_basis text NOT NULL CHECK (requested_basis ~ '^[0-9a-f]{64}$'),
  decision text NOT NULL CHECK (decision IN ('confirm','reject','undo')),
  status text NOT NULL CHECK (status IN ('accepted','rejected','suggested')),
  basis text CHECK (basis ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id,relationship_id,version),
  UNIQUE (owner_id,operation_id),
  FOREIGN KEY (owner_id,relationship_id) REFERENCES note_relationships(owner_id,id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id,capture_id) REFERENCES captures(owner_id,id) ON DELETE CASCADE
);
CREATE TRIGGER note_relationship_reviews_immutable BEFORE UPDATE ON note_relationship_reviews
  FOR EACH ROW EXECUTE FUNCTION preserve_correction();

-- Marks existing organization jobs inspected locally, including those with no supported links.
ALTER TABLE note_organization ADD COLUMN related_job_id uuid;

CREATE VIEW current_note_relationships AS
SELECT n.*,f.capture_id AS from_capture_id,t.capture_id AS to_capture_id,
  f_org.note_version AS from_note_version,t_org.note_version AS to_note_version,
  coalesce(r.version,0) AS version,
  CASE WHEN coalesce(r.status, CASE WHEN n.legacy_rejected THEN 'rejected' END, legacy.status)='rejected' THEN 'rejected'
       WHEN r.status='accepted' AND r.basis=n.basis THEN 'accepted'
       ELSE 'suggested' END AS status,
  (r.decision IS NOT NULL AND r.decision<>'undo') OR (r.version IS NULL AND (n.legacy_rejected OR coalesce(legacy.status='rejected',false))) AS can_undo
FROM note_relationships n
JOIN memories f ON (f.owner_id,f.id)=(n.owner_id,n.from_memory_id)
JOIN memories t ON (t.owner_id,t.id)=(n.owner_id,n.to_memory_id)
JOIN current_note_organization f_org ON (f_org.owner_id,f_org.capture_id,f_org.job_id)=(f.owner_id,f.capture_id,f.job_id)
JOIN current_note_organization t_org ON (t_org.owner_id,t_org.capture_id,t_org.job_id)=(t.owner_id,t.capture_id,t.job_id)
LEFT JOIN LATERAL (
  SELECT version,decision,status,basis FROM note_relationship_reviews
  WHERE (owner_id,relationship_id)=(n.owner_id,n.id) ORDER BY version DESC LIMIT 1
) r ON true
-- Preserve an existing rejection when upgrading an earlier memory edge to a note link.
LEFT JOIN LATERAL (
  SELECT old.status FROM memory_relationships old
  JOIN memories a ON (a.owner_id,a.id)=(old.owner_id,old.from_memory_id)
  JOIN memories b ON (b.owner_id,b.id)=(old.owner_id,old.to_memory_id)
  WHERE r.version IS NULL AND old.owner_id=n.owner_id AND old.status='rejected'
    AND (least(a.capture_id,b.capture_id),greatest(a.capture_id,b.capture_id))=(n.capture_low_id,n.capture_high_id)
  LIMIT 1
) legacy ON true
WHERE f.is_current AND t.is_current AND f.review_state<>'rejected' AND t.review_state<>'rejected' AND f.source_kind='capture' AND t.source_kind='capture'
  AND (least(f.capture_id,t.capture_id),greatest(f.capture_id,t.capture_id))=(n.capture_low_id,n.capture_high_id)
  AND coalesce((SELECT decision FROM memory_reviews WHERE owner_id=f.owner_id AND memory_id=f.id
    AND decision IN ('accepted','rejected') ORDER BY version DESC LIMIT 1),'')<>'rejected'
  AND coalesce((SELECT decision FROM memory_reviews WHERE owner_id=t.owner_id AND memory_id=t.id
    AND decision IN ('accepted','rejected') ORDER BY version DESC LIMIT 1),'')<>'rejected';

-- Existing Recall/Explore consumers retain their evidence-id interface.
CREATE VIEW memory_connection_projection AS
SELECT id,owner_id,from_memory_id,to_memory_id,type,rationale,confidence,status,created_at,true AS grounded
FROM current_note_relationships
UNION ALL
SELECT r.id,r.owner_id,r.from_memory_id,r.to_memory_id,r.type,r.rationale,r.confidence,r.status,r.created_at,false AS grounded
FROM memory_relationships r
JOIN memories a ON (a.owner_id,a.id)=(r.owner_id,r.from_memory_id)
JOIN memories b ON (b.owner_id,b.id)=(r.owner_id,r.to_memory_id)
LEFT JOIN current_note_organization oa ON (oa.owner_id,oa.capture_id)=(a.owner_id,a.capture_id)
LEFT JOIN current_note_organization ob ON (ob.owner_id,ob.capture_id)=(b.owner_id,b.capture_id)
WHERE NOT EXISTS (SELECT 1 FROM note_relationships n WHERE n.owner_id=r.owner_id
    AND (n.capture_low_id,n.capture_high_id)=(least(a.capture_id,b.capture_id),greatest(a.capture_id,b.capture_id)))
  AND NOT (r.status='suggested' AND oa.capture_id IS NOT NULL AND ob.capture_id IS NOT NULL AND (
    jsonb_path_exists(oa.collections,'$[*] ? (@.kind != "date")') OR
    jsonb_path_exists(ob.collections,'$[*] ? (@.kind != "date")')));
