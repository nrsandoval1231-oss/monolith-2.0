// Runs processing-grants.sql without psql (e.g. on Windows). Same transaction and checks as the psql route.
//   PowerShell:  $env:ADMIN_DATABASE_URL = "<admin url>"; node infra/cloudflare/apply-processing-grants.mjs <role>
//   bash:        ADMIN_DATABASE_URL=<admin url> node infra/cloudflare/apply-processing-grants.mjs <role>
// Run from the repository root after `npm ci`. The URL is read from the environment only and never printed.
import { readFile } from "node:fs/promises";
import pg from "pg";

const role = process.argv[2];
const url = process.env.ADMIN_DATABASE_URL;
if (!role || !/^[a-z_][a-z0-9_]{0,62}$/.test(role) || !url) {
  console.error(
    "Usage: set ADMIN_DATABASE_URL, then: node infra/cloudflare/apply-processing-grants.mjs <role>",
  );
  process.exit(2);
}
// Drop psql-only meta-commands (\set, \if, \quit ...) and substitute the validated role name.
const sql = (
  await readFile(new URL("./processing-grants.sql", import.meta.url), "utf8")
)
  .replace(/^\s*\\.*$/gm, "")
  .replaceAll(':"app_role"', `"${role}"`)
  .replaceAll(":'app_role'", `'${role}'`);

const client = new pg.Client({ connectionString: url });
client.on("notice", (n) => console.log(n.message));
try {
  await client.connect();
  await client.query(sql);
  console.log(`Processing grants applied and verified for ${role}.`);
} catch (error) {
  // Report the database message only; never echo the connection string.
  console.error(`Failed, nothing granted: ${error.message}`);
  await client.query("ROLLBACK").catch(() => {});
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
