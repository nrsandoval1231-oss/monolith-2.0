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
  ).toEqual(new Set(captures.slice(0, 2).map((x) => x.id)));
  expect(result.answer).toContain("personal memory");
  // "decide" is an intent word, not a keyword: a decision that never mentions the topic is not evidence.
  expect(result.answer).not.toContain("capture-first");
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
  expect(detail.reviews[0].origin).toBe("owner");
  const exported = await (await app.request("/api/export")).json();
  expect(exported.embeddings).toHaveLength(3);
  expect(exported.relationships.length).toBeGreaterThan(0);
  expect(exported.memoryReviews).toHaveLength(1);
  expect(exported.memoryReviews[0].origin).toBe("owner");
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
  expect(
    (
      await app.request("/api/recall", {
        method: "POST",
        headers: { Origin: config.APP_ORIGIN },
        body: JSON.stringify({ question }),
      })
    ).status,
  ).toBe(400);
});

test("recall question and context limits count Unicode code points", async () => {
  const symbol = "🌱";
  expect(
    (
      await post("/api/recall", {
        question: symbol.repeat(500),
        context: symbol.repeat(350),
      })
    ).status,
  ).toBe(200);
  expect(
    (await post("/api/recall", { question: symbol.repeat(501) })).status,
  ).toBe(400);
  expect(
    (await post("/api/recall", { question, context: symbol.repeat(351) }))
      .status,
  ).toBe(400);
});

test("recall admits valid JSON Unicode escapes within code point limits", async () => {
  const escaped = "\\ud83c\\udf31";
  const response = await app.request("/api/recall", {
    method: "POST",
    headers: { Origin: config.APP_ORIGIN, "Content-Type": "application/json" },
    body:
      '{"question":"' +
      escaped.repeat(500) +
      '","context":"' +
      escaped.repeat(350) +
      '"}',
  });
  expect(response.status).toBe(200);
});

test("keyword and recall reject invalid PostgreSQL text before retrieval", async () => {
  const keyword = await app.request("/api/captures?q=lantern%00");
  expect(keyword.status).toBe(400);
  expect((await keyword.json()).error.code).toBe("invalid_input");

  for (const invalidText of ["lantern\u0000", "lantern\uD800"]) {
    const question = await post("/api/recall", { question: invalidText });
    expect(question.status).toBe(400);
    expect((await question.json()).error.code).toBe("invalid_input");

    const followUp = await post("/api/recall", {
      question: "When?",
      context: invalidText,
    });
    expect(followUp.status).toBe(400);
  }
});

test("standard export retains embedding metadata without regenerable vector payloads", async () => {
  const captures = await populate();
  const vector = JSON.stringify(Array(4096).fill(0.0123456789));
  await pool.query(
    "UPDATE memory_embeddings SET embedding=$1::vector,dimensions=4096 WHERE owner_id=$2",
    [vector, "alice"],
  );
  const { ExportRepository } = await import("../packages/db/src/export");
  const text = await new ExportRepository(pool).snapshot("alice", {
    maxBytes: 20000,
  });
  const exported = JSON.parse(text);
  expect(exported.capabilities.embeddings).toBe("metadata");
  expect(exported.embeddings).toHaveLength(3);
  for (const entry of exported.embeddings) {
    expect(entry).toEqual(
      expect.objectContaining({
        id: expect.any(String),
        memory_id: expect.any(String),
        model: expect.any(String),
        dimensions: 4096,
        created_at: expect.any(String),
      }),
    );
    expect(entry).not.toHaveProperty("embedding");
    expect(entry).not.toHaveProperty("owner_id");
  }
  expect(exported.captures.map((c: { id: string }) => c.id).sort()).toEqual(
    captures.map((c) => c.id).sort(),
  );
  expect(exported.memories).toHaveLength(3);
  expect((await (await bob.request("/api/export")).json()).embeddings).toEqual(
    [],
  );
});

test("recall API degrades provider failures and an exhausted model budget to keyword evidence", async () => {
  await populate();
  const originalEmbed = services.model!.embed;
  try {
    services.model!.embed = async () => {
      throw new Error("model_http_error");
    };
    const degraded = await post("/api/recall", { question });
    expect(degraded.status).toBe(200);
    const body = await degraded.json();
    expect(body.evidence).toHaveLength(2);
    expect(body.uncertainties.join(" ")).toContain(
      "Semantic matching was unavailable",
    );
    services.model!.embed = async () => {
      throw new Error("model_quota_exceeded");
    };
    const quota = await post("/api/recall", { question });
    // An exhausted daily model budget degrades recall to keyword/entity evidence.
    expect(quota.status).toBe(200);
    const quotaBody = await quota.json();
    expect(quotaBody.evidence).toHaveLength(2);
    expect(quotaBody.uncertainties.join(" ")).toContain(
      "Semantic matching was unavailable",
    );
  } finally {
    services.model!.embed = originalEmbed;
  }
});
test("only rejected interpretations skip semantic recall while original text stays searchable", async () => {
  await populate();
  const { rows } = await pool.query(
    "SELECT id FROM memories WHERE owner_id=$1",
    ["alice"],
  );
  expect(rows).toHaveLength(3);
  for (const { id } of rows) {
    const review = await post("/api/memories/" + id + "/review", {
      decision: "rejected",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(review.status).toBe(201);
  }
  const originalEmbed = services.model!.embed;
  let embeddingCalls = 0;
  services.model!.embed = async (...args) => {
    embeddingCalls++;
    return originalEmbed(...args);
  };
  try {
    const response = await post("/api/recall", {
      question: "Monolith productivity dashboard",
    });
    const recall = await response.json();
    expect(response.status).toBe(200);
    expect(embeddingCalls).toBe(0);
    expect(recall.evidence).toEqual([]);
    // A rejected quote is not offered back by recall; note search still finds its original.
    expect(recall.directPassages).toEqual([]);
    const search = await app.request("/api/captures?q=productivity");
    expect(await search.text()).toContain(sources[0]);
  } finally {
    services.model!.embed = originalEmbed;
  }
});
test("reviewing a memory replaced by reprocessing returns a review conflict", async () => {
  const captures = await populate();
  const detail = await (
    await app.request("/api/captures/" + captures[1].id + "/intelligence")
  ).json();
  const old = detail.current[0];
  expect(
    (
      await post("/api/captures/" + captures[1].id + "/reprocess", {
        idempotencyKey: crypto.randomUUID(),
      })
    ).status,
  ).toBeLessThan(300);
  await services.processing!.runBatch("alice", 2);
  const fresh = await (
    await app.request("/api/captures/" + captures[1].id + "/intelligence")
  ).json();
  expect(fresh.current[0].id).not.toBe(old.id);
  const response = await post("/api/memories/" + old.id + "/review", {
    decision: "accepted",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  expect(response.status).toBe(409);
  expect((await response.json()).error.code).toBe("review_conflict");
});
test("status reports owner-scoped content-free queue health", async () => {
  const text = sources[0];
  const saved = await post("/api/captures", {
    originalText: text,
    capturedAt: "2026-11-01T12:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  const capture = (await saved.json()).capture;
  const status = await (await app.request("/api/intelligence/status")).json();
  expect(status.queue).toEqual({
    waiting: 1,
    oldestWaitingSeconds: expect.any(Number),
    failed: 0,
    quotaFailed: 0,
  });
  expect(JSON.stringify(status.queue)).not.toContain(capture.id);
  expect(JSON.stringify(status)).not.toContain(text);
  const foreign = await (await bob.request("/api/intelligence/status")).json();
  expect(foreign.queue.waiting).toBe(0);
  await services.processing!.runBatch("alice", 2);
  const done = await (await app.request("/api/intelligence/status")).json();
  expect(done.queue.waiting).toBe(0);
});
test("status keeps the configured mode when queue health cannot be read", async () => {
  const original = services.queueHealth;
  try {
    services.queueHealth = async () => {
      throw new Error("database unavailable");
    };
    const response = await app.request("/api/intelligence/status");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      mode: "fixture",
      processingEnabled: true,
      queue: null,
    });
  } finally {
    services.queueHealth = original;
  }
});

test("status exposes the processing version the API stamps, so it can be compared with the processor's, and nothing else private", async () => {
  const status = await (await app.request("/api/intelligence/status")).json();
  expect(status.processingVersion).toBe(services.model!.version);
  expect(status.processingVersion).toMatch(/^fixture-/);
  expect(JSON.stringify(status)).not.toMatch(/api[_-]?key|secret|password/i);
});
test("owner can reject, undo and confirm a suggested connection; rejection leaves recall and Explore and survives reprocessing", async () => {
  const captures = await populate();
  const detailOf = async (id: string, api = app) =>
    (await api.request("/api/captures/" + id + "/intelligence")).json();
  const before = await (await post("/api/recall", { question })).json();
  expect(before.relationships.length).toBeGreaterThan(0);
  const link = before.relationships[0];
  expect(link.status).toBe("suggested");
  const sourceCapture = link.evidence[0].captureId;
  const review = (decision: string, api = app, id = link.id) =>
    post("/api/connections/" + id + "/review", { decision }, api);
  // Validation, isolation and origin admission.
  expect((await review("deleted")).status).toBe(400);
  expect((await review("rejected", bob)).status).toBe(404);
  expect((await review("rejected", app, crypto.randomUUID())).status).toBe(404);
  expect(
    (
      await app.request("/api/connections/" + link.id + "/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "rejected" }),
      })
    ).status,
  ).toBe(403);
  const rejected = await review("rejected");
  expect(rejected.status).toBe(200);
  expect((await rejected.json()).connection).toEqual({
    id: link.id,
    status: "rejected",
  });
  // A retry is the same state, not a conflict.
  expect((await review("rejected")).status).toBe(200);
  const after = await (await post("/api/recall", { question })).json();
  expect(after.relationships.map((x: { id: string }) => x.id)).not.toContain(
    link.id,
  );
  // The sources themselves are still evidence; only the link is withdrawn.
  expect(after.evidence.map((x: { id: string }) => x.id).sort()).toEqual(
    before.evidence.map((x: { id: string }) => x.id).sort(),
  );
  const graph = await (await app.request("/api/graph")).json();
  expect(JSON.stringify(graph)).not.toContain(link.id);
  // The review surface still lists it so the decision can be undone, and export keeps the record.
  const shown = (await detailOf(sourceCapture)).relationships.find(
    (x: { id: string }) => x.id === link.id,
  );
  expect(shown.status).toBe("rejected");
  const exported = await (await app.request("/api/export")).json();
  expect(
    exported.relationships.find((x: { id: string }) => x.id === link.id).status,
  ).toBe("rejected");
  // Reprocessing replaces interpretation ids; the same link between the same sources stays rejected.
  expect(
    (
      await post("/api/captures/" + sourceCapture + "/reprocess", {
        idempotencyKey: crypto.randomUUID(),
      })
    ).status,
  ).toBe(202);
  for (let i = 0; i < 3; i++) await services.processing!.runBatch("alice", 2);
  const reprocessed = (await detailOf(sourceCapture)).relationships;
  expect(reprocessed.length).toBeGreaterThan(0);
  expect(reprocessed.map((x: { id: string }) => x.id)).not.toContain(link.id);
  const carried = reprocessed.find(
    (x: { type: string; evidence: Array<{ captureId: string }> }) =>
      x.type === link.type &&
      new Set(x.evidence.map((e) => e.captureId)).size ===
        new Set([
          ...x.evidence.map((e) => e.captureId),
          ...link.evidence.map((e: { captureId: string }) => e.captureId),
        ]).size,
  );
  expect(carried.status).toBe("rejected");
  expect(
    (await (await post("/api/recall", { question })).json()).relationships.map(
      (x: { id: string }) => x.id,
    ),
  ).not.toContain(carried.id);
  // Undo, then confirm: recall shows the link again with the owner's decision.
  expect((await review("suggested", app, carried.id)).status).toBe(200);
  expect((await review("accepted", app, carried.id)).status).toBe(200);
  const confirmed = (
    await (await post("/api/recall", { question })).json()
  ).relationships.find((x: { id: string }) => x.id === carried.id);
  expect(confirmed.status).toBe("accepted");
  expect(captures).toHaveLength(3);
});
