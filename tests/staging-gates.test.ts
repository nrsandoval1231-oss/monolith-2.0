import {
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
  test,
  expect,
  vi,
} from "vitest";
import { testPool } from "./db";
import { migrate } from "@monolith/db/migrate";
import { CaptureRepository } from "@monolith/db";
import { GraphRepository } from "@monolith/db/graph";
import { ProcessingRepository } from "../packages/db/src/processing";
import { createOwnerModel } from "../packages/db/src/model";
import { fixtureModel } from "@monolith/memory";
import { parseConfig } from "@monolith/config";
import { createApp } from "../apps/api/src/app";
import { createIntelligence } from "../apps/api/src/intelligence";

/**
 * Staging gate rehearsal (runbook section 7), local and deterministic: the real owner-scoped
 * usage reservations and processing pipeline run against a fixture-backed fake provider
 * (a mocked global fetch). No network is used and no real provider is contacted.
 */
const pool = testPool();
const fixture = fixtureModel();
const services = createIntelligence(pool, {
  MEMORY_MODE: "fixture",
  NODE_ENV: "test",
});
const captures = new CaptureRepository(pool, {
  processingVersion: fixture.version,
});
const config = parseConfig({
  NODE_ENV: "development",
  AUTH_MODE: "development",
  DEV_USER_ID: "alice",
  APP_ORIGIN: "http://localhost:5173",
  DATABASE_URL: "postgresql://unused/db",
});
const app = createApp(captures, config, undefined, services);
const graph = new GraphRepository(pool, "fixture");
const sources = [
  "We originally planned Monolith as a productivity dashboard.",
  "We changed direction. Monolith should focus on personal memory and continuity instead.",
];

const remoteEnv = (dailyTokens: string, dailyCost = "100000000") => ({
  MEMORY_MODE: "remote",
  MODEL_API_KEY: "test-not-a-secret",
  MODEL_BASE_URL: "https://model.invalid/v1",
  EXTRACTION_MODEL: "test",
  EMBEDDING_MODEL: "test",
  EMBEDDING_DIMENSIONS: "32",
  MODEL_TIMEOUT_MS: "1000",
  MODEL_DAILY_TOKENS: dailyTokens,
  MODEL_DAILY_COST_MICROUSD: dailyCost,
  MODEL_INPUT_MICROUSD_PER_MILLION: "1000000",
  MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "1250000",
  MODEL_OUTPUT_MICROUSD_PER_MILLION: "1000000",
  MODEL_EMBEDDING_MICROUSD_PER_MILLION: "1000000",
});
/** Real quota reservations around the provider adapter, claimed under the fixture job version. */
function worker(dailyTokens: string, dailyCost?: string) {
  const remote = createOwnerModel(pool, remoteEnv(dailyTokens, dailyCost))!;
  return new ProcessingRepository(pool, {
    ...fixture,
    extract: (owner, source) => remote.extract(owner, source),
    embed: (owner, texts) => remote.embed(owner, texts),
  });
}

/** Fake provider: answers extraction/embedding from the deterministic fixture model. */
let providerCalls: string[] = [];
let fetchMock: { mockRestore(): void };
beforeAll(() => migrate(pool));
beforeEach(async () => {
  await pool.query("TRUNCATE users CASCADE");
  providerCalls = [];
  fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      const url = String(input);
      providerCalls.push(url);
      const body = JSON.parse(String(init?.body));
      if (url.endsWith("/chat/completions")) {
        const source = JSON.parse(
          String(
            body.messages.find((m: { role: string }) => m.role === "user")
              ?.content,
          ),
        );
        const result = await fixture.extract("alice", source);
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({ candidates: result.candidates }),
                },
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 50 },
          }),
        );
      }
      const result = await fixture.embed("alice", body.input);
      return new Response(
        JSON.stringify({
          data: result.vectors.map((embedding, index) => ({
            index,
            embedding,
          })),
          usage: { prompt_tokens: 10, total_tokens: 10 },
        }),
      );
    });
});
afterEach(() => fetchMock.mockRestore());
afterAll(() => pool.end());

async function seed() {
  const out = [];
  for (const [i, originalText] of sources.entries())
    out.push(
      (
        await captures.create("alice", {
          originalText,
          capturedAt: `2026-11-0${i + 1}T12:00:00.000Z`,
          idempotencyKey: crypto.randomUUID(),
        })
      ).capture,
    );
  return out;
}
const job = async (captureId: string) =>
  (
    await pool.query(
      "SELECT status,attempts,error_code,finished_at,available_at>now() AS future FROM processing_jobs WHERE capture_id=$1 ORDER BY generation DESC,source_revision DESC LIMIT 1",
      [captureId],
    )
  ).rows[0];
const usage = async () =>
  (
    await pool.query(
      "SELECT operation,status,reserved_tokens,reserved_cost,cost_microusd FROM model_usage ORDER BY created_at",
    )
  ).rows;
const count = async (table: string) =>
  (await pool.query(`SELECT count(*)::int n FROM ${table}`)).rows[0].n;
const queue = async () =>
  (await (await app.request("/api/intelligence/status")).json()).queue;

// Note: usage is summed per database day (UTC in deployment); a run straddling midnight UTC can flake.
test("gate: a daily token or cost cap below one call's reservation fails safely, makes no provider call and records no usage", async () => {
  const [first] = await seed();
  // One extraction reserves max(20000, bytes + 4096) tokens, i.e. 20000 micro-USD at 1 USD per million.
  for (const [tokens, cost] of [
    ["10000", undefined],
    ["10000000", "100"],
  ] as const) {
    await pool.query("DELETE FROM processing_jobs");
    await pool.query("UPDATE captures SET state='queued'");
    await services.processing!.enqueue("alice", first.id, crypto.randomUUID());
    const capped = worker(tokens, cost);
    for (let i = 0; i < 3; i++) {
      expect(await capped.runBatch("alice")).toBe(1);
      expect(await job(first.id)).toMatchObject({
        error_code: "model_request_over_budget",
        attempts: i + 1,
      });
      await pool.query(
        "UPDATE processing_jobs SET available_at=now()-interval '1 second'",
      );
    }
    expect(await capped.runBatch("alice")).toBe(0);
    expect((await job(first.id)).finished_at).not.toBeNull();
    expect(providerCalls).toEqual([]);
    expect(await usage()).toEqual([]);
    expect(await queue()).toMatchObject({ failed: 1, quotaFailed: 0 });
    // Only a generic code reaches the owner; no provider text or capture text.
    const detail = JSON.stringify(
      await (
        await app.request("/api/captures/" + first.id + "/intelligence")
      ).json(),
    );
    expect(detail).toContain("model_request_over_budget");
    expect(detail).not.toContain("model.invalid");
  }
});

test("gate: a cap that fits one call rejects the next one, defers without burning attempts, then recovers when restored", async () => {
  const [first, second] = await seed();
  // Keep one job so queue numbers are unambiguous.
  await pool.query("DELETE FROM processing_jobs WHERE capture_id=$1", [
    second.id,
  ]);
  // Daily accounting counts actual usage for completed calls and the full reservation
  // for failed ones: a failed 10,000-token reservation leaves room for one 20,000-token
  // reservation under a 30,000 cap, but not a second.
  const injected = (
    await pool.query(
      "INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost) VALUES(gen_random_uuid(),'alice','extract','failed',10000,10000) RETURNING id",
    )
  ).rows[0].id;
  // This gate now relies on the injected failed row above; ledger assertions exclude it.
  const ledger = async () =>
    (
      await pool.query(
        "SELECT operation,status,reserved_tokens,reserved_cost,cost_microusd FROM model_usage WHERE id<>$1 ORDER BY created_at",
        [injected],
      )
    ).rows;
  const tight = worker("30000");
  expect(await tight.runBatch("alice", 1)).toBe(1);
  // Extraction was admitted and charged; the embedding reservation no longer fits.
  expect(providerCalls.map((u) => u.split("/").pop())).toEqual(["completions"]);
  expect(await job(first.id)).toMatchObject({
    status: "failed",
    error_code: "model_quota_exceeded",
    attempts: 0,
    finished_at: null,
    future: true,
  });
  const rows = await ledger();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    operation: "extract",
    status: "completed",
    reserved_tokens: 20000,
  });
  expect(rows[0].cost_microusd).not.toBeNull();
  expect(await queue()).toMatchObject({ waiting: 1, quotaFailed: 1 });
  // Not claimable again until the next quota period.
  expect(await tight.runBatch("alice", 1)).toBe(0);
  // Restore normal caps; the same job completes.
  await pool.query(
    "UPDATE processing_jobs SET available_at=now()-interval '1 second'",
  );
  const restored = worker("10000000");
  expect(await restored.runBatch("alice", 1)).toBe(1);
  expect((await job(first.id)).status).toBe("completed");
  expect(await queue()).toMatchObject({ waiting: 0, quotaFailed: 0 });
  const after = await ledger();
  expect(after.every((r) => r.status === "completed")).toBe(true);
  expect(after.map((r) => r.operation)).toEqual([
    "extract",
    "extract",
    "embed",
  ]);
  const total = after.reduce((n, r) => n + r.reserved_tokens, 0);
  expect(total).toBeLessThanOrEqual(10000000);
});

test("gate: a stuck job (expired lease, or attempts exhausted) is visible through the status endpoints", async () => {
  const [first, second] = await seed();
  const baseline = (await queue()).waiting;
  // A running job with a live lease is not waiting.
  await pool.query(
    "UPDATE processing_jobs SET status='running',attempts=1,created_at=now()-interval '300 seconds',lease_expires_at=now()+interval '60 seconds' WHERE capture_id=$1",
    [first.id],
  );
  expect((await queue()).waiting).toBe(baseline - 1);
  await pool.query(
    "UPDATE processing_jobs SET lease_expires_at=now()-interval '1 second' WHERE capture_id=$1",
    [first.id],
  );
  const stuck = await queue();
  expect(stuck.waiting).toBe(baseline);
  expect(stuck.oldestWaitingSeconds).toBeGreaterThanOrEqual(300);
  expect(Object.keys(stuck).sort()).toEqual([
    "failed",
    "oldestWaitingSeconds",
    "quotaFailed",
    "waiting",
  ]);
  const detail = await (
    await app.request("/api/captures/" + first.id + "/intelligence")
  ).json();
  expect(JSON.stringify(detail)).toContain("running");
  // Attempts exhausted: terminal failure is reported as failed and the capture shows failed.
  await pool.query(
    "UPDATE processing_jobs SET status='failed',attempts=3,error_code='model_timeout',finished_at=now(),lease_expires_at=NULL WHERE capture_id=$1",
    [second.id],
  );
  await pool.query("UPDATE captures SET state='failed' WHERE id=$1", [
    second.id,
  ]);
  expect(await queue()).toMatchObject({ failed: 1 });
  expect(
    JSON.stringify(
      await (
        await app.request("/api/captures/" + second.id + "/intelligence")
      ).json(),
    ),
  ).toContain("model_timeout");
  // The expired lease is reclaimed on the next batch and the stuck job recovers.
  await worker("10000000").runBatch("alice", 1);
  expect((await job(first.id)).status).toBe("completed");
});

test("gate: after restoring caps processing succeeds, and deleting the capture removes derived data but keeps content-free usage and tombstones", async () => {
  const [first, second] = await seed();
  const capped = worker("10000");
  await capped.runBatch("alice");
  expect(providerCalls).toEqual([]);
  await pool.query("DELETE FROM processing_jobs");
  await services.processing!.enqueue("alice", first.id, crypto.randomUUID());
  await services.processing!.enqueue("alice", second.id, crypto.randomUUID());
  const restored = worker("10000000");
  for (let i = 0; i < 4; i++) await restored.runBatch("alice", 2);
  expect((await job(first.id)).status).toBe("completed");
  expect((await job(second.id)).status).toBe("completed");
  // Positive control: the restored worker really reached the (fake) provider.
  expect(providerCalls.length).toBeGreaterThan(0);
  const derived = ["memories", "memory_embeddings", "memory_relationships"];
  for (const table of derived) expect(await count(table)).toBeGreaterThan(0);
  const before = (await graph.projection("alice"))!;
  expect(before.nodes.length).toBeGreaterThan(0);
  expect(before.edges.length).toBeGreaterThan(0);
  const usageBefore = await usage();
  expect(usageBefore.length).toBeGreaterThan(0);
  const exportBefore = await (await app.request("/api/export")).json();
  expect(exportBefore.memories.length).toBeGreaterThan(0);

  const deleted = await app.request("/api/captures/" + first.id, {
    method: "DELETE",
    headers: { Origin: config.APP_ORIGIN },
  });
  expect(deleted.status).toBe(200);
  // Both captures link to one relationship, so deleting either removes every derived edge.
  expect(await count("memory_relationships")).toBe(0);
  expect(
    (
      await pool.query(
        "SELECT (SELECT count(*)::int FROM memories WHERE capture_id=$1) m,(SELECT count(*)::int FROM memory_embeddings e JOIN memories m ON m.id=e.memory_id WHERE m.capture_id=$1) e,(SELECT count(*)::int FROM processing_jobs WHERE capture_id=$1) j",
        [first.id],
      )
    ).rows[0],
  ).toEqual({ m: 0, e: 0, j: 0 });
  const after = (await graph.projection("alice"))!;
  expect(after.nodes.length).toBeLessThan(before.nodes.length);
  expect(after.nodes.every((n) => !JSON.stringify(n).includes(first.id))).toBe(
    true,
  );
  expect(after.edges).toEqual([]);
  const exported = await (await app.request("/api/export")).json();
  expect(JSON.stringify(exported)).not.toContain(sources[0]);
  expect(exported.captures.map((c: { id: string }) => c.id)).toEqual([
    second.id,
  ]);
  expect(exported.relationships).toEqual([]);
  expect(
    exported.memories.every(
      (m: { capture_id: string }) => m.capture_id === second.id,
    ),
  ).toBe(true);
  // Content-free usage metadata and the tombstone remain after deletion.
  expect(await usage()).toEqual(usageBefore);
  expect(exported.modelUsage).toHaveLength(usageBefore.length);
  expect(JSON.stringify(exported.modelUsage)).not.toContain("Monolith");
  expect(exported.deletions).toHaveLength(1);
  expect(
    (
      await pool.query("SELECT 1 FROM capture_tombstones WHERE capture_id=$1", [
        first.id,
      ])
    ).rowCount,
  ).toBe(1);
  // Deleting the second capture clears the remaining derivatives; usage stays.
  await app.request("/api/captures/" + second.id, {
    method: "DELETE",
    headers: { Origin: config.APP_ORIGIN },
  });
  for (const table of derived) expect(await count(table)).toBe(0);
  expect(await count("model_usage")).toBe(usageBefore.length);
  expect(await count("capture_tombstones")).toBe(2);
});
