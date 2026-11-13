import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { createApp } from "../apps/api/src/app";
import { CaptureRepository } from "@monolith/db";
import { GithubRepository } from "../packages/db/src/github";
import { GithubService } from "../apps/api/src/github-service";
import { parseConfig } from "@monolith/config";
const pool = testPool();
const db = new GithubRepository(pool);
const config = parseConfig({
  NODE_ENV: "test",
  AUTH_MODE: "development",
  DEV_USER_ID: "alice",
  DATABASE_URL: "postgres://x:x@localhost/unused",
  APP_ORIGIN: "http://localhost:5173",
});
const service = new GithubService(db, { mode: "test", approved: false });
const app = () =>
  createApp(
    new CaptureRepository(pool),
    config,
    async () => true,
    undefined,
    service,
  );
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());
test("connector routes use existing identity, Origin and limiter; disabled status is explicit", async () => {
  expect((await app().request("http://remote/api/github/status")).status).toBe(
    401,
  );
  expect(
    (
      await app().request("/api/github/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
    ).status,
  ).toBe(403);
  const limited = createApp(
    new CaptureRepository(pool),
    config,
    async () => false,
    undefined,
    service,
  );
  expect(
    (
      await limited.request("/api/github/disconnect", {
        method: "POST",
        headers: {
          Origin: config.APP_ORIGIN,
          "Content-Type": "application/json",
        },
        body: "{}",
      })
    ).status,
  ).toBe(429);
  const disabled = createApp(new CaptureRepository(pool), config);
  expect(
    await (await disabled.request("/api/github/status")).json(),
  ).toMatchObject({ enabled: false });
});
test("bad callback state, malformed IDs, foreign profiles and unapproved import are denied", async () => {
  expect(
    (
      await app().request(
        "/api/github/callback?state=" + crypto.randomUUID() + "&code=synthetic",
      )
    ).status,
  ).toBe(400);
  expect((await app().request("/api/github/repositories/999")).status).toBe(
    404,
  );
  const post = (path: string, body: unknown) =>
    app().request(path, {
      method: "POST",
      headers: {
        Origin: config.APP_ORIGIN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  expect(
    (
      await post("/api/github/select", {
        installationId: "../x",
        repositoryId: "1",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await post("/api/github/sync", {
        repositoryId: "1",
        idempotencyKey: crypto.randomUUID(),
      })
    ).status,
  ).toBe(409);
});
