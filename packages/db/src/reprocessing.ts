import type { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { lockGithub } from "./github-lock";
import { enqueueJob } from "./jobs";

export type ReprocessingInventory = {
  captures: number;
  pending: number;
  embeddingsReusable: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
};

/** A resumable, owner-scoped inventory and queue for a new processor version. */
export class MemoryReprocessingRepository {
  constructor(readonly pool: Pool) {}

  async inventory(owner: string, targetVersion: string): Promise<ReprocessingInventory> {
    const result = await this.pool.query(
      `SELECT count(*)::int AS captures,
        count(*) FILTER (WHERE NOT EXISTS (
          SELECT 1 FROM processing_jobs j WHERE j.owner_id=c.owner_id AND j.capture_id=c.id
            AND j.note_version=c.note_version AND j.processor_version=$2
            AND j.source_revision=coalesce((SELECT max(r.version) FROM corrections r
              WHERE r.owner_id=c.owner_id AND r.capture_id=c.id),0)
        ))::int AS pending,
        count(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM memories m JOIN memory_embeddings e ON e.owner_id=m.owner_id AND e.memory_id=m.id
          WHERE m.owner_id=c.owner_id AND m.capture_id=c.id AND m.is_current
            AND e.model=(SELECT j.embedding_model FROM processing_jobs j
              WHERE j.owner_id=c.owner_id AND j.capture_id=c.id AND j.note_version=c.note_version AND j.embedding_model IS NOT NULL
              ORDER BY j.source_revision DESC,j.generation DESC LIMIT 1)
        ))::int AS embeddings_reusable,
        coalesce(sum(length(c.original_text)),0)::bigint AS characters
      FROM captures c WHERE c.owner_id=$1 AND NOT EXISTS (
        SELECT 1 FROM capture_tombstones d WHERE d.owner_id=c.owner_id AND d.capture_id=c.id
      )`,
      [owner, targetVersion],
    );
    const row = result.rows[0];
    const pending = Number(row.pending);
    const chars = Number(row.characters);
    // Planning-only conservative token estimates. Cost remains unknown until a
    // provider pricing table explicitly supports the selected version.
    return { captures: Number(row.captures), pending, embeddingsReusable: Number(row.embeddings_reusable), estimatedInputTokens: Math.ceil(chars / 3) + pending * 1200, estimatedOutputTokens: pending * 1600 };
  }

  async prepare(owner: string, targetVersion: string, approved = false, pricing?: { input: number; output: number; embedding: number }) {
    if (!approved) throw new Error("explicit_owner_approval_required");
    const client = await this.pool.connect();
    const id = randomUUID();
    try {
      await client.query("BEGIN");
      await lockGithub(client, owner);
      const captures = await client.query(
        `SELECT c.id,c.note_version,coalesce((SELECT max(r.version) FROM corrections r WHERE r.owner_id=c.owner_id AND r.capture_id=c.id),0)::int AS source_revision
         FROM captures c WHERE c.owner_id=$1 AND NOT EXISTS (SELECT 1 FROM capture_tombstones d WHERE d.owner_id=c.owner_id AND d.capture_id=c.id) ORDER BY c.id FOR UPDATE`,
        [owner],
      );
      await client.query("INSERT INTO memory_reprocessing_runs(id,owner_id,target_version,input_price_micro_usd,output_price_micro_usd,embedding_price_micro_usd,state) VALUES($1,$2,$3,$4,$5,$6,'prepared')", [id, owner, targetVersion, pricing?.input ?? null, pricing?.output ?? null, pricing?.embedding ?? null]);
      for (const capture of captures.rows) {
        await client.query(
          `INSERT INTO memory_reprocessing_items(owner_id,run_id,capture_id,note_version,source_revision,prior_state,state)
         SELECT $1,$2,$3,$4,$5,c.state,'pending' FROM captures c WHERE c.owner_id=$1 AND c.id=$3
           AND NOT EXISTS (SELECT 1 FROM capture_tombstones d WHERE d.owner_id=c.owner_id AND d.capture_id=c.id)
             AND NOT EXISTS (SELECT 1 FROM processing_jobs j WHERE j.owner_id=c.owner_id AND j.capture_id=c.id AND j.note_version=$4 AND j.source_revision=$5 AND j.processor_version=$6 AND j.status='completed')
           ON CONFLICT DO NOTHING`,
          [owner,id,capture.id,capture.note_version,capture.source_revision,targetVersion],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
    return id;
  }

  async resume(owner: string, runId: string, version: string, limit = 50) {
    const client = await this.pool.connect();
    let queued = 0;
    try {
      await client.query("BEGIN");
      await lockGithub(client, owner);
      const run = await client.query("SELECT * FROM memory_reprocessing_runs WHERE owner_id=$1 AND id=$2 FOR UPDATE", [owner,runId]);
      if (!run.rowCount || run.rows[0].target_version !== version || run.rows[0].state === "rolled_back") throw new Error("reprocessing_run_unavailable");
      const items = await client.query(
        `SELECT i.capture_id,i.note_version,i.source_revision FROM memory_reprocessing_items i
         JOIN captures c ON c.owner_id=i.owner_id AND c.id=i.capture_id AND c.note_version=i.note_version
         WHERE i.owner_id=$1 AND i.run_id=$2 AND i.state IN ('pending','failed')
           AND i.source_revision=coalesce((SELECT max(r.version) FROM corrections r WHERE r.owner_id=i.owner_id AND r.capture_id=i.capture_id),0)
           AND NOT EXISTS (SELECT 1 FROM capture_tombstones d WHERE d.owner_id=i.owner_id AND d.capture_id=i.capture_id)
         ORDER BY i.capture_id FOR UPDATE OF i SKIP LOCKED LIMIT $3`,[owner,runId,Math.max(0,Math.min(500,limit))]);
      for (const item of items.rows) {
        const capture = await client.query("SELECT id FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",[owner,item.capture_id]);
        if (!capture.rowCount) continue;
        await enqueueJob(client, owner, item.capture_id, version);
        await client.query("UPDATE memory_reprocessing_items SET state='running',updated_at=now() WHERE owner_id=$1 AND run_id=$2 AND capture_id=$3",[owner,runId,item.capture_id]);
        queued++;
      }
      await client.query("UPDATE memory_reprocessing_runs SET state='running',updated_at=now() WHERE owner_id=$1 AND id=$2",[owner,runId]);
      await client.query("COMMIT");
    } catch(error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    return queued;
  }

  async rollback(owner: string, runId: string) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await lockGithub(client, owner);
      await client.query("UPDATE memory_reprocessing_items i SET state='rolled_back',updated_at=now() FROM captures c WHERE i.owner_id=$1 AND i.run_id=$2 AND c.owner_id=i.owner_id AND c.id=i.capture_id AND c.note_version=i.note_version AND i.state IN ('pending','failed')",[owner,runId]);
      await client.query("UPDATE memory_reprocessing_runs SET state='rolled_back',updated_at=now() WHERE owner_id=$1 AND id=$2 AND state<>'completed'",[owner,runId]);
      await client.query("COMMIT");
    } catch(error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }
}
