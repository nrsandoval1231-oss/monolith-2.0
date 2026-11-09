import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "@monolith/db";
import { ProcessingRepository } from "../packages/db/src/processing";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { eligibleSql } from "../packages/db/src/recall";
import { fixtureModel, fixtureSources } from "@monolith/memory";
import { createApp } from "../apps/api/src/app";
import { parseConfig } from "../packages/config/src/env";
import { queueHealth, unclaimableJobs } from "../packages/db/src/jobs";
const pool = testPool(),
  v1 = fixtureModel(),
  v2 = { ...v1, version: "fixture-v2", model: "fixture-v2" },
  captures = new CaptureRepository(pool, { processingVersion: v1.version }),
  configured = new LifecycleRepository(pool, { processingVersion: v2.version }),
  unconfigured = new LifecycleRepository(pool);
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());
/** A capture whose only job was processed under v1, as before an API model/version change. */
async function processedUnderV1(owner = "alice") {
  const { capture } = await captures.create(owner, {
    originalText: fixtureSources[0],
    capturedAt: new Date().toISOString(),
    idempotencyKey: crypto.randomUUID(),
  });
  expect(await new ProcessingRepository(pool, v1).runBatch(owner)).toBe(1);
  return capture;
}
const correction = (expectedVersion = 0, key = crypto.randomUUID()) => ({
  text: fixtureSources[1],
  expectedVersion,
  idempotencyKey: key,
});
const jobs = async (owner = "alice") =>
  (
    await pool.query(
      "SELECT processor_version,status,source_revision,generation FROM processing_jobs WHERE owner_id=$1 ORDER BY source_revision,generation",
      [owner],
    )
  ).rows;
const eligibleMemories = async (owner: string, captureId: string) =>
  (
    await pool.query(
      `SELECT 1 FROM memories m WHERE m.owner_id=$1 AND m.capture_id=$2 AND ${eligibleSql}`,
      [owner, captureId],
    )
  ).rowCount;

test("a correction is queued under the API's current version so a v2 worker processes it and recall stays eligible", async () => {
  const c = await processedUnderV1();
  expect(await eligibleMemories("alice", c.id)).toBeGreaterThan(0);
  await configured.correct("alice", c.id, correction());
  // The correction makes the v1 memories ineligible until a worker handles the new job.
  expect(await eligibleMemories("alice", c.id)).toBe(0);
  expect(await jobs()).toMatchObject([
    {
      processor_version: "fixture-v1",
      status: "completed",
      source_revision: 0,
    },
    { processor_version: "fixture-v2", status: "pending", source_revision: 1 },
  ]);
  expect(await unclaimableJobs(pool, "alice", [v2.version])).toMatchObject({
    count: 0,
  });
  expect(await queueHealth(pool, "alice")).toMatchObject({ waiting: 1 });
  expect(await new ProcessingRepository(pool, v2).runBatch("alice")).toBe(1);
  expect((await jobs())[1]).toMatchObject({
    processor_version: "fixture-v2",
    status: "completed",
  });
  expect(await eligibleMemories("alice", c.id)).toBeGreaterThan(0);
  expect(await queueHealth(pool, "alice")).toMatchObject({ waiting: 0 });
});
test("without a configured processing version the trigger keeps the old version, which a v2 worker cannot claim", async () => {
  const c = await processedUnderV1();
  await unconfigured.correct("alice", c.id, correction());
  expect((await jobs())[1]).toMatchObject({
    processor_version: "fixture-v1",
    status: "pending",
  });
  expect(await unclaimableJobs(pool, "alice", [v2.version])).toMatchObject({
    count: 1,
  });
  expect(await new ProcessingRepository(pool, v2).runBatch("alice")).toBe(0);
});
test("an idempotent replay of a correction neither creates nor alters jobs", async () => {
  const c = await processedUnderV1();
  const key = crypto.randomUUID();
  const first = await configured.correct("alice", c.id, correction(0, key));
  const before = await pool.query(
    "SELECT id,processor_version,status,generation,attempts FROM processing_jobs WHERE owner_id='alice' ORDER BY source_revision,generation",
  );
  // A replay through a differently configured repository must not touch the job either.
  const replay = await new LifecycleRepository(pool, {
    processingVersion: "fixture-v3",
  }).correct("alice", c.id, correction(0, key));
  expect(replay).toEqual(first);
  expect(
    (
      await pool.query(
        "SELECT id,processor_version,status,generation,attempts FROM processing_jobs WHERE owner_id='alice' ORDER BY source_revision,generation",
      )
    ).rows,
  ).toEqual(before.rows);
  expect(before.rowCount).toBe(2);
});
test("a capture that never had a job gets none from a correction", async () => {
  const { capture } = await new CaptureRepository(pool).create("alice", {
    originalText: fixtureSources[0],
    capturedAt: new Date().toISOString(),
    idempotencyKey: crypto.randomUUID(),
  });
  await configured.correct("alice", capture.id, correction());
  expect(await jobs()).toEqual([]);
  expect((await captures.get("alice", capture.id))!.state).not.toBe("queued");
});
test("a correction never touches another owner's jobs", async () => {
  const mine = await processedUnderV1("alice");
  const theirs = await processedUnderV1("bob");
  await pool.query(
    "INSERT INTO processing_jobs(id,owner_id,capture_id,processor_version,status,source_revision,generation) VALUES ($1,'bob',$2,'fixture-v1','pending',1,1)",
    [crypto.randomUUID(), theirs.id],
  );
  const bobBefore = await jobs("bob");
  await configured.correct("alice", mine.id, correction());
  expect(await jobs("bob")).toEqual(bobBefore);
  expect((await jobs("alice"))[1]).toMatchObject({
    processor_version: "fixture-v2",
  });
  // Alice cannot correct Bob's capture, and nothing about Bob changes.
  expect(await configured.correct("alice", theirs.id, correction())).toBeNull();
  expect(await jobs("bob")).toEqual(bobBefore);
});
test("the API wires its processing version into corrections", async () => {
  const c = await processedUnderV1();
  const config = parseConfig({
    NODE_ENV: "development",
    AUTH_MODE: "development",
    DEV_USER_ID: "alice",
    APP_ORIGIN: "http://localhost:5173",
    DATABASE_URL: "postgresql://unused/db",
  });
  const response = await createApp(
    new CaptureRepository(pool, { processingVersion: v2.version }),
    config,
  ).request(`/api/captures/${c.id}/corrections`, {
    method: "POST",
    headers: { Origin: config.APP_ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify(correction()),
  });
  expect(response.status).toBe(201);
  expect((await jobs())[1]).toMatchObject({ processor_version: "fixture-v2" });
});
