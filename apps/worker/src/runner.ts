import type { Pool } from "pg";
import { createOwnerModel } from "@monolith/db/model";
import { ProcessingRepository } from "@monolith/db/processing";
import { unclaimableJobs } from "@monolith/db/jobs";

/** Content-free structured line for an operator that has disabled or unconfigured processing. */
export const processingDisabledLine = JSON.stringify({
  event: "memory_worker_processing_disabled",
});
/**
 * Delay between ticks that found no work. Defaults to the historical 1 second.
 * Neon Free suspends an idle database after 5 minutes but meters it while awake, so a
 * long-running processor sets PROCESSOR_IDLE_POLL_SECONDS well above 300.
 */
export function idlePollMs(env: Record<string, string | undefined>) {
  const raw = env.PROCESSOR_IDLE_POLL_SECONDS;
  if (raw === undefined) return 1000;
  const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(n) || n < 1 || n > 3600)
    throw new Error("Invalid PROCESSOR_IDLE_POLL_SECONDS");
  return n * 1000;
}
let lastUnclaimableCheck = 0;
/** Run a bounded batch for an explicitly configured owner; development identity fallback is forbidden in production. */
export async function runOwnerBatch(
  pool: Pool,
  env: Record<string, string | undefined>,
  onFailure?: ConstructorParameters<typeof ProcessingRepository>[2],
) {
  const owner =
    env.PROCESSOR_OWNER_ID ??
    (env.NODE_ENV === "production" ? undefined : env.DEV_USER_ID);
  if (!owner) throw new Error("PROCESSOR_OWNER_ID is required");
  const model = createOwnerModel(pool, env);
  if (!model) return 0;
  const processed = await new ProcessingRepository(
    pool,
    model,
    onFailure,
    env.GITHUB_IMPORT_APPROVED === "true" || model.mode === "fixture",
  ).runBatch(owner, 2);
  if (!processed && Date.now() - lastUnclaimableCheck >= 60000) {
    // Idle with work waiting for another processor version: check and say so,
    // at most once a minute per process, to keep idle polling cheap.
    lastUnclaimableCheck = Date.now();
    const waiting = await unclaimableJobs(pool, owner, [
      model.version,
      ...(model.compatibleVersions ?? []),
    ]);
    if (waiting.count)
      console.error(
        JSON.stringify({
          event: "memory_worker_unclaimable_jobs",
          count: waiting.count,
          oldestSeconds: waiting.oldestSeconds,
          // A version mismatch between API and processor shows here: compare the
          // jobs' stamped versions with this worker's own.
          workerVersion: model.version,
          waitingVersions: waiting.versions,
        }),
      );
  }
  return processed;
}
