import { afterAll, beforeAll, expect, test } from "vitest";
import type { Pool } from "pg";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "../packages/db/src/captures";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { RecallRepository } from "../packages/db/src/recall";
import {
  SourceReadTimeoutError,
  withReadDeadline,
} from "../packages/db/src/deadline";
import { createApp } from "../apps/api/src/app";
import { parseConfig } from "@monolith/config";

const pool = testPool();
beforeAll(() => migrate(pool));
afterAll(() => pool.end());

/** A pool whose every statement stalls until its connection is released, like a wedged database session. */
function stalledPool(real: Pool): Pool {
  return {
    async connect() {
      const client = await real.connect();
      return new Proxy(client, {
        get(target, prop) {
          if (prop === "query")
            return (text: unknown, ...rest: unknown[]) =>
              typeof text === "string" &&
              /^(BEGIN|SET|COMMIT|ROLLBACK)/.test(text)
                ? (target.query as any)(text, ...rest)
                : new Promise(() => {});
          const value = (target as any)[prop];
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    },
  } as unknown as Pool;
}
const id = crypto.randomUUID();

test("withReadDeadline sets a server-side statement_timeout inside the read transaction", async () => {
  const seen = await withReadDeadline(
    pool,
    async (c) =>
      (await c.query("SHOW statement_timeout")).rows[0].statement_timeout,
  );
  expect(seen).toBe("4s");
  await expect(
    withReadDeadline(pool, (c) => c.query("SELECT pg_sleep(2)"), {
      statementMs: 100,
      totalMs: 5000,
    }),
  ).rejects.toBeInstanceOf(SourceReadTimeoutError);
});

test("source reads fail fast with SourceReadTimeoutError when the database stalls", async () => {
  const stalled = stalledPool(pool);
  const deadlines = { statementMs: 50, totalMs: 150 };
  const started = Date.now();
  await expect(
    new CaptureRepository(stalled, { readDeadline: deadlines }).get("o", id),
  ).rejects.toBeInstanceOf(SourceReadTimeoutError);
  await expect(
    new LifecycleRepository(stalled, { readDeadline: deadlines }).history(
      "o",
      id,
    ),
  ).rejects.toBeInstanceOf(SourceReadTimeoutError);
  await expect(
    new RecallRepository(stalled, null, deadlines).detail("o", id),
  ).rejects.toBeInstanceOf(SourceReadTimeoutError);
  expect(Date.now() - started).toBeLessThan(2000);
});

test("the API maps a source read timeout to a fast 503 without exposing details", async () => {
  const stalled = stalledPool(pool);
  const deadlines = { statementMs: 50, totalMs: 150 };
  const repository = new CaptureRepository(stalled, {
    readDeadline: deadlines,
  });
  const app = createApp(
    repository,
    parseConfig({
      NODE_ENV: "development",
      AUTH_MODE: "development",
      DEV_USER_ID: "o",
      APP_ORIGIN: "http://localhost:5173",
      DATABASE_URL: "postgresql://unused/db",
    }),
    undefined,
    {
      model: null,
      processing: null,
      recall: new RecallRepository(stalled, null, deadlines),
      queueHealth: async () => ({}) as never,
    },
  );
  for (const path of [
    `/api/captures/${id}`,
    `/api/captures/${id}/corrections`,
    `/api/captures/${id}/intelligence`,
  ]) {
    const started = Date.now();
    const response = await app.request(path);
    expect(response.status, path).toBe(503);
    const body = await response.json();
    expect(body.error.code).toBe("source_timeout");
    expect(Date.now() - started).toBeLessThan(2000);
  }
});
