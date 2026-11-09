-- Capture-local logical ordering follows the existing capture lock, not BEGIN
-- timestamps. Legacy rows have no recoverable lock/commit order; preserve the
-- former deterministic timestamp/version/memory-id order as the best available
-- backfill, with the review UUID resolving any remaining ties.
-- Coordinated API/worker upgrade required: there is intentionally no default.
-- Older writers must fail closed instead of silently writing unordered reviews.
ALTER TABLE memory_reviews ADD COLUMN review_order bigint;
DROP TRIGGER memory_review_immutable ON memory_reviews;
WITH ordered AS (
  SELECT r.id, row_number() OVER (
    PARTITION BY r.owner_id,m.capture_id
    ORDER BY r.created_at,r.version,r.memory_id,r.id
  ) AS position
  FROM memory_reviews r
  JOIN memories m ON m.owner_id=r.owner_id AND m.id=r.memory_id
)
UPDATE memory_reviews r SET review_order=o.position FROM ordered o WHERE o.id=r.id;
ALTER TABLE memory_reviews ALTER COLUMN review_order SET NOT NULL;
ALTER TABLE memory_reviews ADD CONSTRAINT memory_reviews_positive_order CHECK(review_order>0);
CREATE TRIGGER memory_review_immutable BEFORE UPDATE ON memory_reviews
  FOR EACH ROW EXECUTE FUNCTION immutable_memory_review();
