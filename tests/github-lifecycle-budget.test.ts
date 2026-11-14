import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { GithubRepository } from "../packages/db/src/github";
import {
  appModeService,
  drive,
  fakeRepo,
  hex,
  repoInput,
} from "./github-lifecycle-helpers";

const pool = testPool(),
  db = new GithubRepository(pool);
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());

const contentCall = (l: { path: string }) => /\/(commits|git)\//.test(l.path);
const medium = () => {
  const files: Record<string, { sha: string; text: string }> = {};
  for (let i = 0; i < 20; i++)
    files[`docs/plan-${String(i).padStart(2, "0")}.md`] = {
      sha: hex(i + 1),
      text: "Doc " + i,
    };
  return fakeRepo(files, 60);
};
const setup = async (installation = "11") => {
  await db.connect("alice", installation, "synthetic", "7");
  await db.select("alice", installation, repoInput());
  return db.start("alice", "101", crypto.randomUUID());
};

test("call-budget: a 60-directory, 20-document repo imports within budget in app mode and persists accurate accounting", async () => {
  const run = await setup();
  const { service, log } = await appModeService(db, medium());
  const result = await drive(service, "alice", run.id, 300);
  expect(result.status).toBe("completed");
  expect(result.imported).toBe(20);
  expect(log.filter((l) => l.method === "POST")).toHaveLength(1);
  expect(
    log.filter((l) => /^\/app\/installations\/\d+$/.test(l.path)),
  ).toHaveLength(1);
  // commit + root tree + docs tree + 60 empty dirs + 20 blobs, plus one installation check and one mint.
  const gets = log.filter(contentCall).length;
  expect(gets).toBe(1 + 1 + 1 + 60 + 20);
  const persisted = (
    await pool.query("SELECT calls FROM github_sync_runs WHERE id=$1", [run.id])
  ).rows[0].calls;
  expect(persisted).toBe(gets + 2);
  expect(persisted).toBeLessThanOrEqual(200);
  // The minted token is never persisted.
  const rows = JSON.stringify(
    (await pool.query("SELECT * FROM github_sync_runs")).rows,
  );
  expect(rows).not.toContain("ghs_");
});

test("call-budget: an already-expiring token is never reused and each mint is accounted", async () => {
  const run = await setup();
  const { service, log } = await appModeService(
    db,
    fakeRepo({ "README.md": { sha: hex(1), text: "Readme" } }),
    { expiresInSeconds: 5 },
  );
  const result = await drive(service, "alice", run.id);
  expect(result.status).toBe("completed");
  const mints = log.filter((l) => l.method === "POST").length;
  expect(mints).toBeGreaterThan(1);
  expect(result.calls).toBe(log.filter(contentCall).length + 2 * mints);
});

test("repository-id-paths: content requests address the repository by immutable id so renames cannot break sync", async () => {
  const run = await setup();
  const { service, log } = await appModeService(
    db,
    fakeRepo({ "README.md": { sha: hex(1), text: "Readme" } }),
  );
  await drive(service, "alice", run.id);
  const content = log.filter(contentCall);
  expect(content.length).toBeGreaterThan(0);
  for (const c of content) expect(c.path).toMatch(/^\/repositories\/101\//);
  expect(log.some((l) => l.path.startsWith("/repos/"))).toBe(false);
});

test("reinstall-installation: re-selecting after a reinstall mints against the new installation id", async () => {
  const run = await setup("11");
  await pool.query(
    "UPDATE github_sync_runs SET status='cancelled' WHERE id=$1",
    [run.id],
  );
  const { service, log } = await appModeService(
    db,
    fakeRepo({ "README.md": { sha: hex(1), text: "Readme" } }),
  );
  await db.connect("alice", "12", "synthetic", "7");
  await db.select("alice", "12", repoInput());
  expect(
    (await pool.query("SELECT installation_id FROM github_repositories"))
      .rows[0].installation_id,
  ).toBe("12");
  const next = await db.start("alice", "101", crypto.randomUUID());
  await drive(service, "alice", next.id);
  const mint = log.find((l) => l.method === "POST")!;
  expect(mint.path).toBe("/app/installations/12/access_tokens");
  expect(log.some((l) => l.path.includes("/installations/11"))).toBe(false);
});

test("finalize-deactivate: finalizing a new connection deactivates installations that were not accepted", async () => {
  await db.connect("alice", "11", "synthetic", "7");
  await db.select("alice", "11", repoInput());
  await db.connect("bob", "55", "other", "9");
  const run = await db.start("alice", "101", crypto.randomUUID());
  const svc = (await appModeService(db, fakeRepo({}))).service;
  const state = await svc.createState("alice");
  await svc.consumeState("alice", state);
  await db.finalizeConnection("alice", state, [
    { id: "12", account: "synthetic", accountId: "7" },
  ]);
  expect((await db.connections("alice")).map((c) => c.installation_id)).toEqual(
    ["12"],
  );
  expect(
    (
      await pool.query("SELECT status FROM github_sync_runs WHERE id=$1", [
        run.id,
      ])
    ).rows[0].status,
  ).toBe("cancelled");
  expect(await db.connections("bob")).toHaveLength(1);
});
