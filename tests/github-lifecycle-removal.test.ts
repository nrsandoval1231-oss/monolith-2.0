import { beforeAll, beforeEach, afterAll, test, expect, vi } from "vitest";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { GithubRepository } from "../packages/db/src/github";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { ProcessingRepository } from "../packages/db/src/processing";
import { RecallRepository } from "../packages/db/src/recall";
import { GraphRepository } from "../packages/db/src/graph";
import { fixtureModel, fixtureSources } from "@monolith/memory";
import { repoInput } from "./github-lifecycle-helpers";

const pool = testPool(),
  db = new GithubRepository(pool),
  model = fixtureModel();
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());

test("removal-fence: an interrupted removal immediately hides the repository from recall, graph and profile, and resumes to completion", async () => {
  await db.connect("alice", "11", "synthetic");
  await db.select("alice", "11", repoInput());
  const run = await db.start("alice", "101", crypto.randomUUID());
  await db.importDocument(
    "alice",
    run.id,
    {
      path: "README.md",
      type: "overview",
      commitSha: "a".repeat(40),
      blobSha: "b".repeat(40),
      text: fixtureSources[0],
    },
    model.version,
  );
  await new ProcessingRepository(pool, model).runBatch("alice");
  const recall = () =>
    new RecallRepository(pool, model).recall("alice", "Monolith", 8);
  const graph = () => new GraphRepository(pool, "fixture").projection("alice");
  expect((await recall()).evidence.length).toBeGreaterThan(0);
  expect((await graph())!.nodes.length).toBeGreaterThan(0);
  expect(await db.profile("alice", "101")).not.toBeNull();

  // Interrupt after the fencing transaction, before any capture is deleted.
  const spy = vi
    .spyOn(LifecycleRepository.prototype, "delete")
    .mockRejectedValueOnce(new Error("interrupted"));
  await expect(db.remove("alice", "101")).rejects.toThrow("interrupted");
  spy.mockRestore();

  expect((await pool.query("SELECT 1 FROM github_versions")).rowCount).toBe(1);
  expect((await recall()).evidence).toEqual([]);
  expect((await graph())!.nodes).toEqual([]);
  expect(await db.profile("alice", "101")).toBeNull();
  // Re-selecting while removal is pending is refused rather than resurrecting knowledge.
  await expect(db.select("alice", "11", repoInput())).rejects.toThrow(
    "github_removal_in_progress",
  );

  expect((await db.remove("alice", "101")).complete).toBe(true);
  for (const t of ["captures", "github_versions", "github_repositories"])
    expect((await pool.query(`SELECT 1 FROM ${t}`)).rowCount, t).toBe(0);
});
