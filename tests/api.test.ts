import { testPool } from "./db";
import { beforeAll, afterAll, beforeEach, expect, test } from "vitest";
import { Pool } from "pg";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "../packages/db/src/captures";
import { createApp } from "../apps/api/src/app";
import { ownerAuthenticator } from "../apps/api/src/auth";
import { parseConfig } from "../packages/config/src/env";
const pool = testPool();
const config = {
  NODE_ENV: "development",
  AUTH_MODE: "development",
  DEV_USER_ID: "alice",
  APP_ORIGIN: "http://localhost:5173",
  DATABASE_URL: "postgresql://unused/db",
};
const app = createApp(new CaptureRepository(pool), parseConfig(config));
const body = {
  originalText: "Keep this real thought.",
  capturedAt: "2026-11-07T12:00:00.000Z",
  idempotencyKey: "22222222-2222-4222-8222-222222222222",
};
function post(data: unknown = body, origin = config.APP_ORIGIN) {
  return app.request("/api/captures", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(data),
  });
}
beforeAll(async () => {
  await migrate(pool);
});
beforeEach(async () => {
  await pool.query("TRUNCATE users CASCADE");
});
afterAll(async () => {
  await pool.end();
});
test("creates, lists, retrieves and replays a capture through HTTP", async () => {
  const r = await post();
  expect(r.status).toBe(201);
  const { capture } = await r.json();
  expect((await post()).status).toBe(200);
  expect(
    await (await app.request("/api/captures/" + capture.id)).json(),
  ).toEqual({ capture });
  expect(
    (await (await app.request("/api/captures?q=real")).json()).captures,
  ).toHaveLength(1);
  expect(
    (await app.request("/api/captures/33333333-3333-4333-8333-333333333333"))
      .status,
  ).toBe(404);
});
test("validates input and rejects unknown fields, empty text, oversized bodies and key conflicts", async () => {
  expect((await post({ ...body, ownerId: "bob" })).status).toBe(400);
  expect((await post({ ...body, originalText: "   " })).status).toBe(400);
  expect((await post({ ...body, capturedAt: "yesterday" })).status).toBe(400);
  expect(
    (await post({ ...body, originalText: "x".repeat(33000) })).status,
  ).toBe(413);
  await post();
  expect((await post({ ...body, originalText: "different" })).status).toBe(409);
});
test("rejects cross-origin and missing-origin writes; reads are private and uncached", async () => {
  expect((await post(body, "https://evil.example")).status).toBe(403);
  expect(
    (
      await app.request("/api/captures", {
        method: "POST",
        body: JSON.stringify(body),
      })
    ).status,
  ).toBe(403);
  const r = await app.request("/api/session");
  expect(r.headers.get("Cache-Control")).toBe("no-store");
  expect((await r.json()).mode).toBe("development");
});
test("reports persistence outage without exposing SQL, content or credentials", async () => {
  const badPool = new Pool({
    connectionString: "postgresql://bad:secret@127.0.0.1:1/missing",
    connectionTimeoutMillis: 100,
  });
  const bad = createApp(new CaptureRepository(badPool), parseConfig(config));
  try {
    const r = await bad.request("/api/captures", {
      method: "POST",
      headers: {
        Origin: config.APP_ORIGIN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({
      error: {
        code: "storage_unavailable",
        message:
          "Could not reach your memory. Your text is safe here; please retry.",
      },
    });
  } finally {
    await badPool.end();
  }
});
test("personal API sessions require the configured owner credentials", async () => {
  const secret = "synthetic-owner-secret-for-tests-only";
  const secure = createApp(new CaptureRepository(pool), {
    APP_ORIGIN: "https://memory.example",
    authenticateRequest: ownerAuthenticator("alice", secret),
  });
  expect((await secure.request("/api/captures")).status).toBe(401);
  const headers = { "X-User-Id": "bob" };
  expect((await secure.request("/api/session", { headers })).status).toBe(401);
  const session = await secure.request("/api/session", {
    headers: {
      ...headers,
      Authorization:
        "Basic " + Buffer.from("owner:" + secret).toString("base64"),
    },
  });
  expect(await session.json()).toEqual({ id: "alice", mode: "personal" });
});
test("paginates without losing captures created within the same millisecond", async () => {
  const repo = new CaptureRepository(pool);
  await pool.query("INSERT INTO users(id) VALUES ('alice')");
  for (let i = 0; i < 35; i++)
    await pool.query(
      "INSERT INTO captures(id,owner_id,type,original_text,captured_at,created_at,idempotency_key) VALUES ($1,'alice','text','synthetic',$2,'2026-11-07T12:00:00.123456Z',$3)",
      [crypto.randomUUID(), body.capturedAt, crypto.randomUUID()],
    );
  const first = await (await app.request("/api/captures")).json();
  expect(first.captures).toHaveLength(30);
  expect(first.nextCursor).toBeTruthy();
  const second = await (
    await app.request(
      "/api/captures?cursor=" + encodeURIComponent(first.nextCursor),
    )
  ).json();
  expect(second.captures).toHaveLength(5);
  expect(
    new Set(
      [...first.captures, ...second.captures].map((x: { id: string }) => x.id),
    ).size,
  ).toBe(35);
});
test("HTTP owner scope denies another user detail and search", async () => {
  const saved = await (await post()).json();
  const other = createApp(
    new CaptureRepository(pool),
    parseConfig({ ...config, DEV_USER_ID: "bob" }),
  );
  expect(
    (await other.request("/api/captures/" + saved.capture.id)).status,
  ).toBe(404);
  expect(
    (await (await other.request("/api/captures?q=thought")).json()).captures,
  ).toEqual([]);
});
test("rate-limited writes are rejected before persistence", async () => {
  const limited = createApp(
    new CaptureRepository(pool),
    parseConfig(config),
    async () => false,
  );
  const result = await limited.request("/api/captures", {
    method: "POST",
    headers: { Origin: config.APP_ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(result.status).toBe(429);
  expect(result.headers.get("Retry-After")).toBe("60");
  expect(await new CaptureRepository(pool).list("alice", "")).toEqual([]);
});
