import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "@monolith/db";
import { ProcessingRepository } from "../packages/db/src/processing";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { fixtureModel, fixtureSources } from "@monolith/memory";
import { createOwnerModel } from "../packages/db/src/model";
import { queueHealth, unclaimableJobs } from "../packages/db/src/jobs";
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
  const stale = (await jobs.status("alice", c.id))?.find(
    (j) => j.sourceRevision === 0,
  );
  expect(stale?.errorCode).toBe("source_revision_changed");
  expect(stale?.attempts).toBe(1);
  await pool.query(
    "UPDATE processing_jobs SET available_at=now()-interval '1 day' WHERE owner_id='alice'",
  );
  expect(await jobs.runBatch("alice")).toBe(1);
  expect(
    (await jobs.status("alice", c.id))?.find((j) => j.id === stale?.id)
      ?.attempts,
  ).toBe(1);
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
  const reported: string[] = [];
  await new ProcessingRepository(pool, bad, (code) =>
    reported.push(code),
  ).runBatch("alice");
  expect(reported).toEqual(["invalid_provenance"]);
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
  const slow = {
    ...model,
    async extract(owner: string, source: Parameters<typeof model.extract>[1]) {
      await gate;
      return model.extract(owner, source);
    },
  };
  const repos = Array.from(
    { length: 4 },
    () => new ProcessingRepository(pool, slow),
  );
  const pending = repos.map((r) => r.runBatch("alice", 1));
  try {
    await expect
      .poll(
        async () =>
          (
            await pool.query(
              "SELECT count(*)::int n FROM processing_jobs WHERE owner_id='alice' AND status='running'",
            )
          ).rows[0].n,
        { timeout: 30000, interval: 100 },
      )
      .toBe(2);
  } finally {
    release();
    await Promise.all(pending);
  }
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

test("upgraded worker adopts explicitly compatible pending and corrected jobs, never newer requests", async () => {
  const pending = await create();
  const corrected = await create();
  await jobs.runBatch("alice");
  await life.correct("alice", corrected.id, {
    text: fixtureSources[1],
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  const pendingUpgrade = await create();
  const newer = {
    ...model,
    version: "fixture-upgrade",
    compatibleVersions: [model.version],
  };
  const upgradedJobs = new ProcessingRepository(pool, newer);
  await upgradedJobs.runBatch("alice");
  expect(
    (await upgradedJobs.status("alice", corrected.id))?.find(
      (j) => j.sourceRevision === 1,
    )?.status,
  ).toBe("completed");
  expect(
    (await upgradedJobs.status("alice", pendingUpgrade.id))?.[0]
      .processorVersion,
  ).toBe(newer.version);
  const next = await upgradedJobs.enqueue(
    "alice",
    pending.id,
    crypto.randomUUID(),
  );
  expect(await jobs.runBatch("alice")).toBe(0);
  expect(
    (await jobs.status("alice", pending.id))?.find((j) => j.id === next?.id)
      ?.attempts,
  ).toBe(0);
});

test("superseded jobs terminate before model calls and stale failures do not retry", async () => {
  const c = await create();
  await jobs.enqueue("alice", c.id, crypto.randomUUID());
  let calls = 0;
  const counting = {
    ...model,
    async extract(owner: string, source: Parameters<typeof model.extract>[1]) {
      calls++;
      return model.extract(owner, source);
    },
  };
  await new ProcessingRepository(pool, counting).runBatch("alice");
  expect(calls).toBe(1);
  const stale = (await jobs.status("alice", c.id))?.find(
    (j) => j.generation === 1,
  );
  expect(stale?.errorCode).toBe("generation_superseded");
  expect(stale?.attempts).toBe(1);
  await pool.query(
    "UPDATE processing_jobs SET available_at=now()-interval '1 day' WHERE owner_id='alice'",
  );
  expect(await jobs.runBatch("alice")).toBe(0);
  expect(
    (await jobs.status("alice", c.id))?.find((j) => j.id === stale?.id)
      ?.attempts,
  ).toBe(1);
});

test("compatible predecessor configuration requires a bounded explicit version list", () => {
  const configured = createOwnerModel(pool, {
    MEMORY_MODE: "fixture",
    PROCESSING_COMPATIBLE_VERSIONS: '["approved-old", "approved-old"]',
  });
  expect(configured?.compatibleVersions).toEqual(["approved-old"]);
  for (const value of [
    "",
    "old",
    '"old"',
    '[" "]',
    '[" old"]',
    "[123]",
    JSON.stringify(Array(33).fill("old")),
  ])
    expect(() =>
      createOwnerModel(pool, {
        MEMORY_MODE: "fixture",
        PROCESSING_COMPATIBLE_VERSIONS: value,
      }),
    ).toThrow("Invalid PROCESSING_COMPATIBLE_VERSIONS");
});

test("expired publication lease is terminal without falsifying attempts", async () => {
  const c = await create();
  let release!: () => void, started!: () => void;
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
  await pool.query(
    "UPDATE processing_jobs SET lease_expires_at=now()-interval '1 second' WHERE owner_id='alice'",
  );
  release();
  await running;
  const failed = (await jobs.status("alice", c.id))?.[0];
  expect(failed?.errorCode).toBe("source_or_lease_invalid");
  expect(failed?.attempts).toBe(1);
  await pool.query(
    "UPDATE processing_jobs SET available_at=now()-interval '1 day' WHERE owner_id='alice'",
  );
  expect(await jobs.runBatch("alice")).toBe(0);
  expect(
    (await pool.query("SELECT * FROM memories WHERE owner_id='alice'"))
      .rowCount,
  ).toBe(0);
});

test("replaced lease cannot overwrite successful recovery state", async () => {
  const c = await create();
  let release!: () => void, started!: () => void;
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
  await pool.query(
    "UPDATE processing_jobs SET lease_expires_at=now()-interval '1 second' WHERE owner_id='alice'",
  );
  await jobs.runBatch("alice", 1);
  expect((await captures.get("alice", c.id))?.state).toBe("ready");
  release();
  await running;
  expect((await captures.get("alice", c.id))?.state).toBe("ready");
  expect((await jobs.status("alice", c.id))?.[0].status).toBe("completed");
  expect((await jobs.status("alice", c.id))?.[0].attempts).toBe(2);
});

test.each([false, true])(
  "late obsolete claim preserves newer ready capture (correction=%s)",
  async (correction) => {
    const c = await create();
    const newer = new ProcessingRepository(pool, {
      ...model,
      version: "fixture-newest",
    });
    if (correction) {
      await life.correct("alice", c.id, {
        text: fixtureSources[1],
        expectedVersion: 0,
        idempotencyKey: crypto.randomUUID(),
      });
    }
    await newer.enqueue("alice", c.id);
    await newer.runBatch("alice");
    expect((await captures.get("alice", c.id))?.state).toBe("ready");
    await jobs.runBatch("alice");
    expect((await captures.get("alice", c.id))?.state).toBe("ready");
    const stale = (await jobs.status("alice", c.id))?.filter(
      (j) => j.processorVersion === model.version,
    );
    expect(stale?.every((j) => j.status === "failed" && j.attempts === 1)).toBe(
      true,
    );
    expect(
      stale?.some(
        (j) =>
          j.errorCode ===
          (correction ? "source_revision_changed" : "generation_superseded"),
      ),
    ).toBe(true);
    expect(
      (
        await pool.query(
          "SELECT count(*)::int n FROM processing_jobs WHERE owner_id='alice' AND status='failed' AND finished_at IS NULL",
        )
      ).rows[0].n,
    ).toBe(0);
    expect(await jobs.runBatch("alice")).toBe(0);
  },
);

test("final-attempt lease recovery is terminal, owner-scoped and idempotent without model calls", async () => {
  const c = await create();
  const foreign = await create("bob");
  await pool.query(
    "UPDATE processing_jobs SET status='running',attempts=3,lease_token=$1,lease_expires_at=now()-interval '1 second'",
    [crypto.randomUUID()],
  );
  await pool.query("UPDATE captures SET state='processing'");
  let calls = 0;
  const counted = new ProcessingRepository(pool, {
    ...model,
    async extract(owner, source) {
      calls++;
      return model.extract(owner, source);
    },
  });
  expect(await counted.runBatch("alice")).toBe(0);
  const row = (
    await pool.query(
      "SELECT * FROM processing_jobs WHERE owner_id='alice' AND capture_id=$1",
      [c.id],
    )
  ).rows[0];
  expect(row).toMatchObject({
    status: "failed",
    attempts: 3,
    error_code: "lease_expired",
    lease_token: null,
    lease_expires_at: null,
  });
  expect(row.finished_at).toBeInstanceOf(Date);
  expect((await captures.get("alice", c.id))?.state).toBe("failed");
  expect((await captures.get("bob", foreign.id))?.state).toBe("processing");
  const before = JSON.stringify(row);
  expect(await counted.runBatch("alice")).toBe(0);
  expect(
    JSON.stringify(
      (
        await pool.query(
          "SELECT * FROM processing_jobs WHERE owner_id='alice' AND capture_id=$1",
          [c.id],
        )
      ).rows[0],
    ),
  ).toBe(before);
  expect(calls).toBe(0);
});

test("below-cap lease recovery clears stale lease metadata and stays retryable without resetting attempts", async () => {
  const c = await create();
  await pool.query(
    "UPDATE processing_jobs SET status='running',attempts=1,lease_token=$1,lease_expires_at=now()-interval '1 second',available_at=now()+interval '1 hour' WHERE owner_id='alice'",
    [crypto.randomUUID()],
  );
  await pool.query(
    "UPDATE captures SET state='processing' WHERE owner_id='alice'",
  );
  expect(await jobs.runBatch("alice")).toBe(0);
  const row = (
    await pool.query("SELECT * FROM processing_jobs WHERE owner_id='alice'")
  ).rows[0];
  expect(row).toMatchObject({
    status: "failed",
    attempts: 1,
    finished_at: null,
    lease_token: null,
    lease_expires_at: null,
  });
  await pool.query(
    "UPDATE processing_jobs SET available_at=now() WHERE owner_id='alice'",
  );
  expect(await jobs.runBatch("alice")).toBe(1);
  expect((await jobs.status("alice", c.id))?.[0]).toMatchObject({
    status: "completed",
    attempts: 2,
  });
  expect((await captures.get("alice", c.id))?.state).toBe("ready");
  expect(await jobs.runBatch("alice")).toBe(0);
});

test.each(["pending", "running", "completed", "corrected"])(
  "obsolete expired final attempt preserves newer %s state",
  async (state) => {
    const c = await create();
    const old = (await jobs.status("alice", c.id))![0];
    await pool.query(
      "UPDATE processing_jobs SET status='running',attempts=3,lease_token=$1,lease_expires_at=now()+interval '1 minute' WHERE owner_id='alice' AND id=$2",
      [crypto.randomUUID(), old.id],
    );
    const newer = new ProcessingRepository(pool, {
      ...model,
      version: "newer-incompatible",
    });
    if (state === "corrected")
      await life.correct("alice", c.id, {
        text: fixtureSources[1],
        expectedVersion: 0,
        idempotencyKey: crypto.randomUUID(),
      });
    const next = await newer.enqueue("alice", c.id);
    if (state === "completed" || state === "corrected")
      await newer.runBatch("alice");
    else if (state === "running") {
      await pool.query(
        "UPDATE processing_jobs SET status='running',attempts=1,lease_token=$1,lease_expires_at=now()+interval '1 minute' WHERE owner_id='alice' AND id=$2",
        [crypto.randomUUID(), next!.id],
      );
      await pool.query(
        "UPDATE captures SET state='processing' WHERE owner_id='alice' AND id=$1",
        [c.id],
      );
    }
    // Expire only after newer work reached its intended state; a newer worker
    // must not have recovered this old lease during its own claim above.
    await pool.query(
      "UPDATE processing_jobs SET lease_expires_at=now()-interval '1 second' WHERE owner_id='alice' AND id=$1",
      [old.id],
    );
    const before = (await captures.get("alice", c.id))!.state;
    expect(await jobs.runBatch("alice")).toBe(state === "corrected" ? 1 : 0);
    expect((await captures.get("alice", c.id))!.state).toBe(before);
    const row = (
      await pool.query(
        "SELECT * FROM processing_jobs WHERE owner_id='alice' AND id=$1",
        [old.id],
      )
    ).rows[0];
    expect(row).toMatchObject({
      status: "failed",
      attempts: 3,
      lease_token: null,
      lease_expires_at: null,
    });
    expect(row.finished_at).toBeInstanceOf(Date);
    expect(await jobs.runBatch("alice")).toBe(0);
    expect((await captures.get("alice", c.id))!.state).toBe(before);
  },
);

test("lease recovery skips a locked source and observes concurrently committed newer work", async () => {
  const c = await create();
  const old = (await jobs.status("alice", c.id))![0];
  await pool.query(
    "UPDATE processing_jobs SET status='running',attempts=3,lease_token=$1,lease_expires_at=now()-interval '1 second' WHERE owner_id='alice' AND id=$2",
    [crypto.randomUUID(), old.id],
  );
  await pool.query(
    "UPDATE captures SET state='processing' WHERE owner_id='alice' AND id=$1",
    [c.id],
  );
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    const { enqueueJob } = await import("../packages/db/src/jobs");
    await enqueueJob(tx, "alice", c.id, "newer-transaction-version");
    expect(await jobs.runBatch("alice")).toBe(0);
    expect((await jobs.status("alice", c.id))![0].status).toBe("running");
    await tx.query("COMMIT");
  } catch (error) {
    await tx.query("ROLLBACK");
    throw error;
  } finally {
    tx.release();
  }
  expect(await jobs.runBatch("alice")).toBe(0);
  expect((await captures.get("alice", c.id))!.state).toBe("queued");
  const expired = (
    await pool.query(
      "SELECT * FROM processing_jobs WHERE owner_id='alice' AND id=$1",
      [old.id],
    )
  ).rows[0];
  expect(expired.finished_at).toBeInstanceOf(Date);
  expect(expired.attempts).toBe(3);
});
const other = { ...model, version: "fixture-v2", model: "fixture-v2" };
const quota = {
  ...model,
  async extract(): ReturnType<typeof model.extract> {
    throw new Error("model_quota_exceeded");
  },
};
const jobRow = async () =>
  (
    await pool.query(
      "SELECT status,attempts,error_code,finished_at,available_at>now() AS future,available_at=date_trunc('day',now())+interval '1 day' AS next_period FROM processing_jobs WHERE owner_id='alice'",
    )
  ).rows[0];
const waitNow = () =>
  pool.query(
    "UPDATE processing_jobs SET available_at=now()-interval '1 second' WHERE owner_id='alice'",
  );
test("a job for another processor version is not claimed and queue health reports it waiting", async () => {
  await create();
  await create("bob");
  expect(await new ProcessingRepository(pool, other).runBatch("alice")).toBe(0);
  expect((await jobRow()).status).toBe("pending");
  await pool.query(
    "UPDATE processing_jobs SET created_at=now()-interval '120 seconds' WHERE owner_id='alice'",
  );
  const health = await queueHealth(pool, "alice");
  expect(health).toMatchObject({ waiting: 1, failed: 0, quotaFailed: 0 });
  expect(health.oldestWaitingSeconds).toBeGreaterThanOrEqual(120);
  expect(Object.keys(health).sort()).toEqual([
    "failed",
    "oldestWaitingSeconds",
    "quotaFailed",
    "waiting",
  ]);
  expect(await queueHealth(pool, "nobody")).toEqual({
    waiting: 0,
    oldestWaitingSeconds: 0,
    failed: 0,
    quotaFailed: 0,
  });
  expect(await unclaimableJobs(pool, "alice", ["fixture-v2"])).toMatchObject({
    count: 1,
  });
  expect(await unclaimableJobs(pool, "alice", ["fixture-v1"])).toMatchObject({
    count: 0,
  });
  await jobs.runBatch("alice");
  expect((await queueHealth(pool, "alice")).waiting).toBe(0);
});
test("a correction after a version change is reported as waiting for the other version", async () => {
  const c = await create();
  await jobs.runBatch("alice");
  expect((await queueHealth(pool, "alice")).waiting).toBe(0);
  await life.correct("alice", c.id, {
    text: fixtureSources[1],
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  expect(await new ProcessingRepository(pool, other).runBatch("alice")).toBe(0);
  expect(await queueHealth(pool, "alice")).toMatchObject({ waiting: 1 });
  expect(await unclaimableJobs(pool, "alice", ["fixture-v2"])).toMatchObject({
    count: 1,
  });
});
test("an exhausted daily quota defers the job without burning attempts or failing the capture", async () => {
  const c = await create();
  const exhausted = new ProcessingRepository(pool, quota);
  for (let i = 0; i < 4; i++) {
    expect(await exhausted.runBatch("alice")).toBe(1);
    const row = await jobRow();
    expect(row).toMatchObject({
      status: "failed",
      attempts: 0,
      error_code: "model_quota_exceeded",
      finished_at: null,
      future: true,
      next_period: true,
    });
    expect((await captures.get("alice", c.id))?.state).toBe("queued");
    // Not claimable until the next quota period.
    expect(await exhausted.runBatch("alice")).toBe(0);
    await waitNow();
  }
  expect(await queueHealth(pool, "alice")).toMatchObject({
    waiting: 1,
    failed: 0,
    quotaFailed: 1,
  });
  await jobs.runBatch("alice");
  expect((await jobRow()).status).toBe("completed");
  expect((await captures.get("alice", c.id))?.state).toBe("ready");
  expect(await queueHealth(pool, "alice")).toMatchObject({
    waiting: 0,
    quotaFailed: 0,
  });
});
test("other failures still terminate after three attempts and mark the capture failed", async () => {
  const c = await create();
  const slow = new ProcessingRepository(pool, {
    ...model,
    async extract(): ReturnType<typeof model.extract> {
      throw new Error("model_timeout");
    },
  });
  for (let i = 0; i < 3; i++) {
    expect(await slow.runBatch("alice")).toBe(1);
    await waitNow();
  }
  expect(await slow.runBatch("alice")).toBe(0);
  const row = await jobRow();
  expect(row).toMatchObject({
    status: "failed",
    attempts: 3,
    error_code: "model_timeout",
  });
  expect(row.finished_at).not.toBeNull();
  expect((await captures.get("alice", c.id))?.state).toBe("failed");
  expect(await queueHealth(pool, "alice")).toMatchObject({
    waiting: 0,
    failed: 1,
    quotaFailed: 0,
  });
});
test("a running job with an expired lease counts as waiting, a live lease does not", async () => {
  await create();
  await pool.query(
    "UPDATE processing_jobs SET status='running',attempts=1,created_at=now()-interval '120 seconds',lease_expires_at=now()+interval '60 seconds' WHERE owner_id='alice'",
  );
  expect((await queueHealth(pool, "alice")).waiting).toBe(0);
  await pool.query(
    "UPDATE processing_jobs SET lease_expires_at=now()-interval '1 second' WHERE owner_id='alice'",
  );
  const health = await queueHealth(pool, "alice");
  expect(health.waiting).toBe(1);
  expect(health.oldestWaitingSeconds).toBeGreaterThanOrEqual(120);
});
test("an old terminal quota failure counts as failed, not as deferred quota", async () => {
  const c = await create();
  await pool.query(
    "UPDATE processing_jobs SET status='failed',attempts=3,error_code='model_quota_exceeded',finished_at=now() WHERE owner_id='alice'",
  );
  await pool.query("UPDATE captures SET state='failed' WHERE id=$1", [c.id]);
  expect(await queueHealth(pool, "alice")).toMatchObject({
    waiting: 0,
    failed: 1,
    quotaFailed: 0,
  });
});
test("only the newest request per capture is reported as unclaimable", async () => {
  const c = await create();
  expect(await unclaimableJobs(pool, "alice", ["fixture-v3"])).toMatchObject({
    count: 1,
  });
  await pool.query(
    "INSERT INTO processing_jobs(id,owner_id,capture_id,processor_version,status,source_revision,generation,finished_at) VALUES($1,'alice',$2,'fixture-v2','completed',0,2,now())",
    [crypto.randomUUID(), c.id],
  );
  expect(await unclaimableJobs(pool, "alice", ["fixture-v3"])).toMatchObject({
    count: 0,
  });
});
const remoteEnv = (dailyTokens: string) => ({
  MEMORY_MODE: "remote",
  MODEL_API_KEY: "test-not-a-secret",
  MODEL_BASE_URL: "https://model.invalid/v1",
  EXTRACTION_MODEL: "test",
  EMBEDDING_MODEL: "test",
  EMBEDDING_DIMENSIONS: "32",
  MODEL_TIMEOUT_MS: "1000",
  MODEL_DAILY_TOKENS: dailyTokens,
  MODEL_DAILY_COST_MICROUSD: "100000",
  MODEL_INPUT_MICROUSD_PER_MILLION: "1000000",
  MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "1250000",
  MODEL_OUTPUT_MICROUSD_PER_MILLION: "1000000",
  MODEL_EMBEDDING_MICROUSD_PER_MILLION: "1000000",
});
/** Real quota reservation under the fixture job version so this worker may claim it. */
const reserving = (dailyTokens: string) => {
  const remote = createOwnerModel(pool, remoteEnv(dailyTokens))!;
  return new ProcessingRepository(pool, {
    ...model,
    extract: (owner, source) => remote.extract(owner, source),
  });
};
test("a request larger than the daily budget fails with its own code and is never deferred", async () => {
  const c = await create();
  const worker = reserving("10000");
  for (let i = 0; i < 3; i++) {
    expect(await worker.runBatch("alice")).toBe(1);
    const row = await jobRow();
    expect(row).toMatchObject({
      error_code: "model_request_over_budget",
      next_period: false,
      attempts: i + 1,
    });
    await waitNow();
  }
  expect(await worker.runBatch("alice")).toBe(0);
  expect((await jobRow()).finished_at).not.toBeNull();
  expect((await captures.get("alice", c.id))?.state).toBe("failed");
  expect((await pool.query("SELECT 1 FROM model_usage")).rowCount).toBe(0);
  expect(await queueHealth(pool, "alice")).toMatchObject({
    failed: 1,
    quotaFailed: 0,
  });
});
test("a genuinely exhausted daily budget is still deferred", async () => {
  await create();
  await pool.query(
    "INSERT INTO users(id) VALUES('alice') ON CONFLICT DO NOTHING",
  );
  await pool.query(
    "INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost) VALUES($1,'alice','extract','reserved',20000,0)",
    [crypto.randomUUID()],
  );
  expect(await reserving("20000").runBatch("alice")).toBe(1);
  expect(await jobRow()).toMatchObject({
    error_code: "model_quota_exceeded",
    attempts: 0,
    finished_at: null,
    next_period: true,
  });
});

test.each([
  "obsolete note version",
  "obsolete correction",
  "obsolete generation",
] as const)(
  "exhausted retries remain visible with an %s pending",
  async (obsolete) => {
    const capture = await create();
    await pool.query(
      "UPDATE processing_jobs SET available_at=now()+interval '1 hour'",
    );
    if (obsolete === "obsolete note version") {
      await captures.revise("alice", capture.id, {
        text: fixtureSources[1],
        expectedVersion: 0,
        operationId: crypto.randomUUID(),
      });
    } else if (obsolete === "obsolete correction") {
      await life.correct("alice", capture.id, {
        text: fixtureSources[1],
        expectedVersion: 0,
        idempotencyKey: crypto.randomUUID(),
      });
    } else {
      await jobs.enqueue("alice", capture.id, crypto.randomUUID());
    }
    const processor = new ProcessingRepository(pool, {
      ...model,
      async extract() {
        throw new Error("model_timeout");
      },
    });
    for (let attempt = 1; attempt <= 3; attempt++) {
      expect(await processor.runBatch("alice", 1)).toBe(1);
      const result = await pool.query(
        "SELECT attempts FROM processing_jobs WHERE status='failed'",
      );
      expect(result.rows).toEqual([{ attempts: attempt }]);
      await pool.query(
        "UPDATE processing_jobs SET available_at=now() WHERE status='failed' AND finished_at IS NULL",
      );
    }
    expect(await processor.runBatch("alice", 1)).toBe(0);
    expect((await captures.get("alice", capture.id))?.state).toBe("failed");
    expect(await queueHealth(pool, "alice")).toMatchObject({
      waiting: 0,
      failed: 1,
      quotaFailed: 0,
    });
  },
);

test("current quota deferral returns the capture to queued despite obsolete pending work", async () => {
  const capture = await create();
  await pool.query(
    "UPDATE processing_jobs SET available_at=now()+interval '1 hour'",
  );
  await captures.revise("alice", capture.id, {
    text: fixtureSources[1],
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  });
  expect(await new ProcessingRepository(pool, quota).runBatch("alice", 1)).toBe(
    1,
  );
  expect((await captures.get("alice", capture.id))?.state).toBe("queued");
  expect(await queueHealth(pool, "alice")).toMatchObject({
    waiting: 1,
    failed: 0,
    quotaFailed: 1,
  });
});
