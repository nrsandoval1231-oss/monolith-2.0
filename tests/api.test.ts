import { testPool } from "./db";
import { beforeAll, afterAll, beforeEach, expect, test } from "vitest";
import { Pool } from "pg";
import { generateKeyPair, SignJWT, exportJWK, createLocalJWKSet } from "jose";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "../packages/db/src/captures";
import { createApp } from "../apps/api/src/app";
import { authenticate } from "../apps/api/src/auth";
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
test("fails closed for invalid production configuration", () => {
  expect(() => parseConfig({ ...config, NODE_ENV: "production" })).toThrow();
  expect(() => parseConfig({ ...config, AUTH_MODE: "access" })).toThrow();
});
test("validates signed Access identity, expiry, issuer, audience and allowed subject", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwks = createLocalJWKSet({
    keys: [{ ...(await exportJWK(publicKey)), kid: "test", alg: "RS256" }],
  });
  const prod = parseConfig({
    ...config,
    NODE_ENV: "production",
    AUTH_MODE: "access",
    APP_ORIGIN: "https://memory.example",
    ACCESS_ISSUER: "https://team.cloudflareaccess.com",
    ACCESS_AUDIENCE: "monolith",
    ACCESS_SUBJECT: "alice",
  });
  const token = (
    sub: string,
    aud = "monolith",
    exp = "5m",
    iss = prod.ACCESS_ISSUER!,
  ) =>
    new SignJWT({ email: "synthetic@example.test" })
      .setProtectedHeader({ alg: "RS256", kid: "test" })
      .setSubject(sub)
      .setAudience(aud)
      .setIssuer(iss)
      .setIssuedAt()
      .setExpirationTime(exp)
      .sign(privateKey);
  const check = async (jwt?: string) =>
    authenticate(
      new Request("https://memory.example/api/session", {
        headers: jwt ? { "Cf-Access-Jwt-Assertion": jwt } : {},
      }),
      prod,
      jwks,
    );
  expect((await check(await token("alice")))?.id).toBe("alice");
  expect(await check()).toBeNull();
  expect(await check("forged")).toBeNull();
  expect(await check(await token("bob"))).toBeNull();
  expect(await check(await token("alice", "other"))).toBeNull();
  expect(await check(await token("alice", "monolith", "-1s"))).toBeNull();
  expect(
    await check(await token("alice", "monolith", "5m", "https://evil.example")),
  ).toBeNull();
  const secure = createApp(new CaptureRepository(pool), prod);
  expect((await secure.request("/api/captures")).status).toBe(401);
  expect(
    (
      await secure.request("/api/session", {
        headers: { "X-User-Id": "alice" },
      })
    ).status,
  ).toBe(401);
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
