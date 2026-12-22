import type { Pool } from "pg";
import { lockGithub } from "./github-lock";
import { enqueueJob } from "./jobs";

export type ReprocessingTarget = {
  version: string;
  embeddingModel: string;
  dimensions: number;
  inputRate: number;
  outputRate: number;
  embeddingRate: number;
  maxOutputTokens: number;
};

function requireTarget(target: ReprocessingTarget) {
  if (
    !target.version ||
    target.version.length > 200 ||
    !target.embeddingModel ||
    ![
      target.dimensions,
      target.inputRate,
      target.outputRate,
      target.embeddingRate,
      target.maxOutputTokens,
    ].every((value) => Number.isSafeInteger(value) && value > 0)
  )
    throw new Error("verified_reprocessing_target_required");
}

// Keep selection and cancellation under the same owner advisory lock that
// claims and worker publication already use. The raw note and owner decisions
// stay outside the run; jobs use the ordinary revision and generation fences.
export class MemoryReprocessingRepository {
  constructor(readonly pool: Pool) {}

  async inventory(owner: string, target: ReprocessingTarget) {
    requireTarget(target);
    const {
      rows: [counts],
    } = await this.pool.query(
      `WITH notes AS (
        SELECT c.id,c.note_version,
               octet_length(coalesce(n.text,c.original_text)) AS bytes,
               coalesce((SELECT max(r.version) FROM corrections r WHERE r.owner_id=c.owner_id AND r.capture_id=c.id),0) AS correction
        FROM captures c LEFT JOIN note_revisions n
          ON (n.owner_id,n.capture_id,n.version)=(c.owner_id,c.id,c.note_version)
        WHERE c.owner_id=$1 AND c.source='web' AND c.type='text'
      ), pending AS (
        SELECT * FROM notes c WHERE NOT EXISTS (
          SELECT 1 FROM processing_jobs j WHERE j.owner_id=$1 AND j.capture_id=c.id AND j.note_version=c.note_version
            AND j.source_revision=c.correction AND j.processor_version=$2
            AND j.status='completed'
            AND EXISTS (SELECT 1 FROM current_note_organization org WHERE org.owner_id=j.owner_id
              AND org.capture_id=j.capture_id AND org.note_version=j.note_version
              AND org.source_revision=j.source_revision AND org.job_id=j.id)
        ) AND NOT EXISTS (
          SELECT 1 FROM processing_jobs j WHERE j.owner_id=$1 AND j.capture_id=c.id AND j.note_version=c.note_version
            AND j.source_revision=c.correction AND j.processor_version=$2
            AND j.status IN ('pending','running','failed') AND j.finished_at IS NULL
        )
      )
      SELECT (SELECT count(*)::int FROM notes) AS captures,
             (SELECT count(*)::int FROM pending) AS pending,
             (SELECT coalesce(sum(bytes),0)::bigint FROM pending) AS bytes,
             (SELECT count(*)::int FROM memory_embeddings e JOIN memories m
               ON (m.owner_id,m.id)=(e.owner_id,e.memory_id)
              JOIN pending p ON p.id=m.capture_id WHERE m.owner_id=$1
               AND m.is_current AND m.source_revision=p.correction AND e.model=$3 AND e.dimensions=$4
             ) AS potentially_reusable`,
      [owner, target.version, target.embeddingModel, target.dimensions],
    );
    // Estimate a full-input bound using bytes plus prompt overhead. Existing
    // per-request reservations, not this estimate, remain the spending guard.
    const inputTokens = Number(counts.bytes) + Number(counts.pending) * 2600;
    const outputTokens = Number(counts.pending) * target.maxOutputTokens;
    const embeddingTokens = Number(counts.bytes);
    return {
      captures: Number(counts.captures),
      pending: Number(counts.pending),
      compatibleCurrentEmbeddings: Number(counts.potentially_reusable),
      estimatedInputTokens: inputTokens,
      estimatedOutputTokens: outputTokens,
      estimatedEmbeddingTokens: embeddingTokens,
      estimatedCostMicroUsd: Math.ceil(
        (inputTokens * target.inputRate +
          outputTokens * target.outputRate +
          embeddingTokens * target.embeddingRate) /
          1_000_000,
      ),
    };
  }

  async prepare(owner: string, target: ReprocessingTarget, approved = false) {
    if (!approved) throw new Error("explicit_owner_approval_required");
    requireTarget(target);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await lockGithub(client, owner);
      const active = await client.query(
        "SELECT 1 FROM memory_reprocessing_runs WHERE owner_id=$1 AND state IN ('prepared','running')",
        [owner],
      );
      if (active.rowCount) throw new Error("reprocessing_run_already_exists");
      const id = crypto.randomUUID();
      await client.query(
        `INSERT INTO memory_reprocessing_runs(id,owner_id,target_version,input_price_micro_usd,output_price_micro_usd,embedding_price_micro_usd,state)
         VALUES($1,$2,$3,$4,$5,$6,'prepared')`,
        [
          id,
          owner,
          target.version,
          target.inputRate,
          target.outputRate,
          target.embeddingRate,
        ],
      );
      await client.query(
        `INSERT INTO memory_reprocessing_items(owner_id,run_id,capture_id,note_version,source_revision,prior_state,state)
         SELECT $1,$2,c.id,c.note_version,r.version,c.state,'pending'
         FROM captures c CROSS JOIN LATERAL (SELECT coalesce(max(version),0)::int AS version
           FROM corrections WHERE owner_id=$1 AND capture_id=c.id) r
         WHERE c.owner_id=$1 AND c.source='web' AND c.type='text'
           AND NOT EXISTS (SELECT 1 FROM capture_tombstones d WHERE d.owner_id=$1 AND d.capture_id=c.id)
           AND NOT EXISTS (SELECT 1 FROM processing_jobs j WHERE j.owner_id=$1 AND j.capture_id=c.id
             AND j.note_version=c.note_version AND j.source_revision=r.version AND j.processor_version=$3
             AND j.status='completed'
             AND EXISTS (SELECT 1 FROM current_note_organization org WHERE org.owner_id=j.owner_id
               AND org.capture_id=j.capture_id AND org.note_version=j.note_version
               AND org.source_revision=j.source_revision AND org.job_id=j.id))
           `,
        [owner, id, target.version],
      );
      await client.query("COMMIT");
      return id;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async resume(
    owner: string,
    runId: string,
    target: ReprocessingTarget,
    limit = 20,
  ) {
    requireTarget(target);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new Error("invalid_reprocessing_limit");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await lockGithub(client, owner);
      const {
        rows: [run],
      } = await client.query(
        "SELECT * FROM memory_reprocessing_runs WHERE owner_id=$1 AND id=$2 FOR UPDATE",
        [owner, runId],
      );
      if (
        !run ||
        run.target_version !== target.version ||
        run.state === "rolled_back" ||
        run.input_price_micro_usd !== target.inputRate ||
        run.output_price_micro_usd !== target.outputRate ||
        run.embedding_price_micro_usd !== target.embeddingRate
      )
        throw new Error("reprocessing_run_unavailable");

      await client.query(
        `UPDATE memory_reprocessing_items i SET state=CASE WHEN j.status='completed' AND j.processor_version=j.reprocessing_version THEN 'completed' ELSE 'failed' END,
                error_code=j.error_code,updated_at=now()
         FROM processing_jobs j WHERE i.owner_id=$1 AND i.run_id=$2 AND i.state='running'
           AND (j.owner_id,j.id)=(i.owner_id,i.job_id) AND j.finished_at IS NOT NULL`,
        [owner, runId],
      );
      // Queued items already count as running. The worker cannot claim an
      // obsolete revision, so retire its job here and fence any active lease.
      await client.query(
        `WITH stale AS (
          UPDATE memory_reprocessing_items i SET state='stale', updated_at=now()
          FROM captures c WHERE i.owner_id=$1 AND i.run_id=$2 AND i.state IN ('pending','running')
            AND (c.owner_id,c.id)=(i.owner_id,i.capture_id)
            AND (c.note_version<>i.note_version OR i.source_revision<>coalesce(
              (SELECT max(r.version) FROM corrections r WHERE (r.owner_id,r.capture_id)=(c.owner_id,c.id)),0)
              OR EXISTS (SELECT 1 FROM capture_tombstones d WHERE (d.owner_id,d.capture_id)=(c.owner_id,c.id)))
          RETURNING i.owner_id,i.job_id
         )
         UPDATE processing_jobs j SET status='failed',finished_at=now(),lease_token=NULL,
           lease_expires_at=NULL,error_code='reprocessing_stale'
         FROM stale s WHERE (j.owner_id,j.id)=(s.owner_id,s.job_id) AND j.finished_at IS NULL`,
        [owner, runId],
      );
      const items = await client.query(
        `SELECT i.capture_id,i.note_version,i.source_revision,c.state AS prior_state FROM memory_reprocessing_items i
         JOIN captures c ON (c.owner_id,c.id)=(i.owner_id,i.capture_id)
         WHERE i.owner_id=$1 AND i.run_id=$2 AND i.state='pending'
           AND NOT EXISTS (
             SELECT 1 FROM processing_jobs j WHERE (j.owner_id,j.capture_id,j.note_version,j.source_revision)
               =(i.owner_id,i.capture_id,i.note_version,i.source_revision)
               AND j.status IN ('pending','running','failed') AND j.finished_at IS NULL
           )
         ORDER BY c.id LIMIT $3 FOR UPDATE OF c`,
        [owner, runId, limit],
      );
      let queued = 0;
      for (const item of items.rows) {
        const published = await client.query(
          `SELECT 1 FROM current_note_organization org JOIN processing_jobs j
             ON (j.owner_id,j.id)=(org.owner_id,org.job_id)
           WHERE org.owner_id=$1 AND org.capture_id=$2 AND org.note_version=$3 AND org.source_revision=$4
             AND j.processor_version=$5 AND j.status='completed' LIMIT 1`,
          [
            owner,
            item.capture_id,
            item.note_version,
            item.source_revision,
            target.version,
          ],
        );
        if (published.rowCount) {
          await client.query(
            "UPDATE memory_reprocessing_items SET state='completed',updated_at=now() WHERE owner_id=$1 AND run_id=$2 AND capture_id=$3",
            [owner, runId, item.capture_id],
          );
          continue;
        }
        const job = await enqueueJob(
          client,
          owner,
          item.capture_id,
          target.version,
          crypto.randomUUID(),
        );
        if (!job) continue;
        await client.query(
          "UPDATE processing_jobs SET reprocessing_version=$3 WHERE owner_id=$1 AND id=$2",
          [owner, job.id, target.version],
        );
        await client.query(
          "UPDATE memory_reprocessing_items SET state='running',job_id=$4,prior_state=$5,updated_at=now() WHERE owner_id=$1 AND run_id=$2 AND capture_id=$3",
          [owner, runId, item.capture_id, job.id, item.prior_state],
        );
        queued++;
      }
      const {
        rows: [counts],
      } = await client.query(
        `SELECT count(*) FILTER (WHERE state='pending')::int AS pending,
                count(*) FILTER (WHERE state='running')::int AS running,
                count(*) FILTER (WHERE state='completed')::int AS completed,
                count(*) FILTER (WHERE state='stale')::int AS stale,
                count(*) FILTER (WHERE state='failed')::int AS failed
         FROM memory_reprocessing_items WHERE owner_id=$1 AND run_id=$2`,
        [owner, runId],
      );
      await client.query(
        "UPDATE memory_reprocessing_runs SET state=$3,updated_at=now() WHERE owner_id=$1 AND id=$2",
        [
          owner,
          runId,
          counts.running || counts.pending ? "running" : "completed",
        ],
      );
      await client.query("COMMIT");
      return { queued, ...counts };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async rollback(owner: string, runId: string) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await lockGithub(client, owner);
      const run = await client.query(
        "SELECT id FROM memory_reprocessing_runs WHERE owner_id=$1 AND id=$2 FOR UPDATE",
        [owner, runId],
      );
      if (!run.rowCount) throw new Error("reprocessing_run_unavailable");
      const published = await client.query(
        `SELECT 1 FROM memory_reprocessing_items i JOIN processing_jobs j ON (j.owner_id,j.id)=(i.owner_id,i.job_id)
         WHERE i.owner_id=$1 AND i.run_id=$2 AND j.status='completed' LIMIT 1`,
        [owner, runId],
      );
      if (published.rowCount)
        throw new Error("published_reprocessing_requires_isolated_recovery");
      await client.query(
        `SELECT c.id FROM captures c JOIN memory_reprocessing_items i ON (i.owner_id,i.capture_id)=(c.owner_id,c.id)
          WHERE i.owner_id=$1 AND i.run_id=$2 ORDER BY c.id FOR UPDATE OF c`,
        [owner, runId],
      );
      await client.query(
        `UPDATE processing_jobs j SET status='failed',finished_at=now(),lease_token=NULL,lease_expires_at=NULL,error_code='reprocessing_cancelled'
         FROM memory_reprocessing_items i WHERE i.owner_id=$1 AND i.run_id=$2
           AND (j.owner_id,j.id)=(i.owner_id,i.job_id) AND j.finished_at IS NULL`,
        [owner, runId],
      );
      await client.query(
        `UPDATE captures c SET state=i.prior_state
         FROM memory_reprocessing_items i JOIN processing_jobs j ON (j.owner_id,j.id)=(i.owner_id,i.job_id)
         WHERE i.owner_id=$1 AND i.run_id=$2 AND (c.owner_id,c.id,c.note_version)=(i.owner_id,i.capture_id,i.note_version)
           AND j.error_code='reprocessing_cancelled'
           AND j.source_revision=coalesce((SELECT max(r.version) FROM corrections r
             WHERE (r.owner_id,r.capture_id)=(c.owner_id,c.id)),0)
           AND NOT EXISTS (SELECT 1 FROM processing_jobs k WHERE (k.owner_id,k.capture_id)=(c.owner_id,c.id)
             AND (k.note_version,k.source_revision,k.generation)>(j.note_version,j.source_revision,j.generation))`,
        [owner, runId],
      );
      await client.query(
        "UPDATE memory_reprocessing_items SET state='rolled_back',updated_at=now() WHERE owner_id=$1 AND run_id=$2",
        [owner, runId],
      );
      await client.query(
        "UPDATE memory_reprocessing_runs SET state='rolled_back',updated_at=now() WHERE owner_id=$1 AND id=$2",
        [owner, runId],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
