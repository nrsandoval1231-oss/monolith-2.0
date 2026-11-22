import type { Pool } from "pg";
import type { OwnerModel, ModelUsage } from "@monolith/contracts";
import { createModel, configuration, type ModelEnv } from "@monolith/memory";
/** Wrap the configured adapter with owner-scoped durable usage reservations and explicit version compatibility. */
export function createOwnerModel(pool: Pool, env: ModelEnv): OwnerModel | null {
  const model = createModel(env);
  const config = configuration(env);
  if (!model || !config) return model;
  // Versions are opaque identifiers. Compatibility is an explicit operator decision,
  // never a lexical/numeric comparison which could let an old worker claim new work.
  let compatibleVersions: unknown = model.compatibleVersions ?? [];
  try {
    if (env.PROCESSING_COMPATIBLE_VERSIONS !== undefined)
      compatibleVersions = JSON.parse(env.PROCESSING_COMPATIBLE_VERSIONS);
  } catch {
    throw new Error("Invalid PROCESSING_COMPATIBLE_VERSIONS");
  }
  if (
    !Array.isArray(compatibleVersions) ||
    compatibleVersions.length > 32 ||
    compatibleVersions.some(
      (v) =>
        typeof v !== "string" || !v.trim() || v !== v.trim() || v.length > 512,
    )
  )
    throw new Error("Invalid PROCESSING_COMPATIBLE_VERSIONS");
  const configured = {
    ...model,
    compatibleVersions: [...new Set(compatibleVersions)] as string[],
  };
  if (config.mode === "fixture") return configured;
  const remote = config;
  /** Reserve worst-case usage before provider work; retain failed reservations and record actual usage separately. */
  async function reserved<T extends { usage: ModelUsage }>(
    owner: string,
    operation: string,
    call: () => Promise<T>,
    requestBytes: number,
  ): Promise<T> {
    const id = crypto.randomUUID(),
      // The opt-in hosted cap reserves 16K beyond source bytes for prompt
      // framing and the adapter's max 8K completion. Keep the established
      // daily-only estimate for deployments that have not enabled the cap.
      tokens = Math.max(
        20000,
        requestBytes + (remote.totalCostMicroUsd === undefined ? 4096 : 16384),
      );
    const cost = Math.ceil(
      (tokens *
        Math.max(
          remote.inputPrice,
          remote.outputPrice,
          remote.embeddingPrice,
        )) /
        1000000,
    );
    // A request that can never fit the daily budget is not a temporary exhaustion;
    // waiting for the next period would defer it forever.
    if (tokens > remote.dailyTokens || cost > remote.dailyCost)
      throw new Error("model_request_over_budget");
    const client = await pool.connect();
    try {
      await client.query(
        remote.totalCostMicroUsd === undefined
          ? "BEGIN"
          : "BEGIN ISOLATION LEVEL READ COMMITTED",
      );
      if (remote.totalCostMicroUsd !== undefined) {
        // This fixed lock is deliberately acquired before the owner-scoped
        // daily lock. The aggregate and reservation insert share this TX, so
        // all cap-enabled processes serialize across owners and dates.
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
          ["hosted-model-total-cost-budget:v1"],
        );
        const expectedActualCost = `CEIL((input_tokens::numeric * $1::numeric + output_tokens::numeric * $2::numeric + embedding_tokens::numeric * $3::numeric) / 1000000::numeric)`;
        const expectedReservationCost = `CEIL(reserved_tokens::numeric * GREATEST($1::numeric,$2::numeric,$3::numeric) / 1000000::numeric)`;
        const spent = await client.query(
          `SELECT
             coalesce(sum(CASE
               WHEN status IN ('reserved','failed') THEN GREATEST(reserved_cost::numeric, ${expectedReservationCost})
               WHEN status='completed' THEN GREATEST(cost_microusd::numeric, ${expectedActualCost})
               ELSE NULL
             END),0)::text AS cost,
             coalesce(bool_and(CASE
               WHEN status IN ('reserved','failed')
                 THEN reserved_tokens IS NOT NULL AND reserved_tokens>=20000 AND
                   reserved_cost IS NOT NULL AND reserved_cost>=0
               WHEN status='completed' THEN
                 reserved_tokens IS NOT NULL AND reserved_tokens>=20000 AND
                 reserved_cost IS NOT NULL AND reserved_cost>=0 AND
                 cost_microusd IS NOT NULL AND cost_microusd>=0 AND
                 cost_microusd<=reserved_cost AND
                 input_tokens IS NOT NULL AND input_tokens>=0 AND
                 output_tokens IS NOT NULL AND output_tokens>=0 AND
                 embedding_tokens IS NOT NULL AND embedding_tokens>=0 AND
                 input_tokens::numeric + output_tokens::numeric + embedding_tokens::numeric <= 20000 AND
                 input_tokens::numeric + output_tokens::numeric + embedding_tokens::numeric <= reserved_tokens AND
                 ${expectedActualCost} <= reserved_cost
               ELSE false
             END),true) AS valid
           FROM model_usage`,
          [remote.inputPrice, remote.outputPrice, remote.embeddingPrice],
        );
        if (spent.rows[0].valid !== true)
          throw new Error("model_quota_exceeded");
        const totalSpent = BigInt(spent.rows[0].cost);
        if (totalSpent + BigInt(cost) > BigInt(remote.totalCostMicroUsd))
          throw new Error("model_quota_exceeded");
      }
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
        [`quota:${owner}`],
      );
      // A completed row missing any actual column is untrusted and keeps its reservation.
      const fullyRecorded =
        "input_tokens IS NOT NULL AND output_tokens IS NOT NULL AND embedding_tokens IS NOT NULL AND cost_microusd IS NOT NULL";
      const used = await client.query(
        // Completed calls count what they actually used; reserved (in flight) and
        // failed (outcome unknown) calls keep counting their worst-case reservation.
        `SELECT
           coalesce(sum(CASE WHEN status='completed' AND ${fullyRecorded}
             THEN input_tokens+output_tokens+embedding_tokens
             ELSE reserved_tokens END),0)::float tokens,
           coalesce(sum(CASE WHEN status='completed' AND ${fullyRecorded}
             THEN cost_microusd ELSE reserved_cost END),0)::float cost
         FROM model_usage WHERE owner_id=$1 AND created_at>=date_trunc('day',now())`,
        [owner],
      );
      if (
        used.rows[0].tokens + tokens > remote.dailyTokens ||
        used.rows[0].cost + cost > remote.dailyCost
      )
        throw new Error("model_quota_exceeded");
      await client.query(
        "INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost) VALUES($1,$2,$3,'reserved',$4,$5)",
        [id, owner, operation, tokens, cost],
      );
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
    try {
      const result = await call();
      const u = result.usage;
      await pool.query(
        "UPDATE model_usage SET status='completed',input_tokens=$3,output_tokens=$4,embedding_tokens=$5,cost_microusd=$6 WHERE owner_id=$1 AND id=$2",
        [
          owner,
          id,
          u.inputTokens,
          u.outputTokens,
          u.embeddingTokens,
          u.costMicrousd,
        ],
      );
      return result;
    } catch (e) {
      // A failure that still carries validated provider usage (a reply cut off by the output cap) was billed,
      // and its cost is known: record it as actual spend. Any other failure has an unknown outcome and keeps
      // counting its worst-case reservation.
      const u = (e as { usage?: ModelUsage }).usage;
      const known =
        u &&
        [
          u.inputTokens,
          u.outputTokens,
          u.embeddingTokens,
          u.costMicrousd,
        ].every((n) => n != null && Number.isSafeInteger(n) && n >= 0);
      if (known)
        await pool.query(
          "UPDATE model_usage SET status='completed',input_tokens=$3,output_tokens=$4,embedding_tokens=$5,cost_microusd=$6 WHERE owner_id=$1 AND id=$2",
          [
            owner,
            id,
            u!.inputTokens,
            u!.outputTokens,
            u!.embeddingTokens,
            u!.costMicrousd,
          ],
        );
      else
        await pool.query(
          "UPDATE model_usage SET status='failed' WHERE owner_id=$1 AND id=$2",
          [owner, id],
        );
      throw e;
    }
  }
  return {
    ...configured,
    extract: (owner, source) =>
      reserved(
        owner,
        "extract",
        () => model.extract(owner, source),
        new TextEncoder().encode(JSON.stringify(source)).length,
      ),
    embed: (owner, texts) =>
      reserved(
        owner,
        "embed",
        () => model.embed(owner, texts),
        new TextEncoder().encode(JSON.stringify(texts)).length,
      ),
  };
}
