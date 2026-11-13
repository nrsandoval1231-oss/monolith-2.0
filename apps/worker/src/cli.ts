import { Pool } from "pg";
import { runOwnerBatch, processingDisabledLine } from "./runner";
import { createOwnerModel } from "@monolith/db/model";
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
pool.on("error", () => console.error("memory_database_connection_failed"));
let stopping = false;
process.on("SIGTERM", () => {
  stopping = true;
});
process.on("SIGINT", () => {
  stopping = true;
});
try {
  // Validate configuration before polling; never print credentials or raw driver errors.
  try {
    const model = createOwnerModel(pool, process.env);
    if (!(process.env.PROCESSOR_OWNER_ID ?? process.env.DEV_USER_ID))
      throw new Error();
    // Nothing would ever be claimed: fail fast instead of idling silently.
    if (!model) {
      console.error(processingDisabledLine);
      process.exitCode = 1;
      stopping = true;
    }
  } catch {
    console.error("memory_worker_invalid_configuration");
    process.exitCode = 1;
    stopping = true;
  }
  while (!stopping) {
    try {
      // "processed" counts attempts; report failed attempts by their generic code.
      const failed: object[] = [];
      const count = await runOwnerBatch(pool, process.env, (code, detail) =>
        failed.push({ code, ...detail }),
      );
      if (count || process.argv.includes("--once"))
        console.log(JSON.stringify({ processed: count, failed }));
    } catch {
      console.error("memory_worker_tick_failed");
      if (process.argv.includes("--once")) process.exitCode = 1;
    }
    if (process.argv.includes("--once")) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
} finally {
  await pool.end();
}
