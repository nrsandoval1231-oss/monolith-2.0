import { createHash } from "node:crypto";
import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "@monolith/db";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { ExportRepository } from "../packages/db/src/export";
const pool = testPool();
const captures = new CaptureRepository(pool);
const lifecycle = new LifecycleRepository(pool);
const exporter = new ExportRepository(pool);
const input = (text: string) => ({
  originalText: text,
  capturedAt: "2026-11-07T12:00:00.000Z",
  idempotencyKey: crypto.randomUUID(),
});
beforeAll(() => migrate(pool));
beforeEach(async () => {
  await pool.query("TRUNCATE users CASCADE");
});
afterAll(() => pool.end());
test("export includes exact originals, all correction versions, metadata and no foreign records", async () => {
  const { capture } = await captures.create(
    "alice",
    input("  Original export text.\n"),
  );
  const foreign = await captures.create(
    "bob",
    input("Foreign private thought"),
  );
  await lifecycle.correct("alice", capture.id, {
    text: "Interpretation one",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  await lifecycle.correct("alice", capture.id, {
    text: "Interpretation two",
    expectedVersion: 1,
    idempotencyKey: crypto.randomUUID(),
  });
  const hash = createHash("sha256")
    .update("  Original export text.\n")
    .digest("hex");
  await pool.query(
    `INSERT INTO memories(id,owner_id,capture_id,kind,text,evidence_kind,span_start,span_end,source_sha256,model,prompt_version,version,confidence,review_state)
    VALUES ($1,'alice',$2,'claim','Original export text.','quotation',2,23,$3,'synthetic-fixture','test-v1',1,1,'accepted')`,
    [crypto.randomUUID(), capture.id, hash],
  );
  await pool.query(
    `INSERT INTO artifacts(id,owner_id,capture_id,object_key,media_type,byte_size,sha256)
    VALUES ($1,'alice',$2,'synthetic/object','text/plain',24,$3)`,
    [crypto.randomUUID(), capture.id, hash],
  );
  await pool.query(
    `INSERT INTO processing_jobs(id,owner_id,capture_id,processor_version,status)
    VALUES ($1,'alice',$2,'synthetic-v1','completed')`,
    [crypto.randomUUID(), capture.id],
  );
  const result = JSON.parse(await exporter.snapshot("alice"));
  expect(result.schemaVersion).toBe("monolith.memory-export.v1");
  expect(result.complete).toBe(true);
  expect(result.captures).toHaveLength(1);
  expect(result.captures[0].original_text).toBe("  Original export text.\n");
  expect(result.captures[0].id).toBe(capture.id);
  expect(result.captures[0].captured_at).toContain("2026-11-07T12:00:00");
  expect(result.corrections.map((x: { text: string }) => x.text)).toEqual([
    "Interpretation one",
    "Interpretation two",
  ]);
  expect(result.memories).toHaveLength(1);
  expect(result.memories[0]).toMatchObject({
    capture_id: capture.id,
    source_sha256: hash,
    span_start: 2,
    span_end: 23,
    evidence_kind: "quotation",
    prompt_version: "test-v1",
  });
  expect(result.artifacts).toHaveLength(1);
  expect(result.processingJobs).toHaveLength(1);
  expect(result.relationships).toEqual([]);
  expect(JSON.stringify(result)).not.toContain(foreign.capture.id);
  expect(JSON.stringify(result)).not.toContain("Foreign private thought");
  expect(JSON.stringify(result)).not.toContain("owner_id");
  await lifecycle.delete("alice", capture.id);
  const deleted = JSON.parse(await exporter.snapshot("alice"));
  expect(deleted.captures).toEqual([]);
  expect(deleted.corrections).toEqual([]);
  expect(deleted.memories).toEqual([]);
  expect(deleted.artifacts).toEqual([]);
  expect(deleted.processingJobs).toEqual([]);
  expect(JSON.stringify(deleted)).not.toContain(hash);
  expect(JSON.stringify(deleted)).not.toContain("Original export text");
  expect(deleted.deletions).toHaveLength(1);
});
test("cursor batches export every record and enforce budgets before returning any document", async () => {
  for (let i = 0; i < 105; i++)
    await captures.create("alice", input("Synthetic " + i));
  expect(
    JSON.parse(await exporter.snapshot("alice", { batchSize: 7 })).captures,
  ).toHaveLength(105);
  await expect(
    exporter.snapshot("alice", { maxBytes: 100 }),
  ).rejects.toMatchObject({ name: "ExportLimitError" });
  await expect(
    exporter.snapshot("alice", { maxRows: 10 }),
  ).rejects.toMatchObject({ name: "ExportLimitError" });
  expect(JSON.parse(await exporter.snapshot("alice")).complete).toBe(true);
});
test("one repeatable-read snapshot excludes writes committed during export", async () => {
  await captures.create("alice", input("Before snapshot"));
  const blocker = await pool.connect();
  await blocker.query("BEGIN");
  await blocker.query("LOCK TABLE corrections IN ACCESS EXCLUSIVE MODE");
  let pending: Promise<string> | undefined;
  try {
    pending = exporter.snapshot("alice");
    let waiting = false;
    for (let i = 0; i < 100; i++) {
      const r = await pool.query(
        "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'DECLARE monolith_export%corrections%'",
      );
      if (r.rowCount) {
        waiting = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(waiting).toBe(true);
    await captures.create("alice", input("After snapshot"));
  } finally {
    await blocker.query("COMMIT");
    blocker.release();
  }
  const result = JSON.parse(await pending!);
  expect(
    result.captures.map((x: { original_text: string }) => x.original_text),
  ).toEqual(["Before snapshot"]);
  expect(JSON.parse(await exporter.snapshot("alice")).captures).toHaveLength(2);
});
test.each(["57014", "25P03"])(
  "maps database timeout %s to an export limit and leaves other failures unchanged",
  async (code) => {
    await captures.create("alice", input("Timeout subject"));
    // Fail the first cursor declaration on a real client, as a timeout would.
    const failing = (failure: { code: string }) =>
      ({
        async connect() {
          const client = await pool.connect();
          const query = client.query.bind(client) as (
            ...args: unknown[]
          ) => Promise<unknown>;
          (client as unknown as { query: unknown }).query = (
            ...args: unknown[]
          ) =>
            String(args[0]).startsWith("DECLARE")
              ? Promise.reject(Object.assign(new Error("db failure"), failure))
              : query(...args);
          // Pool clients are reused, so undo the patch when the client is released.
          const release = client.release.bind(client);
          client.release = (error?: boolean | Error) => {
            delete (client as unknown as { query?: unknown }).query;
            release(error);
          };
          return client;
        },
      }) as unknown as typeof pool;
    await expect(
      new ExportRepository(failing({ code })).snapshot("alice"),
    ).rejects.toMatchObject({ name: "ExportLimitError" });
    await expect(
      new ExportRepository(failing({ code: "08006" })).snapshot("alice"),
    ).rejects.toThrow("db failure");
    expect(JSON.parse(await exporter.snapshot("alice")).complete).toBe(true);
  },
);
