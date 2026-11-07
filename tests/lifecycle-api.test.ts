import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "@monolith/db";
import { createApp } from "../apps/api/src/app";
import { parseConfig } from "../packages/config/src/env";
const pool = testPool();
const repo = new CaptureRepository(pool);
const config = parseConfig({
  NODE_ENV: "development",
  AUTH_MODE: "development",
  DEV_USER_ID: "alice",
  APP_ORIGIN: "http://localhost:5173",
  DATABASE_URL: "postgresql://unused/db",
});
const app = createApp(repo, config);
const bob = createApp(repo, { ...config, DEV_USER_ID: "bob" });
const input = () => ({
  originalText: "An owned thought",
  capturedAt: "2026-11-07T12:00:00.000Z",
  idempotencyKey: crypto.randomUUID(),
});
function request(path: string, method: string, body?: unknown, who = app) {
  return who.request(path, {
    method,
    headers: { Origin: config.APP_ORIGIN, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
beforeAll(() => migrate(pool));
beforeEach(async () => {
  await pool.query("TRUNCATE users CASCADE");
});
afterAll(() => pool.end());
test("complete authenticated lifecycle exposes version history and excludes deleted data", async () => {
  const data = input();
  const saved = await (await request("/api/captures", "POST", data)).json();
  const path = "/api/captures/" + saved.capture.id;
  const correction = {
    text: "User interpretation",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  };
  expect(
    (await request(path + "/corrections", "POST", correction)).status,
  ).toBe(201);
  expect((await request(path + "/corrections", "GET")).status).toBe(200);
  const exported = await request("/api/export", "GET");
  expect(exported.headers.get("Content-Disposition")).toContain("attachment;");
  expect(exported.headers.get("Cache-Control")).toBe("no-store");
  expect((await exported.json()).corrections[0].text).toBe(
    "User interpretation",
  );
  const removed = await request(path, "DELETE");
  expect(removed.status).toBe(200);
  expect((await removed.json()).activeDataDeleted).toBe(true);
  expect((await request(path, "DELETE")).status).toBe(200);
  expect((await request(path, "GET")).status).toBe(404);
  expect((await request(path + "/corrections", "GET")).status).toBe(404);
  expect(
    (await request(path + "/corrections", "POST", correction)).status,
  ).toBe(404);
  expect((await request("/api/captures", "POST", data)).status).toBe(410);
  expect(
    (await (await request("/api/captures?q=thought", "GET")).json()).captures,
  ).toEqual([]);
  expect((await (await request("/api/export", "GET")).json()).captures).toEqual(
    [],
  );
});
test("foreign lifecycle requests are denied, export is isolated and writes require Origin", async () => {
  const { capture } = await repo.create("alice", input());
  const path = "/api/captures/" + capture.id;
  expect((await request(path, "DELETE", undefined, bob)).status).toBe(404);
  expect(
    (await request(path + "/corrections", "GET", undefined, bob)).status,
  ).toBe(404);
  expect(
    (
      await request(
        path + "/corrections",
        "POST",
        {
          text: "Foreign",
          expectedVersion: 0,
          idempotencyKey: crypto.randomUUID(),
        },
        bob,
      )
    ).status,
  ).toBe(404);
  expect(
    (await (await request("/api/export", "GET", undefined, bob)).json())
      .captures,
  ).toEqual([]);
  expect((await app.request(path, { method: "DELETE" })).status).toBe(403);
  expect((await request("/api/captures/not-an-id", "DELETE")).status).toBe(404);
});
test("corrections validate shape and bound bodies; stale updates get a recoverable conflict", async () => {
  const { capture } = await repo.create("alice", input());
  const path = "/api/captures/" + capture.id + "/corrections";
  const change = {
    text: "A correction",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  };
  expect(
    (await request(path, "POST", { ...change, ownerId: "bob" })).status,
  ).toBe(400);
  expect(
    (await request(path, "POST", { ...change, text: "x".repeat(33000) }))
      .status,
  ).toBe(413);
  expect((await request(path, "POST", change)).status).toBe(201);
  expect(
    (
      await request(path, "POST", {
        ...change,
        idempotencyKey: crypto.randomUUID(),
      })
    ).status,
  ).toBe(409);
  expect((await request(path + "?before=invalid", "GET")).status).toBe(400);
});
test("submission reconciliation reveals only owner-scoped deleted status", async () => {
  const data = input();
  const { capture } = await repo.create("alice", data);
  expect(
    (
      await (
        await request("/api/submissions/" + data.idempotencyKey, "GET")
      ).json()
    ).deleted,
  ).toBe(false);
  await request("/api/captures/" + capture.id, "DELETE");
  expect(
    (
      await (
        await request("/api/submissions/" + data.idempotencyKey, "GET")
      ).json()
    ).deleted,
  ).toBe(true);
  expect(
    (
      await (
        await request(
          "/api/submissions/" + data.idempotencyKey,
          "GET",
          undefined,
          bob,
        )
      ).json()
    ).deleted,
  ).toBe(false);
});

test("all lifecycle routes require verified authentication", async () => {
  const secure = createApp(
    repo,
    parseConfig({
      ...config,
      NODE_ENV: "production",
      AUTH_MODE: "access",
      APP_ORIGIN: "https://memory.example",
      ACCESS_ISSUER: "https://team.cloudflareaccess.com",
      ACCESS_AUDIENCE: "test",
      ACCESS_SUBJECT: "alice",
    }),
  );
  for (const [method, path] of [
    ["GET", "/api/export"],
    ["DELETE", "/api/captures/" + crypto.randomUUID()],
    ["POST", "/api/captures/" + crypto.randomUUID() + "/corrections"],
    ["GET", "/api/submissions/" + crypto.randomUUID()],
  ])
    expect(
      (
        await secure.request(path, {
          method,
          headers: { Origin: "https://memory.example" },
        })
      ).status,
    ).toBe(401);
});

test("deleted captures are absent from old pagination cursors and export", async () => {
  const ids: string[] = [];
  for (let i = 0; i < 35; i++)
    ids.push((await repo.create("alice", input())).capture.id);
  const first = await (await request("/api/captures", "GET")).json();
  const visible = new Set(first.captures.map((x: { id: string }) => x.id));
  const unseen = ids.find((id) => !visible.has(id))!;
  await request("/api/captures/" + unseen, "DELETE");
  const second = await (
    await request(
      "/api/captures?cursor=" + encodeURIComponent(first.nextCursor),
      "GET",
    )
  ).json();
  expect(second.captures).toHaveLength(4);
  expect(second.captures.map((x: { id: string }) => x.id)).not.toContain(
    unseen,
  );
  expect(
    (await (await request("/api/export", "GET")).json()).captures,
  ).toHaveLength(34);
});
