// One command to prepare a staging database for memory processing: migrate, then grant and verify.
//   node --import tsx infra/cloudflare/enable-processing.ts [processor_role] [database]
// Prompts (hidden) for the ADMIN connection string, forces the database name, prints only host/user/database,
// and never prints the password. Defaults: monolith_staging_processor on monolith_staging.
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { spawnSync } from "node:child_process";
import { Pool } from "pg";
import { migrate } from "../../packages/db/src/migrate";

const role = process.argv[2] ?? "monolith_staging_processor";
const database = process.argv[3] ?? "monolith_staging";
if (
  !/^[a-z_][a-z0-9_]{0,62}$/.test(role) ||
  !/^[a-z0-9_]{1,63}$/.test(database)
) {
  console.error("Invalid role or database name.");
  process.exit(2);
}

let muted = false;
const rl = createInterface({
  input: process.stdin,
  output: new Writable({
    write(chunk, _e, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  }),
  terminal: Boolean(process.stdin.isTTY),
});
process.stdout.write(
  "Paste the ADMIN connection string (hidden), then press Enter: ",
);
muted = true;
const pasted = (await rl.question("")).trim();
muted = false;
rl.close();
process.stdout.write("\n");

let url: URL;
try {
  url = new URL(pasted);
  if (!/^postgres(ql)?:$/.test(url.protocol)) throw new Error();
} catch {
  console.error(
    "That is not a postgresql:// connection string. Nothing was changed.",
  );
  process.exit(2);
}
const before = decodeURIComponent(url.pathname.slice(1));
url.pathname = `/${database}`;
console.log(`User ${decodeURIComponent(url.username)} on ${url.hostname}`);
console.log(
  `Database in pasted string: ${before || "(none)"}  ->  using: ${database}`,
);

const pool = new Pool({ connectionString: url.toString() });
try {
  await migrate(pool);
  console.log("Database migrations applied.");
} catch (error) {
  console.error(
    `Migration failed, nothing granted: ${(error as Error).message}`,
  );
  process.exit(1);
} finally {
  await pool.end();
}
// Base grants (README section 1) are idempotent; apply them so a role created without them still ends up correct.
const base = new Pool({ connectionString: url.toString() });
try {
  await base.query(`BEGIN;
GRANT USAGE ON SCHEMA public TO "${role}";
GRANT SELECT ON users,captures,audit_events,corrections,capture_tombstones,object_deletion_tasks,artifacts,processing_jobs,memories,memory_embeddings,memory_relationships,memory_reviews,model_usage TO "${role}";
GRANT INSERT ON users,captures,audit_events,corrections,capture_tombstones,object_deletion_tasks TO "${role}";
GRANT DELETE ON captures TO "${role}";
GRANT UPDATE (state) ON captures TO "${role}";
COMMIT;`);
  console.log("Base grants applied.");
} catch (error) {
  await base.query("ROLLBACK").catch(() => {});
  console.error(
    `Base grants failed (does role ${role} exist?), nothing granted: ${(error as Error).message}`,
  );
  process.exit(1);
} finally {
  await base.end();
}
const result = spawnSync(
  process.execPath,
  ["infra/cloudflare/apply-processing-grants.mjs", role],
  {
    stdio: "inherit",
    env: { ...process.env, ADMIN_DATABASE_URL: url.toString() },
  },
);
process.exit(result.status ?? 1);
