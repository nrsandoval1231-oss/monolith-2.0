import { beforeAll, beforeEach, afterAll, test, expect, vi } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { testPool, testDatabaseUrl } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "@monolith/db";
import { fixtureSources } from "@monolith/memory";
import {
  runOwnerBatch,
  idlePollMs,
  nextDelayMs,
} from "../apps/worker/src/runner";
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
test("production refuses to process jobs using a development identity", async () => {
  const env = {
    NODE_ENV: "production",
    DEV_USER_ID: "alice",
    MEMORY_MODE: "disabled",
  };
  await expect(runOwnerBatch(pool, env)).rejects.toThrow(
    "PROCESSOR_OWNER_ID is required",
  );
  const run = spawnSync(
    process.execPath,
    ["--import", "tsx", "apps/worker/src/cli.ts", "--once"],
    {
      env: { PATH: process.env.PATH, DATABASE_URL: testDatabaseUrl, ...env },
      encoding: "utf8",
      timeout: 30000,
    },
  );
  expect(run.status).toBe(1);
  expect(run.stderr).toContain("memory_worker_invalid_configuration");
}, 40000);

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
      // Diagnoses an API/processor version mismatch without any capture content.
      workerVersion: expect.stringMatching(/^fixture-/),
      waitingVersions: ["other-version"],
    });
    expect(line).not.toContain(fixtureSources[0]);
  } finally {
    log.mockRestore();
  }
});

test("idle poll interval defaults to one second and rejects anything but 1-3600 whole seconds", () => {
  expect(idlePollMs({})).toBe(1000);
  expect(idlePollMs({ PROCESSOR_IDLE_POLL_SECONDS: "1" })).toBe(1000);
  expect(idlePollMs({ PROCESSOR_IDLE_POLL_SECONDS: "1200" })).toBe(1200000);
  expect(idlePollMs({ PROCESSOR_IDLE_POLL_SECONDS: "3600" })).toBe(3600000);
  for (const bad of ["", " ", "0", "3601", "1.5", "-5", "1e3", " 5", "abc"])
    expect(() => idlePollMs({ PROCESSOR_IDLE_POLL_SECONDS: bad })).toThrow(
      "Invalid PROCESSOR_IDLE_POLL_SECONDS",
    );
});
test("worker with an invalid idle interval refuses to start without echoing it", () => {
  const run = spawnSync(
    process.execPath,
    ["--import", "tsx", "apps/worker/src/cli.ts"],
    {
      env: {
        PATH: process.env.PATH,
        DATABASE_URL: testDatabaseUrl,
        PROCESSOR_OWNER_ID: "alice",
        MEMORY_MODE: "fixture",
        PROCESSOR_IDLE_POLL_SECONDS: "99999",
      },
      encoding: "utf8",
      timeout: 30000,
    },
  );
  expect(run.status).toBe(1);
  expect(run.stderr).toContain("memory_worker_invalid_configuration");
  expect(run.stderr + run.stdout).not.toContain("99999");
}, 40000);
test(`${process.platform === "win32" ? "Windows invokes the worker shutdown handler" : "POSIX stops the worker on SIGTERM"} promptly during a long idle wait`, async () => {
  const windowsHandlerHarness = String.raw`
    import("./apps/worker/src/cli.ts");
    process.on("message", (message) => {
      if (message === "invoke-sigterm-handler") {
        process.emit("SIGTERM");
        process.disconnect();
      }
    });
  `;
  const isWindows = process.platform === "win32";
  // Windows child.kill("SIGTERM") forcefully terminates; IPC invokes the registered handler there. POSIX keeps real SIGTERM delivery.
  const child = spawn(
    process.execPath,
    isWindows
      ? ["--import", "tsx", "-e", windowsHandlerHarness]
      : ["--import", "tsx", "apps/worker/src/cli.ts"],
    {
      ...(isWindows
        ? { stdio: ["ignore", "pipe", "pipe", "ipc"] as const }
        : {}),
      env: {
        PATH: process.env.PATH,
        DATABASE_URL: testDatabaseUrl,
        PROCESSOR_OWNER_ID: "alice",
        MEMORY_MODE: "fixture",
        PROCESSOR_IDLE_POLL_SECONDS: "3600",
      },
    },
  );
  if (!child.stdout)
    throw new Error("Worker stdout must be piped for startup detection");
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  const exited = new Promise<number | null>((resolve) =>
    child.on("exit", resolve),
  );
  try {
    const started = Date.now();
    // Wait for the startup line, then give the first (empty) tick time to reach its idle wait.
    while (
      !out.includes("memory_worker_started") &&
      Date.now() - started < 20000
    )
      await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 1500));
    const line = JSON.parse(
      out.split("\n").find((l) => l.includes("started"))!,
    );
    expect(line).toMatchObject({
      event: "memory_worker_started",
      idlePollSeconds: 3600,
      version: expect.stringMatching(/^fixture-/),
    });
    if (isWindows) child.send("invoke-sigterm-handler");
    else child.kill("SIGTERM");
    const result = await Promise.race([
      exited,
      new Promise((r) => setTimeout(() => r("still-running"), 10000)),
    ]);
    expect(result).toBe(0);
  } finally {
    // Never leave the worker running if startup or an assertion failed.
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGKILL");
  }
}, 60000);
test("an API/processor effort mismatch is visible in the idle log line and no job is claimed", async () => {
  const remote = {
    MEMORY_MODE: "remote",
    MODEL_API_KEY: "test-not-a-secret",
    MODEL_BASE_URL: "https://model.invalid/v1",
    EXTRACTION_MODEL: "m",
    EMBEDDING_MODEL: "e",
    EMBEDDING_DIMENSIONS: "32",
    MODEL_TIMEOUT_MS: "1000",
    MODEL_DAILY_TOKENS: "10000000",
    MODEL_DAILY_COST_MICROUSD: "100000000",
    MODEL_INPUT_MICROUSD_PER_MILLION: "1",
    MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "2",
    MODEL_OUTPUT_MICROUSD_PER_MILLION: "1",
    MODEL_EMBEDDING_MICROUSD_PER_MILLION: "1",
    NODE_ENV: "production",
    PROCESSOR_OWNER_ID: "alice",
  };
  // The API stamps new captures with its own model's version.
  const { createModel } = await import("@monolith/memory");
  const api = createModel({ ...remote, MODEL_REASONING_EFFORT: "high" })!;
  await new CaptureRepository(pool, { processingVersion: api.version }).create(
    "alice",
    {
      originalText: fixtureSources[0],
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    },
  );
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  // The report is throttled to once a minute per process; step past it.
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 10 * 60000);
  try {
    // Processor still on the default (medium).
    expect(await runOwnerBatch(pool, remote)).toBe(0);
    expect(JSON.parse(String(log.mock.calls[0]![0]))).toMatchObject({
      event: "memory_worker_unclaimable_jobs",
      count: 1,
      workerVersion: "extract-v8:m:e:32:effort=medium",
      waitingVersions: ["extract-v8:m:e:32:effort=high"],
    });
    // Note search indexing may embed the note; no other request is made.
    expect(
      fetchSpy.mock.calls.filter(
        ([url]) => !String(url).endsWith("/embeddings"),
      ),
    ).toEqual([]);
  } finally {
    now.mockRestore();
    log.mockRestore();
    fetchSpy.mockRestore();
  }
});

test("after a retryable failure the worker retries within seconds, not after the long idle interval", () => {
  const idle = 1200000;
  expect(nextDelayMs(0, [], idle)).toBe(idle); // empty queue: sleep the full interval
  expect(nextDelayMs(2, [], idle)).toBe(1000); // work done: drain quickly
  expect(nextDelayMs(1, ["model_timeout"], idle)).toBe(6000); // retry backoff is 5 s
  expect(nextDelayMs(1, ["processing_failed"], idle)).toBe(6000);
  expect(nextDelayMs(1, ["model_http_error"], 3000)).toBe(3000); // never longer than the idle interval
  // Deferred to tomorrow, or finished for good: nothing to retry soon, so no hot polling all day.
  expect(nextDelayMs(1, ["model_quota_exceeded"], idle)).toBe(1000);
  expect(
    nextDelayMs(
      1,
      ["generation_superseded", "model_request_over_budget"],
      idle,
    ),
  ).toBe(1000);
  // One retryable failure among others still shortens the wait.
  expect(nextDelayMs(2, ["model_quota_exceeded", "model_timeout"], idle)).toBe(
    6000,
  );
});
