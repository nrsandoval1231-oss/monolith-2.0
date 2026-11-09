import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import type { Pool } from "pg";
import { readFile } from "node:fs/promises";
import { migrate } from "../packages/db/src/migrate";
import { RecallRepository } from "../packages/db/src/recall";
import { ProcessingRepository } from "../packages/db/src/processing";
import { seedRetrieval } from "./retrieval-fixtures";
import { testPool } from "./db";
const pool = testPool();
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("carrying a claim uses capture-lock commit order even when an earlier transaction starts first", async () => {
  const { owner, model, captures } = await seedRetrieval(pool);
  const repo = new RecallRepository(pool, model);
  const original = (await repo.detail(owner, captures[0]!.id))!.current[0]!;
  // Two current candidates can quote the identical claim. They have separate
  // version-0 review inputs, so both direct decisions are valid.
  const columns = (
    await pool.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='memories' AND is_generated='NEVER' ORDER BY ordinal_position",
    )
  ).rows.map((row) => row.column_name as string);
  const cloneId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO memories(${columns.map((column) => '"' + column + '"').join(",")}) SELECT ${columns.map((column) => (column === "id" ? "$2::uuid" : column === "candidate_key" ? "$2::text" : `m."${column}"`)).join(",")} FROM memories m WHERE m.id=$1`,
    [original.id, cloneId],
  );
  const paused = deferred(),
    resume = deferred();
  // Real transaction A starts first, then pauses before the capture lock. B can
  // acquire that lock and commit; A subsequently locks and commits last.
  const delayedPool = {
    connect: async () => {
      const client = await pool.connect();
      return {
        query: async (sql: string, values?: unknown[]) => {
          const result = await client.query(sql, values);
          if (sql === "BEGIN") {
            paused.resolve();
            await resume.promise;
          }
          return result;
        },
        release: () => client.release(),
      };
    },
  } as unknown as Pool;
  const decisionA = new RecallRepository(delayedPool, model).review(
    owner,
    original.id,
    {
      decision: "rejected",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    },
  );
  try {
    await paused.promise;
    await repo.review(owner, cloneId, {
      decision: "accepted",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    });
  } finally {
    resume.resolve();
  }
  await decisionA;
  const orderProof = (
    await pool.query(
      `SELECT a.created_at < b.created_at AS started_first,
    a.review_order > b.review_order AS reviewed_last
    FROM memory_reviews a CROSS JOIN memory_reviews b
    WHERE a.memory_id=$1 AND b.memory_id=$2`,
      [original.id, cloneId],
    )
  ).rows[0];
  expect(orderProof).toEqual({ started_first: true, reviewed_last: true });
  const processor = new ProcessingRepository(pool, model);
  await processor.enqueue(owner, captures[0]!.id, crypto.randomUUID());
  await processor.runBatch(owner, 10);
  const current = (await repo.detail(owner, captures[0]!.id))!.current;
  expect(current.length).toBeGreaterThan(0);
  expect(current.every((memory) => memory.reviewState === "rejected")).toBe(
    true,
  );
});

test("review order has no implicit default and legacy migration preserves contents and immutability", async () => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Isolated transactional schema exercises the actual migration on legacy rows
    // without touching the shared suite schema or its migration ledger.
    await client.query("CREATE SCHEMA review_order_legacy_test");
    await client.query("SET LOCAL search_path=review_order_legacy_test,public");
    await client.query(`CREATE TABLE memories(id uuid,owner_id text,capture_id uuid);
      CREATE TABLE memory_reviews(id uuid,owner_id text,memory_id uuid,version integer,decision text,created_at timestamptz);
      CREATE FUNCTION immutable_memory_review() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'memory reviews are immutable'; END $$;
      CREATE TRIGGER memory_review_immutable BEFORE UPDATE ON memory_reviews FOR EACH ROW EXECUTE FUNCTION immutable_memory_review();`);
    const capture = crypto.randomUUID(),
      memory = crypto.randomUUID();
    await client.query("INSERT INTO memories VALUES($1,$2,$3)", [
      memory,
      "owner",
      capture,
    ]);
    await client.query(
      "INSERT INTO memory_reviews VALUES($1,'owner',$2,1,'accepted','2026-01-01'),($3,'owner',$2,2,'rejected','2026-01-02')",
      [crypto.randomUUID(), memory, crypto.randomUUID()],
    );
    const before = (
      await client.query("SELECT * FROM memory_reviews ORDER BY version")
    ).rows;
    const migration = await readFile(
      new URL(
        "../packages/db/migrations/007_capture_review_order.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await client.query(migration);
    const after = (
      await client.query("SELECT * FROM memory_reviews ORDER BY version")
    ).rows;
    expect(after.map(({ review_order, ...row }) => row)).toEqual(before);
    expect(after.map((row) => row.review_order)).toEqual(["1", "2"]);
    await client.query("SAVEPOINT invalid_update");
    await expect(
      client.query("UPDATE memory_reviews SET decision='accepted'"),
    ).rejects.toThrow("memory reviews are immutable");
    await client.query("ROLLBACK TO SAVEPOINT invalid_update");
    await client.query("SAVEPOINT missing_order");
    await expect(
      client.query(
        "INSERT INTO memory_reviews(id,owner_id,memory_id,version,decision,created_at) VALUES($1,'owner',$2,3,'accepted',now())",
        [crypto.randomUUID(), memory],
      ),
    ).rejects.toMatchObject({ code: "23502" });
    await client.query("ROLLBACK TO SAVEPOINT missing_order");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});
