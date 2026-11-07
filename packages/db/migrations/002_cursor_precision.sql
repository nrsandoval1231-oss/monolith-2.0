-- JavaScript serializes dates to milliseconds. Keep the stored sort key at the
-- same precision so cursor pagination cannot skip rows within a millisecond.
ALTER TABLE captures ALTER COLUMN created_at TYPE timestamptz(3);
