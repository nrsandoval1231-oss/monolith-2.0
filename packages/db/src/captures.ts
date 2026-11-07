import type { Pool } from "pg";
import type { Capture, CreateCapture } from "@monolith/contracts";
import { enqueueJob } from "./jobs";
import { DeletedCaptureError, lockSubmission } from "./lifecycle";
export class ConflictError extends Error {}
type CaptureRow = {
  id: string;
  state: Capture["state"];
  original_text: string;
  captured_at: Date;
  created_at: Date;
};
function fromRow(row: CaptureRow): Capture {
  return {
    id: row.id,
    type: "text",
    originalText: row.original_text,
    capturedAt: row.captured_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    source: "web",
    state: row.state,
  };
}
export class CaptureRepository {
  constructor(
    readonly pool: Pool,
    readonly options: { processingVersion?: string } = {},
  ) {}
  async create(
    owner: string,
    input: CreateCapture,
  ): Promise<{ capture: Capture; created: boolean }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "INSERT INTO users(id) VALUES ($1) ON CONFLICT DO NOTHING",
        [owner],
      );
      await lockSubmission(client, owner, input.idempotencyKey);
      if (
        (
          await client.query(
            "SELECT 1 FROM capture_tombstones WHERE owner_id=$1 AND idempotency_key=$2",
            [owner, input.idempotencyKey],
          )
        ).rowCount
      )
        throw new DeletedCaptureError();
      const inserted = await client.query<CaptureRow>(
        `INSERT INTO captures(id,owner_id,type,original_text,captured_at,idempotency_key)
        VALUES ($1,$2,'text',$3,$4,$5) ON CONFLICT (owner_id,idempotency_key) DO NOTHING RETURNING *`,
        [
          crypto.randomUUID(),
          owner,
          input.originalText,
          input.capturedAt,
          input.idempotencyKey,
        ],
      );
      const row =
        inserted.rows[0] ??
        (
          await client.query<CaptureRow>(
            "SELECT * FROM captures WHERE owner_id=$1 AND idempotency_key=$2",
            [owner, input.idempotencyKey],
          )
        ).rows[0];
      if (
        row.original_text !== input.originalText ||
        row.captured_at.getTime() !== new Date(input.capturedAt).getTime()
      )
        throw new ConflictError("Idempotency key already used");
      if (inserted.rowCount)
        await client.query(
          "INSERT INTO audit_events(id,owner_id,capture_id,action) VALUES ($1,$2,$3,$4)",
          [crypto.randomUUID(), owner, row.id, "capture.created"],
        );
      if (inserted.rowCount && this.options.processingVersion)
        await enqueueJob(client, owner, row.id, this.options.processingVersion);
      if (inserted.rowCount && this.options.processingVersion)
        row.state = "queued";
      await client.query("COMMIT");
      return { capture: fromRow(row), created: Boolean(inserted.rowCount) };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  async get(owner: string, id: string): Promise<Capture | null> {
    const result = await this.pool.query<CaptureRow>(
      "SELECT * FROM captures WHERE owner_id=$1 AND id=$2",
      [owner, id],
    );
    return result.rows[0] ? fromRow(result.rows[0]) : null;
  }
  async list(
    owner: string,
    query: string,
    cursor?: { createdAt: string; id: string },
  ): Promise<Capture[]> {
    // Literal substring matching, never semantic recall; escape LIKE metacharacters.
    const pattern = "%" + query.replace(/[\\%_]/g, "\\$&") + "%";
    const result = await this.pool.query<CaptureRow>(
      `SELECT * FROM captures WHERE owner_id=$1 AND original_text ILIKE $2
      AND ($3::timestamptz IS NULL OR (created_at,id) < ($3::timestamptz,$4::uuid))
      ORDER BY created_at DESC, id DESC LIMIT 31`,
      [owner, pattern, cursor?.createdAt ?? null, cursor?.id ?? null],
    );
    return result.rows.map(fromRow);
  }
}
