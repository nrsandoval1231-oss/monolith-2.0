import type { PoolClient } from "pg";
/** Lock before capture/job locks. Shared by import, processor and lifecycle. */
export async function lockGithub(c: PoolClient, owner: string) {
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    owner + ":github",
  ]);
}
