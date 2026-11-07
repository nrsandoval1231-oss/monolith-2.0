-- Requests are ordered across processor upgrades, never separately per version.
-- Preserve all existing job identities/results while resolving any historical ties.
ALTER TABLE processing_jobs DROP CONSTRAINT processing_jobs_capture_id_processor_version_source_revisio_key;
WITH ordered AS (
 SELECT id,row_number() OVER(PARTITION BY capture_id,source_revision ORDER BY created_at,id)::integer AS generation FROM processing_jobs
) UPDATE processing_jobs j SET generation=o.generation FROM ordered o WHERE j.id=o.id;
ALTER TABLE processing_jobs ADD UNIQUE(capture_id,source_revision,generation);
CREATE OR REPLACE FUNCTION enqueue_correction_processing() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE desired_version text;
BEGIN
 PERFORM id FROM captures WHERE owner_id=NEW.owner_id AND id=NEW.capture_id FOR UPDATE;
 SELECT processor_version INTO desired_version FROM processing_jobs
 WHERE owner_id=NEW.owner_id AND capture_id=NEW.capture_id
 ORDER BY source_revision DESC,generation DESC LIMIT 1;
 IF desired_version IS NOT NULL THEN
  INSERT INTO processing_jobs(id,owner_id,capture_id,processor_version,status,source_revision,generation)
  VALUES(gen_random_uuid(),NEW.owner_id,NEW.capture_id,desired_version,'pending',NEW.version,1)
  ON CONFLICT DO NOTHING;
  UPDATE captures SET state='queued' WHERE owner_id=NEW.owner_id AND id=NEW.capture_id;
 END IF;
 RETURN NEW;
END $$;
