import { githubEvidenceSql, githubEligibleSql } from "./github-sql";
import { withReadDeadline, type ReadDeadline } from "./deadline";
import type { Pool, PoolClient } from "pg";
import type { Capture, CreateCapture } from "@monolith/contracts";
import { enqueueJob } from "./jobs";
import { DeletedCaptureError, lockSubmission } from "./lifecycle";
export class ConflictError extends Error {}
type CaptureRow = {
  id: string;
  state: Capture["state"];
  source: Capture["source"];
  github?: Capture["github"];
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
    source: row.source,
    ...(row.github ? { github: row.github } : {}),
    state: row.state,
  };
}
export class CaptureRepository {
  constructor(
    readonly pool: Pool,
    readonly options: {
      processingVersion?: string;
      readDeadline?: ReadDeadline;
    } = {},
  ) {}
  async create(
    owner: string,
    input: CreateCapture,
  ): Promise<{ capture: Capture; created: boolean }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await createCaptureInTransaction(
        client,
        owner,
        input,
        this.options.processingVersion,
      );
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  async get(owner: string, id: string): Promise<Capture | null> {
    // Bounded by a server-side deadline: opening a source must fail fast, never hang.
    const result = await withReadDeadline(
      this.pool,
      (c) =>
        c.query<CaptureRow>(
          `SELECT c.*,${githubEvidenceSql} AS github FROM captures c CROSS JOIN LATERAL (SELECT c.owner_id,c.id AS capture_id) m WHERE c.owner_id=$1 AND c.id=$2`,
          [owner, id],
        ),
      this.options.readDeadline,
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
      `SELECT c.*,${githubEvidenceSql} AS github FROM captures c CROSS JOIN LATERAL (SELECT c.owner_id,c.id AS capture_id) m WHERE c.owner_id=$1 AND c.original_text ILIKE $2 AND ${githubEligibleSql}
      AND ($3::timestamptz IS NULL OR (c.created_at,c.id) < ($3::timestamptz,$4::uuid))
      ORDER BY c.created_at DESC, c.id DESC LIMIT 31`,
      [owner, pattern, cursor?.createdAt ?? null, cursor?.id ?? null],
    );
    return result.rows.map(fromRow);
  }
}

/** Shared transactional insertion used by the native adapter; public web inputs cannot set source. */
export async function createCaptureInTransaction(
  client: PoolClient,
  owner: string,
  input: CreateCapture,
  processingVersion?: string,
  source: Capture["source"] = "web",
) {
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
    `INSERT INTO captures(id,owner_id,type,original_text,captured_at,idempotency_key,source)
        VALUES ($1,$2,'text',$3,$4,$5,$6) ON CONFLICT (owner_id,idempotency_key) DO NOTHING RETURNING *`,
    [
      crypto.randomUUID(),
      owner,
      input.originalText,
      input.capturedAt,
      input.idempotencyKey,
      source,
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
  if (inserted.rowCount && processingVersion)
    await enqueueJob(client, owner, row.id, processingVersion);
  if (inserted.rowCount && processingVersion) row.state = "queued";

  return { capture: fromRow(row), created: Boolean(inserted.rowCount) };
}
