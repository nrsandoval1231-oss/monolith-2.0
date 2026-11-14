import { afterAll, expect, test } from "vitest";
import { testPool } from "./db";
import { createApp } from "../apps/api/src/app";
import { CaptureRepository } from "@monolith/db";
import { GithubRepository } from "../packages/db/src/github";
import { GithubService } from "../apps/api/src/github-service";
import { parseConfig } from "@monolith/config";

const pool = testPool();
afterAll(() => pool.end());
const config = parseConfig({
  NODE_ENV: "test",
  AUTH_MODE: "development",
  DEV_USER_ID: "alice",
  DATABASE_URL: "postgres://x:x@localhost/unused",
  APP_ORIGIN: "http://localhost:5173",
});

test("route-scope: github body and content-type middleware does not leak onto unknown /api routes", async () => {
  const app = createApp(
    new CaptureRepository(pool),
    config,
    async () => true,
    undefined,
    new GithubService(new GithubRepository(pool), {
      mode: "test",
      approved: false,
    }),
  );
  const post = (path: string) =>
    app.request(path, {
      method: "POST",
      headers: { Origin: config.APP_ORIGIN, "Content-Type": "text/plain" },
      body: "x",
    });
  expect((await post("/api/not-a-route")).status).toBe(404);
  // GitHub routes keep their own strict content-type check.
  expect((await post("/api/github/disconnect")).status).toBe(400);
});
