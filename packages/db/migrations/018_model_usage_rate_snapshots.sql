-- Preserve provider price context with every reservation so later model/rate
-- changes cannot reprice earlier completed, in-flight, or unknown calls.
ALTER TABLE model_usage
  ADD COLUMN cached_input_tokens integer,
  ADD COLUMN reasoning_tokens integer,
  ADD COLUMN input_price_microusd_per_million integer,
  ADD COLUMN output_price_microusd_per_million integer,
  ADD COLUMN embedding_price_microusd_per_million integer,
  ADD COLUMN cached_input_price_microusd_per_million integer;

UPDATE model_usage
SET cached_input_tokens = 0,
    reasoning_tokens = 0,
    input_price_microusd_per_million = 0,
    output_price_microusd_per_million = 0,
    embedding_price_microusd_per_million = 0,
    cached_input_price_microusd_per_million = 0
WHERE status = 'completed';
