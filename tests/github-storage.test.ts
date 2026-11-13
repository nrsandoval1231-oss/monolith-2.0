import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { GithubRepository } from "../packages/db/src/github";
import { ProcessingRepository } from "../packages/db/src/processing";
import { RecallRepository } from "../packages/db/src/recall";
import { fixtureModel, fixtureSources } from "@monolith/memory";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
const pool = testPool(),
  github = new GithubRepository(pool),
  model = fixtureModel();
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());
const repo = {
  id: "101",
  fullName: "synthetic/monolith",
  description: "Synthetic project",
  defaultBranch: "main",
  private: true,
};
async function setup() {
  await github.connect("alice", "11", "synthetic");
  await github.select("alice", "11", repo);
  return github.start("alice", "101", crypto.randomUUID());
}
async function save(
  run: any,
  text: string = fixtureSources[0],
  sha = "a".repeat(40),
) {
  return github.importDocument(
    "alice",
    run.id,
    {
      path: "README.md",
      type: "overview",
      commitSha: sha,
      blobSha: "b".repeat(40),
      text,
    },
    model.version,
  );
}
test("unchanged and A→B→A imports reuse captures/memories and retain revision observations", async () => {
  const run = await setup();
  const a = await save(run);
  await new ProcessingRepository(pool, model).runBatch("alice");
  expect((await save(run)).captureId).toBe(a.captureId);
  const b = await save(run, fixtureSources[1], "c".repeat(40));
  expect(b.captureId).not.toBe(a.captureId);
  expect((await save(run, fixtureSources[0], "d".repeat(40))).captureId).toBe(
    a.captureId,
  );
  expect((await pool.query("SELECT * FROM captures")).rowCount).toBe(2);
  expect((await pool.query("SELECT * FROM github_observations")).rowCount).toBe(
    3,
  );
  const recalled = await new RecallRepository(pool, model).recall(
    "alice",
    "Monolith",
    8,
    ["101"],
  );
  expect(recalled.evidence[0].github).toMatchObject({
    repositoryId: "101",
    path: "README.md",
    commitSha: "d".repeat(40),
  });
  expect(recalled.evidence[0].github?.url).toContain("/blob/" + "d".repeat(40));
  expect(
    (
      await new RecallRepository(pool, model).recall("alice", "Monolith", 8, [
        "999",
      ])
    ).evidence,
  ).toEqual([]);
});
test("superseded documents are historical and foreign/revoked imports fail closed", async () => {
  const run = await setup();
  const a = await save(run);
  await new ProcessingRepository(pool, model).runBatch("alice");
  await save(run, fixtureSources[1], "c".repeat(40));
  expect(
    (await new RecallRepository(pool, model).recall("alice", "Monolith"))
      .evidence,
  ).toEqual([]);
  expect(
    (await new RecallRepository(pool, model).detail("alice", a.captureId))
      ?.history,
  ).toHaveLength(1);
  await expect(
    github.importDocument("bob", run.id, {
      path: "README.md",
      type: "overview",
      commitSha: "e".repeat(40),
      blobSha: "f".repeat(40),
      text: fixtureSources[0],
    }),
  ).rejects.toThrow("github_run_inactive");
  await github.disconnect("alice");
  await expect(save(run)).rejects.toThrow("github_run_inactive");
});
test("individual deletion suppresses retry; repository removal clears partial manifests and cannot resurrect", async () => {
  const run = await setup();
  const a = await save(run);
  await new LifecycleRepository(pool).delete("alice", a.captureId);
  await expect(save(run)).rejects.toThrow("github_document_deleted");
  await github.remove("alice", "101");
  for (const table of [
    "captures",
    "github_versions",
    "github_observations",
    "github_documents",
    "github_sync_runs",
  ])
    expect((await pool.query(`SELECT * FROM ${table}`)).rowCount, table).toBe(
      0,
    );
  await expect(save(run)).rejects.toThrow("github_run_inactive");
  expect(await github.profile("bob", "101")).toBeNull();
});
