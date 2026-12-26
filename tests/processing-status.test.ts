/** Processing status says whether work will retry, which limit stopped it, and whether a note is ready. */
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { OwnerModel } from "@monolith/contracts";
import { CaptureRepository } from "@monolith/db";
import { queueHealth } from "@monolith/db/jobs";
import { migrate } from "@monolith/db/migrate";
import { createOwnerModel } from "@monolith/db/model";
import { NoteIndex } from "@monolith/db/note-index";
import { ProcessingRepository } from "@monolith/db/processing";
import { RecallRepository } from "@monolith/db/recall";
import { fixtureModel, fixtureSources } from "@monolith/memory";
import { nextDelayMs } from "../apps/worker/src/runner";
import { testPool } from "./db";

const pool = testPool();
const owner = "processing-status-owner";
const fixture = fixtureModel();
const captures = new CaptureRepository(pool, {
  processingVersion: fixture.version,
});

beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());

const note = async () =>
  (
    await captures.create(owner, {
      originalText: fixtureSources[0],
      capturedAt: "2026-09-01T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    })
  ).capture.id;
const failing = (error: Error): OwnerModel => ({
  ...fixture,
  async extract() {
    throw error;
  },
});

test("a job reports that it will retry until its attempts are used up", async () => {
  const id = await note();
  const worker = new ProcessingRepository(
    pool,
    failing(new Error("model_http_error")),
  );
  for (const retrying of [true, true, false]) {
    await pool.query("UPDATE processing_jobs SET available_at=now()");
    expect(await worker.runBatch(owner, 1)).toBe(1);
    const [job] = (await worker.status(owner, id))!;
    expect(job).toMatchObject({
      status: "failed",
      errorCode: "model_http_error",
    });
    expect(job!.retrying === true).toBe(retrying);
  }
});

test.each([
  ["daily", "model_quota_exceeded"],
  ["monthly", "model_quota_monthly_exceeded"],
  ["total", "model_quota_total_exceeded"],
])("an exhausted %s limit is named and stays deferred", async (cap, code) => {
  const id = await note();
  const worker = new ProcessingRepository(
    pool,
    failing(Object.assign(new Error("model_quota_exceeded"), { cap })),
  );
  expect(await worker.runBatch(owner, 1)).toBe(1);
  expect((await worker.status(owner, id))![0]).toMatchObject({
    status: "failed",
    errorCode: code,
    retrying: true,
    attempts: 0,
  });
  expect(await queueHealth(pool, owner)).toMatchObject({
    quotaFailed: 1,
    quotaCap: cap,
  });
  expect(nextDelayMs(0, [code], 1_200_000)).toBe(1_200_000);
});

test.each([
  ["daily", {}],
  ["monthly", { MODEL_MONTHLY_COST_MICROUSD: "20000" }],
  ["total", { MODEL_TOTAL_COST_MICROUSD: "20000" }],
])("the %s budget keeps its error and says which limit", async (cap, limit) => {
  await pool.query("INSERT INTO users(id) VALUES($1)", [owner]);
  await pool.query(
    `INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost)
     VALUES(gen_random_uuid(),$1,'extract','reserved',20000,20000)`,
    [owner],
  );
  const fetched = vi.spyOn(globalThis, "fetch");
  try {
    const model = createOwnerModel(pool, {
      MEMORY_MODE: "remote",
      MODEL_API_KEY: "test-not-a-secret",
      MODEL_BASE_URL: "https://model.invalid/v1",
      EXTRACTION_MODEL: "test",
      EMBEDDING_MODEL: "test",
      EMBEDDING_DIMENSIONS: "32",
      MODEL_TIMEOUT_MS: "1000",
      MODEL_DAILY_TOKENS: cap === "daily" ? "30000" : "100000",
      MODEL_DAILY_COST_MICROUSD: "100000",
      MODEL_INPUT_MICROUSD_PER_MILLION: "1000000",
      MODEL_CACHED_INPUT_MICROUSD_PER_MILLION: "1000000",
      MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "1000000",
      MODEL_OUTPUT_MICROUSD_PER_MILLION: "1000000",
      MODEL_EMBEDDING_MICROUSD_PER_MILLION: "1000000",
      ...limit,
    })!;
    await expect(
      model.embed(owner, ["synthetic"], "document"),
    ).rejects.toMatchObject({ message: "model_quota_exceeded", cap });
    expect(fetched).not.toHaveBeenCalled();
  } finally {
    fetched.mockRestore();
  }
});

test("failed answer indexing is visible until the note is indexed", async () => {
  const id = await note();
  const recall = new RecallRepository(pool, fixture);
  const state = async () => (await recall.detail(owner, id))!.answerIndex;
  expect(await state()).toBeUndefined();
  await new NoteIndex(pool, {
    ...fixture,
    async embed() {
      throw new Error("model_http_error");
    },
  }).indexPending(owner);
  expect(await state()).toBe("retrying");
  expect(await queueHealth(pool, owner)).toMatchObject({
    answerIndexFailed: 1,
  });
  expect(await queueHealth(pool, "someone-else")).not.toHaveProperty(
    "answerIndexFailed",
  );
  await pool.query("UPDATE note_index_attempts SET retry_after=now()");
  expect(await new NoteIndex(pool, fixture).indexPending(owner)).toBe(1);
  expect(await state()).toBeUndefined();
  expect(await queueHealth(pool, owner)).not.toHaveProperty(
    "answerIndexFailed",
  );
});
