import { Pool } from "pg";
import {
  runOwnerBatch,
  processingDisabledLine,
  idlePollMs,
  nextDelayMs,
} from "./runner";
import { createOwnerModel } from "@monolith/db/model";
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
pool.on("error", () => console.error("memory_database_connection_failed"));
let stopping = false;
let wake: (() => void) | undefined;
// A stop signal ends a long idle wait immediately instead of waiting out the interval.
const stop = () => {
  stopping = true;
  wake?.();
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
const pause = (ms: number) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    wake = () => {
      clearTimeout(timer);
      resolve();
    };
  });
let idle = 1000;
// Delay before the next tick: 1s after work, the idle interval when idle, and a
// bounded retry (at most 30s) after a failed tick such as a database outage.
let delay = 1000;
try {
  // Validate configuration before polling; never print credentials or raw driver errors.
  try {
    const model = createOwnerModel(pool, process.env);
    if (!(process.env.PROCESSOR_OWNER_ID ?? process.env.DEV_USER_ID))
      throw new Error();
    idle = idlePollMs(process.env);
    // Nothing would ever be claimed: fail fast instead of idling silently.
    if (!model) {
      console.error(processingDisabledLine);
      process.exitCode = 1;
      stopping = true;
    } else
      // Content-free; lets an operator compare this version with the one stamped on jobs.
      console.log(
        JSON.stringify({
          event: "memory_worker_started",
          version: model.version,
          compatibleVersions: model.compatibleVersions ?? [],
          idlePollSeconds: idle / 1000,
        }),
      );
  } catch {
    console.error("memory_worker_invalid_configuration");
    process.exitCode = 1;
    stopping = true;
  }
  while (!stopping) {
    try {
      // "processed" counts attempts; report failed attempts by their generic code.
      const failed: object[] = [];
      let indexed = 0;
      const count = await runOwnerBatch(
        pool,
        process.env,
        (code, detail) => failed.push({ code, ...detail }),
        (notes) => (indexed = notes),
      );
      // Indexing counts as work, so a backlog drains; a paused or capped indexer reports none.
      delay = nextDelayMs(
        count || indexed,
        failed.map((f) => (f as { code: string }).code),
        idle,
      );
      if (count || process.argv.includes("--once"))
        console.log(JSON.stringify({ processed: count, failed }));
    } catch {
      console.error("memory_worker_tick_failed");
      delay = Math.min(idle, 30000);
      if (process.argv.includes("--once")) process.exitCode = 1;
    }
    if (process.argv.includes("--once")) break;
    // Drain quickly after work, retry soon after a retryable failure, wait the idle interval when truly idle.
    if (!stopping) await pause(delay);
  }
} finally {
  await pool.end();
}
