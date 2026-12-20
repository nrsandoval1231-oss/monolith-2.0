-- Settlement time lets a delayed provider response be charged to the month
-- in which usage becomes known. Unknown outcomes remain conservatively reserved.
ALTER TABLE model_usage ADD COLUMN settled_at timestamptz;
UPDATE model_usage SET settled_at=created_at WHERE status='completed';

CREATE FUNCTION set_model_usage_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM NEW.status THEN
    NEW.settled_at := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER model_usage_settlement BEFORE UPDATE OF status ON model_usage
FOR EACH ROW EXECUTE FUNCTION set_model_usage_settlement();
