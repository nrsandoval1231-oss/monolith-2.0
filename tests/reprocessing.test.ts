import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CaptureRepository } from "../packages/db/src/captures";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { migrate } from "../packages/db/src/migrate";
import { ProcessingRepository } from "../packages/db/src/processing";
import { MemoryReprocessingRepository } from "../packages/db/src/reprocessing";
import {
  fixtureModel,
  riversideSources,
} from "../packages/memory/src/fixtures";
import { testPool } from "./db";

const pool = testPool();
const captures = new CaptureRepository(pool);
const reprocess = new MemoryReprocessingRepository(pool);
const fixture = fixtureModel();
const model = { ...fixture, version: "synthetic-reprocess-v2" };
const target = {
  version: model.version,
  embeddingModel: model.embeddingModel,
  dimensions: model.dimensions,
  inputRate: 2_000_000,
  outputRate: 10_000_000,
  embeddingRate: 20_000,
  maxOutputTokens: 8192,
};
const owners: string[] = [];
const newOwner = () => {
  const owner = crypto.randomUUID();
  owners.push(owner);
  return owner;
};
const create = async (owner: string, originalText = riversideSources.call) =>
  (
    await captures.create(owner, {
      originalText,
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    })
  ).capture.id;

beforeAll(() => migrate(pool));
afterAll(async () => {
  try {
    await pool.query("DELETE FROM users WHERE id=ANY($1::text[])", [owners]);
  } finally {
    await pool.end();
  }
});

describe("controlled memory reprocessing with PostgreSQL", () => {
  it("inventories current revisions, queues each eligible note once, and fences in-flight publication", async () => {
    const owner = newOwner();
    const note = await create(owner);
    const obsolete = await create(owner);
    const removed = await create(owner);
    const other = await create(newOwner());
    const before = await reprocess.inventory(owner, target);
    expect(before).toMatchObject({
      captures: 3,
      pending: 3,
      compatibleCurrentEmbeddings: 0,
    });
    expect(before.estimatedCostMicroUsd).toBeGreaterThan(0);
    await expect(reprocess.prepare(owner, target)).rejects.toThrow(
      "explicit_owner_approval_required",
    );
    const run = await reprocess.prepare(owner, target, true);
    await expect(reprocess.prepare(owner, target, true)).rejects.toThrow(
      "reprocessing_run_already_exists",
    );
    await captures.revise(owner, obsolete, {
      text: "An eligible note was updated after preparation.",
      expectedVersion: 0,
      operationId: crypto.randomUUID(),
    });
    await new LifecycleRepository(pool).delete(owner, removed);
    expect(await reprocess.resume(owner, run, target)).toMatchObject({
      queued: 1,
      running: 1,
      stale: 1,
    });
    expect(await reprocess.resume(owner, run, target)).toMatchObject({
      queued: 0,
      running: 1,
    });
    expect(
      (
        await pool.query(
          "SELECT capture_id FROM processing_jobs WHERE capture_id=ANY($1::uuid[])",
          [[note, obsolete, removed, other]],
        )
      ).rows,
    ).toEqual([{ capture_id: note }]);

    const wrongWorker = new ProcessingRepository(pool, {
      ...fixture,
      compatibleVersions: [model.version],
    });
    expect(await wrongWorker.runBatch(owner, 1)).toBe(0);

    let release!: () => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const embed = vi.fn(model.embed);
    const worker = new ProcessingRepository(pool, {
      ...model,
      embed,
      async extract(id, source) {
        entered();
        await gate;
        return model.extract(id, source);
      },
    });
    const processing = worker.runBatch(owner, 1);
    try {
      await started;
      await reprocess.rollback(owner, run);
    } finally {
      release();
      await processing;
    }
    expect(embed).not.toHaveBeenCalled();
    expect((await worker.status(owner, note))?.[0]).toMatchObject({
      status: "failed",
      errorCode: "reprocessing_cancelled",
    });
    expect(await captures.get(owner, note)).toMatchObject({
      originalText: riversideSources.call,
      state: "stored",
    });
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM memories WHERE capture_id=$1",
          [note],
        )
      ).rows[0]?.n,
    ).toBe(0);
    expect(await worker.runBatch(owner, 1)).toBe(0);
    await expect(reprocess.resume(owner, run, target)).rejects.toThrow(
      "reprocessing_run_unavailable",
    );
  }, 15_000);

  it("retires an obsolete queued job even after another item published", async () => {
    const owner = newOwner();
    const edited = await create(owner);
    await create(owner);
    const run = await reprocess.prepare(owner, target, true);
    expect((await reprocess.resume(owner, run, target)).queued).toBe(2);
    await captures.revise(owner, edited, {
      text: "A later revision outside the approved run.",
      expectedVersion: 0,
      operationId: crypto.randomUUID(),
    });
    const worker = new ProcessingRepository(pool, model);
    expect(await worker.runBatch(owner)).toBe(1);
    expect(await reprocess.resume(owner, run, target)).toMatchObject({
      completed: 1,
      running: 0,
      stale: 1,
      queued: 0,
    });
    const obsolete = await pool.query(
      "SELECT status,finished_at,lease_token FROM processing_jobs WHERE owner_id=$1 AND capture_id=$2",
      [owner, edited],
    );
    expect(obsolete.rows).toEqual([
      { status: "failed", finished_at: expect.any(Date), lease_token: null },
    ]);
    expect(await captures.get(owner, edited)).toMatchObject({
      state: "stored",
    });
    await expect(reprocess.prepare(owner, target, true)).resolves.toBeTruthy();
  });

  it("applies the batch limit after skipping jobs owned by another worker", async () => {
    const owner = newOwner();
    const [blocked, ready] = [await create(owner), await create(owner)].sort();
    await new ProcessingRepository(pool, fixture).enqueue(owner, blocked!);
    const run = await reprocess.prepare(owner, target, true);
    expect(await reprocess.resume(owner, run, target, 1)).toMatchObject({
      queued: 1,
      running: 1,
      pending: 1,
    });
    const jobs = await pool.query(
      "SELECT capture_id FROM processing_jobs WHERE owner_id=$1 AND reprocessing_version=$2",
      [owner, model.version],
    );
    expect(jobs.rows).toEqual([{ capture_id: ready }]);
  });

  it("restores the state at queue time when a pre-existing worker finished after planning", async () => {
    const owner = newOwner();
    const note = await create(owner);
    const previous = new ProcessingRepository(pool, fixture);
    await previous.enqueue(owner, note);
    const run = await reprocess.prepare(owner, target, true);
    expect(await reprocess.resume(owner, run, target)).toMatchObject({
      queued: 0,
      pending: 1,
    });
    expect(await previous.runBatch(owner, 1)).toBe(1);
    expect(await reprocess.resume(owner, run, target)).toMatchObject({
      queued: 1,
    });
    await reprocess.rollback(owner, run);
    expect(await captures.get(owner, note)).toMatchObject({ state: "ready" });
  });

  it("reuses matching embeddings and preserves the published result for isolated recovery", async () => {
    const owner = newOwner();
    const note = await create(owner);
    const priorWorker = new ProcessingRepository(pool, fixture);
    await priorWorker.enqueue(owner, note);
    expect(await priorWorker.runBatch(owner)).toBe(1);
    expect(
      (await reprocess.inventory(owner, target)).compatibleCurrentEmbeddings,
    ).toBeGreaterThan(0);
    const run = await reprocess.prepare(owner, target, true);
    expect(await reprocess.resume(owner, run, target)).toMatchObject({
      queued: 1,
    });
    const embed = vi.fn(model.embed);
    expect(
      await new ProcessingRepository(pool, { ...model, embed }).runBatch(owner),
    ).toBe(1);
    expect(embed).not.toHaveBeenCalled();
    expect(await reprocess.resume(owner, run, target)).toMatchObject({
      queued: 0,
      completed: 1,
      running: 0,
    });
    await expect(reprocess.rollback(owner, run)).rejects.toThrow(
      "published_reprocessing_requires_isolated_recovery",
    );
    expect(await captures.get(owner, note)).toMatchObject({
      originalText: riversideSources.call,
      state: "ready",
    });
  });

  it("reprocesses A after B became the current model generation", async () => {
    const owner = newOwner();
    const note = await create(owner);
    const aModel = model;
    const bModel = { ...fixture, version: "synthetic-reprocess-v3" };
    const bTarget = { ...target, version: bModel.version };

    const runVersion = async (
      workerModel: typeof fixture,
      workerTarget: typeof target,
    ) => {
      const run = await reprocess.prepare(owner, workerTarget, true);
      expect(await reprocess.resume(owner, run, workerTarget)).toMatchObject({
        queued: 1,
      });
      expect(
        await new ProcessingRepository(pool, workerModel).runBatch(owner, 1),
      ).toBe(1);
      expect(await reprocess.resume(owner, run, workerTarget)).toMatchObject({
        completed: 1,
        running: 0,
      });
    };

    await runVersion(aModel, target);
    await runVersion(bModel, bTarget);
    expect(await reprocess.inventory(owner, target)).toMatchObject({
      captures: 1,
      pending: 1,
    });
    await runVersion(aModel, target);
    expect(await reprocess.inventory(owner, target)).toMatchObject({
      captures: 1,
      pending: 0,
    });
  });

  it("counts a successfully published empty generation as current", async () => {
    const owner = newOwner();
    const note = await create(owner);
    const emptyModel = {
      ...fixture,
      version: "synthetic-reprocess-empty-v1",
      async extract() {
        return {
          candidates: [],
          usage: {
            inputTokens: 0,
            outputTokens: 0,
            embeddingTokens: 0,
            costMicrousd: 0,
          },
        };
      },
    };
    const emptyTarget = { ...target, version: emptyModel.version };
    const run = await reprocess.prepare(owner, emptyTarget, true);
    expect(await reprocess.resume(owner, run, emptyTarget)).toMatchObject({
      queued: 1,
    });
    expect(
      await new ProcessingRepository(pool, emptyModel).runBatch(owner, 1),
    ).toBe(1);
    expect((await reprocess.resume(owner, run, emptyTarget)).completed).toBe(1);
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM memories WHERE owner_id=$1 AND capture_id=$2",
          [owner, note],
        )
      ).rows[0]?.n,
    ).toBe(0);
    expect(await reprocess.inventory(owner, emptyTarget)).toMatchObject({
      captures: 1,
      pending: 0,
    });
  });

  it("keeps successful A publication current after a later terminal B failure", async () => {
    const owner = newOwner();
    const note = await create(owner);
    const aWorker = new ProcessingRepository(pool, model);
    await aWorker.enqueue(owner, note);
    expect(await aWorker.runBatch(owner, 1)).toBe(1);

    const failedModel = {
      ...fixture,
      version: "synthetic-reprocess-terminal-b",
      async extract() {
        throw new Error("fixture_unknown_source");
      },
    };
    const failedTarget = { ...target, version: failedModel.version };
    const failedRun = await reprocess.prepare(owner, failedTarget, true);
    expect(
      await reprocess.resume(owner, failedRun, failedTarget),
    ).toMatchObject({
      queued: 1,
    });
    const failedWorker = new ProcessingRepository(pool, failedModel);
    expect(await failedWorker.runBatch(owner, 1)).toBe(1);
    await pool.query(
      "UPDATE processing_jobs SET attempts=2,available_at=now() WHERE owner_id=$1 AND capture_id=$2 AND processor_version=$3",
      [owner, note, failedModel.version],
    );
    expect(await failedWorker.runBatch(owner, 1)).toBe(1);
    expect(
      (await reprocess.resume(owner, failedRun, failedTarget)).failed,
    ).toBe(1);
    expect(
      (
        await pool.query(
          `SELECT j.processor_version,j.status FROM current_note_organization org
           JOIN processing_jobs j ON (j.owner_id,j.id)=(org.owner_id,org.job_id)
           WHERE org.owner_id=$1 AND org.capture_id=$2`,
          [owner, note],
        )
      ).rows,
    ).toEqual([{ processor_version: model.version, status: "completed" }]);

    expect(await reprocess.inventory(owner, target)).toMatchObject({
      captures: 1,
      pending: 0,
    });
    const retryA = await reprocess.prepare(owner, target, true);
    expect(await reprocess.resume(owner, retryA, target)).toMatchObject({
      queued: 0,
      completed: 0,
      pending: 0,
    });
  });
});
