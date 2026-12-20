import { afterEach, beforeEach, expect, test, vi } from "vitest";

const { pool, modelFactory, configFactory, batch, poolEnd, poolFactory } =
  vi.hoisted(() => {
    const poolEnd = vi.fn(async () => undefined);
    const pool = {
      on: vi.fn(),
      end: poolEnd,
    };
    return {
      pool,
      poolEnd,
      // Constructed with `new Pool(...)`: a regular function, not an arrow.
      poolFactory: vi.fn(function () {
        return pool;
      }),
      modelFactory: vi.fn(),
      configFactory: vi.fn(),
      batch: vi.fn(),
    };
  });

vi.mock("pg", () => ({ Pool: poolFactory }));
vi.mock("@monolith/db/model", () => ({ createOwnerModel: modelFactory }));
vi.mock("@monolith/memory", () => ({ configuration: configFactory }));
vi.mock("../apps/worker/src/runner", () => ({
  runOwnerBatch: batch,
}));

import worker from "../apps/worker/src/index";

test("worker exposes only its scheduled entry point, with no HTTP handler", () => {
  expect("scheduled" in worker).toBe(true);
  expect("fetch" in worker).toBe(false);
});

const env = {
  HYPERDRIVE: { connectionString: "postgres://secret" },
  PROCESSOR_OWNER_ID: "owner-private-id",
  MEMORY_MODE: "remote",
  MODEL_API_KEY: "provider-secret",
  MODEL_BASE_URL: "https://provider.example",
  EXTRACTION_MODEL: "model",
  EMBEDDING_MODEL: "embedding-model",
  EMBEDDING_DIMENSIONS: "8",
  MODEL_TIMEOUT_MS: "1000",
  MODEL_DAILY_TOKENS: "20000",
  MODEL_DAILY_COST_MICROUSD: "100",
  MODEL_INPUT_MICROUSD_PER_MILLION: "1",
  MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "2",
  MODEL_OUTPUT_MICROUSD_PER_MILLION: "1",
  MODEL_EMBEDDING_MICROUSD_PER_MILLION: "1",
};

beforeEach(() => {
  vi.clearAllMocks();
  modelFactory.mockReturnValue({ mode: "fixture" });
  configFactory.mockReturnValue({ mode: "remote" });
  batch.mockResolvedValue(2);
});
afterEach(() => {
  vi.restoreAllMocks();
});

test("scheduled entry reports counts and a validated release SHA without owner or provider data", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  batch.mockImplementation(async (_pool, config, onFailure) => {
    expect(config.NODE_ENV).toBe("production");
    expect(config.PROCESSOR_OWNER_ID).toBe(env.PROCESSOR_OWNER_ID);
    onFailure("private_failure", { body: "private provider response" });
    return 2;
  });

  const result = await worker.scheduled(
    {},
    {
      ...env,
      RELEASE_SHA: "A".repeat(40),
    },
  );

  expect(result).toEqual({
    event: "memory_worker_scheduled_batch",
    status: "completed",
    processed: 2,
    failed: 1,
    releaseSha: "a".repeat(40),
  });
  const line = String(log.mock.calls[0]?.[0]);
  expect(JSON.parse(line)).toEqual(result);
  expect(line).not.toContain(env.PROCESSOR_OWNER_ID);
  expect(line).not.toContain("private provider response");
  expect(poolEnd).toHaveBeenCalledOnce();
});

test("disabled scheduled processing avoids pool construction and queue work", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  configFactory.mockReturnValue(null);

  const result = await worker.scheduled({}, env);

  expect(result).toEqual({
    event: "memory_worker_scheduled_batch",
    status: "disabled",
    processed: 0,
    failed: 0,
  });
  expect(batch).not.toHaveBeenCalled();
  expect(poolFactory).not.toHaveBeenCalled();
  expect(modelFactory).not.toHaveBeenCalled();
  expect(poolEnd).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalledOnce();
});

test("queue errors log safely, reject the cron invocation, and close the pool", async () => {
  const errorLog = vi
    .spyOn(console, "error")
    .mockImplementation(() => undefined);
  batch.mockRejectedValue(new Error("private SQL/provider details"));

  await expect(
    worker.scheduled(
      {},
      {
        ...env,
        RELEASE_SHA: "not-a-sha",
      },
    ),
  ).rejects.toThrow("memory_worker_scheduled_failed");

  expect(JSON.parse(String(errorLog.mock.calls[0]?.[0]))).toMatchObject({
    event: "memory_worker_scheduled_batch",
    status: "failed",
    processed: 0,
    failed: 1,
    error: "scheduled_batch_failed",
  });
  expect(String(errorLog.mock.calls[0]?.[0])).not.toContain(
    "private SQL/provider details",
  );
  expect(poolEnd).toHaveBeenCalledOnce();
});

test("missing production owner logs safely and rejects before pool construction", async () => {
  const errorLog = vi
    .spyOn(console, "error")
    .mockImplementation(() => undefined);

  await expect(
    worker.scheduled({}, { ...env, PROCESSOR_OWNER_ID: " " }),
  ).rejects.toThrow("memory_worker_scheduled_failed");

  expect(JSON.parse(String(errorLog.mock.calls[0]?.[0]))).toEqual({
    event: "memory_worker_scheduled_batch",
    status: "failed",
    processed: 0,
    failed: 1,
    error: "processor_owner_required",
  });
  expect(configFactory).not.toHaveBeenCalled();
  expect(modelFactory).not.toHaveBeenCalled();
  expect(batch).not.toHaveBeenCalled();
  expect(poolFactory).not.toHaveBeenCalled();
  expect(poolEnd).not.toHaveBeenCalled();
  expect(errorLog).toHaveBeenCalledOnce();
});

test("invalid processor configuration logs only a stable code and rejects without opening a pool", async () => {
  const errorLog = vi
    .spyOn(console, "error")
    .mockImplementation(() => undefined);
  configFactory.mockImplementation(() => {
    throw new Error("provider-secret and private configuration details");
  });

  await expect(worker.scheduled({}, env)).rejects.toThrow(
    "memory_worker_scheduled_failed",
  );

  const line = String(errorLog.mock.calls[0]?.[0]);
  expect(JSON.parse(line)).toMatchObject({
    event: "memory_worker_scheduled_batch",
    status: "failed",
    error: "invalid_processor_configuration",
  });
  expect(line).not.toContain("provider-secret");
  expect(poolFactory).not.toHaveBeenCalled();
  expect(modelFactory).not.toHaveBeenCalled();
});
