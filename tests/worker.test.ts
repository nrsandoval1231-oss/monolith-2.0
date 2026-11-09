import { beforeAll, beforeEach, afterAll, test, expect, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { testPool, testDatabaseUrl } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "@monolith/db";
import { fixtureSources } from "@monolith/memory";
import { runOwnerBatch } from "../apps/worker/src/runner";
const pool = testPool();
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());
test.each([[["--once"]], [[]]])(
  "worker with processing disabled logs once and exits non-zero (%j)",
  (args) => {
    // Without --once the old loop would idle forever; fail-fast must end it too.
    const run = spawnSync(
      process.execPath,
      ["--import", "tsx", "apps/worker/src/cli.ts", ...args],
      {
        env: {
          PATH: process.env.PATH,
          DATABASE_URL: testDatabaseUrl,
          PROCESSOR_OWNER_ID: "alice",
          MEMORY_MODE: "disabled",
        },
        encoding: "utf8",
        timeout: 30000,
      },
    );
    expect(run.status).toBe(1);
    expect(
      run.stderr.split("\n").filter((l) => l.includes("processing_disabled")),
    ).toEqual([JSON.stringify({ event: "memory_worker_processing_disabled" })]);
  },
  40000,
);
test("an idle worker reports jobs it cannot claim at most once a minute, content-free", async () => {
  const owner = "alice";
  await new CaptureRepository(pool, {
    processingVersion: "other-version",
  }).create(owner, {
    originalText: fixtureSources[0],
    capturedAt: new Date().toISOString(),
    idempotencyKey: crypto.randomUUID(),
  });
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    const env = {
      MEMORY_MODE: "fixture",
      NODE_ENV: "test",
      PROCESSOR_OWNER_ID: owner,
    };
    expect(await runOwnerBatch(pool, env)).toBe(0);
    expect(await runOwnerBatch(pool, env)).toBe(0);
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0]![0]);
    expect(JSON.parse(line)).toEqual({
      event: "memory_worker_unclaimable_jobs",
      count: 1,
      oldestSeconds: expect.any(Number),
    });
    expect(line).not.toContain(fixtureSources[0]);
  } finally {
    log.mockRestore();
  }
});
