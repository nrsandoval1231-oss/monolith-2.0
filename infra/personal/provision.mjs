// Fresh local personal database bootstrap. Credentials enter only through the process
// environment and are never printed. Safe to rerun: migrations and grants are additive.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { migrate } from "../../packages/db/src/migrate.ts";

const url = process.env.PERSONAL_ADMIN_DATABASE_URL;
const expectedPort = process.env.PERSONAL_DB_PORT || "55433";
const passwords = {
  api: process.env.PERSONAL_API_PASSWORD,
  processor: process.env.PERSONAL_PROCESSOR_PASSWORD,
  backup: process.env.PERSONAL_BACKUP_PASSWORD,
};
if (!url || Object.values(passwords).some((value) => !value)) {
  throw new Error("Personal provisioning environment is incomplete");
}
const target = new URL(url);
if (
  target.protocol !== "postgresql:" ||
  target.hostname !== "127.0.0.1" ||
  target.port !== expectedPort ||
  decodeURIComponent(target.username) !== "monolith_alpha_admin" ||
  target.pathname !== "/monolith_alpha_personal" ||
  target.search ||
  target.hash
) {
  throw new Error(
    "Refusing provisioning: only the configured local personal database is allowed",
  );
}
const db = new pg.Pool({ connectionString: url, max: 1 });
const roleNames = {
  api: "monolith_alpha_api",
  processor: "monolith_alpha_processor",
  backup: "monolith_alpha_backup",
};
const quoteLiteral = (value) => `'${value.replaceAll("'", "''")}'`;
let stage = "target identification";
try {
  const identity = await db.query(
    "SELECT current_database() AS db, current_user AS role",
  );
  if (
    identity.rows[0].db !== "monolith_alpha_personal" ||
    identity.rows[0].role !== "monolith_alpha_admin"
  ) {
    throw new Error(
      "Refusing provisioning: connected database or admin role did not match the personal target",
    );
  }
  stage = "schema migrations";
  await migrate(db); // applies all checked-in migrations, including 014

  stage = "runtime login setup";
  for (const key of Object.keys(roleNames)) {
    const role = roleNames[key];
    await db.query(
      `DO $block$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=${quoteLiteral(role)}) THEN CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT; END IF; END $block$`,
    );
    const alter = await db.query(
      "SELECT format('ALTER ROLE %I PASSWORD %L', $1::text, $2::text) AS statement",
      [role, passwords[key]],
    );
    await db.query(alter.rows[0].statement);
    await db.query(
      `GRANT CONNECT ON DATABASE monolith_alpha_personal TO ${role}`,
    );
  }
  await db.query(
    "REVOKE CONNECT ON DATABASE monolith_alpha_personal FROM PUBLIC",
  );
  await db.query(
    "GRANT CONNECT ON DATABASE monolith_alpha_personal TO monolith_alpha_admin",
  );

  stage = "runtime base grants";
  // Shared API base grants; notebook-grants adds revision, owner override and review writes.
  await db.query(`GRANT USAGE ON SCHEMA public TO ${roleNames.api}`);
  await db.query(
    `GRANT SELECT ON users,captures,audit_events,corrections,note_revisions,capture_tombstones,object_deletion_tasks,artifacts,processing_jobs,memories,memory_embeddings,memory_relationships,memory_reviews,model_usage,github_connections,github_repositories,github_sync_runs,github_documents,github_versions,github_observations,current_note_organization,note_organization,note_organization_overrides,note_relationships,current_note_relationships,note_relationship_reviews,memory_connection_projection,note_passages,note_index_attempts TO ${roleNames.api}`,
  );
  await db.query(
    `GRANT INSERT ON users,captures,audit_events,corrections,note_revisions,capture_tombstones,object_deletion_tasks TO ${roleNames.api}`,
  );
  await db.query(`GRANT DELETE ON captures TO ${roleNames.api}`);
  await db.query(`GRANT UPDATE (state) ON captures TO ${roleNames.api}`);
  await db.query(`GRANT SELECT ON note_organization TO ${roleNames.api}`);
  await db.query(
    `GRANT UPDATE (blocked,current_observation_id) ON github_documents TO ${roleNames.api}`,
  );
  const notebook = await readFile(
    new URL("../cloudflare/notebook-grants.sql", import.meta.url),
    "utf8",
  );
  const notebookSql = notebook
    .replace(/^\s*\\.*$/gm, "")
    .replaceAll(':"app_role"', `"${roleNames.api}"`);
  await db.query(notebookSql);

  // Worker has baseline read/queue permissions and the verified least-privilege delta.
  await db.query(`GRANT USAGE ON SCHEMA public TO ${roleNames.processor}`);
  await db.query(
    `GRANT SELECT ON users,captures,audit_events,corrections,note_revisions,capture_tombstones,object_deletion_tasks,artifacts,processing_jobs,memories,memory_embeddings,memory_relationships,memory_reviews,model_usage,github_connections,github_repositories,github_sync_runs,github_documents,github_versions,github_observations,current_note_organization,note_organization,note_organization_overrides,note_relationships,current_note_relationships,note_relationship_reviews,memory_connection_projection,note_passages,note_index_attempts TO ${roleNames.processor}`,
  );
  await db.query(
    `GRANT INSERT ON users,captures,audit_events,corrections,capture_tombstones,object_deletion_tasks,processing_jobs,memories,memory_embeddings,memory_relationships,memory_reviews,model_usage,note_organization,note_relationships TO ${roleNames.processor}`,
  );
  await db.query(
    `GRANT UPDATE (direction,provenance) ON note_relationships TO ${roleNames.processor}`,
  );
  await db.query(
    `GRANT DELETE ON captures, memory_relationships TO ${roleNames.processor}`,
  );
  await db.query(`GRANT UPDATE (state) ON captures TO ${roleNames.processor}`);
  for (const role of [roleNames.api, roleNames.processor]) {
    stage = `${role} processing grants`;
    const helper = spawnSync(
      process.execPath,
      ["infra/cloudflare/apply-processing-grants.mjs", role],
      {
        encoding: "utf8",
        env: { ...process.env, ADMIN_DATABASE_URL: url },
      },
    );
    if (helper.status !== 0)
      throw new Error(`Processing grants failed for ${role}`);
  }

  stage = "read-only backup grants";
  // Backups are read-only by default and automatically retain SELECT on future objects
  // created by the migration owner.
  await db.query(
    `ALTER ROLE ${roleNames.backup} SET default_transaction_read_only = on`,
  );
  await db.query(
    `ALTER ROLE ${roleNames.backup} SET statement_timeout = '30min'`,
  );
  await db.query(`GRANT USAGE ON SCHEMA public TO ${roleNames.backup}`);
  await db.query(
    `GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${roleNames.backup}`,
  );
  await db.query(
    `GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO ${roleNames.backup}`,
  );
  await db.query(
    `ALTER DEFAULT PRIVILEGES FOR ROLE monolith_alpha_admin IN SCHEMA public GRANT SELECT ON TABLES TO ${roleNames.backup}`,
  );
  await db.query(
    `ALTER DEFAULT PRIVILEGES FOR ROLE monolith_alpha_admin IN SCHEMA public GRANT SELECT ON SEQUENCES TO ${roleNames.backup}`,
  );
  const forbidden = await db.query(
    "SELECT has_table_privilege('monolith_alpha_backup','captures','INSERT,UPDATE,DELETE,TRUNCATE') AS backup_write, has_table_privilege('monolith_alpha_api','captures','UPDATE') AS api_table_update, has_table_privilege('monolith_alpha_processor','captures','UPDATE') AS processor_table_update",
  );
  if (
    forbidden.rows[0].backup_write ||
    forbidden.rows[0].api_table_update ||
    forbidden.rows[0].processor_table_update
  ) {
    throw new Error("Restricted role verification failed");
  }
  console.log(
    "Migrations 001-014 and personal API, processor, and read-only backup grants are ready.",
  );
} catch (error) {
  const sqlState =
    typeof error.code === "string" && /^[0-9A-Z]{5}$/.test(error.code)
      ? ` (SQLSTATE ${error.code})`
      : "";
  throw new Error(
    `Personal database provisioning failed during ${stage}${sqlState}`,
  );
} finally {
  await db.end();
}
