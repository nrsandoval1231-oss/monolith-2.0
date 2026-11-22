import type { Pool } from "pg";
import { LifecycleRepository } from "../../packages/db/src/lifecycle";

/** Content-free deletion record taken from the LIVE database: the only memory of what was deleted since a snapshot. */
export interface Tombstone {
  owner_id: string;
  capture_id: string;
  idempotency_key: string;
  object_cleanup: unknown;
  deleted_at: Date;
}
export interface PendingTask {
  owner_id: string;
  capture_id: string;
  object_key: string;
}
export interface DeletionRecord {
  tombstones: Tombstone[];
  pending: PendingTask[];
}

export async function readDeletionRecord(
  live: Pick<Pool, "query">,
): Promise<DeletionRecord> {
  const tombstones = (
    await live.query<Tombstone>(
      "SELECT owner_id,capture_id,idempotency_key,object_cleanup,deleted_at FROM capture_tombstones ORDER BY deleted_at",
    )
  ).rows;
  const pending = (
    await live.query<PendingTask>(
      "SELECT owner_id,capture_id,object_key FROM object_deletion_tasks WHERE status='pending'",
    )
  ).rows;
  return { tombstones, pending };
}

/**
 * Manual post-restore reconciliation from docs/DATA_LIFECYCLE.md, through the application delete path:
 * delete every capture matching a kept row's capture_id OR (owner_id, idempotency_key), then make the tombstone
 * carry the original capture id and deleted_at, and restore pending object tasks. Run on the scratch copy only,
 * before it can take any write.
 */
export async function reapplyDeletions(
  restored: Pool,
  record: DeletionRecord,
): Promise<void> {
  const lifecycle = new LifecycleRepository(restored);
  for (const row of record.tombstones) {
    await restored.query(
      "INSERT INTO users(id) VALUES($1) ON CONFLICT DO NOTHING",
      [row.owner_id],
    );
    const ids = (
      await restored.query(
        "SELECT id FROM captures WHERE owner_id=$1 AND (id=$2 OR idempotency_key=$3)",
        [row.owner_id, row.capture_id, row.idempotency_key],
      )
    ).rows;
    for (const { id } of ids) await lifecycle.delete(row.owner_id, id);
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
  for (const task of record.pending)
    await restored.query(
      "INSERT INTO object_deletion_tasks(id,owner_id,capture_id,object_key) VALUES(gen_random_uuid(),$1,$2,$3) ON CONFLICT DO NOTHING",
      [task.owner_id, task.capture_id, task.object_key],
    );
}

/** Verify before exposure: nothing deleted since the backup survives, and every tombstone is present and original. */
export async function verifyDeletions(
  restored: Pool,
  record: DeletionRecord,
): Promise<Array<{ check: string; pass: boolean; detail: string }>> {
  const owners = record.tombstones.map((t) => t.owner_id);
  const ids = record.tombstones.map((t) => t.capture_id);
  const keys = record.tombstones.map((t) => t.idempotency_key);
  const survivors = (
    await restored.query(
      `SELECT count(*)::int n FROM captures c JOIN unnest($1::text[],$2::uuid[],$3::uuid[]) k(o,id,key)
         ON c.owner_id=k.o AND (c.id=k.id OR c.idempotency_key=k.key)`,
      [owners, ids, keys],
    )
  ).rows[0].n as number;
  const derived = (
    await restored.query(
      `SELECT (SELECT count(*)::int FROM memories WHERE capture_id=ANY($1::uuid[]))
            + (SELECT count(*)::int FROM processing_jobs WHERE capture_id=ANY($1::uuid[])) n`,
      [ids],
    )
  ).rows[0].n as number;
  const present = (
    await restored.query(
      `SELECT count(*)::int n FROM capture_tombstones t JOIN unnest($1::text[],$2::uuid[],$3::timestamptz[]) k(o,id,at)
         ON t.owner_id=k.o AND t.capture_id=k.id AND t.deleted_at=k.at`,
      [owners, ids, record.tombstones.map((t) => t.deleted_at)],
    )
  ).rows[0].n as number;
  return [
    {
      check:
        "no capture deleted in the live database survives in the restored copy (by id or idempotency key)",
      pass: survivors === 0,
      detail: `${survivors} survivors of ${record.tombstones.length} tombstones`,
    },
    {
      check: "no memories or jobs remain for any deleted capture",
      pass: derived === 0,
      detail: `${derived} derived rows`,
    },
    {
      check:
        "every live tombstone is present with its original capture id and deleted_at",
      pass: present === record.tombstones.length,
      detail: `${present}/${record.tombstones.length}`,
    },
  ];
}
