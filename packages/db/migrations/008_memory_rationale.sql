-- Model-classified: the cited quote itself states a reason for the item. Legacy rows default to false
-- (recall keeps its keyword fallback for them). This is an interpretation flag, never source content.
ALTER TABLE memories ADD COLUMN has_rationale boolean NOT NULL DEFAULT false;
