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
    // One round trip: each extra statement costs a full Hyperdrive-to-database trip.
    await client.query(
      `BEGIN ISOLATION LEVEL ${isolation} READ ONLY; SET LOCAL statement_timeout='${Math.max(1, Math.trunc(deadline.statementMs))}ms'`,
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

/** Inline parameters as escaped literals so a whole read can travel as one simple-protocol batch. */
function inline(client: PoolClient, sql: string, params: unknown[]): string {
  return sql.replace(/\$(\d+)/g, (_, i: string) => {
    const v = params[Number(i) - 1];
    if (v === null || v === undefined) return "NULL";
    if (typeof v === "number") {
      if (!Number.isFinite(v)) throw new Error("invalid_read_parameter");
      return String(v);
    }
    return client.escapeLiteral(String(v));
  });
}

/**
 * One read-only SELECT with a server-side statement timeout and total deadline in a SINGLE database round
 * trip (BEGIN; SET LOCAL; SELECT; COMMIT as one batch). Use for single-statement source reads; use
 * withReadDeadline when several statements must share one snapshot.
 */
export async function queryWithDeadline<R extends Record<string, any> = any>(
  pool: Pool,
  sql: string,
  params: unknown[],
  deadline: ReadDeadline = defaultReadDeadline,
  /** Ranking over many rows is cheaper interpreted than JIT-compiled. */
  { jit = true }: { jit?: boolean } = {},
): Promise<{ rows: R[]; rowCount: number | null }> {
  return withBatchDeadline(pool, deadline, async (client) => {
    const batch =
      `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; ` +
      `SET LOCAL statement_timeout='${Math.max(1, Math.trunc(deadline.statementMs))}ms'; ` +
      (jit ? "" : "SET LOCAL jit=off; ") +
      `${inline(client, sql, params)}; COMMIT`;
    const results = (await client.query(batch)) as unknown as Array<{
      rows: R[];
      rowCount: number | null;
    }>;
    return results[jit ? 2 : 3];
  });
}

/** Shared connect/timeout/destroy handling for batches that manage their own transaction. */
async function withBatchDeadline<T>(
  pool: Pool,
  deadline: ReadDeadline,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let client: PoolClient | undefined;
  let expired = false;
  let failed = false;
  const run = (async () => {
    client = await pool.connect();
    if (expired) {
      client.release(true);
      client = undefined;
      throw new SourceReadTimeoutError();
    }
    return work(client);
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
    failed = true;
    const code = (e as { code?: string }).code;
    if (code === "57014" || code === "55P03")
      throw new SourceReadTimeoutError();
    throw e;
  } finally {
    clearTimeout(timer);
    run.catch(() => {});
    if (client) {
      if (failed) {
        client.query("ROLLBACK").catch(() => {});
        client.release(true);
      } else client.release();
    }
  }
}
