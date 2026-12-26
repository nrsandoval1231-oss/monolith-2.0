import type { Pool, PoolClient, QueryResultRow } from "pg";
import { withReadDeadline } from "./deadline";
import { readEvidence, type LinkRow } from "./note-relationships";
export class ExportLimitError extends Error {
  name = "ExportLimitError";
}
interface Limits {
  maxBytes?: number;
  maxRows?: number;
  batchSize?: number;
}
export const markdownExportMaxBytes = 8 * 1024 * 1024;

interface MarkdownNote {
  id: string;
  title: string | null;
  captured_at: Date;
  saved_at: Date;
  note_version: number;
  text: string;
}

interface MarkdownConnection {
  from: string;
  to: string;
  status: "suggested" | "accepted";
}

export interface MarkdownSnapshot {
  notes: MarkdownNote[];
  connections: MarkdownConnection[];
}

const markdownNotesSql = `SELECT c.id,c.note_version,c.captured_at,
    coalesce(o.title,g.title) AS title,
    coalesce(r.created_at,c.created_at) AS saved_at,
    CASE WHEN c.note_version=0 THEN c.original_text ELSE r.text END AS text
  FROM captures c
  LEFT JOIN note_revisions r ON (r.owner_id,r.capture_id,r.version)=(c.owner_id,c.id,c.note_version)
  LEFT JOIN current_note_organization g ON (g.owner_id,g.capture_id)=(c.owner_id,c.id)
  LEFT JOIN note_organization_overrides o ON (o.owner_id,o.capture_id)=(c.owner_id,c.id)
  WHERE c.owner_id=$1 AND c.type='text' AND c.source='web'
  ORDER BY c.captured_at DESC,c.id`;

async function* exportBatches<Row extends QueryResultRow>(
  client: PoolClient,
  owner: string,
  sql: string,
  batch: number,
) {
  await client.query("DECLARE monolith_export NO SCROLL CURSOR FOR " + sql, [
    owner,
  ]);
  while (true) {
    const { rows } = await client.query<Row>(
      `FETCH FORWARD ${batch} FROM monolith_export`,
    );
    if (!rows.length) break;
    yield rows;
  }
  await client.query("CLOSE monolith_export");
}
const sections = [
  [
    "githubConnections",
    "SELECT to_jsonb(t)-'owner_id' AS data FROM github_connections t WHERE owner_id=$1 ORDER BY installation_id",
  ],
  [
    "githubRepositories",
    "SELECT to_jsonb(t)-'owner_id' AS data FROM github_repositories t WHERE owner_id=$1 ORDER BY repository_id",
  ],
  [
    "githubDocuments",
    "SELECT to_jsonb(t)-'owner_id' AS data FROM github_documents t WHERE owner_id=$1 ORDER BY repository_id,path",
  ],
  [
    "githubVersions",
    "SELECT to_jsonb(t)-'owner_id' AS data FROM github_versions t WHERE owner_id=$1 ORDER BY id",
  ],
  [
    "githubObservations",
    "SELECT to_jsonb(t)-'owner_id' AS data FROM github_observations t WHERE owner_id=$1 ORDER BY id",
  ],
  [
    "githubSyncRuns",
    "SELECT to_jsonb(t)-'owner_id'-'request_key'-'lease_token' AS data FROM github_sync_runs t WHERE owner_id=$1 ORDER BY id",
  ],

  [
    "captures",
    "SELECT to_jsonb(t)-'owner_id'-'idempotency_key' AS data FROM captures t WHERE owner_id=$1 ORDER BY id",
  ],
  [
    "noteRevisions",
    "SELECT to_jsonb(t)-'owner_id'-'operation_id' AS data FROM note_revisions t WHERE owner_id=$1 ORDER BY capture_id,version",
  ],
  [
    "corrections",
    "SELECT (to_jsonb(t)-'owner_id'-'idempotency_key') || jsonb_build_object('author','user') AS data FROM corrections t WHERE owner_id=$1 ORDER BY capture_id,version",
  ],
  [
    "noteOrganization",
    "SELECT to_jsonb(t)-'owner_id' AS data FROM current_note_organization t WHERE owner_id=$1 ORDER BY capture_id",
  ],
  [
    "noteOrganizationOverrides",
    "SELECT to_jsonb(t)-'owner_id' AS data FROM note_organization_overrides t WHERE owner_id=$1 ORDER BY capture_id",
  ],
  [
    "memories",
    "SELECT to_jsonb(t)-'owner_id' AS data FROM memories t WHERE owner_id=$1 ORDER BY id",
  ],
  [
    "artifacts",
    "SELECT to_jsonb(t)-'owner_id' AS data FROM artifacts t WHERE owner_id=$1 ORDER BY id",
  ],
  [
    "processingJobs",
    "SELECT to_jsonb(t)-'owner_id'-'lease_token'-'request_key' AS data FROM processing_jobs t WHERE owner_id=$1 ORDER BY id",
  ],
  [
    "auditEvents",
    "SELECT to_jsonb(t)-'owner_id' AS data FROM audit_events t WHERE owner_id=$1 ORDER BY created_at,id",
  ],
  [
    "deletions",
    "SELECT to_jsonb(t)-'owner_id'-'idempotency_key' AS data FROM capture_tombstones t WHERE owner_id=$1 ORDER BY capture_id",
  ],
  [
    "objectDeletionTasks",
    "SELECT to_jsonb(t)-'owner_id' AS data FROM object_deletion_tasks t WHERE owner_id=$1 ORDER BY id",
  ],
  [
    "relationships",
    "SELECT to_jsonb(t)-'owner_id' AS data FROM memory_relationships t WHERE owner_id=$1 ORDER BY id",
  ],
  [
    "noteRelationships",
    // A review can outlive its link. Such a link is listed by its identity alone,
    // without the model's rationale, so no passage text comes back with it.
    `SELECT data FROM (
       SELECT t.id,to_jsonb(t)-'owner_id' AS data FROM current_note_relationships t WHERE t.owner_id=$1
       UNION ALL
       SELECT n.id,(to_jsonb(n)-'owner_id'-'rationale') || jsonb_build_object('current',false) AS data
       FROM note_relationships n WHERE n.owner_id=$1
         AND EXISTS(SELECT 1 FROM note_relationship_reviews r WHERE r.owner_id=n.owner_id AND r.relationship_id=n.id)
         AND NOT EXISTS(SELECT 1 FROM current_note_relationships c WHERE c.owner_id=$1 AND c.id=n.id)
     ) t ORDER BY id`,
  ],
  [
    "noteRelationshipReviews",
    "SELECT to_jsonb(t)-'owner_id'-'operation_id' AS data FROM note_relationship_reviews t WHERE owner_id=$1 ORDER BY relationship_id,version",
  ],
  [
    "embeddings",
    "SELECT to_jsonb(t)-'owner_id'-'embedding' AS data FROM memory_embeddings t WHERE owner_id=$1 ORDER BY id",
  ],
  [
    "memoryReviews",
    "SELECT to_jsonb(t)-'owner_id'-'idempotency_key' AS data FROM memory_reviews t WHERE owner_id=$1 ORDER BY memory_id,version",
  ],
  [
    "modelUsage",
    "SELECT to_jsonb(t)-'owner_id' AS data FROM model_usage t WHERE owner_id=$1 ORDER BY created_at,id",
  ],
] as const;
export class ExportRepository {
  constructor(private readonly pool: Pool) {}

  /** Select only portable current notes and validate grounded links in the same owner snapshot. */
  async markdownSnapshot(owner: string): Promise<MarkdownSnapshot> {
    return withReadDeadline(
      this.pool,
      async (client) => {
        await client.query("SET LOCAL lock_timeout='2s'");
        const notes: MarkdownSnapshot["notes"] = [];
        const connections: MarkdownSnapshot["connections"] = [];
        let textBytes = 0;
        for await (const batch of exportBatches<
          Omit<MarkdownNote, "text"> & { text: string | null }
        >(client, owner, markdownNotesSql, 100)) {
          for (const { text, ...note } of batch) {
            if (text === null) throw new Error("Missing current note revision");
            textBytes += Buffer.byteLength(text, "utf8");
            if (textBytes > markdownExportMaxBytes || notes.length >= 10000)
              throw new ExportLimitError();
            notes.push({ ...note, text });
          }
        }
        const noteIds = new Set(notes.map(({ id }) => id));
        let edgeRows = 0;
        for await (const batch of exportBatches<LinkRow>(
          client,
          owner,
          "SELECT * FROM current_note_relationships WHERE owner_id=$1 AND status<>'rejected' ORDER BY id",
          100,
        )) {
          edgeRows += batch.length;
          if (edgeRows > 20000) throw new ExportLimitError();
          const eligible = batch.filter(
            (edge) =>
              noteIds.has(edge.from_capture_id) &&
              noteIds.has(edge.to_capture_id),
          );
          for (const { from, to, status } of await readEvidence(
            client,
            owner,
            eligible,
          )) {
            if (status !== "rejected")
              connections.push({
                from: from.captureId,
                to: to.captureId,
                status,
              });
          }
        }
        return { notes, connections };
      },
      { totalMs: 20000, statementMs: 5000 },
    );
  }

  /** Build a complete owner snapshot under fixed byte, row, and time bounds; vectors remain regenerable metadata only. */
  async snapshot(owner: string, limits: Limits = {}): Promise<string> {
    const maxBytes = limits.maxBytes ?? 8 * 1024 * 1024,
      maxRows = limits.maxRows ?? 100000;
    const batch = Math.max(1, Math.min(limits.batchSize ?? 100, 500));
    const deadline = Date.now() + 20000;
    const c = await this.pool.connect();
    // A failed ROLLBACK means the session is unusable; destroy the client on release.
    let broken = false;
    try {
      await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      // Timestamps in the export are always UTC, whatever the session or database timezone.
      await c.query("SET LOCAL TIME ZONE 'UTC'");
      await c.query("SET LOCAL statement_timeout='5s'");
      await c.query("SET LOCAL lock_timeout='2s'");
      await c.query("SET LOCAL idle_in_transaction_session_timeout='10s'");
      const {
        rows: [{ at }],
      } = await c.query("SELECT transaction_timestamp() AS at");
      const pieces: string[] = [];
      let bytes = 0,
        rows = 0;
      /** Enforce byte and deadline limits before adding a serialized fragment, so partial exports are never returned. */
      function append(value: string) {
        bytes += Buffer.byteLength(value, "utf8");
        if (bytes > maxBytes || Date.now() > deadline)
          throw new ExportLimitError();
        pieces.push(value);
      }
      append(
        JSON.stringify({
          schemaVersion: "monolith.memory-export.v1",
          exportedAt: at.toISOString(),
          capabilities: {
            semanticRecall: true,
            relationships: true,
            embeddings: "metadata",
          },
        }).slice(0, -1),
      );
      for (const [name, sql] of sections) {
        append("," + JSON.stringify(name) + ":[");
        let first = true;
        for await (const records of exportBatches(c, owner, sql, batch)) {
          for (const row of records) {
            if (++rows > maxRows) throw new ExportLimitError();
            append((first ? "" : ",") + JSON.stringify(row.data));
            first = false;
          }
        }
        append("]");
      }
      append(',"complete":true}');
      const output = pieces.join("");
      await c.query("COMMIT");
      return output;
    } catch (e) {
      // An idle timeout ends the session, so rollback may itself fail; keep the cause.
      await c.query("ROLLBACK").catch(() => {
        broken = true;
      });
      // 57014 here means a statement exceeded statement_timeout (lock waits are
      // bounded separately by lock_timeout and fail with 55P03, which stays a
      // retryable generic error); 25P03 is the idle-in-transaction timeout.
      const code = (e as { code?: string }).code;
      if (code === "57014" || code === "25P03") throw new ExportLimitError();
      throw e;
    } finally {
      c.release(broken);
    }
  }
}
