import type { Pool, PoolClient } from "pg";

/** A read exceeded its server-side or total deadline; callers map this to a fast 503. */
export class SourceReadTimeoutError extends Error {
  name = "SourceReadTimeoutError";
  constructor() {
    super("source_read_timeout");
  }
}
export interface ReadDeadline {
  /** Server-side statement_timeout for each statement of the read. */
  statementMs: number;
  /** Wall-clock bound for the whole read, including waiting for a connection. */
  totalMs: number;
}
export const defaultReadDeadline: ReadDeadline = {
  statementMs: 4000,
  totalMs: 8000,
};

/**
 * Run an owner-scoped read in one read-only snapshot with a server-side statement timeout and a total
 * wall-clock deadline. A stalled statement, lock wait or connection acquisition fails fast instead of
 * hanging until the browser gives up. The connection of a timed-out read is destroyed, never reused.
 */
export async function withReadDeadline<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
  deadline: ReadDeadline = defaultReadDeadline,
  isolation: "REPEATABLE READ" | "READ COMMITTED" = "REPEATABLE READ",
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let client: PoolClient | undefined;
  let broken = false;
  let expired = false;
  const run = (async () => {
    client = await pool.connect();
    if (expired) {
      client.release(true);
      client = undefined;
      throw new SourceReadTimeoutError();
    }
    await client.query(`BEGIN ISOLATION LEVEL ${isolation} READ ONLY`);
    await client.query(
      `SET LOCAL statement_timeout='${Math.max(1, Math.trunc(deadline.statementMs))}ms'`,
    );
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  })();
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      reject(new SourceReadTimeoutError());
    }, deadline.totalMs);
  });
  try {
    return await Promise.race([run, timeout]);
  } catch (e) {
    broken = true; // a failed or timed-out transaction leaves the session in an unknown state
    // 57014: statement_timeout; 55P03: lock_timeout.
    const code = (e as { code?: string }).code;
    if (code === "57014" || code === "55P03")
      throw new SourceReadTimeoutError();
    throw e;
  } finally {
    clearTimeout(timer);
    run.catch(() => {}); // the losing branch must never become an unhandled rejection
    if (client) {
      if (!broken) client.release();
      else {
        // Best effort rollback, then destroy the session so a stalled statement cannot be reused.
        client.query("ROLLBACK").catch(() => {});
        client.release(true);
      }
    }
  }
}
