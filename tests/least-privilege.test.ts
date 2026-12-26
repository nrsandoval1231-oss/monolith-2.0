import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { Pool } from "pg";
import { testPool, testDatabaseUrl } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "@monolith/db";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { ExportRepository } from "../packages/db/src/export";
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
beforeEach(async () => {
  await admin.query("TRUNCATE users CASCADE");
});
afterAll(() => admin.end());
test("documented restricted runtime grants support the complete lifecycle without original updates", async () => {
  const role = "lifecycle_test_" + crypto.randomUUID().replaceAll("-", "");
  const restricted = restrictedPool(role);
  await admin.query(`CREATE ROLE ${role} NOLOGIN`);
  try {
    await admin.query(
      `GRANT ${role} TO CURRENT_USER WITH SET TRUE, INHERIT FALSE`,
    );
    await admin.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await admin.query(
      `GRANT SELECT ON users,captures,audit_events,corrections,note_revisions,capture_tombstones,object_deletion_tasks,artifacts,processing_jobs,memories,memory_embeddings,memory_relationships,memory_reviews,model_usage,github_connections,github_repositories,github_sync_runs,github_documents,github_versions,github_observations,current_note_organization,note_organization_overrides,note_relationships,current_note_relationships,note_relationship_reviews,memory_connection_projection,note_passages,note_index_attempts TO ${role}`,
    );
    await admin.query(
      `GRANT INSERT ON users,captures,audit_events,corrections,note_revisions,capture_tombstones,object_deletion_tasks TO ${role}`,
    );
    await admin.query(
      `GRANT UPDATE(blocked,current_observation_id) ON github_documents TO ${role}`,
    );
    await admin.query(`GRANT DELETE ON captures TO ${role}`);
    await admin.query(
      `GRANT UPDATE(blocked,current_observation_id) ON github_documents TO ${role}`,
    );
    await admin.query(
      `GRANT UPDATE(state,note_version,edited_at) ON captures TO ${role}`,
    );
    await admin.query(`GRANT UPDATE(is_current) ON memories TO ${role}`);
    expect(
      (
        await admin.query(
          "SELECT has_column_privilege($1,'captures','original_text','UPDATE') AS original_update, has_column_privilege($1,'corrections','text','UPDATE') AS correction_update",
          [role],
        )
      ).rows[0],
    ).toEqual({ original_update: false, correction_update: false });
    expect(
      (await restricted.query("SELECT current_user AS role")).rows[0].role,
    ).toBe(role);
    const captures = new CaptureRepository(restricted),
      lifecycle = new LifecycleRepository(restricted),
      exporter = new ExportRepository(restricted);
    const { capture } = await captures.create("least-privilege-owner", {
      originalText: "Synthetic restricted-role thought.",
      capturedAt: "2026-11-07T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    });
    await lifecycle.correct("least-privilege-owner", capture.id, {
      text: "Restricted role note",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    });
    const revision = await captures.revise(
      "least-privilege-owner",
      capture.id,
      {
        text: "Revised with restricted grants",
        expectedVersion: 0,
        operationId: crypto.randomUUID(),
      },
    );
    expect(revision?.version).toBe(1);
    await expect(
      restricted.query("UPDATE note_revisions SET text='rewrite'"),
    ).rejects.toMatchObject({ code: "42501" });
    expect(
      JSON.parse(await exporter.snapshot("least-privilege-owner")).corrections,
    ).toHaveLength(1);
    await expect(
      restricted.query(
        "UPDATE captures SET original_text='rewrite' WHERE id=$1",
        [capture.id],
      ),
    ).rejects.toMatchObject({ code: "42501" });
    expect(
      (await restricted.query("SELECT current_user AS role")).rows[0].role,
    ).toBe(role);
    expect(
      (await lifecycle.delete("least-privilege-owner", capture.id))
        ?.activeDataDeleted,
    ).toBe(true);
  } finally {
    await restricted.end();
    await admin.query(
      `GRANT ${role} TO CURRENT_USER WITH SET TRUE, INHERIT TRUE`,
    );
    await admin.query(`DROP OWNED BY ${role}`);
    await admin.query(`REVOKE ${role} FROM CURRENT_USER`);
    await admin.query(`DROP ROLE ${role}`);
  }
});
