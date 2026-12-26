import { lockGithub } from "./github-lock";
import { githubEvidenceSql, githubEligibleSql } from "./github-sql";
import type { Pool } from "pg";
import type {
  OwnerModel,
  ProcessingSource,
  ProcessingStatus,
} from "@monolith/contracts";
import {
  validateCandidates,
  validateOrganization,
  mergeOrganization,
  validateVectors,
  sourceHash,
  sourceText,
} from "@monolith/memory";
import { enqueueJob, quotaErrorCodes, quotaErrorSql } from "./jobs";
import { reconcile } from "./reconcile";
import { publishOrganization } from "./organization";
import {
  adjudicateCandidatePair,
  backfillNoteRelationships,
  publishNoteRelationships,
  pairCandidates,
  keepReviewedLinks,
} from "./note-relationships";
// Evaluate under the capture lock. Only a later generation of this exact
// note and correction can supersede the state update.
const currentGeneration = `note_version=$5
  AND $3=(SELECT coalesce(max(version),0) FROM corrections WHERE owner_id=$1 AND capture_id=$2)
  AND NOT EXISTS(SELECT 1 FROM processing_jobs WHERE owner_id=$1 AND capture_id=$2
    AND note_version=$5 AND source_revision=$3 AND generation>$4)`;

/** Expose processing state without internal request keys or lease credentials. */
const status = (r: any): ProcessingStatus => ({
  id: r.id,
  status: r.status,
  attempts: r.attempts,
  processorVersion: r.processor_version,
  sourceRevision: r.source_revision,
  generation: r.generation,
  errorCode: r.error_code,
  ...(r.status === "failed" && !r.finished_at ? { retrying: true } : {}),
});
const sourceRowSql = `SELECT c.*,r.id correction_id,r.version correction_version,r.text correction_text,r.created_at correction_created,r.note_version correction_note_version,COALESCE(n.text,c.original_text) current_text FROM captures c LEFT JOIN note_revisions n ON n.owner_id=c.owner_id AND n.capture_id=c.id AND n.version=c.note_version LEFT JOIN LATERAL (SELECT * FROM corrections WHERE owner_id=c.owner_id AND capture_id=c.id ORDER BY version DESC LIMIT 1) r ON true WHERE c.owner_id=$1 AND c.id=$2`;
function processingSource(
  r: any,
  job: { note_version: number },
): ProcessingSource {
  return {
    captureId: r.id,
    capturedAt: r.captured_at.toISOString(),
    originalText: r.current_text,
    ...(r.source === "web" && r.type === "text" ? { organizeNote: true } : {}),
    correction:
      r.correction_id && r.correction_note_version === job.note_version
        ? {
            id: r.correction_id,
            version: r.correction_version,
            text: r.correction_text,
            createdAt: r.correction_created.toISOString(),
          }
        : null,
  };
}

type FilingJob = {
  id: string;
  capture_id: string;
  note_version: number;
  source_revision: number;
  filing_attempts: number;
};
/** The pair check's yes must be at least this likely before a shared phrase links two notes. */
const PAIR_AT = 0.5;
/** Including the first, made as the note is processed. */
const FILING_ATTEMPTS = 3;

export class ProcessingRepository {
  /** Jobs whose filing labels this process has already published. */
  private readonly labelled = new Set<string>();
  constructor(
    readonly pool: Pool,
    readonly model: OwnerModel,
    /** Receives the content-free error code of each failed attempt, plus the provider HTTP status and operation when known. */
    readonly onFailure?: (
      code: string,
      detail?: { status: number; operation: string },
    ) => void,
    readonly githubApproved = model.mode === "fixture",
    readonly catchUpOrganization = false,
  ) {}
  /** Create or replay an owner-scoped processing request in a capture-locked transaction. */
  async enqueue(owner: string, id: string, key?: string) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await lockGithub(c, owner);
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
      if (!job) {
        // Idle: a filing that failed or was interrupted gets another try.
        await this.refile(owner).catch(() => this.onFailure?.("filing_failed"));
        break;
      }
      await this.process(owner, job);
      processed++;
    }
    return processed;
  }
  private async githubSource(
    owner: string,
    id: string,
    generation?: number,
    client: Pool | import("pg").PoolClient = this.pool,
  ) {
    const row = (
      await client.query(
        `SELECT c.source,${githubEvidenceSql} AS github,
      (SELECT g.generation FROM github_versions v JOIN github_repositories r USING(owner_id,repository_id) JOIN github_connections g USING(owner_id,installation_id) WHERE v.owner_id=c.owner_id AND v.capture_id=c.id AND r.selected AND g.active LIMIT 1) AS generation,
      ${githubEligibleSql} AS eligible
      FROM captures c CROSS JOIN LATERAL (SELECT c.owner_id,c.id AS capture_id) m WHERE c.owner_id=$1 AND c.id=$2`,
        [owner, id],
      )
    ).rows[0];
    if (!row) throw new Error("source_or_lease_invalid");
    if (row.source !== "github") return null;
    if (
      !this.githubApproved ||
      !row.github ||
      !row.eligible ||
      !row.generation ||
      (generation !== undefined && generation !== row.generation)
    )
      throw new Error("github_source_inactive");
    return { evidence: row.github, generation: row.generation as number };
  }
  /** Lease compatible eligible work with owner serialization and row locking; expired leases can recover safely. */
  private async claim(owner: string) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await lockGithub(c, owner);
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
          "UPDATE processing_jobs SET status='failed',error_code='lease_expired',lease_token=NULL,lease_expires_at=NULL,finished_at=CASE WHEN attempts>=3 THEN now() ELSE NULL END WHERE owner_id=$1 AND capture_id=$2 AND status='running' AND lease_expires_at<now() RETURNING attempts,source_revision,generation,note_version",
          [owner, source.id],
        );
        for (const job of expired.rows) {
          if (job.attempts < 3) continue;
          await c.query(
            `UPDATE captures SET state='failed' WHERE owner_id=$1 AND id=$2 AND ${currentGeneration}`,
            [
              owner,
              source.id,
              job.source_revision,
              job.generation,
              job.note_version,
            ],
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
        "SELECT * FROM processing_jobs j WHERE owner_id=$1 AND EXISTS(SELECT 1 FROM captures c WHERE c.owner_id=j.owner_id AND c.id=j.capture_id AND c.note_version=j.note_version) AND processor_version=ANY($2::text[]) AND (j.reprocessing_version IS NULL OR j.reprocessing_version=$3) AND status IN ('pending','failed') AND finished_at IS NULL AND attempts<3 AND available_at<=now() ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1",
        [
          owner,
          [this.model.version, ...(this.model.compatibleVersions ?? [])],
          this.model.version,
        ],
      );
      let ready = result.rows[0];
      if (!ready && this.catchUpOrganization)
        ready = await this.enqueueOrganizationCatchup(c, owner);
      if (!ready) {
        if (this.catchUpOrganization)
          await backfillNoteRelationships(c, owner, this.unchecked());
        await c.query("COMMIT");
        return null;
      }
      const row = (
        await c.query(
          "UPDATE processing_jobs SET processor_version=$4,status='running',attempts=attempts+1,error_code=NULL,lease_token=$3,lease_expires_at=now()+interval '90 seconds' WHERE owner_id=$1 AND id=$2 RETURNING *",
          [owner, ready.id, crypto.randomUUID(), this.model.version],
        )
      ).rows[0];
      // Serialize with capture corrections/new requests before checking eligibility.
      // A late obsolete claim may finish its job, but must not disturb newer state.
      await c.query(
        "SELECT id FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",
        [owner, row.capture_id],
      );
      await c.query(
        `UPDATE captures SET state='processing' WHERE owner_id=$1 AND id=$2 AND ${currentGeneration}`,
        [
          owner,
          row.capture_id,
          row.source_revision,
          row.generation,
          row.note_version,
        ],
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
  /** Admit one older note when the opt-in worker has capacity and no ready work. */
  private async enqueueOrganizationCatchup(
    client: import("pg").PoolClient,
    owner: string,
  ) {
    const {
      rows: [note],
    } = await client.query(
      `SELECT c.id FROM captures c
       LEFT JOIN current_note_organization org ON (org.owner_id,org.capture_id)=(c.owner_id,c.id)
       LEFT JOIN LATERAL (
         SELECT j.status FROM processing_jobs j WHERE (j.owner_id,j.capture_id,j.note_version)=(c.owner_id,c.id,c.note_version)
           AND j.source_revision=COALESCE((SELECT max(r.version) FROM corrections r WHERE (r.owner_id,r.capture_id)=(c.owner_id,c.id)),0)
         ORDER BY j.generation DESC LIMIT 1
       ) latest ON true
       WHERE c.owner_id=$1 AND c.source='web' AND c.type='text' AND org.capture_id IS NULL
         AND (latest.status IS NULL OR latest.status='completed')
         AND NOT EXISTS (SELECT 1 FROM processing_jobs b WHERE b.owner_id=c.owner_id AND b.status='failed'
           AND b.finished_at IS NULL AND b.error_code IN ${quotaErrorSql} AND b.available_at>now())
       ORDER BY COALESCE(c.edited_at,c.created_at) DESC,c.id DESC FOR UPDATE OF c SKIP LOCKED LIMIT 1`,
      [owner],
    );
    if (!note) return null;
    return enqueueJob(
      client,
      owner,
      note.id,
      this.model.version,
      crypto.randomUUID(),
    );
  }

  /**
   * Finish filing a published note: labels chosen from its words, and only then its links, some of
   * which the pair check must grant. The note stays marked as outstanding until both have happened;
   * after the last attempt it is linked from the labels it has.
   */
  private async file(owner: string, job: FilingJob, source: ProcessingSource) {
    try {
      // A limit reached among the pair checks does not ask for the labels again.
      if (!this.labelled.has(job.id)) {
        await this.relabel(owner, job, source);
        this.labelled.add(job.id);
      }
      const confirmed = new Set<string>();
      for (const pair of this.model.checkPair
        ? await pairCandidates(this.pool, owner, job.capture_id, job.id)
        : []) {
        const { p } = await this.model.checkPair!(owner, pair, {
          signal: AbortSignal.timeout(10_000),
        });
        if (p >= PAIR_AT) confirmed.add(pair.key);
      }
      await this.link(owner, job, confirmed);
    } catch (e) {
      // A usage limit is not the note's fault: wait, without counting the attempt.
      if ((quotaErrorCodes as readonly string[]).includes((e as Error).message))
        await this.pool.query(
          "UPDATE note_organization SET filing_attempts=greatest(filing_attempts-1,0),filing_after=now()+interval '1 hour' WHERE owner_id=$1 AND capture_id=$2 AND filing_job_id=$3 AND filing_attempts=$4",
          [owner, job.capture_id, job.id, job.filing_attempts],
        );
      else if (job.filing_attempts >= FILING_ATTEMPTS)
        await this.link(owner, job);
      throw e;
    }
  }

  /** Where there is a pair check, nothing is confirmed until it has been asked. */
  private unchecked() {
    return this.model.checkPair ? new Set<string>() : undefined;
  }

  /** Publish the note's links, now that its labels will not change, and clear the mark. */
  private async link(
    owner: string,
    job: FilingJob,
    confirmed = this.unchecked(),
  ) {
    await this.whileCurrent(owner, job, async (c) => {
      await c.query(
        "UPDATE note_organization SET filing_job_id=NULL WHERE owner_id=$1 AND capture_id=$2",
        [owner, job.capture_id],
      );
      await publishNoteRelationships(
        c,
        owner,
        job.capture_id,
        job.id,
        undefined,
        confirmed,
      );
      this.labelled.delete(job.id);
    });
  }

  /**
   * Write in one transaction, only over what this job published while it still describes the note, and
   * only for the attempt still in charge: a stalled one changes nothing.
   */
  private async whileCurrent(
    owner: string,
    job: FilingJob,
    write: (
      client: import("pg").PoolClient,
      published: { title: string; tags: string[]; collections: any[] },
    ) => Promise<void>,
  ) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await lockGithub(c, owner);
      await c.query(
        "SELECT id FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",
        [owner, job.capture_id],
      );
      const published = await c.query(
        `SELECT title,tags,collections FROM current_note_organization o WHERE owner_id=$1 AND capture_id=$2
           AND job_id=$3 AND EXISTS(SELECT 1 FROM note_organization f WHERE (f.owner_id,f.capture_id)=(o.owner_id,o.capture_id)
             AND f.filing_job_id=$3 AND f.filing_attempts=$4)`,
        [owner, job.capture_id, job.id, job.filing_attempts],
      );
      if (published.rowCount) await write(c, published.rows[0]);
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }

  /** Ask for labels chosen from the note's words and publish them over the first ones. */
  private async relabel(
    owner: string,
    job: FilingJob,
    source: ProcessingSource,
  ) {
    const reply = await this.model.organize!(owner, source, {
      signal: AbortSignal.timeout(15_000),
    });
    const chosen = {
      tags: [],
      collections: [],
      ...(reply.organization as object),
    } as Parameters<typeof mergeOrganization>[1];
    // How the owner's other notes write a name can show that it is a person's.
    const { rows: others } = await this.pool.query<{ text: string }>(
      `SELECT coalesce(r.text,c.original_text) AS text FROM captures c
       LEFT JOIN note_revisions r ON (r.owner_id,r.capture_id,r.version)=(c.owner_id,c.id,c.note_version)
       WHERE c.owner_id=$1 AND c.id<>$2 AND EXISTS(SELECT 1 FROM unnest($3::text[]) l
         WHERE strpos(lower(coalesce(r.text,c.original_text)),lower(l))>0)
       ORDER BY c.created_at DESC LIMIT 200`,
      [
        owner,
        job.capture_id,
        chosen.collections
          .filter((item) => item.kind === "project")
          .map((item) => item.label),
      ],
    );
    await this.whileCurrent(owner, job, async (c, published) => {
      const organization = validateOrganization(source, {
        ...mergeOrganization(
          published,
          chosen,
          source.originalText,
          others.map((row) => row.text),
        ),
        title: published.title,
      });
      await publishOrganization(c, owner, job, source.capturedAt, organization);
    });
  }

  /** Try once more to file one note whose first attempt failed or was interrupted. */
  private async refile(owner: string) {
    const {
      rows: [job],
    } = await this.pool.query<FilingJob>(
      `UPDATE note_organization SET filing_attempts=filing_attempts+1,filing_after=now()+interval '2 minutes'
       WHERE owner_id=$1 AND capture_id=(
         SELECT n.capture_id FROM note_organization n
         JOIN current_note_organization org USING(owner_id,capture_id)
         WHERE n.owner_id=$1 AND n.filing_job_id=org.job_id AND n.filing_after<=now()
         ORDER BY n.filing_after LIMIT 1 FOR UPDATE OF n SKIP LOCKED)
       RETURNING job_id AS id,capture_id,note_version,source_revision,filing_attempts`,
      [owner],
    );
    if (!job) return;
    // The last attempt was interrupted, or nothing here chooses labels any more.
    if (!this.model.organize || job.filing_attempts > FILING_ATTEMPTS)
      return this.link(owner, job);
    const {
      rows: [row],
    } = await this.pool.query(sourceRowSql, [owner, job.capture_id]);
    if (row) await this.file(owner, job, processingSource(row, job));
  }

  /** Extract outside transactions, then recheck source, lease, revision, and generation before publishing derivatives. */
  private async process(owner: string, job: any) {
    // The 90 second lease, less time to publish.
    const until = Date.now() + 80_000;
    try {
      const result = await this.pool.query(sourceRowSql, [
        owner,
        job.capture_id,
      ]);
      if (!result.rowCount) return;
      const r = result.rows[0];
      if (
        r.note_version !== job.note_version ||
        (r.correction_version ?? 0) !== job.source_revision
      )
        throw new Error("source_revision_changed");
      // Avoid paid calls for requests already invalidated before this lease began.
      // The commit-time check below remains necessary for concurrent requests.
      const newer = await this.pool.query(
        "SELECT 1 FROM processing_jobs WHERE owner_id=$1 AND capture_id=$2 AND source_revision=$3 AND generation>$4 AND note_version=$5",
        [
          owner,
          job.capture_id,
          job.source_revision,
          job.generation,
          job.note_version,
        ],
      );
      if (newer.rowCount) throw new Error("generation_superseded");
      const source = processingSource(r, job);
      const github = await this.githubSource(owner, job.capture_id);
      if (github) source.github = github.evidence;
      const extracted = await this.bounded(until, (signal) =>
        this.model.extract(owner, source, { signal }),
      );
      const candidates = validateCandidates(source, extracted.candidates);
      const organization = source.organizeNote
        ? validateOrganization(source, extracted.organization)
        : null;
      await this.githubSource(owner, job.capture_id, github?.generation);
      const quotes = [
        ...new Set(candidates.map((candidate) => candidate.quote)),
      ];
      const current = await this.pool.query(
        "SELECT 1 FROM processing_jobs WHERE owner_id=$1 AND id=$2 AND lease_token=$3 AND status='running' AND lease_expires_at>now()",
        [owner, job.id, job.lease_token],
      );
      if (!current.rowCount) throw new Error("source_or_lease_invalid");
      const vectorsByQuote = new Map<string, number[]>();
      if (quotes.length) {
        const cached = await this.pool.query<{ quote: string; vector: string }>(
          `SELECT DISTINCT ON (m.text) m.text AS quote,e.embedding::text AS vector
           FROM memories m JOIN memory_embeddings e ON (e.owner_id,e.memory_id)=(m.owner_id,m.id)
           WHERE m.owner_id=$1 AND m.capture_id=$2 AND m.text=ANY($3::text[])
             AND e.model=$4 AND e.dimensions=$5
           ORDER BY m.text,m.is_current DESC,m.created_at DESC,m.id`,
          [
            owner,
            job.capture_id,
            quotes,
            this.model.embeddingModel,
            this.model.dimensions,
          ],
        );
        for (const row of cached.rows) {
          vectorsByQuote.set(
            row.quote,
            validateVectors(
              [JSON.parse(row.vector)],
              1,
              this.model.dimensions,
            )[0]!,
          );
        }
        const missing = quotes.filter((quote) => !vectorsByQuote.has(quote));
        if (missing.length) {
          const embedded = await this.bounded(until, (signal) =>
            this.model.embed(owner, missing, "document", { signal }),
          );
          validateVectors(
            embedded.vectors,
            missing.length,
            this.model.dimensions,
          ).forEach((vector, index) =>
            vectorsByQuote.set(missing[index]!, vector),
          );
        }
      }
      const vectors = candidates.map((candidate) =>
        vectorsByQuote.get(candidate.quote)!,
      );
      const adjudicated =
        // With a label choice, links are made after it, by rules and the pair check only.
        organization && this.model.adjudicateConnection && !this.model.organize
          ? await this.bounded(until, (signal) =>
              adjudicateCandidatePair(
                this.pool,
                this.model,
                owner,
                job.capture_id,
                candidates,
                vectors,
                organization.collections,
                async () => {
                  const active = await this.pool.query(
                    `SELECT 1 FROM processing_jobs j
                     JOIN captures c ON (c.owner_id,c.id)=(j.owner_id,j.capture_id)
                     WHERE j.owner_id=$1 AND j.id=$2 AND j.lease_token=$3
                       AND j.status='running' AND j.lease_expires_at>now()
                       AND c.note_version=j.note_version
                       AND j.source_revision=coalesce((SELECT max(r.version)
                         FROM corrections r WHERE r.owner_id=j.owner_id AND r.capture_id=j.capture_id),0)
                       AND NOT EXISTS(SELECT 1 FROM processing_jobs n
                         WHERE (n.owner_id,n.capture_id,n.note_version,n.source_revision)
                           =(j.owner_id,j.capture_id,j.note_version,j.source_revision)
                           AND n.generation>j.generation)`,
                    [owner, job.id, job.lease_token],
                  );
                  return Boolean(active.rowCount);
                },
                signal,
              ),
            ).catch(() => undefined)
          : undefined;
      const c = await this.pool.connect();
      try {
        await c.query("BEGIN");
        await lockGithub(c, owner);
        await this.githubSource(owner, job.capture_id, github?.generation, c);
        const capture = await c.query(
          "SELECT note_version FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",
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
        if (
          capture.rows[0].note_version !== job.note_version ||
          rev !== job.source_revision
        )
          throw new Error("source_revision_changed");
        const newer = await c.query(
          "SELECT 1 FROM processing_jobs WHERE owner_id=$1 AND capture_id=$2 AND source_revision=$3 AND generation>$4 AND note_version=$5",
          [
            owner,
            job.capture_id,
            job.source_revision,
            job.generation,
            job.note_version,
          ],
        );
        if (newer.rowCount) throw new Error("generation_superseded");
        // Carry owner decisions onto re-extracted memories. A claim is the exact
        // (source_kind, NFKC/whitespace-normalised quote) pair; matching is not
        // semantic. For each claim, the latest content decision (accepted/rejected)
        // and latest temporal decision (active/superseded) across all earlier
        // memories of this capture are considered in capture-lock review order.
        // Transaction start timestamps cannot represent concurrent commit order.
        //  - rejected carries across source revisions and by quote alone, even if a
        //    later extraction reads the same quote differently: it only suppresses,
        //    and the owner overrides it by accepting the new memory.
        //  - accepted, active and superseded carry only when that latest decision
        //    was made on a memory of the same source_revision as this job, so a
        //    correction never inherits confirmation of text it replaced.
        //  - they also carry only when the new memory has the same interpretation
        //    (kind, attribution, subject, predicate, value; an accepted decision
        //    also needs the same extracted temporal state). For these decisions, a
        //    reworded or reattributed reading of an identical quote is a new claim
        //    to review; a temporal decision still carries if only the extracted
        //    temporal state differs.
        //  - a latest decision that does not qualify is not skipped back to an
        //    older one (an owner who reversed a rejection is not re-rejected).
        // Identical quotes within one capture share one claim and collapse to the
        // latest decision. Copied rows are marked origin='carried'.
        const prior = (
          await c.query(
            // All writers assign monotonic orders under the same capture lock.
            `SELECT m.source_kind,m.text,m.source_revision,COALESCE(j.note_version,0) note_version,m.memory_type,m.attribution,m.subject,m.predicate,m.value,m.temporal_state,r.decision FROM memory_reviews r JOIN memories m ON m.owner_id=r.owner_id AND m.id=r.memory_id LEFT JOIN processing_jobs j ON j.owner_id=m.owner_id AND j.id=m.job_id WHERE r.owner_id=$1 AND m.capture_id=$2 ORDER BY r.review_order`,
            [owner, job.capture_id],
          )
        ).rows;
        const claimKey = (kind: string, text: string) =>
          kind + "\u0000" + text.normalize("NFKC").replace(/\s+/g, " ").trim();
        type Latest = {
          decision: string;
          sameRevision: boolean;
          reading: string;
          temporalState: string;
        };
        const reading = (
          kind: string,
          attribution: string,
          subject: string,
          predicate: string,
          value: string,
        ) =>
          JSON.stringify([
            kind,
            attribution,
            subject,
            predicate,
            value.normalize("NFKC").replace(/\s+/g, " ").trim(),
          ]);
        const latest = new Map<
          string,
          { content?: Latest; temporal?: Latest }
        >();
        for (const r of prior) {
          const key = claimKey(r.source_kind, r.text);
          const entry = latest.get(key) ?? {};
          const seen = {
            decision: r.decision as string,
            sameRevision:
              r.source_revision === job.source_revision &&
              r.note_version === job.note_version,
            reading: reading(
              r.memory_type,
              r.attribution,
              r.subject,
              r.predicate,
              r.value,
            ),
            temporalState: r.temporal_state as string,
          };
          if (["accepted", "rejected"].includes(r.decision))
            entry.content = seen;
          else if (["active", "superseded"].includes(r.decision))
            entry.temporal = seen;
          latest.set(key, entry);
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
            `INSERT INTO memories(id,owner_id,capture_id,kind,text,evidence_kind,span_start,span_end,source_sha256,model,prompt_version,version,confidence,review_state,memory_type,source_kind,correction_id,subject,predicate,value,entities,temporal_state,attribution,processing_version,source_revision,job_id,is_current,candidate_key,has_rationale,claim_status) VALUES($1,$2,$3,'claim',$4,'quotation',$5,$6,$7,$8,$9,$10,$11,'unreviewed',$12,$13,$14,$15,$16,$17,$18,$19,$20,$9,$21,$22,true,$23,$24,$25)`,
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
              v.rationale === true,
              source.github ? (v.claimStatus ?? "uncertain") : "uncertain",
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
          // Re-apply the qualifying decisions for this exact claim (rules above):
          // content decision at version 1, temporal decision next.
          const found = latest.get(claimKey(v.source, v.quote));
          const now = reading(
            v.kind,
            v.attribution,
            v.subject,
            v.predicate,
            v.value,
          );
          const content =
            found?.content &&
            (found.content.decision === "rejected" ||
              (found.content.sameRevision &&
                found.content.reading === now &&
                found.content.temporalState === v.temporal))
              ? found.content.decision
              : undefined;
          const temporal =
            found?.temporal?.sameRevision &&
            found.temporal.reading === now &&
            ["active", "superseded"].includes(found.temporal.decision)
              ? found.temporal.decision
              : undefined;
          let reviewVersion = 0;
          for (const decision of [content, temporal])
            if (decision)
              await c.query(
                `INSERT INTO memory_reviews(id,owner_id,memory_id,version,decision,idempotency_key,origin,review_order)
                 SELECT gen_random_uuid(),$1,$2,$3,$4,gen_random_uuid(),'carried',COALESCE(MAX(r.review_order),0)+1
                 FROM memory_reviews r JOIN memories m ON m.owner_id=r.owner_id AND m.id=r.memory_id
                 WHERE r.owner_id=$1 AND m.capture_id=$5`,
                [owner, id, ++reviewVersion, decision, job.capture_id],
              );
        }
        if (organization) {
          await publishOrganization(
            c,
            owner,
            job,
            source.capturedAt,
            organization,
          );
          // Links wait for the final labels; only the owner's reviewed ones move to the new memories now.
          if (this.model.organize) {
            await c.query(
              "UPDATE note_organization SET filing_job_id=job_id,filing_attempts=1,filing_after=now()+interval '2 minutes' WHERE owner_id=$1 AND capture_id=$2",
              [owner, job.capture_id],
            );
            await keepReviewedLinks(c, owner, job.capture_id);
          } else
            await publishNoteRelationships(
              c,
              owner,
              job.capture_id,
              job.id,
              adjudicated,
              this.unchecked(),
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
      // The note's memories are saved. A failure here leaves the organization published above.
      if (organization && this.model.organize)
        await this.file(owner, { ...job, filing_attempts: 1 }, source).catch(
          () => this.onFailure?.("filing_failed"),
        );
    } catch (error) {
      const safe = [
        "fixture_unknown_source",
        "invalid_provenance",
        "invalid_candidates",
        "invalid_embedding",
        "source_or_lease_invalid",
        "github_source_inactive",
        "source_revision_changed",
        "generation_superseded",
        "model_quota_exceeded",
        "model_request_over_budget",
        "model_timeout",
        "model_http_error",
        "model_response_too_large",
        "model_output_truncated",
      ];
      const cap = (error as { cap?: unknown }).cap;
      const code =
        error instanceof Error && safe.includes(error.message)
          ? error.message === "model_quota_exceeded" &&
            (cap === "monthly" || cap === "total")
            ? `model_quota_${cap}_exceeded`
            : error.message
          : "processing_failed";
      const e = error as { status?: unknown; operation?: unknown };
      this.onFailure?.(
        code,
        code === "model_http_error" &&
          Number.isInteger(e.status) &&
          typeof e.operation === "string"
          ? { status: e.status as number, operation: e.operation }
          : undefined,
      );
      const terminal = [
        "source_revision_changed",
        "generation_superseded",
        "source_or_lease_invalid",
        "github_source_inactive",
      ].includes(code);
      // An exhausted daily budget is not this job's fault: keep it retryable, return
      // the attempt, and wait for the next quota period. The boundary is the exact
      // expression the quota check uses (model.ts: date_trunc('day', now())).
      const deferred = (quotaErrorCodes as readonly string[]).includes(code);
      const c = await this.pool.connect();
      try {
        await c.query("BEGIN");
        await c.query(
          "SELECT id FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",
          [owner, job.capture_id],
        );
        const failed = await c.query(
          "UPDATE processing_jobs SET status='failed',error_code=$4,lease_token=NULL,lease_expires_at=NULL,attempts=CASE WHEN $6 THEN GREATEST(attempts-1,0) ELSE attempts END,available_at=CASE WHEN $6 THEN date_trunc('day',now())+interval '1 day' ELSE now()+interval '5 seconds' END,finished_at=CASE WHEN NOT $6 AND (attempts>=3 OR $5) THEN now() ELSE NULL END WHERE owner_id=$1 AND id=$2 AND lease_token=$3",
          [owner, job.id, job.lease_token, code, terminal, deferred],
        );
        // A replaced lease cannot mutate capture state after another runner publishes.
        if (failed.rowCount)
          await c.query(
            `UPDATE captures SET state=$6 WHERE owner_id=$1 AND id=$2 AND ${currentGeneration}`,
            [
              owner,
              job.capture_id,
              job.source_revision,
              job.generation,
              job.note_version,
              deferred ? "queued" : "failed",
            ],
          );
        await c.query("COMMIT");
      } catch (error) {
        await c.query("ROLLBACK");
        throw error;
      } finally {
        c.release();
      }
    }
  }
  /**
   * Bound adapter latency even for custom adapters: the configured model timeout, never past the lease.
   * The signal cancels the call itself; the local timeout handle is always released.
   */
  private async bounded<T>(
    until: number,
    call: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const stop = new AbortController();
    const configured = this.model.timeoutMs;
    const limit = Math.max(
      1,
      Math.min(
        configured === undefined ? 35000 : configured + 5000,
        until - Date.now(),
      ),
    );
    try {
      return await Promise.race([
        call(stop.signal),
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => {
            stop.abort();
            reject(new Error("model_timeout"));
          }, limit);
        }),
      ]);
    } finally {
      clearTimeout(timer!);
    }
  }
}
