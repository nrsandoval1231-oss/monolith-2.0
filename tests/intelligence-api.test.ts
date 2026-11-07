import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { testPool } from "./db";
import { migrate } from "@monolith/db/migrate";
import { CaptureRepository } from "@monolith/db";
import { parseConfig } from "@monolith/config";
import { createApp } from "../apps/api/src/app";
import { createIntelligence } from "../apps/api/src/intelligence";
const pool = testPool(),
  services = createIntelligence(pool, {
    MEMORY_MODE: "fixture",
    NODE_ENV: "test",
  });
const config = parseConfig({
  NODE_ENV: "development",
  AUTH_MODE: "development",
  DEV_USER_ID: "alice",
  APP_ORIGIN: "http://localhost:5173",
  DATABASE_URL: "postgresql://unused/db",
});
const app = createApp(
  new CaptureRepository(pool, { processingVersion: services.model!.version }),
  config,
  undefined,
  services,
);
const bob = createApp(
  new CaptureRepository(pool, { processingVersion: services.model!.version }),
  { ...config, DEV_USER_ID: "bob" },
  undefined,
  services,
);
const sources = [
  "We originally planned Monolith as a productivity dashboard.",
  "We changed direction. Monolith should focus on personal memory and continuity instead.",
  "We decided to keep the interface simple and capture-first.",
];
const question = "What did we decide Monolith should become, and why?";
const post = (path: string, body: unknown, api = app) =>
  api.request(path, {
    method: "POST",
    headers: { Origin: config.APP_ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
async function populate() {
  const captures = [];
  for (let i = 0; i < sources.length; i++) {
    const result = await post("/api/captures", {
      originalText: sources[i],
      capturedAt: `2026-11-0${i + 1}T12:00:00.000Z`,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(result.status).toBe(201);
    captures.push((await result.json()).capture);
  }
  for (let i = 0; i < 3; i++) await services.processing!.runBatch("alice", 2);
  return captures;
}
beforeAll(() => migrate(pool));
beforeEach(async () => {
  await pool.query("TRUNCATE users CASCADE");
});
afterAll(() => pool.end());
test("real API pipeline provides citations, review history and complete derived export", async () => {
  const captures = await populate();
  const response = await post("/api/recall", { question });
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(
    new Set(result.evidence.map((x: { captureId: string }) => x.captureId)),
  ).toEqual(new Set(captures.map((x) => x.id)));
  expect(result.answer).toContain("personal memory");
  expect(result.answer).toContain("capture-first");
  const memory = result.evidence.find(
    (x: { captureId: string }) => x.captureId === captures[1].id,
  );
  const review = {
    decision: "accepted",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  };
  expect(
    (await post("/api/memories/" + memory.id + "/review", review)).status,
  ).toBe(201);
  expect(
    (
      await post("/api/memories/" + memory.id + "/review", {
        ...review,
        idempotencyKey: crypto.randomUUID(),
      })
    ).status,
  ).toBe(409);
  const detail = await (
    await app.request("/api/captures/" + captures[1].id + "/intelligence")
  ).json();
  expect(detail.reviews).toHaveLength(1);
  const exported = await (await app.request("/api/export")).json();
  expect(exported.embeddings).toHaveLength(3);
  expect(exported.relationships.length).toBeGreaterThan(0);
  expect(exported.memoryReviews).toHaveLength(1);
  expect(exported.complete).toBe(true);
  expect(JSON.stringify(exported)).not.toContain("lease_token");
});
test("deleted evidence cannot be retrieved, reprocessed or exported through new APIs", async () => {
  const captures = await populate();
  const id = captures[1].id;
  expect(
    (
      await app.request("/api/captures/" + id, {
        method: "DELETE",
        headers: { Origin: config.APP_ORIGIN },
      })
    ).status,
  ).toBe(200);
  const recalled = await (await post("/api/recall", { question })).json();
  expect(
    recalled.evidence.map((x: { captureId: string }) => x.captureId),
  ).not.toContain(id);
  expect(JSON.stringify(recalled)).not.toContain(sources[1]);
  expect(
    (
      await post("/api/captures/" + id + "/reprocess", {
        idempotencyKey: crypto.randomUUID(),
      })
    ).status,
  ).toBe(404);
  expect(
    (await app.request("/api/captures/" + id + "/intelligence")).status,
  ).toBe(404);
  const out = await (await app.request("/api/export")).json();
  expect(out.embeddings).toHaveLength(2);
  expect(
    out.memories.map((x: { capture_id: string }) => x.capture_id),
  ).not.toContain(id);
});
test("new routes preserve owner isolation, request validation and origin admission", async () => {
  const captures = await populate();
  const recall = await (await post("/api/recall", { question })).json();
  expect(
    (await (await post("/api/recall", { question }, bob)).json()).evidence,
  ).toEqual([]);
  expect(
    (await bob.request("/api/captures/" + captures[0].id + "/intelligence"))
      .status,
  ).toBe(404);
  expect(
    (
      await post(
        "/api/captures/" + captures[0].id + "/reprocess",
        { idempotencyKey: crypto.randomUUID() },
        bob,
      )
    ).status,
  ).toBe(404);
  expect(
    (
      await post(
        "/api/memories/" + recall.evidence[0].id + "/review",
        {
          decision: "rejected",
          expectedVersion: 0,
          idempotencyKey: crypto.randomUUID(),
        },
        bob,
      )
    ).status,
  ).toBe(404);
  expect((await post("/api/recall", { question, ownerId: "bob" })).status).toBe(
    400,
  );
  expect(
    (await post("/api/recall", { question: "x".repeat(501) })).status,
  ).toBe(400);
  expect(
    (
      await app.request("/api/recall", {
        method: "POST",
        body: JSON.stringify({ question }),
      })
    ).status,
  ).toBe(403);
});
