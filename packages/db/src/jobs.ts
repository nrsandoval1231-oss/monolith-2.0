import type { PoolClient } from "pg";
/** Atomically enqueue the latest source revision under a capture lock, preserving request-key replay and generation order. */
export async function enqueueJob(
  client: PoolClient,
  owner: string,
  captureId: string,
  version: string,
  requestKey?: string,
) {
  const capture = await client.query(
    "SELECT id FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",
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
