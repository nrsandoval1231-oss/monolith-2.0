import type { Pool } from "pg";
import { CaptureRepository } from "../packages/db/src/captures";
import { ProcessingRepository } from "../packages/db/src/processing";
import { fixtureModel, fixtureSources } from "../packages/memory/src/fixtures";
export { fixtureSources };
/** Real capture ledger, durable jobs and processing; deterministic model only. */
export async function seedRetrieval(pool: Pool, owner = "recall-owner") {
  const model = fixtureModel();
  const captures = [];
  const repository = new CaptureRepository(pool, {
    processingVersion: model.version,
  });
  for (const [index, text] of fixtureSources.entries()) {
    const { capture } = await repository.create(owner, {
      originalText: text,
      capturedAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
      idempotencyKey: crypto.randomUUID(),
    });
    captures.push(capture);
  }
  const processor = new ProcessingRepository(pool, model);
  for (let i = 0; i < 10; i++) {
    if (!(await processor.runBatch(owner, 2))) break;
  }
  const counts = (
    await pool.query(
      "SELECT count(*)::int AS n FROM processing_jobs WHERE owner_id=$1 AND status='completed'",
      [owner],
    )
  ).rows[0];
  if (counts.n !== fixtureSources.length)
    throw new Error("fixture_pipeline_incomplete");
  return { model, captures, owner };
}
