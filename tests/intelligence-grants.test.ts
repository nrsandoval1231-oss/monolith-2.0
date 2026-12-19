import { OrganizationRepository } from "@monolith/db/organization";
import { beforeAll, afterAll, test, expect } from "vitest";
import { Pool } from "pg";
import { testPool, testDatabaseUrl } from "./db";
import { migrate } from "@monolith/db/migrate";
import { CaptureRepository } from "@monolith/db";
import { LifecycleRepository } from "@monolith/db/lifecycle";
import { ProcessingRepository } from "@monolith/db/processing";
import { RecallRepository } from "@monolith/db/recall";
import { ExportRepository } from "@monolith/db/export";
import { fixtureModel, fixtureSources } from "@monolith/memory";
const admin = testPool();
function restrictedPool(role: string) {
  const url = new URL(testDatabaseUrl);
  const options = url.searchParams.get("options")?.trim();
  url.searchParams.set(
    "options",
    [options, `-c role=${role}`].filter(Boolean).join(" "),
  );
  return new Pool({
    connectionString: url.toString(),
    max: 1,
    idleTimeoutMillis: 0,
  });
}
beforeAll(() => migrate(admin));
afterAll(() => admin.end());
test("restricted runtime role processes, corrects, reviews, exports and deletes without original write grants", async () => {
  const role = "intelligence_test_" + crypto.randomUUID().replaceAll("-", "");
  const owner = "restricted-" + crypto.randomUUID();
  const pool = restrictedPool(role);
  await admin.query(`CREATE ROLE ${role} NOLOGIN`);
  try {
    await admin.query(
      `GRANT ${role} TO CURRENT_USER WITH SET TRUE, INHERIT FALSE`,
    );
    await admin.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await admin.query(
      `GRANT SELECT ON users,captures,audit_events,corrections,note_revisions,capture_tombstones,object_deletion_tasks,artifacts,processing_jobs,memories,memory_embeddings,memory_relationships,memory_reviews,model_usage,github_connections,github_repositories,github_sync_runs,github_documents,github_versions,github_observations,current_note_organization,note_organization,note_organization_overrides TO ${role}`,
    );
    await admin.query(
      `GRANT INSERT ON users,captures,audit_events,corrections,capture_tombstones,object_deletion_tasks,processing_jobs,memories,memory_embeddings,memory_relationships,memory_reviews,model_usage,note_organization,note_organization_overrides TO ${role}`,
    );
    await admin.query(
      `GRANT DELETE ON captures,memory_relationships TO ${role}`,
    );
    await admin.query(
      `GRANT UPDATE(blocked,current_observation_id) ON github_documents TO ${role}`,
    );
    await admin.query(`GRANT UPDATE(state) ON captures TO ${role}`);
    await admin.query(
      `GRANT UPDATE(processor_version,status,attempts,lease_token,lease_expires_at,available_at,error_code,finished_at) ON processing_jobs TO ${role}`,
    );
    await admin.query(
      `GRANT UPDATE(is_current,review_state) ON memories TO ${role}`,
    );
    await admin.query(
      `GRANT UPDATE(status) ON memory_relationships TO ${role}`,
    );
    await admin.query(
      `GRANT UPDATE(status,input_tokens,output_tokens,embedding_tokens,cost_microusd) ON model_usage TO ${role}`,
    );
    await admin.query(
      `GRANT UPDATE(note_version,source_revision,job_id,title,tags,collections) ON note_organization TO ${role}`,
    );
    await admin.query(
      `GRANT UPDATE(version,title,tags,excluded_collections) ON note_organization_overrides TO ${role}`,
    );
    expect(
      (
        await admin.query(
          "SELECT has_column_privilege($1,'captures','original_text','UPDATE') AS original_update, has_column_privilege($1,'corrections','text','UPDATE') AS correction_update",
          [role],
        )
      ).rows[0],
    ).toEqual({ original_update: false, correction_update: false });
    expect((await pool.query("SELECT current_user AS role")).rows[0].role).toBe(
      role,
    );
    const model = fixtureModel(),
      captures = new CaptureRepository(pool, {
        processingVersion: model.version,
      }),
      life = new LifecycleRepository(pool),
      processing = new ProcessingRepository(pool, model),
      recall = new RecallRepository(pool, model);
    const { capture } = await captures.create(owner, {
      originalText: fixtureSources[0],
      capturedAt: "2026-11-01T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    });
    await processing.runBatch(owner);
    expect((await processing.status(owner, capture.id))?.[0].status).toBe(
      "completed",
    );
    await life.correct(owner, capture.id, {
      text: fixtureSources[1],
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    });
    await processing.runBatch(owner);
    const organizations = new OrganizationRepository(pool);
    const versions = [model.version];
    expect((await organizations.get(owner, capture.id, versions))?.status).toBe(
      "ready",
    );
    await organizations.patch(
      owner,
      capture.id,
      { noteVersion: 0, operationVersion: 0, title: "My own title" },
      versions,
    );
    await organizations.patch(
      owner,
      capture.id,
      { noteVersion: 0, operationVersion: 1, tags: [] },
      versions,
    );
    const result = await recall.recall(owner, "What changed about Monolith?");
    expect(result.evidence).toHaveLength(1);
    await recall.review(owner, result.evidence[0].id, {
      decision: "accepted",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    });
    const output = JSON.parse(await new ExportRepository(pool).snapshot(owner));
    expect(output.embeddings).toHaveLength(2);
    expect(output.noteOrganization).toHaveLength(1);
    expect(output.noteOrganizationOverrides).toMatchObject([
      { title: "My own title", tags: [] },
    ]);
    await expect(
      pool.query(
        "UPDATE captures SET original_text='overwrite' WHERE owner_id=$1",
        [owner],
      ),
    ).rejects.toMatchObject({ code: "42501" });
    expect((await pool.query("SELECT current_user AS role")).rows[0].role).toBe(
      role,
    );
    await expect(
      pool.query("UPDATE corrections SET text='overwrite' WHERE owner_id=$1", [
        owner,
      ]),
    ).rejects.toMatchObject({ code: "42501" });
    expect((await pool.query("SELECT current_user AS role")).rows[0].role).toBe(
      role,
    );
    expect((await pool.query("SELECT current_user AS role")).rows[0].role).toBe(
      role,
    );
    expect((await life.delete(owner, capture.id))?.activeDataDeleted).toBe(
      true,
    );
    expect((await recall.recall(owner, "Monolith")).evidence).toEqual([]);
  } finally {
    await pool.end();
    await admin.query("DELETE FROM users WHERE id=$1", [owner]);
    await admin.query(
      `GRANT ${role} TO CURRENT_USER WITH SET TRUE, INHERIT TRUE`,
    );
    await admin.query(`DROP OWNED BY ${role}`);
    await admin.query(`REVOKE ${role} FROM CURRENT_USER`);
    await admin.query(`DROP ROLE ${role}`);
  }
});
