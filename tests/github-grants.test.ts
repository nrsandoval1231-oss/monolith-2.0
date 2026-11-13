import { beforeAll, afterAll, test, expect } from "vitest";
import { readFile } from "node:fs/promises";
import { testPool, testDatabaseUrl } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { GithubRepository } from "../packages/db/src/github";
import { fixtureSources } from "@monolith/memory";
const pool = testPool();
beforeAll(() => migrate(pool));
afterAll(() => pool.end());
test("connector runs with column-level runtime grants; immutable evidence cannot be changed", async () => {
  const c = await pool.connect();
  const role = "github_test_" + crypto.randomUUID().replaceAll("-", "");
  let scoped: typeof pool | undefined;
  try {
    await c.query(`CREATE ROLE ${role} NOLOGIN`);
    await c.query(`GRANT ${role} TO CURRENT_USER WITH SET TRUE, INHERIT FALSE`);
    await c.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await c.query(
      `GRANT SELECT ON users,captures,audit_events,corrections,capture_tombstones,object_deletion_tasks,artifacts,processing_jobs,memories,memory_embeddings,memory_relationships,memory_reviews,model_usage TO ${role}`,
    );
    await c.query(
      `GRANT INSERT ON users,captures,audit_events,corrections,capture_tombstones,object_deletion_tasks TO ${role}`,
    );
    await c.query(`GRANT DELETE ON captures TO ${role}`);
    await c.query(`GRANT UPDATE(state) ON captures TO ${role}`);
    await c.query(
      (await readFile("infra/cloudflare/github-grants.sql", "utf8")).replaceAll(
        ':"app_role"',
        role,
      ),
    );
    const { Pool } = await import("pg");
    const url = new URL(testDatabaseUrl);
    url.searchParams.set(
      "options",
      [url.searchParams.get("options"), `-c role=${role}`]
        .filter(Boolean)
        .join(" "),
    );
    scoped = new Pool({ connectionString: url.toString(), max: 1 });
    const db = new GithubRepository(scoped);
    await db.connect(role, "11", "synthetic");
    await db.select(role, "11", {
      id: "101",
      fullName: "synthetic/monolith",
      description: "",
      defaultBranch: "main",
      private: true,
    });
    const run = await db.start(role, "101", crypto.randomUUID());
    await db.importDocument(role, run.id, {
      path: "README.md",
      type: "overview",
      commitSha: "a".repeat(40),
      blobSha: "b".repeat(40),
      text: fixtureSources[0],
    });
    for (const table of ["github_versions", "github_observations"]) {
      await expect(
        scoped.query(
          `UPDATE ${table} SET ${table === "github_versions" ? "document_type='overview'" : "commit_sha='" + "a".repeat(40) + "'"}`,
        ),
      ).rejects.toMatchObject({ code: "42501" });
      expect(
        (
          await scoped.query(
            "SELECT has_table_privilege(current_user,$1,'UPDATE') AS allowed",
            [table],
          )
        ).rows[0].allowed,
      ).toBe(false);
    }
    expect((await db.remove(role, "101")).complete).toBe(true);
    expect(await db.repositories(role)).toHaveLength(0);
  } finally {
    await scoped?.end();
    await c.query("DELETE FROM users WHERE id=$1", [role]);
    await c.query(`DROP OWNED BY ${role}`);
    await c.query(`DROP ROLE ${role}`);
    c.release();
  }
});
