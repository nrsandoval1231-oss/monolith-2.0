import { testPool, testDatabaseUrl } from "./db";
import { beforeAll, afterAll, beforeEach, expect, test } from "vitest";
import { Pool } from "pg";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository, ConflictError } from "../packages/db/src/captures";

const url = testDatabaseUrl;
const pool = testPool();
const repo = new CaptureRepository(pool);
const input = {
  originalText: "  A thought\nwith its original spacing.  ",
  capturedAt: "2026-11-07T12:00:00.000Z",
  idempotencyKey: "11111111-1111-4111-8111-111111111111",
};
beforeAll(async () => {
  await migrate(pool);
});
beforeEach(async () => {
  await pool.query("TRUNCATE users CASCADE");
});
afterAll(async () => {
  await pool.end();
});
test("preserves exact original and timestamps across a new database connection", async () => {
  const saved = await repo.create("alice", input);
  const second = new Pool({ connectionString: url });
  try {
    expect(
      await new CaptureRepository(second).get("alice", saved.capture.id),
    ).toEqual(saved.capture);
    expect(saved.capture.originalText).toBe(input.originalText);
    expect(saved.capture.capturedAt).toBe(input.capturedAt);
    expect(saved.capture.state).toBe("stored");
    expect(saved.capture.createdAt).toBeTruthy();
  } finally {
    await second.end();
  }
});
test("concurrent duplicate submissions persist exactly one capture and one audit event", async () => {
  const saved = await Promise.all(
    Array.from({ length: 8 }, () => repo.create("alice", input)),
  );
  expect(new Set(saved.map((x) => x.capture.id)).size).toBe(1);
  expect(saved.filter((x) => x.created)).toHaveLength(1);
  expect(await repo.list("alice", "")).toHaveLength(1);
  expect((await pool.query("SELECT * FROM audit_events")).rowCount).toBe(1);
});
test("rejects reuse of a key for different text or timestamp", async () => {
  await repo.create("alice", input);
  await expect(
    repo.create("alice", { ...input, originalText: "changed" }),
  ).rejects.toBeInstanceOf(ConflictError);
  await expect(
    repo.create("alice", { ...input, capturedAt: "2026-11-06T12:00:00.000Z" }),
  ).rejects.toBeInstanceOf(ConflictError);
});
test("isolates detail, lists, search and idempotency keys by owner", async () => {
  const a = await repo.create("alice", input);
  const b = await repo.create("bob", input);
  expect(a.capture.id).not.toBe(b.capture.id);
  expect(await repo.get("bob", a.capture.id)).toBeNull();
  expect(await repo.list("stranger", "thought")).toEqual([]);
  expect(await repo.list("alice", "THOUGHT")).toHaveLength(1);
  expect(await repo.list("alice", "%")).toHaveLength(0);
});
test("database rejects mutations to originals", async () => {
  const saved = await repo.create("alice", input);
  await expect(
    pool.query("UPDATE captures SET original_text=$1 WHERE id=$2", [
      "changed",
      saved.capture.id,
    ]),
  ).rejects.toThrow();
  expect((await repo.get("alice", saved.capture.id))?.originalText).toBe(
    input.originalText,
  );
});
test("an audit write failure rolls back the capture and idempotency reservation", async () => {
  await pool.query(
    `CREATE FUNCTION fail_test_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test audit failure'; END $$`,
  );
  await pool.query(
    "CREATE TRIGGER fail_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION fail_test_audit()",
  );
  try {
    await expect(repo.create("alice", input)).rejects.toThrow(
      "test audit failure",
    );
    expect(await repo.list("alice", "")).toEqual([]);
  } finally {
    await pool.query("DROP TRIGGER fail_audit ON audit_events");
    await pool.query("DROP FUNCTION fail_test_audit()");
  }
  expect((await repo.create("alice", input)).created).toBe(true);
});
test("derived data cannot cite a capture owned by another user", async () => {
  const saved = await repo.create("alice", input);
  await pool.query("INSERT INTO users(id) VALUES ('bob')");
  await expect(
    pool.query(
      `INSERT INTO processing_jobs(id,owner_id,capture_id,processor_version,status)
    VALUES ($1,'bob',$2,'test','pending')`,
      [crypto.randomUUID(), saved.capture.id],
    ),
  ).rejects.toThrow();
  expect((await pool.query("SELECT * FROM memories")).rowCount).toBe(0);
  expect((await pool.query("SELECT * FROM processing_jobs")).rowCount).toBe(0);
});
