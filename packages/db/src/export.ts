import type { Pool } from "pg";
export class ExportLimitError extends Error {
  name = "ExportLimitError";
}
interface Limits {
  maxBytes?: number;
  maxRows?: number;
  batchSize?: number;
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
    "SELECT to_jsonb(t)-'owner_id' AS data FROM current_note_relationships t WHERE owner_id=$1 ORDER BY id",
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
        await c.query("DECLARE monolith_export NO SCROLL CURSOR FOR " + sql, [
          owner,
        ]);
        while (true) {
          const result = await c.query(
            `FETCH FORWARD ${batch} FROM monolith_export`,
          );
          if (!result.rowCount) break;
          for (const row of result.rows) {
            if (++rows > maxRows) throw new ExportLimitError();
            append((first ? "" : ",") + JSON.stringify(row.data));
            first = false;
          }
        }
        await c.query("CLOSE monolith_export");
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
