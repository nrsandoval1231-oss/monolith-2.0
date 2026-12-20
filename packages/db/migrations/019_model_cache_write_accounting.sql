-- Preserve prompt cache writes independently from uncached input and cache reads.
ALTER TABLE model_usage
  ADD COLUMN cache_write_tokens integer,
  ADD COLUMN cache_write_price_microusd_per_million integer,
  ADD COLUMN cache_write_accounted boolean NOT NULL DEFAULT false;

-- Pre-migration completed rows keep their stored billed cost. Their API usage
-- omitted cache writes, so do not invent zero tokens or recalculate their cost.
