import type { Pool } from "pg";
import type { OwnerModel, ModelUsage } from "@monolith/contracts";
import { createModel, configuration, type ModelEnv } from "@monolith/memory";
import type { QueryResultRow } from "pg";

const MAX_MONTHLY_COST_MICROUSD = 24_000_000;
/** System prompt (about 1,500 characters), reply schema, template and the 100 token reply limit. */
const CHECK_OVERHEAD = 2500;
/** What the wide scan leaves for planning and the answer: it stands aside rather than take it. */
const SCAN_MARGIN = 40_000;
/** One error for every limit, so budget handling never depends on which; `cap` only informs status. */
const exhausted = (cap: "daily" | "monthly" | "total") =>
  Object.assign(new Error("model_quota_exceeded"), { cap });
/**
 * A call to an unpriced loopback model: every rate and cost is exactly zero. Configuration refuses a
 * zero cache-write rate for any remote provider, so such a row never hides paid spend.
 */
const unpricedRow = `(input_price_microusd_per_million=0 AND output_price_microusd_per_million=0 AND embedding_price_microusd_per_million=0 AND cached_input_price_microusd_per_million=0 AND cache_write_price_microusd_per_million=0 AND reserved_cost=0 AND coalesce(cost_microusd,0)=0)`;

/** Global calendar-month budget status. Amounts are decimal strings to avoid JS integer overflow. */
export async function getMonthlyModelUsage(pool: Pool, now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
  );
  const result = await pool.query<QueryResultRow>(
    `SELECT
       coalesce(sum(CASE
         WHEN status='completed' AND settled_at >= $1 AND settled_at < $2
           THEN CASE WHEN input_tokens IS NOT NULL AND output_tokens IS NOT NULL AND embedding_tokens IS NOT NULL AND cost_microusd IS NOT NULL
             THEN cost_microusd::numeric ELSE reserved_cost::numeric END
         ELSE 0 END),0)::text AS spent,
       coalesce(sum(CASE WHEN status IN ('reserved','failed') AND (created_at >= $1 AND created_at < $2 OR settled_at IS NULL)
         THEN reserved_cost::numeric ELSE 0 END),0)::text AS reserved
       ,coalesce(sum(CASE WHEN status='completed' AND cache_write_accounted AND settled_at >= $1 AND settled_at < $2
         THEN coalesce(cache_write_tokens,0) ELSE 0 END),0)::text AS cache_write_tokens
       ,coalesce(sum(CASE WHEN status='completed' AND cache_write_accounted AND settled_at >= $1 AND settled_at < $2
         THEN CEIL(coalesce(cache_write_tokens,0)::numeric * coalesce(cache_write_price_microusd_per_million,0)::numeric / 1000000::numeric) ELSE 0 END),0)::text AS cache_write_spent
     FROM model_usage`,
    [start.toISOString(), end.toISOString()],
  );
  return {
    monthStart: start.toISOString(),
    limitMicroUsd: String(MAX_MONTHLY_COST_MICROUSD),
    spentMicroUsd: result.rows[0].spent as string,
    reservedMicroUsd: result.rows[0].reserved as string,
    cacheWriteTokens: result.rows[0].cache_write_tokens as string,
    cacheWriteSpentMicroUsd: result.rows[0].cache_write_spent as string,
  };
}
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
      // Reserve the full configured output plus space for the system prompt,
      // nested JSON escaping and service framing. This uses the maximum unit price.
      // A check is a small call, several to an answer: its input, the prompt and a 100 token reply.
      tokens =
        operation === "check" || operation === "pair"
          ? requestBytes + CHECK_OVERHEAD
          : operation === "scan"
            ? // A short reply; the ledger takes no smaller reservation for this operation.
              Math.max(20000, requestBytes + CHECK_OVERHEAD)
            : Math.max(
                20000,
                requestBytes +
                  (remote.totalCostMicroUsd === undefined &&
                  remote.monthlyCostMicroUsd === undefined
                    ? 4096
                    : Math.max(16384, remote.maxOutputTokens + 8192)),
              );
    const price = Math.max(
      remote.inputPrice,
      remote.outputPrice,
      remote.embeddingPrice,
      remote.cachedInputPrice,
      remote.cacheWritePrice,
    );
    const cost = Math.ceil((tokens * price) / 1000000);
    const margin = operation === "scan" ? SCAN_MARGIN : 0;
    const marginCost = Math.ceil((margin * price) / 1000000);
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
        const legacyUnrated = `(input_price_microusd_per_million IS NULL AND output_price_microusd_per_million IS NULL AND embedding_price_microusd_per_million IS NULL AND cached_input_price_microusd_per_million IS NULL AND cache_write_price_microusd_per_million IS NULL)`;
        const legacyFourRates = `(input_price_microusd_per_million>0 AND output_price_microusd_per_million>0 AND embedding_price_microusd_per_million>0 AND cached_input_price_microusd_per_million>0 AND cache_write_price_microusd_per_million IS NULL)`;
        const expectedActualCost = `CEIL(((input_tokens::numeric-coalesce(cached_input_tokens,0)::numeric-coalesce(cache_write_tokens,0)::numeric)*coalesce(input_price_microusd_per_million,$1::numeric)+coalesce(cached_input_tokens,0)::numeric*coalesce(cached_input_price_microusd_per_million,$4::numeric)+coalesce(cache_write_tokens,0)::numeric*coalesce(cache_write_price_microusd_per_million,$5::numeric)+output_tokens::numeric*coalesce(output_price_microusd_per_million,$2::numeric)+embedding_tokens::numeric*coalesce(embedding_price_microusd_per_million,$3::numeric))/1000000::numeric)`;
        const expectedReservationCost = `CEIL(reserved_tokens::numeric * GREATEST(coalesce(input_price_microusd_per_million,$1::numeric),coalesce(output_price_microusd_per_million,$2::numeric),coalesce(embedding_price_microusd_per_million,$3::numeric),coalesce(cached_input_price_microusd_per_million,$4::numeric),coalesce(cache_write_price_microusd_per_million,$5::numeric)) / 1000000::numeric)`;
        const spent = await client.query(
          `SELECT
             coalesce(sum(CASE
               WHEN status IN ('reserved','failed') THEN GREATEST(reserved_cost::numeric, ${expectedReservationCost})
               WHEN status='completed' THEN CASE WHEN NOT cache_write_accounted THEN cost_microusd::numeric ELSE GREATEST(cost_microusd::numeric, ${expectedActualCost}) END
               ELSE NULL
             END),0)::text AS cost,
             coalesce(bool_and(coalesce(CASE
               WHEN ${unpricedRow} THEN true
               WHEN status IN ('reserved','failed')
                 THEN reserved_tokens IS NOT NULL AND reserved_tokens>=(CASE WHEN operation IN ('check','pair') THEN 1 ELSE 20000 END) AND reserved_cost IS NOT NULL AND reserved_cost>=0 AND
                   (${legacyUnrated} OR ${legacyFourRates} OR (input_price_microusd_per_million IS NOT NULL AND input_price_microusd_per_million>0 AND output_price_microusd_per_million IS NOT NULL AND output_price_microusd_per_million>0 AND embedding_price_microusd_per_million IS NOT NULL AND embedding_price_microusd_per_million>0 AND cached_input_price_microusd_per_million IS NOT NULL AND cached_input_price_microusd_per_million>0 AND cache_write_price_microusd_per_million IS NOT NULL AND cache_write_price_microusd_per_million>0))
               WHEN status='completed' AND NOT cache_write_accounted THEN cost_microusd IS NOT NULL AND cost_microusd>=0 AND reserved_cost IS NOT NULL AND reserved_cost>=cost_microusd
               WHEN status='completed' THEN
                 reserved_tokens IS NOT NULL AND reserved_tokens>=(CASE WHEN operation IN ('check','pair') THEN 1 ELSE 20000 END) AND
                 reserved_cost IS NOT NULL AND reserved_cost>=0 AND
                 cost_microusd IS NOT NULL AND cost_microusd>=0 AND
                 cost_microusd<=reserved_cost AND
                 input_tokens IS NOT NULL AND input_tokens>=0 AND
                 output_tokens IS NOT NULL AND output_tokens>=0 AND
                 embedding_tokens IS NOT NULL AND embedding_tokens>=0 AND
                 input_tokens::numeric + output_tokens::numeric + embedding_tokens::numeric <= 20000 AND
                 input_tokens::numeric + output_tokens::numeric + embedding_tokens::numeric <= reserved_tokens AND
                 input_price_microusd_per_million>0 AND output_price_microusd_per_million>0 AND embedding_price_microusd_per_million>0 AND cached_input_price_microusd_per_million>0 AND cache_write_price_microusd_per_million>0 AND cache_write_tokens IS NOT NULL AND cache_write_tokens>=0 AND cached_input_tokens IS NOT NULL AND cached_input_tokens>=0 AND cached_input_tokens+cache_write_tokens<=input_tokens AND reasoning_tokens IS NOT NULL AND reasoning_tokens>=0 AND reasoning_tokens<=output_tokens AND ${expectedActualCost} <= reserved_cost
               ELSE false
             END,false)),true) AS valid
           FROM model_usage`,
          [
            remote.inputPrice,
            remote.outputPrice,
            remote.embeddingPrice,
            remote.cachedInputPrice,
            remote.cacheWritePrice,
          ],
        );
        if (spent.rows[0].valid !== true) throw exhausted("total");
        const totalSpent = BigInt(spent.rows[0].cost);
        if (
          totalSpent + BigInt(cost + marginCost) >
          BigInt(remote.totalCostMicroUsd)
        )
          throw exhausted("total");
      }
      if (remote.monthlyCostMicroUsd !== undefined) {
        // This lock is global and precedes the lifetime and owner-day locks.
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
          ["model-calendar-month-budget:v1"],
        );
        const monthStart = new Date();
        monthStart.setUTCDate(1);
        monthStart.setUTCHours(0, 0, 0, 0);
        const nextMonth = new Date(
          Date.UTC(
            monthStart.getUTCFullYear(),
            monthStart.getUTCMonth() + 1,
            1,
          ),
        );
        const monthly = await client.query(
          `SELECT coalesce(sum(CASE
             WHEN status IN ('reserved','failed') THEN GREATEST(reserved_cost::numeric, CEIL(reserved_tokens::numeric * GREATEST(coalesce(input_price_microusd_per_million,$3::numeric),coalesce(output_price_microusd_per_million,$4::numeric),coalesce(embedding_price_microusd_per_million,$5::numeric),coalesce(cached_input_price_microusd_per_million,$6::numeric),coalesce(cache_write_price_microusd_per_million,$7::numeric))/1000000::numeric))
             WHEN status='completed' THEN CASE WHEN NOT cache_write_accounted THEN cost_microusd::numeric ELSE GREATEST(cost_microusd::numeric, CEIL(((input_tokens::numeric-cached_input_tokens::numeric-cache_write_tokens::numeric)*input_price_microusd_per_million::numeric+cached_input_tokens::numeric*cached_input_price_microusd_per_million::numeric+cache_write_tokens::numeric*cache_write_price_microusd_per_million::numeric+output_tokens::numeric*output_price_microusd_per_million::numeric+embedding_tokens::numeric*embedding_price_microusd_per_million::numeric)/1000000::numeric)) END
             ELSE NULL END),0)::text AS cost,
             coalesce(bool_and(coalesce(CASE
               WHEN ${unpricedRow} THEN true
               WHEN status IN ('reserved','failed') THEN reserved_tokens IS NOT NULL AND reserved_tokens>=(CASE WHEN operation IN ('check','pair') THEN 1 ELSE 20000 END) AND reserved_cost IS NOT NULL AND reserved_cost>=0 AND ((input_price_microusd_per_million IS NULL AND output_price_microusd_per_million IS NULL AND embedding_price_microusd_per_million IS NULL AND cached_input_price_microusd_per_million IS NULL AND cache_write_price_microusd_per_million IS NULL) OR (input_price_microusd_per_million IS NOT NULL AND input_price_microusd_per_million>0 AND output_price_microusd_per_million IS NOT NULL AND output_price_microusd_per_million>0 AND embedding_price_microusd_per_million IS NOT NULL AND embedding_price_microusd_per_million>0 AND cached_input_price_microusd_per_million IS NOT NULL AND cached_input_price_microusd_per_million>0 AND cache_write_price_microusd_per_million IS NULL) OR (input_price_microusd_per_million IS NOT NULL AND input_price_microusd_per_million>0 AND output_price_microusd_per_million IS NOT NULL AND output_price_microusd_per_million>0 AND embedding_price_microusd_per_million IS NOT NULL AND embedding_price_microusd_per_million>0 AND cached_input_price_microusd_per_million IS NOT NULL AND cached_input_price_microusd_per_million>0 AND cache_write_price_microusd_per_million IS NOT NULL AND cache_write_price_microusd_per_million>0))
               WHEN status='completed' AND NOT cache_write_accounted THEN cost_microusd IS NOT NULL AND cost_microusd>=0 AND reserved_cost IS NOT NULL AND cost_microusd<=reserved_cost
               WHEN status='completed' THEN reserved_tokens IS NOT NULL AND reserved_tokens>=(CASE WHEN operation IN ('check','pair') THEN 1 ELSE 20000 END) AND reserved_cost IS NOT NULL AND reserved_cost>=0 AND cost_microusd IS NOT NULL AND cost_microusd>=0 AND cost_microusd<=reserved_cost AND input_tokens IS NOT NULL AND input_tokens>=0 AND output_tokens IS NOT NULL AND output_tokens>=0 AND embedding_tokens IS NOT NULL AND embedding_tokens>=0 AND input_tokens::numeric+output_tokens::numeric+embedding_tokens::numeric<=20000 AND input_tokens::numeric+output_tokens::numeric+embedding_tokens::numeric<=reserved_tokens AND input_price_microusd_per_million>0 AND output_price_microusd_per_million>0 AND embedding_price_microusd_per_million>0 AND cached_input_price_microusd_per_million>0 AND cache_write_price_microusd_per_million>0 AND cache_write_tokens IS NOT NULL AND cache_write_tokens>=0 AND cached_input_tokens IS NOT NULL AND cached_input_tokens>=0 AND cached_input_tokens+cache_write_tokens<=input_tokens AND reasoning_tokens IS NOT NULL AND reasoning_tokens>=0 AND reasoning_tokens<=output_tokens AND CEIL(((input_tokens::numeric-cached_input_tokens::numeric-cache_write_tokens::numeric)*input_price_microusd_per_million::numeric+cached_input_tokens::numeric*cached_input_price_microusd_per_million::numeric+cache_write_tokens::numeric*cache_write_price_microusd_per_million::numeric+output_tokens::numeric*output_price_microusd_per_million::numeric+embedding_tokens::numeric*embedding_price_microusd_per_million::numeric)/1000000::numeric)<=reserved_cost
               ELSE false END,false)),true) AS valid
           FROM model_usage WHERE (status='completed' AND settled_at >= $1 AND settled_at < $2) OR (status IN ('reserved','failed') AND (created_at >= $1 AND created_at < $2 OR settled_at IS NULL))`,
          [
            monthStart.toISOString(),
            nextMonth.toISOString(),
            remote.inputPrice,
            remote.outputPrice,
            remote.embeddingPrice,
            remote.cachedInputPrice,
            remote.cacheWritePrice,
          ],
        );
        if (monthly.rows[0].valid !== true) throw exhausted("monthly");
        if (
          BigInt(monthly.rows[0].cost) + BigInt(cost + marginCost) >
          BigInt(remote.monthlyCostMicroUsd)
        )
          throw exhausted("monthly");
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
        used.rows[0].tokens + tokens + margin > remote.dailyTokens ||
        used.rows[0].cost + cost + marginCost > remote.dailyCost
      )
        throw exhausted("daily");
      await client.query(
        `INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost,input_price_microusd_per_million,output_price_microusd_per_million,embedding_price_microusd_per_million,cached_input_price_microusd_per_million,cache_write_price_microusd_per_million)
         VALUES($1,$2,$3,'reserved',$4,$5,$6,$7,$8,$9,$10)`,
        [
          id,
          owner,
          operation,
          tokens,
          cost,
          remote.inputPrice,
          remote.outputPrice,
          remote.embeddingPrice,
          remote.cachedInputPrice,
          remote.cacheWritePrice,
        ],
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
        "UPDATE model_usage SET status='completed',input_tokens=$3,output_tokens=$4,embedding_tokens=$5,cost_microusd=$6,cached_input_tokens=$7,reasoning_tokens=$8,cache_write_tokens=$9,cache_write_accounted=true WHERE owner_id=$1 AND id=$2",
        [
          owner,
          id,
          u.inputTokens,
          u.outputTokens,
          u.embeddingTokens,
          u.costMicrousd,
          u.cachedInputTokens ?? 0,
          u.reasoningTokens ?? 0,
          u.cacheWriteTokens ?? 0,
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
          "UPDATE model_usage SET status='completed',input_tokens=$3,output_tokens=$4,embedding_tokens=$5,cost_microusd=$6,cached_input_tokens=$7,reasoning_tokens=$8,cache_write_tokens=$9,cache_write_accounted=true WHERE owner_id=$1 AND id=$2",
          [
            owner,
            id,
            u!.inputTokens,
            u!.outputTokens,
            u!.embeddingTokens,
            u!.costMicrousd,
            u!.cachedInputTokens ?? 0,
            u!.reasoningTokens ?? 0,
            u!.cacheWriteTokens ?? 0,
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
    extract: (owner, source, options) =>
      reserved(
        owner,
        "extract",
        () => model.extract(owner, source, options),
        new TextEncoder().encode(JSON.stringify(source)).length,
      ),
    ...(model.organize
      ? {
          organize: (
            owner: string,
            source: import("@monolith/contracts").ProcessingSource,
            options?: import("@monolith/contracts").ModelCallOptions,
          ) =>
            reserved(
              owner,
              "organize",
              () => model.organize!(owner, source, options),
              new TextEncoder().encode(JSON.stringify(source)).length,
            ),
        }
      : {}),
    ...(model.adjudicateConnection
      ? {
          adjudicateConnection: (
            owner: string,
            input: import("@monolith/contracts").ConnectionAdjudicationInput,
            options?: import("@monolith/contracts").ModelCallOptions,
          ) =>
            reserved(
              owner,
              "extract",
              () => model.adjudicateConnection!(owner, input, options),
              new TextEncoder().encode(JSON.stringify(input)).length,
            ),
        }
      : {}),
    ...(model.answerFromNotes
      ? {
          answerFromNotes: (
            owner: string,
            input: import("@monolith/contracts").NoteAnswerInput,
            options?: import("@monolith/contracts").ModelCallOptions & {
              reasoning?: boolean;
            },
          ) =>
            reserved(
              owner,
              "answer",
              () => model.answerFromNotes!(owner, input, options),
              new TextEncoder().encode(JSON.stringify(input)).length,
            ),
        }
      : {}),
    ...(model.checkClaim
      ? {
          checkClaim: (
            owner: string,
            input: import("@monolith/contracts").ClaimCheckInput,
            options?: import("@monolith/contracts").ModelCallOptions,
          ) =>
            reserved(
              owner,
              "check",
              () => model.checkClaim!(owner, input, options),
              new TextEncoder().encode(JSON.stringify(input)).length,
            ),
        }
      : {}),
    ...(model.checkPair
      ? {
          checkPair: (
            owner: string,
            input: import("@monolith/contracts").PairCheckInput,
            options?: import("@monolith/contracts").ModelCallOptions,
          ) =>
            reserved(
              owner,
              "pair",
              () => model.checkPair!(owner, input, options),
              new TextEncoder().encode(JSON.stringify(input)).length,
            ),
        }
      : {}),
    ...(model.planSearch
      ? {
          planSearch: (
            owner: string,
            input: import("@monolith/contracts").SearchPlanInput,
            options?: import("@monolith/contracts").ModelCallOptions,
          ) =>
            reserved(
              owner,
              "plan",
              () => model.planSearch!(owner, input, options),
              new TextEncoder().encode(JSON.stringify(input)).length,
            ),
        }
      : {}),
    ...(model.scanNotes
      ? {
          scanNotes: (
            owner: string,
            input: import("@monolith/contracts").NoteScanInput,
            options?: import("@monolith/contracts").ModelCallOptions,
          ) =>
            reserved(
              owner,
              "scan",
              () => model.scanNotes!(owner, input, options),
              new TextEncoder().encode(JSON.stringify(input)).length,
            ),
        }
      : {}),
    ...(model.selectNotes
      ? {
          selectNotes: (
            owner: string,
            input: import("@monolith/contracts").SearchPlanInput,
            options?: import("@monolith/contracts").ModelCallOptions,
          ) =>
            reserved(
              owner,
              "select",
              () => model.selectNotes!(owner, input, options),
              new TextEncoder().encode(JSON.stringify(input)).length,
            ),
        }
      : {}),
    embed: (owner, texts, role, options) =>
      reserved(
        owner,
        "embed",
        () => model.embed(owner, texts, role, options),
        new TextEncoder().encode(JSON.stringify(texts)).length,
      ),
  };
}
