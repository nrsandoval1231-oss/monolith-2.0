import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "@monolith/db";
import { ProcessingRepository } from "../packages/db/src/processing";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { fixtureModel, fixtureSources } from "@monolith/memory";
const pool = testPool(),
  model = fixtureModel(),
  captures = new CaptureRepository(pool, { processingVersion: model.version }),
  jobs = new ProcessingRepository(pool, model),
  life = new LifecycleRepository(pool);
const create = async (owner = "alice") =>
  (
    await captures.create(owner, {
      originalText: fixtureSources[0],
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    })
  ).capture;
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());
test("atomic enqueue, isolated claims, idempotent reprocess and retained generations", async () => {
  const c = await create();
  expect(await jobs.status("bob", c.id)).toBeNull();
  expect(await jobs.enqueue("bob", c.id)).toBeNull();
  expect(await jobs.runBatch("bob")).toBe(0);
  await jobs.runBatch("alice");
  expect((await jobs.status("alice", c.id))?.[0].status).toBe("completed");
  const key = crypto.randomUUID();
  const a = await jobs.enqueue("alice", c.id, key);
  expect(await jobs.enqueue("alice", c.id, key)).toEqual(a);
  await jobs.runBatch("alice");
  const rows = (
    await pool.query(
      "SELECT is_current,review_state FROM memories WHERE owner_id=$1",
      ["alice"],
    )
  ).rows;
  expect(rows).toHaveLength(2);
  expect(rows.filter((r) => r.is_current)).toHaveLength(1);
  expect(rows.every((r) => r.review_state === "unreviewed")).toBe(true);
});
test("deletion while extracting cannot resurrect source", async () => {
  const c = await create();
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    ready = new Promise<void>((r) => (started = r));
  const slow = {
    ...model,
    async extract(owner: string, source: Parameters<typeof model.extract>[1]) {
      started();
      await gate;
      return model.extract(owner, source);
    },
  };
  const running = new ProcessingRepository(pool, slow).runBatch("alice");
  await ready;
  await life.delete("alice", c.id);
  release();
  await running;
  expect((await pool.query("SELECT * FROM memories")).rowCount).toBe(0);
  expect(await jobs.status("alice", c.id)).toBeNull();
});
test("correction race invalidates old lease and enqueues latest revision", async () => {
  const c = await create();
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    ready = new Promise<void>((r) => (started = r));
  const slow = {
    ...model,
    async extract(owner: string, source: Parameters<typeof model.extract>[1]) {
      started();
      await gate;
      return model.extract(owner, source);
    },
  };
  const running = new ProcessingRepository(pool, slow).runBatch("alice", 1);
  await ready;
  await life.correct("alice", c.id, {
    text: fixtureSources[1],
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  release();
  await running;
  expect((await pool.query("SELECT * FROM memories")).rowCount).toBe(0);
  await jobs.runBatch("alice");
  expect(
    (await pool.query("SELECT source_revision FROM memories")).rows[0]
      .source_revision,
  ).toBe(1);
});
test("malformed provenance fails safely and expired leases retry with attempt bound", async () => {
  const c = await create();
  const bad = {
    ...model,
    async extract(owner: string, source: Parameters<typeof model.extract>[1]) {
      const r = await model.extract(owner, source);
      r.candidates[0].end = 9999;
      return r;
    },
  };
  await new ProcessingRepository(pool, bad).runBatch("alice");
  expect((await jobs.status("alice", c.id))?.[0].errorCode).toBe(
    "invalid_provenance",
  );
  await pool.query(
    "UPDATE processing_jobs SET status='running',lease_expires_at=now()-interval '1 second',available_at=now()-interval '1 second' WHERE owner_id='alice'",
  );
  await jobs.runBatch("alice");
  expect((await jobs.status("alice", c.id))?.[0].attempts).toBe(2);
  expect((await jobs.status("alice", c.id))?.[0].status).toBe("completed");
});
test("concurrent runners retain two global owner leases and never double-complete", async () => {
  await create();
  await create();
  await create();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let started = 0;
  const slow = {
    ...model,
    async extract(owner: string, source: Parameters<typeof model.extract>[1]) {
      started++;
      await gate;
      return model.extract(owner, source);
    },
  };
  const repos = Array.from(
    { length: 4 },
    () => new ProcessingRepository(pool, slow),
  );
  const pending = repos.map((r) => r.runBatch("alice", 1));
  for (let i = 0; i < 50 && started < 2; i++)
    await new Promise((r) => setTimeout(r, 10));
  expect(
    (
      await pool.query(
        "SELECT count(*)::int n FROM processing_jobs WHERE owner_id='alice' AND status='running'",
      )
    ).rows[0].n,
  ).toBe(2);
  release();
  await Promise.all(pending);
  await jobs.runBatch("alice");
  expect((await pool.query("SELECT * FROM memories")).rowCount).toBe(3);
});
test("new processor version wins over blocked older lease and corrections follow desired version", async () => {
  const c = await create();
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    ready = new Promise<void>((r) => (started = r));
  const old = {
    ...model,
    async extract(owner: string, source: Parameters<typeof model.extract>[1]) {
      started();
      await gate;
      return model.extract(owner, source);
    },
  };
  const running = new ProcessingRepository(pool, old).runBatch("alice", 1);
  await ready;
  const newer = { ...model, version: "fixture-v2", model: "fixture-v2" };
  const newerJobs = new ProcessingRepository(pool, newer);
  const v2 = await newerJobs.enqueue("alice", c.id);
  await newerJobs.runBatch("alice");
  release();
  await running;
  expect(
    (
      await pool.query(
        "SELECT processing_version FROM memories WHERE owner_id='alice' AND is_current",
      )
    ).rows.map((r) => r.processing_version),
  ).toEqual(["fixture-v2"]);
  expect((await captures.get("alice", c.id))?.state).toBe("ready");
  expect(
    (await jobs.status("alice", c.id))?.find(
      (j) => j.processorVersion === model.version,
    )?.errorCode,
  ).toBe("generation_superseded");
  expect(v2?.generation).toBe(2);
  await life.correct("alice", c.id, {
    text: fixtureSources[1],
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  const revision = (await jobs.status("alice", c.id))?.filter(
    (j) => j.sourceRevision === 1,
  );
  expect(revision?.map((j) => j.processorVersion)).toEqual(["fixture-v2"]);
  expect(await newerJobs.enqueue("alice", c.id)).toEqual(revision?.[0]);
});
