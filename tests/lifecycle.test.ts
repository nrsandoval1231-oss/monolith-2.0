import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "@monolith/db";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
const pool = testPool();
const captures = new CaptureRepository(pool);
const lifecycle = new LifecycleRepository(pool);
const input = () => ({
  originalText: "Exact original\n  source. ",
  capturedAt: "2026-11-07T12:00:00.000Z",
  idempotencyKey: crypto.randomUUID(),
});
beforeAll(() => migrate(pool));
beforeEach(async () => {
  await pool.query("TRUNCATE users CASCADE");
});
afterAll(() => pool.end());
test("owner deletion cascades derivatives, retains content-free audit and forbids resurrection", async () => {
  const data = input();
  const { capture } = await captures.create("alice", data);
  await lifecycle.correct("alice", capture.id, {
    text: "My interpretation",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  await pool.query(
    "INSERT INTO artifacts(id,owner_id,capture_id,object_key,media_type,byte_size,sha256) VALUES ($1,'alice',$2,'future-private-object','image/png',10,'synthetic')",
    [crypto.randomUUID(), capture.id],
  );
  await pool.query(
    "INSERT INTO processing_jobs(id,owner_id,capture_id,processor_version,status) VALUES ($1,'alice',$2,'test','pending')",
    [crypto.randomUUID(), capture.id],
  );
  await pool.query(
    `INSERT INTO memories(id,owner_id,capture_id,kind,text,evidence_kind,span_start,span_end,source_sha256,model,prompt_version,version,confidence,review_state)
    VALUES ($1,'alice',$2,'idea','Synthetic derived record','inference',0,5,'synthetic','test','test',1,0.5,'unreviewed')`,
    [crypto.randomUUID(), capture.id],
  );
  const receipt = await lifecycle.delete("alice", capture.id);
  expect(receipt?.activeDataDeleted).toBe(true);
  expect(receipt?.objectCleanup).toBe("pending");
  expect(await lifecycle.delete("alice", capture.id)).toEqual(receipt);
  expect(await captures.get("alice", capture.id)).toBeNull();
  expect(await captures.list("alice", "source")).toEqual([]);
  for (const table of [
    "captures",
    "corrections",
    "artifacts",
    "processing_jobs",
    "memories",
  ])
    expect((await pool.query(`SELECT * FROM ${table}`)).rowCount).toBe(0);
  const audit = (
    await pool.query("SELECT * FROM audit_events ORDER BY created_at")
  ).rows;
  expect(audit.map((x) => x.action)).toContain("capture.deleted");
  expect(JSON.stringify(audit)).not.toContain("source.");
  expect(JSON.stringify(audit)).not.toContain("My interpretation");
  await expect(captures.create("alice", data)).rejects.toMatchObject({
    name: "DeletedCaptureError",
  });
  await expect(
    captures.create("alice", { ...data, originalText: "Changed retry" }),
  ).rejects.toMatchObject({ name: "DeletedCaptureError" });
});
test("foreign and unknown deletion/history/correction disclose no existence", async () => {
  const { capture } = await captures.create("alice", input());
  expect(await lifecycle.delete("bob", capture.id)).toBeNull();
  expect(await lifecycle.delete("alice", crypto.randomUUID())).toBeNull();
  expect(await lifecycle.history("bob", capture.id)).toBeNull();
  expect(
    await lifecycle.correct("bob", capture.id, {
      text: "intrusion",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toBeNull();
  expect(await captures.get("alice", capture.id)).not.toBeNull();
});
test("corrections append versioned history, retry safely, reject stale writes and preserve original", async () => {
  const { capture } = await captures.create("alice", input());
  const change = {
    text: "First personal interpretation",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  };
  const first = await lifecycle.correct("alice", capture.id, change);
  expect(first?.version).toBe(1);
  expect(first?.createdAt).toBeTruthy();
  expect(await lifecycle.correct("alice", capture.id, change)).toEqual(first);
  await expect(
    lifecycle.correct("alice", capture.id, {
      ...change,
      text: "Changed payload",
    }),
  ).rejects.toMatchObject({ name: "CorrectionConflictError" });
  await expect(
    lifecycle.correct("alice", capture.id, {
      ...change,
      idempotencyKey: crypto.randomUUID(),
    }),
  ).rejects.toMatchObject({ name: "CorrectionConflictError" });
  await lifecycle.correct("alice", capture.id, {
    text: "Revised",
    expectedVersion: 1,
    idempotencyKey: crypto.randomUUID(),
  });
  const history = await lifecycle.history("alice", capture.id);
  expect(history?.corrections.map((x) => x.text)).toEqual([
    "Revised",
    "First personal interpretation",
  ]);
  expect(await captures.get("alice", capture.id)).toEqual(capture);
  await expect(
    pool.query("UPDATE corrections SET text='overwrite' WHERE capture_id=$1", [
      capture.id,
    ]),
  ).rejects.toThrow();
});
test("simultaneous delete and capture replay never recreate deleted content", async () => {
  const data = input();
  const { capture } = await captures.create("alice", data);
  const results = await Promise.allSettled([
    lifecycle.delete("alice", capture.id),
    captures.create("alice", data),
    lifecycle.delete("alice", capture.id),
  ]);
  expect(results[0].status).toBe("fulfilled");
  expect(results[2].status).toBe("fulfilled");
  expect(await captures.get("alice", capture.id)).toBeNull();
  await expect(captures.create("alice", data)).rejects.toMatchObject({
    name: "DeletedCaptureError",
  });
  expect(
    (
      await pool.query(
        "SELECT * FROM audit_events WHERE action='capture.deleted'",
      )
    ).rowCount,
  ).toBe(1);
});
test("concurrent correction and deletion leave no active versions", async () => {
  const { capture } = await captures.create("alice", input());
  await Promise.allSettled([
    lifecycle.correct("alice", capture.id, {
      text: "Transient note",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    }),
    lifecycle.delete("alice", capture.id),
  ]);
  expect(await lifecycle.history("alice", capture.id)).toBeNull();
  expect((await pool.query("SELECT * FROM corrections")).rowCount).toBe(0);
});

test("failed deletion rolls back source, tombstone, tasks and audit together", async () => {
  const data = input();
  const { capture } = await captures.create("alice", data);
  await pool.query(
    `CREATE FUNCTION fail_delete_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='capture.deleted' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$`,
  );
  await pool.query(
    "CREATE TRIGGER fail_delete_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION fail_delete_audit()",
  );
  try {
    await expect(lifecycle.delete("alice", capture.id)).rejects.toThrow(
      "synthetic failure",
    );
    expect(await captures.get("alice", capture.id)).toEqual(capture);
    expect(
      (await pool.query("SELECT * FROM capture_tombstones")).rowCount,
    ).toBe(0);
    expect(
      (await pool.query("SELECT * FROM object_deletion_tasks")).rowCount,
    ).toBe(0);
  } finally {
    await pool.query("DROP TRIGGER fail_delete_audit ON audit_events");
    await pool.query("DROP FUNCTION fail_delete_audit()");
  }
  await lifecycle.delete("alice", capture.id);
  expect((await captures.create("bob", data)).created).toBe(true);
});

test("history pagination preserves every correction version", async () => {
  const { capture } = await captures.create("alice", input());
  for (let version = 0; version < 33; version++)
    await lifecycle.correct("alice", capture.id, {
      text: "Version " + (version + 1),
      expectedVersion: version,
      idempotencyKey: crypto.randomUUID(),
    });
  const first = await lifecycle.history("alice", capture.id);
  expect(first?.corrections).toHaveLength(30);
  const second = await lifecycle.history(
    "alice",
    capture.id,
    first!.nextVersion!,
  );
  expect(second?.corrections.map((x) => x.version)).toEqual([3, 2, 1]);
});
