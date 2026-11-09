import { beforeAll, beforeEach, afterAll, describe, it, expect } from "vitest";
import { migrate } from "../packages/db/src/migrate";
import {
  RecallRepository,
  ReviewConflictError,
} from "../packages/db/src/recall";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { ProcessingRepository } from "../packages/db/src/processing";
import { seedRetrieval, fixtureSources } from "./retrieval-fixtures";
import { testPool } from "./db";
const pool = testPool();
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());
describe("persisted hybrid memory recall", () => {
  it("returns original historical and new decisions with exact citations and abstains about absent rationale", async () => {
    const { owner, model } = await seedRetrieval(pool);
    const result = await new RecallRepository(pool, model).recall(
      owner,
      "What did we decide Monolith should become, and why?",
    );
    expect(result.evidence.map((x) => x.quote)).toEqual(
      expect.arrayContaining(fixtureSources.slice(0, 3)),
    );
    expect(result.answer).toContain("do not state why");
    expect(result.missingEvidence).toBe(true);
    expect(
      result.evidence.every(
        (x) => x.sourceSha256.length === 64 && x.quote === x.text,
      ),
    ).toBe(true);
    expect(
      result.relationships.some((x) => x.type === "potential_supersedes"),
    ).toBe(true);
  });
  it("isolates owner, cascades deleted embeddings/links and excludes tampered source spans", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    expect((await repo.recall("other-owner", "Monolith")).evidence).toEqual([]);
    expect(await repo.detail("other-owner", captures[0]!.id)).toBeNull();
    await new LifecycleRepository(pool).delete(owner, captures[1]!.id);
    expect(
      (await repo.recall(owner, "Monolith")).evidence.some(
        (x) => x.captureId === captures[1]!.id,
      ),
    ).toBe(false);
    expect(
      Number(
        (
          await pool.query(
            "SELECT count(*) FROM memory_embeddings e LEFT JOIN memories m ON m.owner_id=e.owner_id AND m.id=e.memory_id WHERE m.id IS NULL",
          )
        ).rows[0].count,
      ),
    ).toBe(0);
    await pool.query("UPDATE memories SET source_sha256=$1 WHERE owner_id=$2", [
      "invalid",
      owner,
    ]);
    expect((await repo.recall(owner, "Monolith")).evidence).toEqual([]);
  });
  it("keeps append-only idempotent user review history and rejects stale/cross-owner writes", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const detail = (await repo.detail(owner, captures[0]!.id))!;
    const id = detail.current[0]!.id;
    const input = {
      decision: "rejected" as const,
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    };
    const review = await repo.review(owner, id, input);
    expect(await repo.review(owner, id, input)).toEqual(review);
    expect(await repo.review("foreign", id, input)).toBeNull();
    await expect(
      repo.review(owner, id, { ...input, idempotencyKey: crypto.randomUUID() }),
    ).rejects.toBeInstanceOf(ReviewConflictError);
    expect(
      (await repo.recall(owner, "Monolith")).evidence.some((x) => x.id === id),
    ).toBe(false);
    await repo.review(owner, id, {
      decision: "active",
      expectedVersion: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    expect((await repo.detail(owner, captures[0]!.id))!.reviews).toHaveLength(
      2,
    );
    expect((await repo.detail(owner, captures[0]!.id))!.current[0]!.quote).toBe(
      fixtureSources[0],
    );
  });
  it("invalidates old derived evidence immediately on correction and inspects historical evidence offline", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    await new LifecycleRepository(pool).correct(owner, captures[0]!.id, {
      text: "A corrected interpretation",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(
      (await repo.recall(owner, "Monolith")).evidence.some(
        (x) => x.captureId === captures[0]!.id,
      ),
    ).toBe(false);
    const detail = await new RecallRepository(pool, null).detail(
      owner,
      captures[0]!.id,
    );
    expect(detail!.current).toHaveLength(0);
    expect(detail!.history[0]!.quote).toBe(fixtureSources[0]);
  });
});

it("meets the documented deterministic fixture relevance and attribution gates", async () => {
  const { evaluateRetrieval } = await import("./retrieval-evaluation");
  const report = await evaluateRetrieval(pool);
  expect(report.passed, JSON.stringify(report)).toBe(true);
});

it("degrades invalid query embeddings and serializes competing review versions", async () => {
  const { owner, model, captures } = await seedRetrieval(pool);
  const bad = {
    ...model,
    async embed() {
      return {
        vectors: [[Number.NaN]],
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          embeddingTokens: 0,
          costMicrousd: 0,
        },
      };
    },
  };
  const degraded = await new RecallRepository(pool, bad).recall(
    owner,
    "Monolith",
  );
  expect(degraded.evidence.length).toBeGreaterThan(0);
  expect(degraded.uncertainties.join(" ")).toContain(
    "Semantic matching was unavailable",
  );
  expect(degraded.evidence.every((m) => m.relevance.semantic === 0)).toBe(true);
  const repo = new RecallRepository(pool, model);
  const id = (await repo.detail(owner, captures[0]!.id))!.current[0]!.id;
  const attempts = await Promise.allSettled(
    ["accepted", "rejected"].map((decision) =>
      repo.review(owner, id, {
        decision: decision as "accepted" | "rejected",
        expectedVersion: 0,
        idempotencyKey: crypto.randomUUID(),
      }),
    ),
  );
  expect(attempts.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(attempts.filter((x) => x.status === "rejected")).toHaveLength(1);
  expect((await repo.detail(owner, captures[0]!.id))!.reviews).toHaveLength(1);
});

it("retrieves a paraphrase with semantic evidence when no entity or keyword conjunction matches", async () => {
  const { owner, model } = await seedRetrieval(pool);
  const response = await new RecallRepository(pool, model).recall(
    owner,
    "Which visual style do I favor?",
  );
  expect(response.evidence.map((m) => m.quote)).toContain(fixtureSources[3]);
  const preference = response.evidence.find((m) => m.kind === "preference")!;
  expect(preference.relevance.semantic).toBeGreaterThan(0.55);
  expect(preference.relevance.entity).toBe(0);
  expect(preference.relevance.keyword).toBe(0);
});

it("never infers a conflict from empty or unsupported subject/property metadata", async () => {
  const { owner, captures } = await seedRetrieval(pool);
  const { reconcile } = await import("../packages/db/src/reconcile");
  await pool.query("DELETE FROM memory_relationships WHERE owner_id=$1", [
    owner,
  ]);
  await pool.query(
    "UPDATE memories SET subject='',predicate='direction',entities='{}' WHERE owner_id=$1",
    [owner],
  );
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await reconcile(client, owner, captures[0]!.id);
    await client.query("COMMIT");
    expect(
      (
        await pool.query(
          "SELECT * FROM memory_relationships WHERE owner_id=$1",
          [owner],
        )
      ).rows,
    ).toEqual([]);
    await pool.query(
      "UPDATE memories SET subject='Monolith',predicate='',entities='{}' WHERE owner_id=$1",
      [owner],
    );
    await client.query("BEGIN");
    await reconcile(client, owner, captures[0]!.id);
    await client.query("COMMIT");
    expect(
      (
        await pool.query(
          "SELECT * FROM memory_relationships WHERE owner_id=$1",
          [owner],
        )
      ).rows,
    ).toEqual([]);
    await pool.query(
      "UPDATE memories SET subject='fabricated entity',predicate='direction',entities=ARRAY['fabricated entity'] WHERE owner_id=$1",
      [owner],
    );
    await client.query("BEGIN");
    await reconcile(client, owner, captures[0]!.id);
    await client.query("COMMIT");
    expect(
      (
        await pool.query(
          "SELECT * FROM memory_relationships WHERE owner_id=$1",
          [owner],
        )
      ).rows,
    ).toEqual([]);
  } finally {
    client.release();
  }
});

it("uses bounded interpretation confidence when relevance signals are identical", async () => {
  const { owner, model, captures } = await seedRetrieval(pool);
  await pool.query("DELETE FROM memory_relationships WHERE owner_id=$1", [
    owner,
  ]);
  await pool.query(
    "DELETE FROM memories WHERE owner_id=$1 AND capture_id<>$2",
    [owner, captures[0]!.id],
  );
  const original = (
    await pool.query("SELECT id FROM memories WHERE owner_id=$1", [owner])
  ).rows[0].id;
  await pool.query(
    "UPDATE memories SET confidence=.1 WHERE owner_id=$1 AND id=$2",
    [owner, original],
  );
  const { CaptureRepository } = await import("../packages/db/src/captures");
  const { ProcessingRepository } =
    await import("../packages/db/src/processing");
  const { capture } = await new CaptureRepository(pool, {
    processingVersion: model.version,
  }).create(owner, {
    originalText: fixtureSources[0],
    capturedAt: captures[0]!.capturedAt,
    idempotencyKey: crypto.randomUUID(),
  });
  await new ProcessingRepository(pool, model).runBatch(owner, 2);
  const duplicate = (
    await pool.query(
      "UPDATE memories SET confidence=.9 WHERE owner_id=$1 AND capture_id=$2 RETURNING id",
      [owner, capture.id],
    )
  ).rows[0].id;
  const result = await new RecallRepository(pool, model).recall(
    owner,
    "Monolith",
  );
  const low = result.evidence.find((m) => m.id === original)!;
  const high = result.evidence.find((m) => m.id === duplicate)!;
  expect(high.relevance).toEqual(low.relevance);
  expect(high.score).toBeGreaterThan(low.score);
  expect(high.reviewState).toBe("unreviewed");
  expect(low.reviewState).toBe("unreviewed");
});

it("keeps content acceptance and temporal overrides independent throughout review history", async () => {
  const { owner, model, captures } = await seedRetrieval(pool);
  const repo = new RecallRepository(pool, model);
  const captureId = captures[0]!.id;
  const id = (await repo.detail(owner, captureId))!.current[0]!.id;
  let version = 0;
  const mark = async (
    decision: "accepted" | "rejected" | "active" | "superseded",
  ) => {
    await repo.review(owner, id, {
      decision,
      expectedVersion: version++,
      idempotencyKey: crypto.randomUUID(),
    });
    return (await repo.detail(owner, captureId))!.current[0]!;
  };
  await mark("accepted");
  let memory = await mark("superseded");
  expect(memory.reviewState).toBe("accepted");
  expect(memory.temporalState).toBe("superseded");
  memory = await mark("accepted");
  expect(memory.temporalState).toBe("superseded");
  await mark("rejected");
  memory = await mark("active");
  expect(memory.reviewState).toBe("rejected");
  expect(memory.temporalState).toBe("current");
  expect(
    (await repo.recall(owner, "Monolith")).evidence.some((m) => m.id === id),
  ).toBe(false);
  memory = await mark("accepted");
  expect(memory.reviewState).toBe("accepted");
  expect(memory.temporalState).toBe("current");
  expect((await repo.detail(owner, captureId))!.reviews).toHaveLength(6);
});

it("never presents clipped third-party speech as the owners own preference", async () => {
  const { fixtureModel } = await import("@monolith/memory");
  const { CaptureRepository } = await import("@monolith/db");
  const { ProcessingRepository } = await import("@monolith/db/processing");
  const original = 'Alice said "I prefer tea."',
    quote = "I prefer tea.";
  const start = Array.from(original).indexOf("I");
  const model = {
    ...fixtureModel(),
    version: "fixture-attribution-v1",
    extract: async () => ({
      candidates: [
        {
          kind: "preference" as const,
          source: "capture" as const,
          start,
          end: start + Array.from(quote).length,
          subject: "I",
          predicate: "preference",
          value: "tea",
          entities: [],
          temporal: "current" as const,
          attribution: "owner" as const,
          confidence: 0.9,
          durable: true,
        },
      ],
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        embeddingTokens: 0,
        costMicrousd: 0,
      },
    }),
  };
  await new CaptureRepository(pool, {
    processingVersion: model.version,
  }).create("quoted-owner", {
    originalText: original,
    capturedAt: new Date().toISOString(),
    idempotencyKey: crypto.randomUUID(),
  });
  await new ProcessingRepository(pool, model).runBatch("quoted-owner");
  const result = await new RecallRepository(pool, model).recall(
    "quoted-owner",
    "What do I prefer?",
  );
  expect(result.evidence).toHaveLength(1);
  expect(result.evidence[0].attribution).toBe("uncertain");
  expect(result.answer).toContain("Uncertain attribution");
  expect(result.uncertainties.join(" ")).toContain("do not establish your own");
  expect(result.missingEvidence).toBe(true);
});

it("bounds recency even when the capture device clock is far in the future", async () => {
  const { fixtureModel, fixtureSources } = await import("@monolith/memory");
  const { CaptureRepository } = await import("@monolith/db");
  const { ProcessingRepository } = await import("@monolith/db/processing");
  const model = fixtureModel();
  await new CaptureRepository(pool, {
    processingVersion: model.version,
  }).create("future-owner", {
    originalText: fixtureSources[3],
    capturedAt: "9999-01-01T00:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  await new ProcessingRepository(pool, model).runBatch("future-owner");
  const result = await new RecallRepository(pool, model).recall(
    "future-owner",
    "What do I prefer now?",
  );
  expect(result.evidence).toHaveLength(1);
  expect(result.evidence[0].relevance.recency).toBeLessThanOrEqual(0.05);
});

it("returns each displayed memory review version independently of the latest thirty reviews", async () => {
  const { owner, model, captures } = await seedRetrieval(pool);
  const { ProcessingRepository } =
    await import("../packages/db/src/processing");
  const repo = new RecallRepository(pool, model);
  const captureId = captures[0]!.id;
  const historicalId = (await repo.detail(owner, captureId))!.current[0]!.id;
  const processor = new ProcessingRepository(pool, model);
  await processor.enqueue(owner, captureId, crypto.randomUUID());
  await processor.runBatch(owner);
  const currentId = (await repo.detail(owner, captureId))!.current[0]!.id;
  await repo.review(owner, currentId, {
    decision: "accepted",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  for (let version = 0; version < 32; version++) {
    await repo.review(owner, historicalId, {
      decision: "active",
      expectedVersion: version,
      idempotencyKey: crypto.randomUUID(),
    });
  }
  const detail = (await repo.detail(owner, captureId))!;
  expect(detail.reviews).toHaveLength(30);
  expect(detail.reviews.some((r) => r.memoryId === currentId)).toBe(false);
  const memory = detail.current.find((m) => m.id === currentId)!;
  expect(memory.reviewVersion).toBe(1);
  expect(detail.history.find((m) => m.id === historicalId)!.reviewVersion).toBe(
    32,
  );
  const result = await repo.review(owner, currentId, {
    decision: "superseded",
    expectedVersion: memory.reviewVersion,
    idempotencyKey: crypto.randomUUID(),
  });
  expect(result!.version).toBe(2);
  const historical = detail.history.find((m) => m.id === historicalId)!;
  const afterThirty = await repo.review(owner, historicalId, {
    decision: "superseded",
    expectedVersion: historical.reviewVersion,
    idempotencyKey: crypto.randomUUID(),
  });
  expect(afterThirty!.version).toBe(33);
  expect((await repo.detail(owner, captureId))!.current[0].temporalState).toBe(
    "superseded",
  );
});

it.each([
  "model_http_error",
  "model_empty_response",
  "model_response_too_large",
  "invalid_embedding_indices",
  "model_timeout",
  "timeout-dom",
])(
  "preserves keyword/entity evidence and uncertainty when semantic recall fails: %s",
  async (failure) => {
    const { owner, model } = await seedRetrieval(pool);
    const unavailable = {
      ...model,
      async embed(): ReturnType<typeof model.embed> {
        if (failure === "timeout-dom")
          throw new DOMException("timeout", "TimeoutError");
        throw new Error(failure);
      },
    };
    const result = await new RecallRepository(pool, unavailable).recall(
      owner,
      "Monolith",
    );
    expect(result.evidence.map((m) => m.quote)).toEqual(
      expect.arrayContaining(fixtureSources.slice(0, 2)),
    );
    expect(result.evidence.every((m) => m.relevance.semantic === 0)).toBe(true);
    expect(result.uncertainties).toContain(
      "Semantic matching was unavailable; results use keyword and entity matching only.",
    );
    expect(
      (
        await new RecallRepository(pool, unavailable).recall(
          "another-owner",
          "Monolith",
        )
      ).evidence,
    ).toEqual([]);
  },
);

it("keeps intentional quota enforcement instead of silently bypassing it during degraded recall", async () => {
  const { owner, model } = await seedRetrieval(pool);
  const exhausted = {
    ...model,
    async embed(): ReturnType<typeof model.embed> {
      throw new Error("model_quota_exceeded");
    },
  };
  await expect(
    new RecallRepository(pool, exhausted).recall(owner, "Monolith"),
  ).rejects.toThrow("model_quota_exceeded");
});

describe("owner review decisions across reprocessing", () => {
  it("keeps rejected claims out of recall and accepted claims accepted after reprocessing", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const processor = new ProcessingRepository(pool, model);
    const rejectedCapture = captures[3]!.id,
      acceptedCapture = captures[4]!.id;
    const rejected = (await repo.detail(owner, rejectedCapture))!.current[0]!;
    const accepted = (await repo.detail(owner, acceptedCapture))!.current[0]!;
    await repo.review(owner, rejected.id, {
      decision: "rejected",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    });
    await repo.review(owner, accepted.id, {
      decision: "accepted",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    });
    for (const id of [rejectedCapture, acceptedCapture])
      await processor.enqueue(owner, id, crypto.randomUUID());
    await processor.runBatch(owner, 2);
    const after = await repo.detail(owner, rejectedCapture);
    expect(after!.current).toHaveLength(1);
    expect(after!.current[0]!.id).not.toBe(rejected.id);
    expect(after!.current[0]!.reviewState).toBe("rejected");
    const recalled = await repo.recall(owner, "I prefer warm ivory interfaces");
    expect(recalled.evidence.some((x) => x.captureId === rejectedCapture)).toBe(
      false,
    );
    const kept = (await repo.detail(owner, acceptedCapture))!.current[0]!;
    expect(kept.id).not.toBe(accepted.id);
    expect(kept.reviewState).toBe("accepted");
  });
});
