import type { Pool } from "pg";
import { createOwnerModel } from "@monolith/db/model";
import { ProcessingRepository } from "@monolith/db/processing";
/** Run a bounded batch for an explicitly configured owner; development identity fallback is forbidden in production. */
export async function runOwnerBatch(
  pool: Pool,
  env: Record<string, string | undefined>,
) {
  const owner =
    env.PROCESSOR_OWNER_ID ??
    (env.NODE_ENV === "production" ? undefined : env.DEV_USER_ID);
  if (!owner) throw new Error("PROCESSOR_OWNER_ID is required");
  const model = createOwnerModel(pool, env);
  if (!model) return 0;
  return new ProcessingRepository(pool, model).runBatch(owner, 2);
}
