import type { Pool } from "pg";
import { createOwnerModel } from "@monolith/db/model";
import { configuration } from "@monolith/memory";
import { ProcessingRepository } from "@monolith/db/processing";
import { NoteIndex } from "@monolith/db/note-index";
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
/** Failure codes that retry after the short (5 s) backoff; the others are deferred to tomorrow or finished for good. */
const SHORT_RETRY_EXCLUDED = new Set([
  "model_quota_exceeded",
  "model_request_over_budget",
  "source_revision_changed",
  "generation_superseded",
  "source_or_lease_invalid",
  "github_source_inactive",
]);
/**
 * How long to wait before the next tick. A failed attempt that will retry becomes eligible again after 5 s, so the
 * long idle interval must not apply to it (a transient provider error would otherwise wait ~20 minutes).
 */
export function nextDelayMs(
  processed: number,
  failedCodes: readonly string[],
  idleMs: number,
) {
  if (failedCodes.some((code) => !SHORT_RETRY_EXCLUDED.has(code)))
    return Math.min(idleMs, 6000);
  return processed ? 1000 : idleMs;
}
let lastUnclaimableCheck = 0;
/** Run a bounded batch for an explicitly configured owner; development identity fallback is forbidden in production. */
export async function runOwnerBatch(
  pool: Pool,
  env: Record<string, string | undefined>,
  onFailure?: ConstructorParameters<typeof ProcessingRepository>[2],
  /** How many notes were indexed: work was done, so more may be waiting. */
  onIndexed?: (notes: number) => void,
) {
  const owner =
    env.PROCESSOR_OWNER_ID ??
    (env.NODE_ENV === "production" ? undefined : env.DEV_USER_ID);
  if (!owner) throw new Error("PROCESSOR_OWNER_ID is required");
  const model = createOwnerModel(pool, env);
  if (!model) return 0;
  const githubApproved =
    env.GITHUB_IMPORT_APPROVED === "true" || model.mode === "fixture";
  const processed = await new ProcessingRepository(
    pool,
    model,
    onFailure,
    githubApproved,
    true, // Admit existing web notes on this configured owner worker.
  ).runBatch(owner, 2);
  // After extraction, which gets the budget first; a failed job does not stop its note being indexed.
  try {
    const config = configuration(env);
    const limits = config?.mode === "remote" ? config : undefined;
    const indexed = await new NoteIndex(pool, model, githubApproved, {
      dailyTokens: limits?.dailyTokens,
      dailyCost: limits?.dailyCost,
    }).indexPending(owner);
    onIndexed?.(indexed);
  } catch {
    // Indexing never fails a batch. Database errors can carry private data.
    console.error(JSON.stringify({ event: "memory_worker_note_index_failed" }));
  }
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
