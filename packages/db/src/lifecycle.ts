import { lockGithub } from "./github-lock";
import { queryWithDeadline, type ReadDeadline } from "./deadline";
import type { Pool, PoolClient } from "pg";
import type {
  Correction,
  CorrectionInput,
  CorrectionHistory,
  DeletionReceipt,
} from "@monolith/contracts";
export class DeletedCaptureError extends Error {
  name = "DeletedCaptureError";
}
export class CorrectionConflictError extends Error {
  name = "CorrectionConflictError";
}
type CorrectionRow = {
  id: string;
  capture_id: string;
  version: number;
  text: string;
  created_at: Date;
  base_version: number;
  note_version: number;
};
function correction(row: CorrectionRow): Correction {
  return {
    id: row.id,
    captureId: row.capture_id,
    version: row.version,
    text: row.text,
    createdAt: row.created_at.toISOString(),
    author: "user",
    noteVersion: row.note_version,
  };
}
export async function lockSubmission(
  client: PoolClient,
  owner: string,
  key: string,
) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    owner + ":" + key,
  ]);
}
export class LifecycleRepository {
  constructor(
    private readonly pool: Pool,
    private readonly options: {
      processingVersion?: string;
      readDeadline?: ReadDeadline;
    } = {},
  ) {}
  async submissionDeleted(owner: string, key: string): Promise<boolean> {
    return Boolean(
      (
        await this.pool.query(
          "SELECT 1 FROM capture_tombstones WHERE owner_id=$1 AND idempotency_key=$2",
          [owner, key],
        )
      ).rowCount,
    );
  }
  /** Whether the owner deleted this note. Unknown and foreign IDs are not. */
  async captureDeleted(owner: string, id: string): Promise<boolean> {
    return Boolean(
      (
        await this.pool.query(
          "SELECT 1 FROM capture_tombstones WHERE owner_id=$1 AND capture_id=$2",
          [owner, id],
        )
      ).rowCount,
    );
  }
  async delete(owner: string, id: string): Promise<DeletionReceipt | null> {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await lockGithub(c, owner);
      const candidate = (
        await c.query(
          "SELECT idempotency_key FROM captures WHERE owner_id=$1 AND id=$2 UNION ALL SELECT idempotency_key FROM capture_tombstones WHERE owner_id=$1 AND capture_id=$2",
          [owner, id],
        )
      ).rows[0];
      if (!candidate) {
        await c.query("COMMIT");
        return null;
      }
      await lockSubmission(c, owner, candidate.idempotency_key);
      const original = (
        await c.query(
          "SELECT * FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",
          [owner, id],
        )
      ).rows[0];
      if (original) {
        await c.query(
          `INSERT INTO object_deletion_tasks(id,owner_id,capture_id,object_key)
      SELECT gen_random_uuid(),owner_id,capture_id,object_key FROM artifacts WHERE owner_id=$1 AND capture_id=$2
      UNION SELECT gen_random_uuid(),owner_id,id,original_ref FROM captures WHERE owner_id=$1 AND id=$2 AND original_ref IS NOT NULL
      ON CONFLICT(owner_id,capture_id,object_key) DO NOTHING`,
          [owner, id],
        );
        const pending = (
          await c.query(
            "SELECT 1 FROM object_deletion_tasks WHERE owner_id=$1 AND capture_id=$2",
            [owner, id],
          )
        ).rowCount;
        await c.query(
          "INSERT INTO capture_tombstones(owner_id,capture_id,idempotency_key,object_cleanup) VALUES ($1,$2,$3,$4)",
          [
            owner,
            id,
            original.idempotency_key,
            pending ? "pending" : "not_applicable",
          ],
        );
        await c.query("DELETE FROM captures WHERE owner_id=$1 AND id=$2", [
          owner,
          id,
        ]);
        await c.query(
          "INSERT INTO audit_events(id,owner_id,capture_id,action) VALUES ($1,$2,$3,'capture.deleted')",
          [crypto.randomUUID(), owner, id],
        );
      }
      const row = (
        await c.query(
          "SELECT * FROM capture_tombstones WHERE owner_id=$1 AND capture_id=$2",
          [owner, id],
        )
      ).rows[0];
      await c.query("COMMIT");
      return {
        captureId: row.capture_id,
        submissionKey: row.idempotency_key,
        deletedAt: row.deleted_at.toISOString(),
        activeDataDeleted: true,
        objectCleanup: row.object_cleanup,
        backups: "operator_retention",
      };
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  async correct(
    owner: string,
    id: string,
    input: CorrectionInput,
  ): Promise<Correction | null> {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await lockGithub(c, owner);
      const found = await c.query(
        "SELECT note_version FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",
        [owner, id],
      );
      if (!found.rowCount) {
        await c.query("COMMIT");
        return null;
      }
      const replay = (
        await c.query<CorrectionRow>(
          "SELECT * FROM corrections WHERE owner_id=$1 AND idempotency_key=$2",
          [owner, input.idempotencyKey],
        )
      ).rows[0];
      if (replay) {
        if (
          replay.capture_id !== id ||
          replay.text !== input.text ||
          replay.base_version !== input.expectedVersion ||
          (input.noteVersion !== undefined &&
            replay.note_version !== input.noteVersion)
        )
          throw new CorrectionConflictError();
        await c.query("COMMIT");
        return correction(replay);
      }
      const version = Number(
        (
          await c.query(
            "SELECT COALESCE(MAX(version),0) AS version FROM corrections WHERE owner_id=$1 AND capture_id=$2",
            [owner, id],
          )
        ).rows[0].version,
      );
      if (
        version !== input.expectedVersion ||
        (input.noteVersion !== undefined &&
          found.rows[0].note_version !== input.noteVersion)
      )
        throw new CorrectionConflictError();
      const row = (
        await c.query<CorrectionRow>(
          "INSERT INTO corrections(id,owner_id,capture_id,version,text,base_version,idempotency_key) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *",
          [
            crypto.randomUUID(),
            owner,
            id,
            version + 1,
            input.text,
            input.expectedVersion,
            input.idempotencyKey,
          ],
        )
      ).rows[0];
      await c.query(
        "INSERT INTO audit_events(id,owner_id,capture_id,action) VALUES ($1,$2,$3,'capture.corrected')",
        [crypto.randomUUID(), owner, id],
      );
      // The enqueue_correction_processing trigger copied the capture's latest job
      // version, which a model/version change can leave unclaimable by this API's
      // workers. Retag that just-inserted pending job with the API's current version,
      // as captures.create does. A capture that never had a job gets none here.
      if (this.options.processingVersion)
        await c.query(
          "UPDATE processing_jobs SET processor_version=$4 WHERE owner_id=$1 AND capture_id=$2 AND source_revision=$3 AND status='pending'",
          [owner, id, row.version, this.options.processingVersion],
        );
      await c.query("COMMIT");
      return correction(row);
    } catch (e) {
      await c.query("ROLLBACK");
      if ((e as { code?: string }).code === "23505")
        throw new CorrectionConflictError();
      throw e;
    } finally {
      c.release();
    }
  }
  async history(
    owner: string,
    id: string,
    before?: number,
  ): Promise<CorrectionHistory | null> {
    // One statement: existence and history are taken from the same MVCC snapshot.
    const result = await queryWithDeadline(
      this.pool,
      `SELECT c.id,c.note_version,COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.version DESC) FROM
    (SELECT * FROM corrections WHERE owner_id=$1 AND capture_id=$2 AND ($3::integer IS NULL OR version<$3) ORDER BY version DESC LIMIT 31) r),'[]'::jsonb) AS versions
    FROM captures c WHERE c.owner_id=$1 AND c.id=$2`,
      [owner, id, before ?? null],
      this.options.readDeadline,
    );
    if (!result.rowCount) return null;
    const rows = result.rows[0].versions as Array<
      Omit<CorrectionRow, "created_at"> & { created_at: string }
    >;
    const items = rows
      .slice(0, 30)
      .map((row) =>
        correction({ ...row, created_at: new Date(row.created_at) }),
      );
    return {
      noteVersion: result.rows[0].note_version,
      corrections: items,
      nextVersion: rows.length > 30 ? items.at(-1)!.version : null,
    };
  }
}
