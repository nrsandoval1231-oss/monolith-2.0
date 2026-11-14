import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { GithubRepository } from "../packages/db/src/github";
import { githubEligibleSql } from "../packages/db/src/github-sql";
import {
  drive,
  fakeRepo,
  hex,
  repoInput,
  testService,
} from "./github-lifecycle-helpers";

const pool = testPool(),
  db = new GithubRepository(pool);
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());

const eligiblePaths = async () =>
  (
    await pool.query(
      `SELECT DISTINCT gv.path FROM captures c CROSS JOIN LATERAL (SELECT c.owner_id,c.id AS capture_id) m JOIN github_versions gv ON gv.owner_id=c.owner_id AND gv.capture_id=c.id WHERE c.owner_id='alice' AND ${githubEligibleSql}`,
    )
  ).rows
    .map((r) => r.path as string)
    .sort();
const start = async () => {
  await db.connect("alice", "11", "synthetic");
  await db.select("alice", "11", repoInput());
};
const runOnce = async (files: Parameters<typeof fakeRepo>[0]) => {
  const run = await db.start("alice", "101", crypto.randomUUID());
  return drive(testService(db, fakeRepo(files)), "alice", run.id);
};

test("partial-retire: a deleted document is retired when the run ends partial (document_budget)", async () => {
  await start();
  const first = await runOnce({
    "README.md": { sha: hex(1), text: "Readme one" },
    "docs/plan-gone.md": { sha: hex(2), text: "Gone doc" },
  });
  expect(first.status).toBe("completed");
  expect(await eligiblePaths()).toEqual(
    ["README.md", "docs/plan-gone.md"].sort(),
  );
  const many: Record<string, { sha: string; text: string }> = {
    "README.md": { sha: hex(1), text: "Readme one" },
  };
  for (let i = 0; i < 25; i++)
    many[`docs/plan-${String(i).padStart(2, "0")}.md`] = {
      sha: hex(100 + i),
      text: "Doc " + i,
    };
  const second = await runOnce(many);
  expect(second.status).toBe("partial");
  expect(second.skipped.some((s: any) => s.reason === "document_budget")).toBe(
    true,
  );
  expect(await eligiblePaths()).not.toContain("docs/plan-gone.md");
  expect(await eligiblePaths()).toContain("README.md");
});

test("budget-cut-changed: a changed doc cut by document_budget stops serving its old version; an unchanged cut doc stays", async () => {
  await start();
  await runOnce({
    "docs/plan-24.md": { sha: hex(24), text: "Old twenty-four" },
    "docs/plan-25.md": { sha: hex(25), text: "Old twenty-five" },
  });
  expect(await eligiblePaths()).toEqual(["docs/plan-24.md", "docs/plan-25.md"]);
  const files: Record<string, { sha: string; text: string }> = {};
  for (let i = 0; i < 23; i++)
    files[`docs/plan-${String(i).padStart(2, "0")}.md`] = {
      sha: hex(200 + i),
      text: "New " + i,
    };
  files["docs/plan-24.md"] = { sha: hex(24), text: "Old twenty-four" };
  files["docs/plan-25.md"] = { sha: hex(26), text: "Changed twenty-five" };
  const result = await runOnce(files);
  expect(result.status).toBe("partial");
  const eligible = await eligiblePaths();
  expect(eligible).not.toContain("docs/plan-25.md");
  expect(eligible).toContain("docs/plan-24.md");
  expect(eligible).toContain("docs/plan-00.md");
});
