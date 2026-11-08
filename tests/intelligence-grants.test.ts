import { beforeAll, afterAll, test, expect } from "vitest";
import { Pool } from "pg";
import { testPool, testDatabaseUrl } from "./db";
import { migrate } from "@monolith/db/migrate";
import { CaptureRepository } from "@monolith/db";
import { LifecycleRepository } from "@monolith/db/lifecycle";
import { ProcessingRepository } from "@monolith/db/processing";
import { RecallRepository } from "@monolith/db/recall";
import { ExportRepository } from "@monolith/db/export";
import { fixtureModel, fixtureSources } from "@monolith/memory";
const admin = testPool();
beforeAll(() => migrate(admin));
afterAll(() => admin.end());
test("restricted runtime role processes, corrects, reviews, exports and deletes without original write grants", async () => {
  const role = "intelligence_test_" + crypto.randomUUID().replaceAll("-", "");
  const owner = "restricted-" + crypto.randomUUID();
  const pool = new Pool({
    connectionString: testDatabaseUrl,
    max: 1,
    idleTimeoutMillis: 0,
  });
  await admin.query(`CREATE ROLE ${role} NOLOGIN`);
  try {
    await admin.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await admin.query(
      `GRANT SELECT ON users,captures,audit_events,corrections,capture_tombstones,object_deletion_tasks,artifacts,processing_jobs,memories,memory_embeddings,memory_relationships,memory_reviews,model_usage TO ${role}`,
    );
    await admin.query(
      `GRANT INSERT ON users,captures,audit_events,corrections,capture_tombstones,object_deletion_tasks,processing_jobs,memories,memory_embeddings,memory_relationships,memory_reviews,model_usage TO ${role}`,
    );
    await admin.query(
      `GRANT DELETE ON captures,memory_relationships TO ${role}`,
    );
    await admin.query(`GRANT UPDATE(state) ON captures TO ${role}`);
    await admin.query(
      `GRANT UPDATE(processor_version,status,attempts,lease_token,lease_expires_at,available_at,error_code,finished_at) ON processing_jobs TO ${role}`,
    );
    await admin.query(
      `GRANT UPDATE(is_current,review_state) ON memories TO ${role}`,
    );
    await admin.query(
      `GRANT UPDATE(status,input_tokens,output_tokens,embedding_tokens,cost_microusd) ON model_usage TO ${role}`,
    );
    const client = await pool.connect();
    await client.query(`SET ROLE ${role}`);
    client.release();
    const model = fixtureModel(),
      captures = new CaptureRepository(pool, {
        processingVersion: model.version,
      }),
      life = new LifecycleRepository(pool),
      processing = new ProcessingRepository(pool, model),
      recall = new RecallRepository(pool, model);
    const { capture } = await captures.create(owner, {
      originalText: fixtureSources[0],
      capturedAt: "2026-11-01T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    });
    await processing.runBatch(owner);
    expect((await processing.status(owner, capture.id))?.[0].status).toBe(
      "completed",
    );
    await life.correct(owner, capture.id, {
      text: fixtureSources[1],
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    });
    await processing.runBatch(owner);
    const result = await recall.recall(owner, "What changed about Monolith?");
    expect(result.evidence).toHaveLength(1);
    await recall.review(owner, result.evidence[0].id, {
      decision: "accepted",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(
      JSON.parse(await new ExportRepository(pool).snapshot(owner)).embeddings,
    ).toHaveLength(2);
    await expect(
      pool.query(
        "UPDATE captures SET original_text='overwrite' WHERE owner_id=$1",
        [owner],
      ),
    ).rejects.toThrow();
    await expect(
      pool.query("UPDATE corrections SET text='overwrite' WHERE owner_id=$1", [
        owner,
      ]),
    ).rejects.toThrow();
    expect((await life.delete(owner, capture.id))?.activeDataDeleted).toBe(
      true,
    );
    expect((await recall.recall(owner, "Monolith")).evidence).toEqual([]);
  } finally {
    await pool.end();
    await admin.query("DELETE FROM users WHERE id=$1", [owner]);
    await admin.query(`DROP OWNED BY ${role}`);
    await admin.query(`DROP ROLE ${role}`);
  }
});
