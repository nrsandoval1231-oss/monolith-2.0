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
      tokens = Math.max(20000, requestBytes + 4096);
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
      await client.query("BEGIN");
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
        [`quota:${owner}`],
      );
      const used = await client.query(
        "SELECT coalesce(sum(reserved_tokens),0)::float tokens,coalesce(sum(reserved_cost),0)::float cost FROM model_usage WHERE owner_id=$1 AND created_at>=date_trunc('day',now())",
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
