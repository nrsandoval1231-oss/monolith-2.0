import { Pool } from "pg";
import { createOwnerModel } from "@monolith/db/model";
import { configuration } from "@monolith/memory";
import { runOwnerBatch } from "./runner";
interface Env {
  HYPERDRIVE: { connectionString: string };
  PROCESSOR_OWNER_ID: string;
  MEMORY_MODE?: string;
  MODEL_API_KEY?: string;
  MODEL_BASE_URL?: string;
  EXTRACTION_MODEL?: string;
  EMBEDDING_MODEL?: string;
  EMBEDDING_DIMENSIONS?: string;
  MODEL_TIMEOUT_MS?: string;
  MODEL_REASONING_EFFORT?: string;
  MODEL_MAX_OUTPUT_TOKENS?: string;
  MODEL_DAILY_TOKENS?: string;
  MODEL_DAILY_COST_MICROUSD?: string;
  MODEL_TOTAL_COST_MICROUSD?: string;
  MODEL_INPUT_MICROUSD_PER_MILLION?: string;
  MODEL_CACHED_INPUT_MICROUSD_PER_MILLION?: string;
  MODEL_CACHE_WRITE_MICROUSD_PER_MILLION?: string;
  MODEL_OUTPUT_MICROUSD_PER_MILLION?: string;
  MODEL_EMBEDDING_MICROUSD_PER_MILLION?: string;
  /** Optional full Git commit SHA supplied by the release pipeline. */
  RELEASE_SHA?: string;
}
function releaseSha(env: Env) {
  const value = env.RELEASE_SHA;
  return value && /^[0-9a-f]{40}$/i.test(value)
    ? value.toLowerCase()
    : undefined;
}
/** Explicit owner boundary. Scheduling/bindings remain an operator configuration. */
/** Scheduled-only entry point; intentionally no fetch/HTTP handler is exported. */
export default {
  /** Open a short-lived production database pool for one owner-scoped scheduled batch and close it on every outcome. */
  async scheduled(_event: unknown, env: Env) {
    const sha = releaseSha(env);
    const metadata = sha ? { releaseSha: sha } : {};
    const { HYPERDRIVE: _, RELEASE_SHA: _releaseSha, ...settings } = env;
    const config = { ...settings, NODE_ENV: "production" };
    // Fail before opening a pool when the production tenant boundary is absent.
    if (!env.PROCESSOR_OWNER_ID?.trim()) {
      console.error(
        JSON.stringify({
          event: "memory_worker_scheduled_batch",
          status: "failed",
          processed: 0,
          failed: 1,
          error: "processor_owner_required",
          ...metadata,
        }),
      );
      throw new Error("memory_worker_scheduled_failed");
    }
    let modelConfig;
    try {
      modelConfig = configuration(config);
    } catch {
      console.error(
        JSON.stringify({
          event: "memory_worker_scheduled_batch",
          status: "failed",
          processed: 0,
          failed: 1,
          error: "invalid_processor_configuration",
          ...metadata,
        }),
      );
      throw new Error("memory_worker_scheduled_failed");
    }
    if (!modelConfig) {
      const outcome = {
        event: "memory_worker_scheduled_batch",
        status: "disabled",
        processed: 0,
        failed: 0,
        ...metadata,
      };
      console.log(JSON.stringify(outcome));
      return outcome;
    }
    const pool = new Pool({
      connectionString: env.HYPERDRIVE.connectionString,
      max: 4,
    });
    pool.on("error", () => console.error("memory_database_connection_failed"));
    try {
      let ownerModel;
      try {
        ownerModel = createOwnerModel(pool, config);
      } catch {
        console.error(
          JSON.stringify({
            event: "memory_worker_scheduled_batch",
            status: "failed",
            processed: 0,
            failed: 1,
            error: "invalid_processor_configuration",
            ...metadata,
          }),
        );
        throw new Error("memory_worker_scheduled_failed");
      }
      if (!ownerModel) {
        console.error(
          JSON.stringify({
            event: "memory_worker_scheduled_batch",
            status: "failed",
            processed: 0,
            failed: 1,
            error: "invalid_processor_configuration",
            ...metadata,
          }),
        );
        throw new Error("memory_worker_scheduled_failed");
      }
      let failed = 0;
      try {
        const processed = await runOwnerBatch(pool, config, () => {
          failed += 1;
        });
        const outcome = {
          event: "memory_worker_scheduled_batch",
          status: "completed",
          processed,
          failed,
          ...metadata,
        };
        console.log(JSON.stringify(outcome));
        return outcome;
      } catch {
        // Queue/database errors can contain private data; expose only a stable code.
        const outcome = {
          event: "memory_worker_scheduled_batch",
          status: "failed",
          processed: 0,
          failed: failed + 1,
          error: "scheduled_batch_failed",
          ...metadata,
        };
        console.error(JSON.stringify(outcome));
        throw new Error("memory_worker_scheduled_failed");
      }
    } finally {
      try {
        await pool.end();
      } catch {
        console.error(
          JSON.stringify({
            event: "memory_worker_scheduled_batch",
            status: "failed",
            processed: 0,
            failed: 1,
            error: "scheduled_pool_close_failed",
            ...metadata,
          }),
        );
        throw new Error("memory_worker_scheduled_failed");
      }
    }
  },
};
