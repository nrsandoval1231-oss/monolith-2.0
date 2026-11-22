import { Pool } from "pg";
import { createOwnerModel } from "@monolith/db/model";
import { runOwnerBatch, processingDisabledLine } from "./runner";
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
  MODEL_INPUT_MICROUSD_PER_MILLION?: string;
  MODEL_OUTPUT_MICROUSD_PER_MILLION?: string;
  MODEL_EMBEDDING_MICROUSD_PER_MILLION?: string;
}
/** Explicit owner boundary. Scheduling/bindings remain an operator configuration. */
export default {
  /** Open a short-lived production database pool for one owner-scoped scheduled batch and close it on every outcome. */
  async scheduled(_event: unknown, env: Env) {
    const pool = new Pool({
      connectionString: env.HYPERDRIVE.connectionString,
      max: 4,
    });
    pool.on("error", () => console.error("memory_database_connection_failed"));
    try {
      const { HYPERDRIVE: _, ...settings } = env;
      const config = { ...settings, NODE_ENV: "production" };
      if (!createOwnerModel(pool, config)) {
        console.error(processingDisabledLine);
        return;
      }
      await runOwnerBatch(pool, config);
    } finally {
      await pool.end();
    }
  },
};
