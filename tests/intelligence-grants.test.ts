import { spawnSync } from "node:child_process";
import { OrganizationRepository } from "@monolith/db/organization";
import { beforeAll, afterAll, test, expect } from "vitest";
import { Pool, escapeLiteral } from "pg";
import { testPool, testDatabaseUrl } from "./db";
import { migrate } from "@monolith/db/migrate";
import { CaptureRepository } from "@monolith/db";
import { LifecycleRepository } from "@monolith/db/lifecycle";
import { ProcessingRepository } from "@monolith/db/processing";
import { RecallRepository } from "@monolith/db/recall";
import { ExportRepository } from "@monolith/db/export";
import {
  fixtureModel,
  fixtureSources,
  riversideSources,
} from "@monolith/memory";
import { runOwnerBatch } from "../apps/worker/src/runner";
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
      `GRANT SELECT ON users,captures,audit_events,corrections,note_revisions,capture_tombstones,object_deletion_tasks,artifacts,processing_jobs,memories,memory_embeddings,memory_relationships,memory_reviews,model_usage,github_connections,github_repositories,github_sync_runs,github_documents,github_versions,github_observations,current_note_organization,note_organization,note_organization_overrides,note_relationships,current_note_relationships,note_relationship_reviews,memory_connection_projection,note_passages,note_index_attempts TO ${role}`,
    );
    await admin.query(
      `GRANT INSERT ON users,captures,audit_events,corrections,capture_tombstones,object_deletion_tasks,processing_jobs,memories,memory_embeddings,memory_relationships,memory_reviews,model_usage,note_organization,note_organization_overrides,note_relationships,note_passages,note_index_attempts TO ${role}`,
    );
    await admin.query(
      `GRANT DELETE ON captures,memory_relationships,note_passages,note_index_attempts TO ${role}`,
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
      `GRANT UPDATE(status,input_tokens,output_tokens,embedding_tokens,cost_microusd,cached_input_tokens,reasoning_tokens,cache_write_tokens,cache_write_accounted) ON model_usage TO ${role}`,
    );
    await admin.query(
      `GRANT UPDATE(note_version,source_revision,job_id,title,tags,collections,related_job_id) ON note_organization TO ${role}`,
    );
    await admin.query(
      `GRANT UPDATE(from_memory_id,to_memory_id,type,rationale,confidence,basis,legacy_rejected) ON note_relationships TO ${role}`,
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

test("personal processor grants support idle catch-up and edited note publication without API write grants", async () => {
  const url = new URL(testDatabaseUrl);
  const role = "processor_test_" + crypto.randomUUID().replaceAll("-", "");
  const password = crypto.randomUUID();
  const owner = "worker-" + crypto.randomUUID();
  const workerUrl = new URL(url);
  workerUrl.username = role;
  workerUrl.password = password;
  const worker = new Pool({ connectionString: workerUrl.toString() });
  await admin.query(
    `CREATE ROLE ${role} LOGIN PASSWORD ${escapeLiteral(password)}`,
  );
  try {
    // Exercise the same grant helper invoked by personal provisioning after its base grants.
    await admin.query(`GRANT USAGE ON SCHEMA public TO ${role};
      GRANT SELECT ON users,captures,audit_events,corrections,capture_tombstones,object_deletion_tasks,artifacts,processing_jobs,memories,memory_embeddings,memory_relationships,memory_reviews,model_usage TO ${role};
      GRANT INSERT ON users,captures,audit_events,corrections,capture_tombstones,object_deletion_tasks TO ${role};
      GRANT DELETE ON captures TO ${role};
      GRANT UPDATE (state) ON captures TO ${role};`);
    const setup = spawnSync(
      process.execPath,
      ["infra/personal/apply-processing-grants.mjs", role],
      {
        env: { ...process.env, ADMIN_DATABASE_URL: url.toString() },
        encoding: "utf8",
        timeout: 15000,
      },
    );
    if (setup.error) throw setup.error;
    expect(setup.status, setup.stderr).toBe(0);
    expect(setup.stdout).toContain("privilege verification passed");
    expect(
      (await worker.query("SELECT session_user, current_user")).rows[0],
    ).toEqual({ session_user: role, current_user: role });

    const env = {
      NODE_ENV: "development",
      MEMORY_MODE: "fixture",
      PROCESSOR_OWNER_ID: owner,
    };
    const failures: string[] = [];
    const run = () => runOwnerBatch(worker, env, (code) => failures.push(code));
    expect(await run()).toBe(0);

    const model = fixtureModel();
    const { capture } = await new CaptureRepository(admin).create(owner, {
      originalText: riversideSources.update,
      capturedAt: "2026-03-18T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    });
    const processing = new ProcessingRepository(admin, model);
    expect(await processing.status(owner, capture.id)).toEqual([]);
    expect(await run()).toBe(1);
    expect(failures).toEqual([]);
    expect(await processing.status(owner, capture.id)).toMatchObject([
      { status: "completed", attempts: 1 },
    ]);
    const currentOrganization = () =>
      worker.query(
        "SELECT note_version,title,tags FROM current_note_organization WHERE owner_id=$1 AND capture_id=$2",
        [owner, capture.id],
      );
    expect((await currentOrganization()).rows).toEqual([
      {
        note_version: 0,
        title: "Riverside update",
        tags: ["Utility service", "Temporary power"],
      },
    ]);

    const { capture: earlier } = await new CaptureRepository(admin).create(
      owner,
      {
        originalText: riversideSources.call,
        capturedAt: "2026-03-03T12:00:00.000Z",
        idempotencyKey: crypto.randomUUID(),
      },
    );
    expect(await run()).toBe(1);
    const currentLinks = () =>
      worker.query(
        "SELECT from_capture_id,to_capture_id,type,from_note_version FROM current_note_relationships WHERE owner_id=$1",
        [owner],
      );
    expect((await currentLinks()).rows).toEqual([
      {
        from_capture_id: capture.id,
        to_capture_id: earlier.id,
        type: "temporal_follow_up",
        from_note_version: 0,
      },
    ]);

    const captureEditor = new CaptureRepository(admin, {
      processingVersion: model.version,
    });
    await captureEditor.revise(owner, capture.id, {
      expectedVersion: 0,
      operationId: crypto.randomUUID(),
      text: riversideSources.revisedUpdate,
    });
    expect((await currentOrganization()).rows).toEqual([]);
    expect(await run()).toBe(1);
    expect(failures).toEqual([]);
    expect((await currentOrganization()).rows).toMatchObject([
      { note_version: 1, title: "Riverside update" },
    ]);
    expect((await currentLinks()).rows).toMatchObject([
      { from_note_version: 1 },
    ]);
    expect(await captureEditor.revision(owner, capture.id, 0)).toMatchObject({
      text: riversideSources.update,
    });
    const detail = await new RecallRepository(worker, model).detail(
      owner,
      capture.id,
    );
    expect(detail?.current).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          noteVersion: 1,
          quote: expect.stringContaining("September"),
        }),
      ]),
    );
    expect(
      detail?.current.every(({ quote }) => !quote.includes("August")),
    ).toBe(true);
    expect(detail?.history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ quote: expect.stringContaining("August") }),
      ]),
    );

    // Simulate an existing completed job from before the organization projection was added.
    await admin.query(
      "DELETE FROM note_organization WHERE owner_id=$1 AND capture_id=$2",
      [owner, capture.id],
    );
    expect(await run()).toBe(1);
    expect(failures).toEqual([]);
    expect((await currentOrganization()).rows).toMatchObject([
      { note_version: 1 },
    ]);
    expect(await run()).toBe(0);
    expect(await processing.status(owner, capture.id)).toHaveLength(3);

    const readOnlySources = [
      "note_revisions",
      "current_note_organization",
      "github_connections",
      "github_repositories",
      "github_documents",
      "github_versions",
      "github_observations",
    ];
    const writes = await worker.query<{ relation: string }>(
      `SELECT relation FROM unnest($1::text[]) AS t(relation)
       WHERE has_any_column_privilege(relation,'INSERT,UPDATE') OR has_table_privilege(relation,'DELETE,TRUNCATE')`,
      [readOnlySources],
    );
    expect(writes.rows).toEqual([]);
    for (const table of [
      "note_organization_overrides",
      "note_relationship_reviews",
      "github_auth_states",
      "github_sync_runs",
    ])
      await expect(
        worker.query(`SELECT 1 FROM ${table} LIMIT 1`),
      ).rejects.toMatchObject({ code: "42501" });
    await expect(
      worker.query("UPDATE note_organization SET owner_id=owner_id"),
    ).rejects.toMatchObject({ code: "42501" });
  } finally {
    await worker.end();
    await admin.query("DELETE FROM users WHERE id=$1", [owner]);
    await admin.query(`DROP OWNED BY ${role}`);
    await admin.query(`DROP ROLE ${role}`);
  }
}, 30000);
