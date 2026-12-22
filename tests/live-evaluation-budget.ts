import type { OwnerModel, ProcessingSource } from "@monolith/contracts";
import type { Pool } from "pg";

export interface EvaluationBudget {
  pool: Pool;
  owner: string;
  totalMicroUsd: number;
  inputPrice: number;
  cacheWritePrice: number;
  outputPrice: number;
  embeddingPrice: number;
}

export interface EvaluationRates {
  inputPrice: number;
  cacheWritePrice: number;
  outputPrice: number;
  embeddingPrice: number;
}

type BudgetRow = { accounted_cost?: unknown; costs_valid?: unknown };
type BudgetQuery = {
  query(sql: string, values: unknown[]): Promise<{ rows?: BudgetRow[] }>;
};

const million = 1_000_000n;

function budgetInteger(value: number, positive = false) {
  if (!Number.isSafeInteger(value) || value < 0 || (positive && value === 0))
    throw new Error("evaluation_budget_invalid_configuration");
  return BigInt(value);
}

function serializedBytes(value: unknown) {
  let json: string | undefined;
  try {
    json = JSON.stringify(value);
  } catch {
    throw new Error("evaluation_budget_invalid_request");
  }
  if (json === undefined) throw new Error("evaluation_budget_invalid_request");
  return new TextEncoder().encode(json).length;
}

function reservedCost(value: unknown) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
    return BigInt(value);
  if (typeof value === "string" && /^(0|[1-9]\d*)$/.test(value)) {
    try {
      return BigInt(value);
    } catch {
      // Keep malformed database values indistinguishable from an unavailable budget.
    }
  }
  throw new Error("evaluation_budget_unavailable");
}

function validatedRates(rates: EvaluationRates) {
  const input = budgetInteger(rates.inputPrice);
  const cacheWrite = budgetInteger(rates.cacheWritePrice);
  const output = budgetInteger(rates.outputPrice);
  const embedding = budgetInteger(rates.embeddingPrice);
  const max = [input, cacheWrite, output, embedding].reduce(
    (current, value) => (value > current ? value : current),
    0n,
  );
  if (max === 0n) throw new Error("evaluation_budget_invalid_configuration");
  return { input, cacheWrite, output, embedding, max };
}

/** Shared all-date accounting query: completed rows use validated actual cost; others retain reservation. */
export const evaluationSpendSql = `SELECT
  COALESCE(SUM(CASE WHEN status='completed' THEN cost_microusd ELSE reserved_cost END),0)::text AS accounted_cost,
  -- BOOL_AND ignores NULL, so reject unknown row validity before aggregation.
  COALESCE(BOOL_AND(COALESCE(CASE WHEN status='completed' AND NOT cache_write_accounted
    THEN reserved_cost IS NOT NULL AND reserved_cost>=0 AND cost_microusd IS NOT NULL AND cost_microusd>=0 AND cost_microusd<=reserved_cost
    WHEN status='completed'
    THEN input_tokens IS NOT NULL AND input_tokens>=0
      AND output_tokens IS NOT NULL AND output_tokens>=0
      AND embedding_tokens IS NOT NULL AND embedding_tokens>=0
      AND cached_input_tokens IS NOT NULL AND cached_input_tokens>=0
      AND cache_write_tokens IS NOT NULL AND cache_write_tokens>=0
      AND cached_input_tokens::numeric+cache_write_tokens::numeric<=input_tokens
      AND input_tokens::numeric+output_tokens::numeric+embedding_tokens::numeric<=20000
      AND reserved_cost IS NOT NULL AND reserved_cost>=0
      AND cost_microusd IS NOT NULL AND cost_microusd>=0
      AND cost_microusd<=reserved_cost
      AND input_price_microusd_per_million>0 AND cached_input_price_microusd_per_million>0
      AND cache_write_price_microusd_per_million>0 AND output_price_microusd_per_million>0
      AND embedding_price_microusd_per_million>0
      AND $2::numeric>0 AND $3::numeric>0 AND $4::numeric>0 AND $5::numeric>0
      AND cost_microusd=CEIL(((input_tokens::numeric-cached_input_tokens::numeric-cache_write_tokens::numeric)*input_price_microusd_per_million::numeric + cache_write_tokens::numeric*cache_write_price_microusd_per_million::numeric + output_tokens::numeric*output_price_microusd_per_million::numeric + embedding_tokens::numeric*embedding_price_microusd_per_million::numeric + cached_input_tokens::numeric*cached_input_price_microusd_per_million::numeric)/1000000)
    ELSE reserved_cost IS NOT NULL AND reserved_cost>=0
  END,false)),true) AS costs_valid
  FROM model_usage WHERE owner_id=$1`;

async function readAccountedCost(
  query: BudgetQuery,
  owner: string,
  rates: EvaluationRates,
) {
  if (!owner.trim()) throw new Error("evaluation_budget_invalid_configuration");
  const { input, cacheWrite, output, embedding } = validatedRates(rates);
  let result: { rows?: BudgetRow[] };
  try {
    result = await query.query(evaluationSpendSql, [
      owner,
      Number(input),
      Number(cacheWrite),
      Number(output),
      Number(embedding),
    ]);
  } catch {
    throw new Error("evaluation_budget_unavailable");
  }
  if (!Array.isArray(result?.rows) || result.rows.length !== 1)
    throw new Error("evaluation_budget_unavailable");
  if (result.rows[0]?.costs_valid !== true)
    throw new Error("evaluation_budget_unavailable");
  return reservedCost(result.rows[0]?.accounted_cost);
}

/** Read the exact spend value used by the live-evaluation gate for reporting. */
export function readEvaluationSpend(
  pool: Pool,
  owner: string,
  rates: EvaluationRates,
) {
  return readAccountedCost(pool as unknown as BudgetQuery, owner, rates);
}

/**
 * Add a cumulative spend gate around an owner-scoped persisted model.
 * The pool needs at least two connections: one remains checked out for the
 * evaluation advisory lock while the wrapped DB model reserves and updates usage.
 */
export function wrapEvaluationBudget(
  model: OwnerModel,
  options: EvaluationBudget,
): OwnerModel {
  if (!options.owner.trim())
    throw new Error("evaluation_budget_invalid_configuration");
  const cap = budgetInteger(options.totalMicroUsd, true);
  const {
    input,
    cacheWrite,
    output,
    embedding,
    max: maxRate,
  } = validatedRates(options);
  const pool = options.pool;
  let tail: Promise<void> = Promise.resolve();

  function serialized<T>(operation: () => Promise<T>): Promise<T> {
    const result = tail.then(operation, operation);
    tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async function callWithinBudget<T>(
    owner: string,
    request: unknown,
    call: () => Promise<T>,
  ) {
    if (owner !== options.owner)
      throw new Error("evaluation_budget_owner_mismatch");

    const bytes = serializedBytes(request);
    const tokens = BigInt(Math.max(20_000, bytes + 4_096));
    const estimated = (tokens * maxRate + million - 1n) / million;
    let client;
    let locked = false;
    try {
      try {
        client = await pool.connect();
      } catch {
        throw new Error("evaluation_budget_unavailable");
      }
      try {
        await client.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [
          `evaluation-budget:${options.owner}`,
        ]);
        locked = true;
      } catch {
        // The server may have acquired the session lock before its response was lost.
        client.release(new Error("evaluation_budget_lock_acquire_failed"));
        client = undefined;
        throw new Error("evaluation_budget_unavailable");
      }

      const committed = await readAccountedCost(
        client as unknown as BudgetQuery,
        options.owner,
        {
          inputPrice: Number(input),
          cacheWritePrice: Number(cacheWrite),
          outputPrice: Number(output),
          embeddingPrice: Number(embedding),
        },
      );
      if (committed + estimated > cap)
        throw new Error("evaluation_budget_exceeded");

      // The wrapped DB model reserves on another pool connection before its provider call.
      return await call();
    } finally {
      if (client) {
        let unlockFailed = false;
        if (locked) {
          try {
            const unlocked = await client.query(
              "SELECT pg_advisory_unlock(hashtextextended($1,0)) AS unlocked",
              [`evaluation-budget:${options.owner}`],
            );
            if (unlocked.rows?.[0]?.unlocked !== true) unlockFailed = true;
          } catch {
            unlockFailed = true;
          }
        }
        client.release(
          unlockFailed
            ? new Error("evaluation_budget_lock_release_failed")
            : undefined,
        );
        if (unlockFailed) throw new Error("evaluation_budget_unavailable");
      }
    }
  }

  return {
    ...model,
    extract: (owner: string, source: ProcessingSource) =>
      serialized(() =>
        callWithinBudget(owner, source, () => model.extract(owner, source)),
      ),
    embed: (owner: string, texts: string[]) =>
      serialized(() =>
        callWithinBudget(owner, texts, () => model.embed(owner, texts)),
      ),
  };
}
