import type { Pool } from "pg";
import type {
  OwnerModel,
  ProcessingSource,
  ProcessingStatus,
} from "@monolith/contracts";
import {
  validateCandidates,
  validateVectors,
  sourceHash,
  sourceText,
} from "@monolith/memory";
import { enqueueJob } from "./jobs";
import { reconcile } from "./reconcile";
/** Expose processing state without internal request keys or lease credentials. */
const status = (r: any): ProcessingStatus => ({
  id: r.id,
  status: r.status,
  attempts: r.attempts,
  processorVersion: r.processor_version,
  sourceRevision: r.source_revision,
  generation: r.generation,
  errorCode: r.error_code,
});
export class ProcessingRepository {
  constructor(
    readonly pool: Pool,
    readonly model: OwnerModel,
  ) {}
  /** Create or replay an owner-scoped processing request in a capture-locked transaction. */
  async enqueue(owner: string, id: string, key?: string) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      const row = await enqueueJob(c, owner, id, this.model.version, key);
      await c.query("COMMIT");
      return row ? status(row) : null;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  /** List processing attempts only after confirming that the owner still has the source capture. */
  async status(owner: string, id: string) {
    if (
      !(
        await this.pool.query(
          "SELECT 1 FROM captures WHERE owner_id=$1 AND id=$2",
          [owner, id],
        )
      ).rowCount
    )
      return null;
    return (
      await this.pool.query(
        "SELECT * FROM processing_jobs WHERE owner_id=$1 AND capture_id=$2 ORDER BY created_at,generation",
        [owner, id],
      )
    ).rows.map(status);
  }
  /** Drain at most two eligible jobs; claims enforce the owner concurrency bound across workers. */
  async runBatch(owner: string, limit = 2) {
    let processed = 0;
    for (let i = 0; i < Math.min(Math.max(limit, 0), 2); i++) {
      const job = await this.claim(owner);
      if (!job) break;
      await this.process(owner, job);
      processed++;
    }
    return processed;
  }
  /** Lease compatible eligible work with owner serialization and row locking; expired leases can recover safely. */
  private async claim(owner: string) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `claim:${owner}`,
      ]);
      // Lock sources before jobs, matching publication and correction lock order.
      // Skip busy sources and retry recovery on the next tick rather than fencing
      // against a snapshot taken before a concurrent source update committed.
      const expiredSources = await c.query(
        "SELECT c.id FROM captures c WHERE c.owner_id=$1 AND EXISTS(SELECT 1 FROM processing_jobs j WHERE j.owner_id=c.owner_id AND j.capture_id=c.id AND j.status='running' AND j.lease_expires_at<now()) ORDER BY c.id FOR UPDATE OF c SKIP LOCKED",
        [owner],
      );
      for (const source of expiredSources.rows) {
        const expired = await c.query(
          "UPDATE processing_jobs SET status='failed',error_code='lease_expired',lease_token=NULL,lease_expires_at=NULL,finished_at=CASE WHEN attempts>=3 THEN now() ELSE NULL END WHERE owner_id=$1 AND capture_id=$2 AND status='running' AND lease_expires_at<now() RETURNING attempts,source_revision,generation",
          [owner, source.id],
        );
        for (const job of expired.rows) {
          if (job.attempts < 3) continue;
          await c.query(
            "UPDATE captures SET state='failed' WHERE owner_id=$1 AND id=$2 AND $3=(SELECT coalesce(max(version),0) FROM corrections WHERE owner_id=$1 AND capture_id=$2) AND NOT EXISTS(SELECT 1 FROM processing_jobs WHERE owner_id=$1 AND capture_id=$2 AND source_revision=$3 AND generation>$4)",
            [owner, source.id, job.source_revision, job.generation],
          );
        }
      }
      const count = await c.query(
        "SELECT count(*)::int n FROM processing_jobs WHERE owner_id=$1 AND status='running'",
        [owner],
      );
      if (count.rows[0].n >= 2) {
        await c.query("COMMIT");
        return null;
      }
      const result = await c.query(
        "SELECT * FROM processing_jobs WHERE owner_id=$1 AND processor_version=ANY($2::text[]) AND status IN ('pending','failed') AND finished_at IS NULL AND attempts<3 AND available_at<=now() ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1",
        [owner, [this.model.version, ...(this.model.compatibleVersions ?? [])]],
      );
      if (!result.rowCount) {
        await c.query("COMMIT");
        return null;
      }
      const row = (
        await c.query(
          "UPDATE processing_jobs SET processor_version=$4,status='running',attempts=attempts+1,error_code=NULL,lease_token=$3,lease_expires_at=now()+interval '90 seconds' WHERE owner_id=$1 AND id=$2 RETURNING *",
          [owner, result.rows[0].id, crypto.randomUUID(), this.model.version],
        )
      ).rows[0];
      // Serialize with capture corrections/new requests before checking eligibility.
      // A late obsolete claim may finish its job, but must not disturb newer state.
      await c.query(
        "SELECT id FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",
        [owner, row.capture_id],
      );
      await c.query(
        "UPDATE captures SET state='processing' WHERE owner_id=$1 AND id=$2 AND $3=(SELECT coalesce(max(version),0) FROM corrections WHERE owner_id=$1 AND capture_id=$2) AND NOT EXISTS(SELECT 1 FROM processing_jobs WHERE owner_id=$1 AND capture_id=$2 AND source_revision=$3 AND generation>$4)",
        [owner, row.capture_id, row.source_revision, row.generation],
      );
      await c.query("COMMIT");
      return row;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  /** Extract outside transactions, then recheck source, lease, revision, and generation before publishing derivatives. */
  private async process(owner: string, job: any) {
    try {
      const result = await this.pool.query(
        `SELECT c.*,r.id correction_id,r.version correction_version,r.text correction_text,r.created_at correction_created FROM captures c LEFT JOIN LATERAL (SELECT * FROM corrections WHERE owner_id=c.owner_id AND capture_id=c.id ORDER BY version DESC LIMIT 1) r ON true WHERE c.owner_id=$1 AND c.id=$2`,
        [owner, job.capture_id],
      );
      if (!result.rowCount) return;
      const r = result.rows[0];
      if ((r.correction_version ?? 0) !== job.source_revision)
        throw new Error("source_revision_changed");
      // Avoid paid calls for requests already invalidated before this lease began.
      // The commit-time check below remains necessary for concurrent requests.
      const newer = await this.pool.query(
        "SELECT 1 FROM processing_jobs WHERE owner_id=$1 AND capture_id=$2 AND source_revision=$3 AND generation>$4",
        [owner, job.capture_id, job.source_revision, job.generation],
      );
      if (newer.rowCount) throw new Error("generation_superseded");
      const source: ProcessingSource = {
        captureId: r.id,
        capturedAt: r.captured_at.toISOString(),
        originalText: r.original_text,
        correction: r.correction_id
          ? {
              id: r.correction_id,
              version: r.correction_version,
              text: r.correction_text,
              createdAt: r.correction_created.toISOString(),
            }
          : null,
      };
      const extracted = await this.bounded(() =>
        this.model.extract(owner, source),
      );
      const candidates = validateCandidates(source, extracted.candidates);
      const vectors = candidates.length
        ? validateVectors(
            (
              await this.bounded(() =>
                this.model.embed(
                  owner,
                  candidates.map((c) => c.quote),
                ),
              )
            ).vectors,
            candidates.length,
            this.model.dimensions,
          )
        : [];
      const c = await this.pool.connect();
      try {
        await c.query("BEGIN");
        const capture = await c.query(
          "SELECT id FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",
          [owner, job.capture_id],
        );
        const active = await c.query(
          "SELECT id FROM processing_jobs WHERE owner_id=$1 AND id=$2 AND lease_token=$3 AND status='running' AND lease_expires_at>now() FOR UPDATE",
          [owner, job.id, job.lease_token],
        );
        if (!capture.rowCount || !active.rowCount)
          throw new Error("source_or_lease_invalid");
        const rev = (
          await c.query(
            "SELECT coalesce(max(version),0)::int n FROM corrections WHERE owner_id=$1 AND capture_id=$2",
            [owner, job.capture_id],
          )
        ).rows[0].n;
        if (rev !== job.source_revision)
          throw new Error("source_revision_changed");
        const newer = await c.query(
          "SELECT 1 FROM processing_jobs WHERE owner_id=$1 AND capture_id=$2 AND source_revision=$3 AND generation>$4",
          [owner, job.capture_id, job.source_revision, job.generation],
        );
        if (newer.rowCount) throw new Error("generation_superseded");
        // Human decisions belong to the claim, not to one extraction row. Read the
        // latest content/temporal decision per prior claim before superseding it.
        const prior = (
          await c.query(
            `SELECT m.source_kind,m.text,r.decision FROM memory_reviews r JOIN memories m ON m.owner_id=r.owner_id AND m.id=r.memory_id WHERE r.owner_id=$1 AND m.capture_id=$2 ORDER BY r.created_at,r.version`,
            [owner, job.capture_id],
          )
        ).rows;
        const claimKey = (kind: string, text: string) =>
          kind + "\u0000" + text.normalize("NFKC").replace(/\s+/g, " ").trim();
        const carried = new Map<
          string,
          { content?: string; temporal?: string }
        >();
        for (const r of prior) {
          const key = claimKey(r.source_kind, r.text);
          const entry = carried.get(key) ?? {};
          if (["accepted", "rejected"].includes(r.decision))
            entry.content = r.decision;
          else entry.temporal = r.decision;
          carried.set(key, entry);
        }
        await c.query(
          "UPDATE memories SET is_current=false WHERE owner_id=$1 AND capture_id=$2",
          [owner, job.capture_id],
        );
        for (let index = 0; index < candidates.length; index++) {
          const v = candidates[index],
            id = crypto.randomUUID(),
            sha = await sourceHash(sourceText(source, v.source));
          await c.query(
            `INSERT INTO memories(id,owner_id,capture_id,kind,text,evidence_kind,span_start,span_end,source_sha256,model,prompt_version,version,confidence,review_state,memory_type,source_kind,correction_id,subject,predicate,value,entities,temporal_state,attribution,processing_version,source_revision,job_id,is_current,candidate_key) VALUES($1,$2,$3,'claim',$4,'quotation',$5,$6,$7,$8,$9,$10,$11,'unreviewed',$12,$13,$14,$15,$16,$17,$18,$19,$20,$9,$21,$22,true,$23)`,
            [
              id,
              owner,
              job.capture_id,
              v.quote,
              v.start,
              v.end,
              sha,
              this.model.model,
              this.model.version,
              job.generation,
              v.confidence,
              v.kind,
              v.source,
              v.source === "correction" ? source.correction!.id : null,
              v.subject,
              v.predicate,
              v.value,
              v.entities,
              v.temporal,
              v.attribution,
              job.source_revision,
              job.id,
              String(index),
            ],
          );
          await c.query(
            "INSERT INTO memory_embeddings(id,owner_id,memory_id,embedding,model,dimensions) VALUES($1,$2,$3,$4::vector,$5,$6)",
            [
              crypto.randomUUID(),
              owner,
              id,
              JSON.stringify(vectors[index]),
              this.model.embeddingModel,
              this.model.dimensions,
            ],
          );
          // Re-apply the owner's prior decisions to the same claim so reprocessing
          // or a correction can never silently resurrect a rejected interpretation.
          const decisions = carried.get(claimKey(v.source, v.quote));
          let reviewVersion = 0;
          for (const decision of [decisions?.content, decisions?.temporal])
            if (decision)
              await c.query(
                "INSERT INTO memory_reviews(id,owner_id,memory_id,version,decision,idempotency_key) VALUES(gen_random_uuid(),$1,$2,$3,$4,gen_random_uuid())",
                [owner, id, ++reviewVersion, decision],
              );
        }
        await reconcile(c, owner, job.capture_id);
        await c.query(
          "UPDATE processing_jobs SET status='completed',lease_token=NULL,lease_expires_at=NULL,finished_at=now() WHERE owner_id=$1 AND id=$2",
          [owner, job.id],
        );
        await c.query(
          "UPDATE captures SET state='ready' WHERE owner_id=$1 AND id=$2",
          [owner, job.capture_id],
        );
        await c.query("COMMIT");
      } catch (e) {
        await c.query("ROLLBACK");
        throw e;
      } finally {
        c.release();
      }
    } catch (error) {
      const safe = [
        "fixture_unknown_source",
        "invalid_provenance",
        "invalid_candidates",
        "invalid_embedding",
        "source_or_lease_invalid",
        "source_revision_changed",
        "generation_superseded",
        "model_quota_exceeded",
        "model_timeout",
        "model_http_error",
        "model_response_too_large",
      ];
      const code =
        error instanceof Error && safe.includes(error.message)
          ? error.message
          : "processing_failed";
      const terminal = [
        "source_revision_changed",
        "generation_superseded",
        "source_or_lease_invalid",
      ].includes(code);
      const failed = await this.pool.query(
        "UPDATE processing_jobs SET status='failed',error_code=$4,lease_token=NULL,lease_expires_at=NULL,available_at=now()+interval '5 seconds',finished_at=CASE WHEN attempts>=3 OR $5 THEN now() ELSE NULL END WHERE owner_id=$1 AND id=$2 AND lease_token=$3",
        [owner, job.id, job.lease_token, code, terminal],
      );
      // A replaced lease cannot mutate capture state after another runner publishes.
      if (!failed.rowCount) return;
      await this.pool.query(
        "UPDATE captures SET state='failed' WHERE owner_id=$1 AND id=$2 AND $3=(SELECT coalesce(max(version),0) FROM corrections WHERE owner_id=$1 AND capture_id=$2) AND NOT EXISTS(SELECT 1 FROM processing_jobs WHERE owner_id=$1 AND capture_id=$2 AND (status IN ('running','pending') OR (source_revision=$3 AND generation>$4)))",
        [owner, job.capture_id, job.source_revision, job.generation],
      );
    }
  }
  /** Bound adapter latency even for custom adapters; always release the local timeout handle. */
  private async bounded<T>(call: () => Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    try {
      return await Promise.race([
        call(),
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => reject(new Error("model_timeout")), 35000);
        }),
      ]);
    } finally {
      clearTimeout(timer!);
    }
  }
}
