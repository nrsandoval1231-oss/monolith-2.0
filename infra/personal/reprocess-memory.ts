import pg from "pg";
import { migrate } from "@monolith/db/migrate";
import { MemoryReprocessingRepository } from "@monolith/db/reprocessing";

function argument(name: string, fallback?: string) {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? fallback : process.argv[index + 1];
}

const url = process.env.PERSONAL_ADMIN_DATABASE_URL;
const owner = argument("owner");
const version = argument("version");
const command = process.argv[2];
if (!url || !owner || !version || !["dry-run", "prepare", "resume", "rollback"].includes(command ?? "")) {
  throw new Error("Use --env-file <protected-file> reprocess-memory.ts <dry-run|prepare|resume|rollback> --owner <owner> --version <version> [--run <uuid>] [--approve]");
}
const parsed = new URL(url);
if (!parsed.protocol.startsWith("postgres") || parsed.hostname !== "127.0.0.1" || parsed.pathname !== "/monolith_alpha_personal") {
  throw new Error("Reprocessing requires the isolated loopback personal database");
}
const pool = new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 5000 });
try {
  await migrate(pool);
  const repository = new MemoryReprocessingRepository(pool);
  if (command === "dry-run") {
    const inventory = await repository.inventory(owner, version);
    process.stdout.write(JSON.stringify({ ...inventory, estimatedCostMicroUsd: "unknown until pricing for this model version is verified" }, null, 2) + "\n");
    process.exitCode = 0;
  } else if (command === "prepare") {
    const id = await repository.prepare(owner, version, process.argv.includes("--approve"));
    process.stdout.write(`Prepared run ${id}. No processing jobs have been queued.\n`);
  } else {
    const run = argument("run");
    if (!run) throw new Error("--run is required");
    if (command === "resume") {
      const queued = await repository.resume(owner, run, version);
      process.stdout.write(`Queued ${queued} current, undeleted captures. The existing worker remains responsible for processing.\n`);
    } else {
      await repository.rollback(owner, run);
      process.stdout.write("Pending run items cancelled. Completed processing history and owner decisions were preserved.\n");
    }
  }
} finally { await pool.end(); }
