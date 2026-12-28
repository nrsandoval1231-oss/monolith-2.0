/**
 * Deletion reconciliation for a restored database (docs/DATA_LIFECYCLE.md, "Backups").
 *
 * A backup knows nothing about captures deleted after it was taken. The live database's
 * `capture_tombstones` and pending `object_deletion_tasks` are the only record of those deletions
 * (there is no journal), so a restore is not safe to use until this has run against it.
 *
 * Shared by `restore.ts` (the real restore) and `tests/restore-drill.ts` (the drill), so the drill
 * exercises the code that ships. Lists hold metadata only: no capture text, no embeddings.
 */
import type { Pool } from "pg";
import { LifecycleRepository } from "../../packages/db/src/lifecycle";

export interface TombstoneRow {
  owner_id: string;
  capture_id: string;
  idempotency_key: string;
  object_cleanup: "pending" | "not_applicable";
  deleted_at: string;
}
export interface ObjectTaskRow {
  owner_id: string;
  capture_id: string;
  object_key: string;
}
/** Operator-kept deletion record. JSON-serializable and content-free. */
export interface TombstoneList {
  format: "monolith-tombstones-v1";
  exportedAt: string;
  tombstones: TombstoneRow[];
  pendingObjectTasks: ObjectTaskRow[];
}

/**
 * Read the deletion record from a database. Read-only: SELECT on two metadata tables.
 *
 * Both tables are read in ONE repeatable-read transaction, so the record is a single consistent snapshot, and
 * `exportedAt` is the database's transaction start time, which is never later than the snapshot. A deletion that
 * committed after the snapshot cannot hide behind a timestamp that claims to be newer than it.
 */
export async function readTombstoneList(pool: Pool): Promise<TombstoneList> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const started = (await client.query("SELECT transaction_timestamp() AS t"))
      .rows[0].t as Date;
    const t = await client.query(
      "SELECT owner_id,capture_id,idempotency_key,object_cleanup,deleted_at FROM capture_tombstones ORDER BY deleted_at,capture_id",
    );
    const o = await client.query(
      "SELECT owner_id,capture_id,object_key FROM object_deletion_tasks WHERE status='pending' ORDER BY created_at,id",
    );
    await client.query("COMMIT");
    return {
      format: "monolith-tombstones-v1",
      exportedAt: started.toISOString(),
      tombstones: t.rows.map((r) => ({
        ...r,
        deleted_at: (r.deleted_at as Date).toISOString(),
      })),
      pendingObjectTasks: o.rows,
    };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

/** Validate an operator-supplied file before it is allowed to delete anything. */
export function parseTombstoneList(raw: unknown): TombstoneList {
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const list = raw as TombstoneList;
  const bad = () => new Error("Invalid tombstone list");
  if (
    !list ||
    list.format !== "monolith-tombstones-v1" ||
    !Array.isArray(list.tombstones) ||
    !Array.isArray(list.pendingObjectTasks) ||
    typeof list.exportedAt !== "string" ||
    !Number.isFinite(Date.parse(list.exportedAt))
  )
    throw bad();
  for (const t of list.tombstones)
    if (
      typeof t.owner_id !== "string" ||
      !t.owner_id ||
      !uuid.test(t.capture_id) ||
      !uuid.test(t.idempotency_key) ||
      !["pending", "not_applicable"].includes(t.object_cleanup) ||
      Number.isNaN(Date.parse(t.deleted_at))
    )
      throw bad();
  for (const o of list.pendingObjectTasks)
    if (
      typeof o.owner_id !== "string" ||
      !uuid.test(o.capture_id) ||
      typeof o.object_key !== "string" ||
      !o.object_key
    )
      throw bad();
  return list;
}

/**
 * Re-apply every recorded deletion to the restored copy. Idempotent. Run it before the restored
 * database takes any write and before any application can reach it: a stale offline retry creates a
 * NEW capture id under the same idempotency key, so deleting by id alone would miss it.
 */
export async function reconcile(restored: Pool, list: TombstoneList) {
  const lifecycle = new LifecycleRepository(restored);
  let deletedCaptures = 0;
  for (const row of list.tombstones) {
    await restored.query(
      "INSERT INTO users(id) VALUES($1) ON CONFLICT DO NOTHING",
      [row.owner_id],
    );
    // By id OR by (owner, idempotency key): catches a stale retry written under a new id.
    const ids = (
      await restored.query(
        "SELECT id FROM captures WHERE owner_id=$1 AND (id=$2 OR idempotency_key=$3)",
        [row.owner_id, row.capture_id, row.idempotency_key],
      )
    ).rows;
    // The application delete path writes object tasks and the audit event and cascades every
    // derived row (memories, embeddings, relationships, reviews, jobs); a raw DELETE would not.
    for (const { id } of ids) {
      await lifecycle.delete(row.owner_id, id);
      deletedCaptures++;
    }
    // The delete path stamps the tombstone with the deleted row's id and the current time; put back
    // the original capture id and deleted_at, then make sure a tombstone exists at all.
    await restored.query(
      "UPDATE capture_tombstones SET capture_id=$2 WHERE owner_id=$1 AND idempotency_key=$3 AND capture_id<>$2 AND NOT EXISTS(SELECT 1 FROM capture_tombstones WHERE owner_id=$1 AND capture_id=$2)",
      [row.owner_id, row.capture_id, row.idempotency_key],
    );
    await restored.query(
      "INSERT INTO capture_tombstones(owner_id,capture_id,idempotency_key,object_cleanup,deleted_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
      [
        row.owner_id,
        row.capture_id,
        row.idempotency_key,
        row.object_cleanup,
        row.deleted_at,
      ],
    );
    await restored.query(
      "UPDATE capture_tombstones SET deleted_at=$3 WHERE owner_id=$1 AND capture_id=$2",
      [row.owner_id, row.capture_id, row.deleted_at],
    );
  }
  for (const task of list.pendingObjectTasks)
    await restored.query(
      "INSERT INTO object_deletion_tasks(id,owner_id,capture_id,object_key) VALUES(gen_random_uuid(),$1,$2,$3) ON CONFLICT DO NOTHING",
      [task.owner_id, task.capture_id, task.object_key],
    );
  return {
    tombstones: list.tombstones.length,
    deletedCaptures,
    objectTasks: list.pendingObjectTasks.length,
  };
}

/** Check the restored copy against the list. Returns problems; empty means safe to expose. Content-free. */
export async function verifyReconciled(
  restored: Pool,
  list: TombstoneList,
): Promise<string[]> {
  const problems: string[] = [];
  const owners = list.tombstones.map((t) => t.owner_id);
  const ids = list.tombstones.map((t) => t.capture_id);
  const keys = list.tombstones.map((t) => t.idempotency_key);
  const one = async (sql: string, params: unknown[]) =>
    (await restored.query(sql, params)).rows[0].n as number;
  const alive = await one(
    "SELECT count(*)::int n FROM captures c JOIN unnest($1::text[],$2::uuid[],$3::uuid[]) k(o,id,key) ON c.owner_id=k.o AND (c.id=k.id OR c.idempotency_key=k.key)",
    [owners, ids, keys],
  );
  if (alive) problems.push(`${alive} deleted capture(s) still present`);
  const derived = await one(
    `SELECT ((SELECT count(*) FROM memories m JOIN unnest($1::text[],$2::uuid[]) k(o,id) ON m.owner_id=k.o AND m.capture_id=k.id)
          + (SELECT count(*) FROM processing_jobs j JOIN unnest($1::text[],$2::uuid[]) k(o,id) ON j.owner_id=k.o AND j.capture_id=k.id)
          + (SELECT count(*) FROM memory_embeddings e JOIN memories m ON m.owner_id=e.owner_id AND m.id=e.memory_id JOIN unnest($1::text[],$2::uuid[]) k(o,id) ON m.owner_id=k.o AND m.capture_id=k.id))::int AS n`,
    [owners, ids],
  );
  // A backup taken before the note index existed has no such table.
  const indexed = (
    await restored.query(
      "SELECT to_regclass('note_passages') IS NOT NULL AS present",
    )
  ).rows[0].present
    ? await one(
        "SELECT count(*)::int n FROM note_passages p JOIN unnest($1::text[],$2::uuid[]) k(o,id) ON p.owner_id=k.o AND p.capture_id=k.id",
        [owners, ids],
      )
    : 0;
  if (derived || indexed)
    problems.push("derived rows remain for a deleted capture");
  const present = await one(
    "SELECT count(*)::int n FROM capture_tombstones t JOIN unnest($1::text[],$2::uuid[],$3::uuid[]) k(o,id,key) ON t.owner_id=k.o AND t.capture_id=k.id AND t.idempotency_key=k.key",
    [owners, ids, keys],
  );
  if (present !== list.tombstones.length)
    problems.push(
      `${list.tombstones.length - present} tombstone(s) missing or altered`,
    );
  return problems;
}
