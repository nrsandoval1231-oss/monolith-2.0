import type { Pool, PoolClient } from "pg";
import type { QueueHealth } from "@monolith/contracts";
/** Atomically enqueue the latest source revision under a capture lock, preserving request-key replay and generation order. */
export async function enqueueJob(
  client: PoolClient,
  owner: string,
  captureId: string,
  version: string,
  requestKey?: string,
) {
  const capture = await client.query(
    "SELECT id,note_version FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",
    [owner, captureId],
  );
  if (!capture.rowCount) return null;
  if (requestKey) {
    const existing = await client.query(
      "SELECT * FROM processing_jobs WHERE owner_id=$1 AND request_key=$2",
      [owner, requestKey],
    );
    if (existing.rowCount) {
      if (existing.rows[0].capture_id !== captureId)
        throw new Error("request_key_conflict");
      return existing.rows[0];
    }
  }
  const revision = (
    await client.query(
      "SELECT coalesce(max(version),0)::int revision FROM corrections WHERE owner_id=$1 AND capture_id=$2",
      [owner, captureId],
    )
  ).rows[0].revision;
  const prior = await client.query(
    "SELECT * FROM processing_jobs WHERE owner_id=$1 AND capture_id=$2 AND source_revision=$3 ORDER BY generation DESC LIMIT 1",
    [owner, captureId, revision],
  );
  if (
    prior.rowCount &&
    prior.rows[0].processor_version === version &&
    prior.rows[0].note_version === capture.rows[0].note_version &&
    !requestKey
  )
    return prior.rows[0];
  const job = (
    await client.query(
      "INSERT INTO processing_jobs(id,owner_id,capture_id,processor_version,status,source_revision,generation,request_key) VALUES($1,$2,$3,$4,'pending',$5,$6,$7) RETURNING *",
      [
        crypto.randomUUID(),
        owner,
        captureId,
        version,
        revision,
        (prior.rows[0]?.generation ?? 0) + 1,
        requestKey ?? null,
      ],
    )
  ).rows[0];
  await client.query(
    "UPDATE captures SET state='queued' WHERE owner_id=$1 AND id=$2",
    [owner, captureId],
  );
  return job;
}

/** Content-free, owner-scoped queue numbers; never includes ids, text or error detail. */
export async function queueHealth(
  pool: Pool,
  owner: string,
): Promise<QueueHealth> {
  // Judge each capture by its newest request (same ordering as the enqueue trigger).
  const row = (
    await pool.query(
      `WITH latest AS (
         SELECT DISTINCT ON (j.capture_id) j.status,j.finished_at,j.error_code,j.created_at,j.lease_expires_at,c.state
         FROM processing_jobs j JOIN captures c ON c.owner_id=j.owner_id AND c.id=j.capture_id
         WHERE j.owner_id=$1 AND j.note_version=c.note_version ORDER BY j.capture_id,j.source_revision DESC,j.generation DESC)
       SELECT
         count(*) FILTER (WHERE status='pending' OR (status='failed' AND finished_at IS NULL) OR (status='running' AND lease_expires_at<now()))::int AS waiting,
         COALESCE(EXTRACT(EPOCH FROM now()-min(created_at) FILTER (WHERE status='pending' OR (status='failed' AND finished_at IS NULL) OR (status='running' AND lease_expires_at<now()))),0)::int AS oldest,
         count(*) FILTER (WHERE state='failed' AND status='failed' AND finished_at IS NOT NULL)::int AS failed,
         count(*) FILTER (WHERE status='failed' AND finished_at IS NULL AND error_code='model_quota_exceeded')::int AS quota_failed
       FROM latest`,
      [owner],
    )
  ).rows[0];
  return {
    waiting: row.waiting,
    oldestWaitingSeconds: Math.max(0, row.oldest),
    failed: row.failed,
    quotaFailed: row.quota_failed,
  };
}

/** Count captures whose newest request is waiting but cannot be claimed by the given processor versions. */
export async function unclaimableJobs(
  pool: Pool,
  owner: string,
  versions: readonly string[],
): Promise<{ count: number; oldestSeconds: number; versions: string[] }> {
  const row = (
    await pool.query(
      `WITH latest AS (
         SELECT DISTINCT ON (capture_id) status,finished_at,attempts,processor_version,created_at
         FROM processing_jobs j WHERE owner_id=$1 AND EXISTS(SELECT 1 FROM captures c WHERE c.owner_id=j.owner_id AND c.id=j.capture_id AND c.note_version=j.note_version) ORDER BY capture_id,source_revision DESC,generation DESC),
       waiting AS (
         SELECT * FROM latest WHERE status IN ('pending','failed') AND finished_at IS NULL AND attempts<3 AND NOT (processor_version=ANY($2::text[])))
       SELECT count(*)::int AS n,COALESCE(EXTRACT(EPOCH FROM now()-min(created_at)),0)::int AS oldest,
         COALESCE((SELECT array_agg(v) FROM (SELECT DISTINCT processor_version v FROM waiting ORDER BY 1 LIMIT 3) d),'{}') AS versions
       FROM waiting`,
      [owner, [...versions]],
    )
  ).rows[0];
  // Versions are model/effort identifiers, never capture content; at most three are reported.
  return {
    count: row.n,
    oldestSeconds: Math.max(0, row.oldest),
    versions: row.versions,
  };
}
