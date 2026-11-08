import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { Pool } from "pg";
import { testPool, testDatabaseUrl } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "@monolith/db";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { ExportRepository } from "../packages/db/src/export";
const admin = testPool();
beforeAll(() => migrate(admin));
beforeEach(async () => {
  await admin.query("TRUNCATE users CASCADE");
});
afterAll(() => admin.end());
test("documented restricted runtime grants support the complete lifecycle without original updates", async () => {
  const role = "lifecycle_test_" + crypto.randomUUID().replaceAll("-", "");
  const restricted = new Pool({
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
      `GRANT INSERT ON users,captures,audit_events,corrections,capture_tombstones,object_deletion_tasks TO ${role}`,
    );
    await admin.query(`GRANT DELETE ON captures TO ${role}`);
    await admin.query(`GRANT UPDATE(state) ON captures TO ${role}`);
    const client = await restricted.connect();
    await client.query(`SET ROLE ${role}`);
    client.release();
    const captures = new CaptureRepository(restricted),
      lifecycle = new LifecycleRepository(restricted),
      exporter = new ExportRepository(restricted);
    const { capture } = await captures.create("least-privilege-owner", {
      originalText: "Synthetic restricted-role thought.",
      capturedAt: "2026-11-07T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    });
    await lifecycle.correct("least-privilege-owner", capture.id, {
      text: "Restricted role note",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(
      JSON.parse(await exporter.snapshot("least-privilege-owner")).corrections,
    ).toHaveLength(1);
    await expect(
      restricted.query(
        "UPDATE captures SET original_text='rewrite' WHERE id=$1",
        [capture.id],
      ),
    ).rejects.toThrow();
    expect(
      (await lifecycle.delete("least-privilege-owner", capture.id))
        ?.activeDataDeleted,
    ).toBe(true);
  } finally {
    await restricted.end();
    await admin.query(`DROP OWNED BY ${role}`);
    await admin.query(`DROP ROLE ${role}`);
  }
});
