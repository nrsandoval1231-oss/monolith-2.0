import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { createApp } from "../apps/api/src/app";
import { CaptureRepository } from "@monolith/db";
import { parseConfig } from "@monolith/config";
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
  const { make, log } = await appModeService(db, medium());
  // Production shape: a brand-new service for every step request, no shared in-process state.
  let invocations = 0,
    result: any;
  while (invocations < 100) {
    invocations++;
    result = await make().sync("alice", run.id);
    if (["completed", "partial", "failed", "cancelled"].includes(result.status))
      break;
  }
  expect(result.status).toBe("completed");
  expect(result.imported).toBe(20);
  const mints = log.filter((l) => l.method === "POST").length;
  expect(mints).toBe(invocations);
  expect(
    log.filter((l) => /^\/app\/installations\/\d+$/.test(l.path)),
  ).toHaveLength(invocations);
  // Several steps share one invocation, so far fewer invocations than the 83 steps.
  expect(invocations).toBeLessThan(20);
  // commit + root tree + docs tree + 60 empty dirs + 20 blobs, plus one installation check and mint per invocation.
  const gets = log.filter(contentCall).length;
  expect(gets).toBe(1 + 1 + 1 + 60 + 20);
  const persisted = (
    await pool.query("SELECT calls FROM github_sync_runs WHERE id=$1", [run.id])
  ).rows[0].calls;
  expect(persisted).toBe(gets + 2 * invocations);
  expect(persisted).toBeLessThanOrEqual(200);
  // The minted token is never persisted.
  const rows = JSON.stringify(
    (await pool.query("SELECT * FROM github_sync_runs")).rows,
  );
  expect(rows).not.toContain("ghs_");
});

test("call-budget-routes: the same repo completes through the real step route with a new app and service per request", async () => {
  const run = await setup();
  const { make, log } = await appModeService(db, medium());
  const config = parseConfig({
    NODE_ENV: "test",
    AUTH_MODE: "development",
    DEV_USER_ID: "alice",
    DATABASE_URL: "postgres://x:x@localhost/unused",
    APP_ORIGIN: "http://localhost:5173",
  });
  let body: any,
    requests = 0;
  while (requests < 100) {
    requests++;
    const app = createApp(
      new CaptureRepository(pool),
      config,
      async () => true,
      undefined,
      make(),
    );
    const res = await app.request(`/api/github/runs/${run.id}/step`, {
      method: "POST",
      headers: {
        Origin: config.APP_ORIGIN,
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    expect(res.status).toBe(200);
    body = await res.json();
    if (!["pending", "running", "waiting"].includes(body.status)) break;
  }
  expect(body.status).toBe("completed");
  expect(body.imported).toBe(20);
  expect(body.calls).toBeLessThanOrEqual(200);
  expect(body.calls).toBe(
    log.filter(contentCall).length +
      2 * log.filter((l) => l.method === "POST").length,
  );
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

test("reselect-generation-fence: a run active across a re-select to a new installation can no longer sync", async () => {
  const run = await setup("11");
  const { service, log } = await appModeService(
    db,
    fakeRepo({ "README.md": { sha: hex(1), text: "Readme" } }),
  );
  await db.connect("alice", "12", "synthetic", "7");
  await db.select("alice", "12", repoInput());
  expect(
    (await pool.query("SELECT generation FROM github_repositories")).rows[0]
      .generation,
  ).toBe(2);
  await expect(service.sync("alice", run.id)).rejects.toThrow(
    "github_run_inactive",
  );
  expect(log).toEqual([]);
  // A repeat select under the same installation does not bump the generation.
  await db.select("alice", "12", repoInput());
  expect(
    (await pool.query("SELECT generation FROM github_repositories")).rows[0]
      .generation,
  ).toBe(2);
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
