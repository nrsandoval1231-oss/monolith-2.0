import pg from "pg";

// Session locks are released by PostgreSQL when this process dies or loses its
// connection. Unlike an exclusive marker file, a crashed run cannot strand it.
const LOCK_CLASS = 1297040466;
const LOCK_ID = 1;

export async function acquireBackupLock(connectionString) {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 5000 });
  const controller = new AbortController();
  client.on("error", () => controller.abort(new Error("Backup lock connection lost")));
  client.on("end", () => controller.abort(new Error("Backup lock connection ended")));
  try {
    await client.connect();
    const result = await client.query(
      "select pg_try_advisory_lock($1, $2) as acquired",
      [LOCK_CLASS, LOCK_ID],
    );
    if (!result.rows[0]?.acquired) {
      await client.end();
      return null;
    }
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
  return {
    signal: controller.signal,
    release: () => client.end(),
  };
}
