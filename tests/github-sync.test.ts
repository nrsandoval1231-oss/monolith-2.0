import { beforeAll, beforeEach, afterAll, test, expect, vi } from "vitest";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { GithubRepository } from "../packages/db/src/github";
import { GithubService } from "../apps/api/src/github-service";
import { GithubClient } from "../packages/memory/src/github";
const pool = testPool(),
  db = new GithubRepository(pool);
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());
const sha = "a".repeat(40),
  tree = "b".repeat(40),
  blob = "c".repeat(40);
const requests: string[] = [];
const transport: typeof fetch = async (input) => {
  const p = new URL(String(input)).pathname;
  requests.push(p);
  const data = p.endsWith("/commits/main")
    ? { sha, commit: { tree: { sha: tree } } }
    : p.endsWith("/git/trees/" + tree)
      ? {
          truncated: false,
          tree: [
            {
              path: "README.md",
              type: "blob",
              mode: "100644",
              sha: blob,
              size: 35,
            },
            { path: ".env", type: "blob", mode: "100644", sha: blob, size: 2 },
          ],
        }
      : p.endsWith("/git/blobs/" + blob)
        ? {
            encoding: "base64",
            content: btoa("Synthetic Monolith stores understanding."),
          }
        : {};
  return Response.json(data);
};
async function setup() {
  await db.connect("alice", "11", "synthetic");
  await db.select("alice", "11", {
    id: "101",
    fullName: "synthetic/monolith",
    description: "",
    defaultBranch: "main",
    private: true,
  });
  return db.start("alice", "101", crypto.randomUUID());
}
const service = () =>
  new GithubService(
    db,
    { mode: "test", approved: true },
    async () => new GithubClient("synthetic", transport),
  );
test("manual sync pins commit, selects documents, persists budgets and resumes idempotently", async () => {
  requests.length = 0;
  const run = await setup();
  let result: any;
  for (let i = 0; i < 10; i++) {
    result = await service().sync("alice", run.id);
    if (["completed", "partial", "failed"].includes(result.status)) break;
  }
  expect(result.status).toBe("completed");
  expect(result.imported).toBe(1);
  expect(result.calls).toBe(3);
  expect(requests.some((x) => x.includes("/contents/"))).toBe(false);
  expect(
    (await pool.query("SELECT source,original_text FROM captures")).rows,
  ).toEqual([
    {
      source: "github",
      original_text: "Synthetic Monolith stores understanding.",
    },
  ]);
  expect((await service().sync("alice", run.id)).status).toBe("completed");
  expect((await pool.query("SELECT * FROM captures")).rowCount).toBe(1);
});
test("rate-limit retry retains request budget and recovers; unapproved content never fetches", async () => {
  const run = await setup();
  let n = 0;
  const limited = new GithubService(
    db,
    { mode: "test", approved: true },
    async () =>
      new GithubClient("synthetic", async (input, init) => {
        if (n++ === 0)
          return new Response("private", {
            status: 429,
            headers: { "retry-after": "1" },
          });
        return transport(input, init);
      }),
  );
  expect((await limited.sync("alice", run.id)).status).toBe("waiting");
  expect(
    (await pool.query("SELECT calls FROM github_sync_runs")).rows[0].calls,
  ).toBe(1);
  await pool.query(
    "UPDATE github_sync_runs SET available_at=now()-interval '1 day'",
  );
  let r: any;
  for (let i = 0; i < 10; i++) {
    r = await limited.sync("alice", run.id);
    if (r.status === "completed") break;
  }
  expect(r.status).toBe("completed");
  expect(r.calls).toBe(4);
  const blocked = await db.start("alice", "101", crypto.randomUUID());
  await expect(
    new GithubService(db, { mode: "test", approved: false }, async () => {
      throw new Error("must not fetch");
    }).sync("alice", blocked.id),
  ).rejects.toThrow("github_import_gate");
});
test("availability and lease checks use the database clock, not the app clock", async () => {
  // Docker/Neon and the app host drift by milliseconds. Pin the app clock one second behind the database:
  // a run created at database time T must still be available to its first sync, and a lease set by the
  // database must remain owned by the sync that took it.
  const real = Date.now.bind(Date);
  const behind = vi.spyOn(Date, "now").mockImplementation(() => real() - 1000);
  try {
    requests.length = 0;
    const run = await setup();
    const result = await service().sync("alice", run.id);
    expect(result.status).toBe("completed");
    expect(result.imported).toBe(1);
  } finally {
    behind.mockRestore();
  }
  // App clock ahead of the database: a lease the database still considers live must not be treated as expired.
  const ahead = vi.spyOn(Date, "now").mockImplementation(() => real() + 120000);
  try {
    await pool.query("TRUNCATE users CASCADE");
    const run = await setup();
    const result = await service().sync("alice", run.id);
    expect(result.status).toBe("completed");
    // A second sync must not take over a lease the database still considers live, however far ahead the app clock is.
    await pool.query("TRUNCATE users CASCADE");
    const held = await setup();
    await pool.query(
      "UPDATE github_sync_runs SET status='running',lease_token=gen_random_uuid(),lease_expires_at=now()+interval '90 seconds' WHERE id=$1",
      [held.id],
    );
    requests.length = 0;
    const contended = await service().sync("alice", held.id);
    expect(contended.status).toBe("running");
    expect(requests).toEqual([]);
  } finally {
    ahead.mockRestore();
  }
});
test("callback states are owner bound and single use", async () => {
  const s = service();
  const state = await s.createState("alice");
  await expect(s.consumeState("bob", state)).rejects.toThrow(
    "github_auth_state",
  );
  await s.consumeState("alice", state);
  await expect(s.consumeState("alice", state)).rejects.toThrow(
    "github_auth_state",
  );
});
test("a known changed oversized file leaves old knowledge historical instead of current", async () => {
  const run = await setup();
  await db.importDocument("alice", run.id, {
    path: "README.md",
    type: "overview",
    commitSha: "d".repeat(40),
    blobSha: "e".repeat(40),
    text: "Old synthetic project intent.",
  });
  const changed = new GithubService(
    db,
    { mode: "test", approved: true },
    async () =>
      new GithubClient("synthetic", async (input) => {
        const p = new URL(String(input)).pathname;
        return Response.json(
          p.includes("/commits/")
            ? { sha, commit: { tree: { sha: tree } } }
            : {
                truncated: false,
                tree: [
                  {
                    path: "README.md",
                    type: "blob",
                    mode: "100644",
                    sha: blob,
                    size: 32769,
                  },
                ],
              },
        );
      }),
  );
  const result = await changed.sync("alice", run.id);
  expect(result.status).toBe("partial");
  expect(
    (await pool.query("SELECT current_observation_id FROM github_documents"))
      .rows[0].current_observation_id,
  ).toBeNull();
  expect((await pool.query("SELECT * FROM captures")).rowCount).toBe(1);
});
