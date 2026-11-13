import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { generateKeyPair, exportPKCS8 } from "jose";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { GithubRepository } from "../packages/db/src/github";
import { GithubService } from "../apps/api/src/github-service";
import { GithubClient, githubText } from "../packages/memory/src/github";
import { ProcessingRepository } from "../packages/db/src/processing";
import { fixtureModel, fixtureSources } from "@monolith/memory";
const pool = testPool(),
  db = new GithubRepository(pool),
  sha = "a".repeat(40);
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());
test("OAuth binds only user-accessible matching read-only installations; App tokens are narrowed", async () => {
  const { privateKey } = await generateKeyPair("RS256", { extractable: true });
  const key = await exportPKCS8(privateKey);
  const sent: Array<{ url: string; init?: RequestInit }> = [];
  const request: typeof fetch = async (input, init) => {
    const url = String(input);
    sent.push({ url, init });
    return Response.json(
      url.endsWith("/login/oauth/access_token")
        ? { access_token: "ephemeral-user-token" }
        : url.endsWith("/user")
          ? { id: 77, type: "User", login: "synthetic" }
          : url.includes("/user/installations")
            ? {
                total_count: 2,
                installations: [
                  {
                    id: 11,
                    app_id: 17,
                    permissions: { contents: "read", metadata: "read" },
                    account: { id: 77, type: "User", login: "synthetic" },
                  },
                  { id: 99, app_id: 88, permissions: { contents: "read" } },
                ],
              }
            : url.endsWith("/app/installations/11")
              ? {
                  app_id: 17,
                  account: { id: 77, type: "User" },
                  permissions: { contents: "read", metadata: "read" },
                }
              : {
                  token: "ephemeral-installation-token",
                  permissions: { contents: "read", metadata: "read" },
                },
    );
  };
  const service = new GithubService(
    db,
    {
      mode: "app",
      approved: false,
      appId: "17",
      clientId: "client",
      clientSecret: "secret",
      privateKey: key,
      origin: "https://monolith.example",
    },
    undefined,
    request,
  );
  const state = await service.createState("alice");
  await service.callback("alice", state, "synthetic-code");
  expect(await db.connections("alice")).toEqual([
    { installation_id: "11", account_login: "synthetic", account_id: "77" },
  ]);
  await service.client("11", "101", "77");
  const tokenRequest = sent
    .filter((s) => s.url.endsWith("/access_tokens"))
    .at(-1)!;
  expect(JSON.parse(String(tokenRequest.init?.body))).toEqual({
    permissions: { contents: "read", metadata: "read" },
    repository_ids: [101],
  });
  expect(sent.every((s) => s.init?.redirect === "manual")).toBe(true);
  expect(JSON.stringify(await db.repositories("alice"))).not.toContain("token");
  await expect(
    service.callback("alice", state, "synthetic-code"),
  ).rejects.toThrow("github_auth_state");
});
test("disconnect during extraction prevents embedding/publication, with no resurrection", async () => {
  await db.connect("alice", "11", "synthetic");
  await db.select("alice", "11", {
    id: "101",
    fullName: "synthetic/monolith",
    description: "",
    defaultBranch: "main",
    private: true,
  });
  const run = await db.start("alice", "101", crypto.randomUUID());
  const model = fixtureModel();
  await db.importDocument(
    "alice",
    run.id,
    {
      path: "README.md",
      type: "overview",
      commitSha: sha,
      blobSha: sha,
      text: fixtureSources[0],
    },
    model.version,
  );
  let release!: () => void, ready!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    started = new Promise<void>((r) => (ready = r));
  let embeds = 0;
  const slow = {
    ...model,
    async extract(owner: string, source: any) {
      ready();
      await gate;
      return model.extract(owner, source);
    },
    async embed(owner: string, texts: string[]) {
      embeds++;
      return model.embed(owner, texts);
    },
  };
  const processing = new ProcessingRepository(pool, slow).runBatch("alice");
  await started;
  await db.disconnect("alice");
  release();
  await processing;
  expect(embeds).toBe(0);
  expect((await pool.query("SELECT * FROM memories")).rowCount).toBe(0);
});
test("partial tree retries do not lose the tree; budget exhaustion does not retire old evidence", async () => {
  await db.connect("alice", "11", "synthetic");
  await db.select("alice", "11", {
    id: "101",
    fullName: "synthetic/monolith",
    description: "",
    defaultBranch: "main",
    private: true,
  });
  const run = await db.start("alice", "101", crypto.randomUUID());
  await db.importDocument("alice", run.id, {
    path: "README.md",
    type: "overview",
    commitSha: sha,
    blobSha: sha,
    text: fixtureSources[0],
  });
  await pool.query(
    "UPDATE github_sync_runs SET checkpoint=$1,calls=199 WHERE id=$2",
    [
      JSON.stringify({
        commit: sha,
        queue: [{ sha, prefix: "" }],
        files: [],
        seen: [],
      }),
      run.id,
    ],
  );
  let fetched = 0;
  const service = new GithubService(
    db,
    { mode: "test", approved: true },
    async () =>
      new GithubClient("synthetic", async () => {
        fetched++;
        return new Response("", {
          status: 429,
          headers: { "retry-after": "1" },
        });
      }),
  );
  expect((await service.sync("alice", run.id)).status).toBe("waiting");
  expect(fetched).toBe(1);
  const cp = (
    await pool.query("SELECT checkpoint FROM github_sync_runs WHERE id=$1", [
      run.id,
    ])
  ).rows[0].checkpoint;
  expect(cp.queue).toHaveLength(1);
  await pool.query(
    "UPDATE github_sync_runs SET available_at=now()-interval '1 day' WHERE id=$1",
    [run.id],
  );
  expect((await service.sync("alice", run.id)).status).toBe("failed");
  expect(fetched).toBe(1);
  expect(
    (await pool.query("SELECT current_observation_id FROM github_documents"))
      .rows[0].current_observation_id,
  ).not.toBeNull();
});
test("text decoder rejects binary, credentials and oversized originals", () => {
  for (const text of [
    "\u0000",
    "x".repeat(10001),
    "-----BEGIN PRIVATE KEY-----\nsecret",
  ]) {
    expect(() => githubText(btoa(text))).toThrow();
  }
});
test("disconnect fences an in-flight OAuth callback and rejects organization installations", async () => {
  const { privateKey } = await generateKeyPair("RS256", { extractable: true });
  const key = await exportPKCS8(privateKey);
  let release!: () => void, ready!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    started = new Promise<void>((r) => (ready = r));
  const request: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/login/oauth/access_token")) {
      ready();
      await gate;
      return Response.json({ access_token: "synthetic" });
    }
    if (url.endsWith("/user"))
      return Response.json({ id: 77, type: "User", login: "synthetic" });
    if (url.includes("/user/installations"))
      return Response.json({
        total_count: 1,
        installations: [
          {
            id: 11,
            app_id: 17,
            account: { id: 77, type: "User", login: "synthetic" },
            permissions: { contents: "read", metadata: "read" },
          },
        ],
      });
    if (url.endsWith("/app/installations/11"))
      return Response.json({
        app_id: 17,
        account: { id: 77, type: "User" },
        permissions: { contents: "read", metadata: "read" },
      });
    return Response.json({
      token: "synthetic",
      permissions: { contents: "read", metadata: "read" },
    });
  };
  const settings = {
    mode: "app" as const,
    approved: false,
    appId: "17",
    clientId: "client",
    clientSecret: "synthetic",
    privateKey: key,
    origin: "https://monolith.example",
  };
  const service = new GithubService(db, settings, undefined, request);
  const state = await service.createState("alice");
  const running = service.callback("alice", state, "code");
  await started;
  await db.disconnect("alice");
  release();
  await expect(running).rejects.toThrow("github_auth_state");
  expect(await db.connections("alice")).toEqual([]);
  const organization = new GithubService(
    db,
    settings,
    undefined,
    async (input, init) => {
      const url = String(input);
      if (url.includes("/user/installations"))
        return Response.json({
          total_count: 1,
          installations: [
            {
              id: 11,
              app_id: 17,
              account: { id: 999, type: "Organization", login: "org" },
              permissions: { contents: "read", metadata: "read" },
            },
          ],
        });
      return request(input, init);
    },
  );
  const orgState = await organization.createState("alice");
  await expect(
    organization.callback("alice", orgState, "code"),
  ).rejects.toThrow("github_installation_missing");
  expect(await db.connections("alice")).toEqual([]);
});
test("stale sync lease cannot retire current document pointers after takeover", async () => {
  await db.connect("alice", "11", "synthetic");
  await db.select("alice", "11", {
    id: "101",
    fullName: "synthetic/monolith",
    description: "",
    defaultBranch: "main",
    private: true,
  });
  const run = await db.start("alice", "101", crypto.randomUUID());
  await db.importDocument("alice", run.id, {
    path: "README.md",
    type: "overview",
    commitSha: sha,
    blobSha: sha,
    text: fixtureSources[0],
  });
  const service = new GithubService(
    db,
    { mode: "test", approved: true },
    async () =>
      new GithubClient("synthetic", async (input) => {
        if (String(input).includes("/commits/"))
          return Response.json({ sha, commit: { tree: { sha } } });
        await pool.query(
          "UPDATE github_sync_runs SET lease_token=$1,lease_expires_at=now()+interval '90 seconds' WHERE id=$2",
          [crypto.randomUUID(), run.id],
        );
        return Response.json({ truncated: false, tree: [] });
      }),
  );
  await expect(service.sync("alice", run.id)).rejects.toThrow();
  expect(
    (await pool.query("SELECT current_observation_id FROM github_documents"))
      .rows[0].current_observation_id,
  ).not.toBeNull();
});
test("organization installation cannot be connected through a member user token", async () => {
  const { privateKey } = await generateKeyPair("RS256", { extractable: true });
  const key = await exportPKCS8(privateKey);
  const service = new GithubService(
    db,
    {
      mode: "app",
      approved: false,
      appId: "17",
      clientId: "client",
      clientSecret: "synthetic",
      privateKey: key,
      origin: "https://monolith.example",
    },
    undefined,
    async (input) => {
      const url = String(input);
      return Response.json(
        url.endsWith("/login/oauth/access_token")
          ? { access_token: "synthetic" }
          : url.endsWith("/user")
            ? { id: 77, type: "User" }
            : url.includes("/user/installations")
              ? {
                  total_count: 1,
                  installations: [
                    {
                      id: 11,
                      app_id: 17,
                      account: { id: 999, type: "Organization", login: "org" },
                      permissions: { contents: "read", metadata: "read" },
                    },
                  ],
                }
              : url.endsWith("/app/installations/11")
                ? {
                    app_id: 17,
                    account: { id: 999, type: "Organization" },
                    permissions: { contents: "read", metadata: "read" },
                  }
                : {
                    token: "synthetic",
                    permissions: { contents: "read", metadata: "read" },
                  },
      );
    },
  );
  const state = await service.createState("alice");
  await expect(service.callback("alice", state, "code")).rejects.toThrow(
    "github_installation_missing",
  );
  expect(await db.connections("alice")).toEqual([]);
});
