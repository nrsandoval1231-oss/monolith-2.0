import { beforeAll, beforeEach, afterAll, describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "../packages/db/src/captures";
import {
  RecallRepository,
  ReviewConflictError,
} from "../packages/db/src/recall";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { ExportRepository } from "../packages/db/src/export";
import { ProcessingRepository } from "../packages/db/src/processing";
import { seedRetrieval, fixtureSources } from "./retrieval-fixtures";
import { fixtureVector } from "../packages/memory/src/fixtures";
import type { OwnerModel } from "@monolith/contracts";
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
      expect.arrayContaining(fixtureSources.slice(0, 2)),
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
  it("treats a model-classified rationale flag as stated rationale without any keyword", async () => {
    const { owner, model } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const question = "What did we decide Monolith should become, and why?";
    expect((await repo.recall(owner, question)).missingEvidence).toBe(true);
    await pool.query(
      "UPDATE memories SET has_rationale=true WHERE owner_id=$1",
      [owner],
    );
    const flagged = await repo.recall(owner, question);
    expect(flagged.evidence.every((x) => x.hasRationale)).toBe(true);
    expect(flagged.answer).not.toContain("do not state why");
    expect(flagged.missingEvidence).toBe(false);
  });
  it("does not let a generic intent word like decide match an unrelated decision", async () => {
    const { owner, model } = await seedRetrieval(pool);
    const result = await new RecallRepository(pool, model).recall(
      owner,
      "What did I decide about my car insurance?",
    );
    expect(result.evidence).toEqual([]);
    expect(result.missingEvidence).toBe(true);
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
  // The replaced memory can no longer be reviewed through review(); seed its history directly.
  await pool.query(
    "INSERT INTO memory_reviews(id,owner_id,memory_id,version,decision,idempotency_key,review_order) SELECT gen_random_uuid(),$1,$2,v,'active',gen_random_uuid(),v FROM generate_series(1,32) v",
    [owner, historicalId],
  );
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
  await expect(
    repo.review(owner, historicalId, {
      decision: "superseded",
      expectedVersion: 32,
      idempotencyKey: crypto.randomUUID(),
    }),
  ).rejects.toBeInstanceOf(ReviewConflictError);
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

it("degrades to keyword/entity recall, marked semantic-unavailable, when the model budget is exhausted", async () => {
  const { owner, model } = await seedRetrieval(pool);
  const exhausted = {
    ...model,
    async embed(): ReturnType<typeof model.embed> {
      throw new Error("model_quota_exceeded");
    },
  };
  const result = await new RecallRepository(pool, exhausted).recall(
    owner,
    "Monolith",
  );
  expect(result.evidence.length).toBeGreaterThan(0);
  expect(result.uncertainties.join(" ")).toContain(
    "Semantic matching was unavailable",
  );
});

it("does not let rejected memories fill the candidate limit and hide valid evidence", async () => {
  const owner = "rejection-owner";
  const text = "quokka quokka quokka quokka quokka. A single quokka.";
  const { capture } = await new CaptureRepository(pool, {
    processingVersion: "fixture-v1",
  }).create(owner, {
    originalText: text,
    capturedAt: "2026-01-01T00:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  const hash = createHash("sha256").update(text).digest("hex");
  const insert = (quote: string, copies: number) =>
    pool.query(
      `INSERT INTO memories(id,owner_id,capture_id,kind,text,evidence_kind,span_start,span_end,source_sha256,model,prompt_version,version,confidence,review_state,is_current)
       SELECT gen_random_uuid(),$1,$2,'claim',$3,'quotation',$4,$5,$6,'synthetic','test-v1',1,1,'unreviewed',true FROM generate_series(1,$7::int)`,
      [
        owner,
        capture.id,
        quote,
        text.indexOf(quote),
        text.indexOf(quote) + quote.length,
        hash,
        copies,
      ],
    );
  // More strongly matching memories than the 200-row candidate window, all rejected.
  await insert("quokka quokka quokka quokka quokka", 210);
  await pool.query(
    "INSERT INTO memory_reviews(id,owner_id,memory_id,version,decision,idempotency_key,review_order) SELECT gen_random_uuid(),owner_id,id,1,'rejected',gen_random_uuid(),row_number() OVER (ORDER BY id) FROM memories WHERE owner_id=$1",
    [owner],
  );
  await insert("A single quokka", 1);
  const result = await new RecallRepository(pool, null).recall(owner, "quokka");
  expect(result.evidence.map((x) => x.quote)).toEqual(["A single quokka"]);
});

it("does not let rejected related memories take detail slots from valid ones", async () => {
  const { owner, model, captures } = await seedRetrieval(pool);
  const repo = new RecallRepository(pool, model);
  const anchor = (await repo.detail(owner, captures[0]!.id))!.current[0]!.id;
  const text = "Related candidate.";
  const { capture } = await new CaptureRepository(pool, {
    processingVersion: "fixture-v1",
  }).create(owner, {
    originalText: text,
    capturedAt: "2026-01-01T00:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  const hash = createHash("sha256").update(text).digest("hex");
  // Insert the valid memory first (older), then more rejected ones than the detail limit (newer).
  const insert = async (copies: number) =>
    (
      await pool.query(
        `INSERT INTO memories(id,owner_id,capture_id,kind,text,evidence_kind,span_start,span_end,source_sha256,model,prompt_version,version,confidence,review_state,is_current)
         SELECT gen_random_uuid(),$1,$2,'claim',$3,'quotation',0,$4,$5,'synthetic','test-v1',1,1,'unreviewed',true FROM generate_series(1,$6::int) RETURNING id`,
        [owner, capture.id, text, text.length, hash, copies],
      )
    ).rows.map((r) => r.id as string);
  const [valid] = await insert(1);
  const rejected = await insert(61);
  await pool.query(
    "INSERT INTO memory_reviews(id,owner_id,memory_id,version,decision,idempotency_key,review_order) SELECT gen_random_uuid(),$1,id,1,'rejected',gen_random_uuid(),row_number() OVER (ORDER BY id) FROM unnest($2::uuid[]) AS id",
    [owner, rejected],
  );
  await pool.query(
    "INSERT INTO memory_relationships(id,owner_id,from_memory_id,to_memory_id,type,rationale,confidence,status) SELECT gen_random_uuid(),$1,$2,unnest($3::uuid[]),'related','synthetic',0.5,'suggested'",
    [owner, anchor, [valid, ...rejected]],
  );
  const linked = (await repo.detail(owner, captures[0]!.id))!.relationships.map(
    (x) => x.toMemoryId,
  );
  expect(linked).toContain(valid);
  expect(rejected.some((id) => linked.includes(id!))).toBe(false);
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

  const decide = (
    repo: RecallRepository,
    owner: string,
    id: string,
    decision: "accepted" | "rejected" | "active" | "superseded",
    expectedVersion: number,
  ) =>
    repo.review(owner, id, {
      decision,
      expectedVersion,
      idempotencyKey: crypto.randomUUID(),
    });
  const reprocess = async (
    processor: ProcessingRepository,
    owner: string,
    captureId: string,
  ) => {
    await processor.enqueue(owner, captureId, crypto.randomUUID());
    // A correction already queues its own job; drain every pending request.
    let drained = 0;
    for (let i = 0; i < 5; i++) drained += await processor.runBatch(owner, 2);
    expect(drained).toBeGreaterThan(0);
  };
  const correct = (
    owner: string,
    captureId: string,
    text: string,
    expectedVersion: number,
  ) =>
    new LifecycleRepository(pool).correct(owner, captureId, {
      text,
      expectedVersion,
      idempotencyKey: crypto.randomUUID(),
    });
  const only = async (repo: RecallRepository, owner: string, id: string) =>
    (await repo.detail(owner, id))!.current[0]!;
  const reviewsOf = async (memoryId: string) =>
    (
      await pool.query(
        "SELECT version,decision,origin FROM memory_reviews WHERE memory_id=$1 ORDER BY version",
        [memoryId],
      )
    ).rows;

  it("carries a temporal decision with the content decision as carried history and exports its origin", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const processor = new ProcessingRepository(pool, model);
    const capture = captures[3]!.id;
    const first = await only(repo, owner, capture);
    await decide(repo, owner, first.id, "accepted", 0);
    await decide(repo, owner, first.id, "superseded", 1);
    await reprocess(processor, owner, capture);
    const next = await only(repo, owner, capture);
    expect(next.id).not.toBe(first.id);
    expect(next.reviewState).toBe("accepted");
    expect(next.temporalState).toBe("superseded");
    expect(next.reviewVersion).toBe(2);
    expect(next.reviewOrigin).toBe("carried");
    expect(await reviewsOf(first.id)).toEqual([
      { version: 1, decision: "accepted", origin: "owner" },
      { version: 2, decision: "superseded", origin: "owner" },
    ]);
    expect(await reviewsOf(next.id)).toEqual([
      { version: 1, decision: "accepted", origin: "carried" },
      { version: 2, decision: "superseded", origin: "carried" },
    ]);
    const detail = (await repo.detail(owner, capture))!;
    expect(
      detail.reviews
        .filter((x) => x.memoryId === next.id)
        .map((x) => [x.decision, x.origin])
        .sort(),
    ).toEqual([
      ["accepted", "carried"],
      ["superseded", "carried"],
    ]);
    const exported = JSON.parse(
      await new ExportRepository(pool).snapshot(owner),
    );
    expect(
      exported.memoryReviews
        .filter((x: any) => x.memory_id === next.id)
        .map((x: any) => x.origin),
    ).toEqual(["carried", "carried"]);
    expect(
      exported.memoryReviews
        .filter((x: any) => x.memory_id === first.id)
        .map((x: any) => x.origin),
    ).toEqual(["owner", "owner"]);
  });

  it("carries a temporal-only decision at review version 1", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const capture = captures[4]!.id;
    const first = await only(repo, owner, capture);
    await decide(repo, owner, first.id, "superseded", 0);
    await reprocess(new ProcessingRepository(pool, model), owner, capture);
    const next = await only(repo, owner, capture);
    expect(next.temporalState).toBe("superseded");
    expect(next.reviewState).toBe("unreviewed");
    expect(next.reviewVersion).toBe(1);
    expect(await reviewsOf(next.id)).toEqual([
      { version: 1, decision: "superseded", origin: "carried" },
    ]);
  });

  it("uses the latest decision after a second reprocess", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const processor = new ProcessingRepository(pool, model);
    const capture = captures[3]!.id;
    const first = await only(repo, owner, capture);
    await decide(repo, owner, first.id, "rejected", 0);
    await reprocess(processor, owner, capture);
    const second = await only(repo, owner, capture);
    expect(second.reviewState).toBe("rejected");
    expect(second.reviewVersion).toBe(1);
    await decide(repo, owner, second.id, "accepted", 1);
    await reprocess(processor, owner, capture);
    const third = await only(repo, owner, capture);
    expect(third.id).not.toBe(second.id);
    expect(third.reviewState).toBe("accepted");
    expect(third.reviewVersion).toBe(1);
    expect(await reviewsOf(third.id)).toEqual([
      { version: 1, decision: "accepted", origin: "carried" },
    ]);
  });

  it("requires the carried review version for a follow-up review", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const capture = captures[3]!.id;
    const first = await only(repo, owner, capture);
    await decide(repo, owner, first.id, "rejected", 0);
    await reprocess(new ProcessingRepository(pool, model), owner, capture);
    const next = await only(repo, owner, capture);
    expect(next.reviewVersion).toBe(1);
    expect(next.reviewOrigin).toBe("carried");
    await expect(
      decide(repo, owner, next.id, "accepted", 0),
    ).rejects.toBeInstanceOf(ReviewConflictError);
    const review = await decide(repo, owner, next.id, "accepted", 1);
    expect(review).toMatchObject({ version: 2, origin: "owner" });
    const overridden = await only(repo, owner, capture);
    expect(overridden.reviewState).toBe("accepted");
    expect(overridden.reviewOrigin).toBe("owner");
  });

  it("reports no review origin until the owner reviews directly", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const capture = captures[3]!.id;
    const first = await only(repo, owner, capture);
    expect(first.reviewOrigin).toBeNull();
    await decide(repo, owner, first.id, "accepted", 0);
    const reviewed = await only(repo, owner, capture);
    expect(reviewed.reviewOrigin).toBe("owner");
  });

  it("leaves a claim with a different quote unreviewed", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const processor = new ProcessingRepository(pool, model);
    const capture = captures[3]!.id;
    await correct(owner, capture, fixtureSources[3], 0);
    await reprocess(processor, owner, capture);
    const first = await only(repo, owner, capture);
    expect(first.sourceKind).toBe("correction");
    await decide(repo, owner, first.id, "rejected", 0);
    await correct(owner, capture, fixtureSources[2], 1);
    await reprocess(processor, owner, capture);
    const next = await only(repo, owner, capture);
    expect(next.quote).toBe(fixtureSources[2]);
    expect(next.reviewState).toBe("unreviewed");
    expect(next.reviewVersion).toBe(0);
    expect(await reviewsOf(next.id)).toEqual([]);
  });

  it("does not carry a capture-sourced decision onto a correction of the same text", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const capture = captures[3]!.id;
    const first = await only(repo, owner, capture);
    expect(first.sourceKind).toBe("capture");
    await decide(repo, owner, first.id, "rejected", 0);
    await correct(owner, capture, fixtureSources[3], 0);
    await reprocess(new ProcessingRepository(pool, model), owner, capture);
    const next = await only(repo, owner, capture);
    expect(next.sourceKind).toBe("correction");
    expect(next.quote).toBe(first.quote);
    expect(next.reviewState).toBe("unreviewed");
    expect(next.reviewVersion).toBe(0);
  });

  it("carries a rejection but not an acceptance or temporal decision across correction revisions", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const processor = new ProcessingRepository(pool, model);
    const rejectedCapture = captures[3]!.id,
      acceptedCapture = captures[4]!.id;
    await correct(owner, rejectedCapture, fixtureSources[3], 0);
    await correct(owner, acceptedCapture, fixtureSources[4], 0);
    await reprocess(processor, owner, rejectedCapture);
    await reprocess(processor, owner, acceptedCapture);
    const rejected = await only(repo, owner, rejectedCapture);
    const accepted = await only(repo, owner, acceptedCapture);
    await decide(repo, owner, rejected.id, "rejected", 0);
    await decide(repo, owner, accepted.id, "accepted", 0);
    await decide(repo, owner, accepted.id, "superseded", 1);
    await correct(owner, rejectedCapture, fixtureSources[3], 1);
    await correct(owner, acceptedCapture, fixtureSources[4], 1);
    await reprocess(processor, owner, rejectedCapture);
    await reprocess(processor, owner, acceptedCapture);
    const afterRejected = await only(repo, owner, rejectedCapture);
    expect(afterRejected.id).not.toBe(rejected.id);
    expect(afterRejected.reviewState).toBe("rejected");
    expect(afterRejected.reviewOrigin).toBe("carried");
    expect(await reviewsOf(afterRejected.id)).toEqual([
      { version: 1, decision: "rejected", origin: "carried" },
    ]);
    const afterAccepted = await only(repo, owner, acceptedCapture);
    expect(afterAccepted.id).not.toBe(accepted.id);
    expect(afterAccepted.reviewState).toBe("unreviewed");
    expect(afterAccepted.reviewOrigin).toBeNull();
    expect(afterAccepted.temporalState).not.toBe("superseded");
    expect(afterAccepted.reviewVersion).toBe(0);
    expect(await reviewsOf(afterAccepted.id)).toEqual([]);
    // A reprocess within the same source revision still carries this revision's decisions.
    await decide(repo, owner, afterAccepted.id, "accepted", 0);
    await reprocess(processor, owner, acceptedCapture);
    expect((await only(repo, owner, acceptedCapture)).reviewState).toBe(
      "accepted",
    );
  });

  it("does not fall back to an older rejection when the latest decision is an ineligible acceptance", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const processor = new ProcessingRepository(pool, model);
    const capture = captures[3]!.id;
    await correct(owner, capture, fixtureSources[3], 0);
    await reprocess(processor, owner, capture);
    const first = await only(repo, owner, capture);
    await decide(repo, owner, first.id, "rejected", 0);
    await decide(repo, owner, first.id, "accepted", 1);
    await correct(owner, capture, fixtureSources[3], 1);
    await reprocess(processor, owner, capture);
    const next = await only(repo, owner, capture);
    expect(next.reviewState).toBe("unreviewed");
    expect(next.reviewVersion).toBe(0);
  });

  it("rejects a review of a replaced memory but replays an already committed one", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const capture = captures[3]!.id;
    const old = await only(repo, owner, capture);
    const input = {
      decision: "rejected" as const,
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    };
    const original = await repo.review(owner, old.id, input);
    await reprocess(new ProcessingRepository(pool, model), owner, capture);
    expect(await repo.review(owner, old.id, input)).toEqual(original);
    await expect(
      decide(repo, owner, old.id, "accepted", 1),
    ).rejects.toBeInstanceOf(ReviewConflictError);
    expect(await reviewsOf(old.id)).toEqual([
      { version: 1, decision: "rejected", origin: "owner" },
    ]);
    expect(
      await decide(repo, owner, crypto.randomUUID(), "accepted", 0),
    ).toBeNull();
  });

  it("serializes a review behind the capture lock used by publication", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const capture = captures[3]!.id;
    const old = await only(repo, owner, capture);
    const publisher = await pool.connect();
    try {
      await publisher.query("BEGIN");
      await publisher.query(
        "SELECT id FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",
        [owner, capture],
      );
      const pending = decide(repo, owner, old.id, "rejected", 0).then(
        () => null,
        (e) => e,
      );
      // The review must be waiting on the capture lock, not racing past it.
      let blocked = false;
      for (let i = 0; i < 200 && !blocked; i++) {
        blocked =
          (
            await pool.query(
              "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FROM captures%FOR UPDATE%' AND pid<>pg_backend_pid()",
            )
          ).rowCount! >= 1;
        if (!blocked) await new Promise((r) => setTimeout(r, 25));
      }
      expect(blocked).toBe(true);
      await publisher.query(
        "UPDATE memories SET is_current=false WHERE owner_id=$1 AND capture_id=$2",
        [owner, capture],
      );
      await publisher.query("COMMIT");
      expect(await pending).toBeInstanceOf(ReviewConflictError);
    } finally {
      await publisher.query("ROLLBACK").catch(() => undefined);
      publisher.release();
    }
    expect(await reviewsOf(old.id)).toEqual([]);
  });

  it("never carries another owner's decisions", async () => {
    const a = await seedRetrieval(pool, "owner-a");
    const b = await seedRetrieval(pool, "owner-b");
    const repo = new RecallRepository(pool, a.model);
    const processor = new ProcessingRepository(pool, a.model);
    const capture = a.captures[3]!.id,
      other = b.captures[3]!.id;
    const first = await only(repo, "owner-a", capture);
    await decide(repo, "owner-a", first.id, "rejected", 0);
    await reprocess(processor, "owner-a", capture);
    await reprocess(processor, "owner-b", other);
    expect((await only(repo, "owner-a", capture)).reviewState).toBe("rejected");
    const untouched = await only(repo, "owner-b", other);
    expect(untouched.reviewState).toBe("unreviewed");
    expect(untouched.reviewVersion).toBe(0);
    expect(await repo.detail("owner-a", other)).toBeNull();
  });

  /** Same model and quote, but the extracted reading of it changes. */
  const reread = (model: OwnerModel, change: Record<string, unknown>) => ({
    ...model,
    async extract(
      owner: string,
      source: Parameters<OwnerModel["extract"]>[1],
    ): ReturnType<OwnerModel["extract"]> {
      const result = await model.extract(owner, source);
      return {
        ...result,
        candidates: result.candidates.map((c) => ({ ...c, ...change })),
      };
    },
  });

  it.each([
    ["attribution", { attribution: "third_party" }],
    ["kind", { kind: "goal" }],
    ["predicate", { predicate: "a-different-predicate" }],
  ])(
    "carries a rejection but not an acceptance or temporal decision when the %s of the same quote changes",
    async (_name, change) => {
      const { owner, model, captures } = await seedRetrieval(pool);
      const repo = new RecallRepository(pool, model);
      const processor = new ProcessingRepository(pool, reread(model, change));
      const rejectedCapture = captures[3]!.id,
        acceptedCapture = captures[4]!.id;
      const rejected = await only(repo, owner, rejectedCapture);
      const accepted = await only(repo, owner, acceptedCapture);
      await decide(repo, owner, rejected.id, "rejected", 0);
      await decide(repo, owner, accepted.id, "accepted", 0);
      await decide(repo, owner, accepted.id, "superseded", 1);
      await reprocess(processor, owner, rejectedCapture);
      await reprocess(processor, owner, acceptedCapture);
      const afterRejected = await only(repo, owner, rejectedCapture);
      expect(afterRejected.quote).toBe(rejected.quote);
      expect(afterRejected.reviewState).toBe("rejected");
      expect(afterRejected.reviewOrigin).toBe("carried");
      expect(await reviewsOf(afterRejected.id)).toEqual([
        { version: 1, decision: "rejected", origin: "carried" },
      ]);
      const afterAccepted = await only(repo, owner, acceptedCapture);
      expect(afterAccepted.id).not.toBe(accepted.id);
      expect(afterAccepted.quote).toBe(accepted.quote);
      expect(afterAccepted.reviewState).toBe("unreviewed");
      expect(afterAccepted.temporalState).not.toBe("superseded");
      expect(afterAccepted.reviewVersion).toBe(0);
      expect(await reviewsOf(afterAccepted.id)).toEqual([]);
    },
  );

  it("still carries decisions when only fields outside the interpretation change", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const capture = captures[3]!.id;
    const first = await only(repo, owner, capture);
    await decide(repo, owner, first.id, "accepted", 0);
    await decide(repo, owner, first.id, "superseded", 1);
    await reprocess(
      new ProcessingRepository(
        pool,
        reread(model, { entities: ["Different entity"], confidence: 0.5 }),
      ),
      owner,
      capture,
    );
    const next = await only(repo, owner, capture);
    expect(next.id).not.toBe(first.id);
    expect(next.reviewState).toBe("accepted");
    expect(next.temporalState).toBe("superseded");
    expect(next.reviewVersion).toBe(2);
    expect(next.reviewOrigin).toBe("carried");
    expect(await reviewsOf(next.id)).toEqual([
      { version: 1, decision: "accepted", origin: "carried" },
      { version: 2, decision: "superseded", origin: "carried" },
    ]);
  });

  it("carries a temporal decision but not an acceptance when only the extracted temporal state differs", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const capture = captures[3]!.id;
    const first = await only(repo, owner, capture);
    await decide(repo, owner, first.id, "accepted", 0);
    await decide(repo, owner, first.id, "superseded", 1);
    await reprocess(
      new ProcessingRepository(
        pool,
        reread(model, { temporal: "historical" as const }),
      ),
      owner,
      capture,
    );
    const next = await only(repo, owner, capture);
    expect(next.id).not.toBe(first.id);
    expect(next.reviewState).toBe("unreviewed");
    expect(next.temporalState).toBe("superseded");
    expect(next.reviewVersion).toBe(1);
    expect(next.reviewOrigin).toBeNull();
    expect(await reviewsOf(next.id)).toEqual([
      { version: 1, decision: "superseded", origin: "carried" },
    ]);
  });

  it("carries an acceptance when a prior value differs only by whitespace", async () => {
    const { owner, model, captures } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    const capture = captures[3]!.id;
    const first = await only(repo, owner, capture);
    await decide(repo, owner, first.id, "accepted", 0);
    // The fixture model always emits value === quote, so seed the whitespace
    // variant on the earlier row; the quote and claim key are unchanged.
    await pool.query(
      "UPDATE memories SET value=' ' || replace(value,' ','  ') || ' ' WHERE id=$1",
      [first.id],
    );
    await reprocess(new ProcessingRepository(pool, model), owner, capture);
    const next = await only(repo, owner, capture);
    expect(next.id).not.toBe(first.id);
    expect(next.quote).toBe(first.quote);
    expect(next.reviewState).toBe("accepted");
    expect(next.reviewOrigin).toBe("carried");
  });
});

describe("per-memory embedding model/dimension mismatch note", () => {
  const note =
    "Semantic matching was unavailable for some of these memories (they were processed with a different embedding model, or have no embedding); they match on keywords and entities only.";
  const unavailableNote =
    "Semantic matching was unavailable; results use keyword and entity matching only.";
  /** Same deterministic embedder, reported under a different model name and/or dimensions. */
  const variant = (
    base: OwnerModel,
    overrides: { embeddingModel?: string; dimensions?: number },
  ): OwnerModel => ({
    ...base,
    ...overrides,
    async embed(owner, texts) {
      const dimensions = overrides.dimensions ?? base.dimensions;
      return {
        vectors: texts.map((t) => fixtureVector(t, dimensions)),
        usage: (await base.embed(owner, [])).usage,
      };
    },
  });

  it.each([
    ["a different embedding model name", { embeddingModel: "worker-model-b" }],
    ["different dimensions", { dimensions: 16 }],
  ])(
    "keeps keyword results and flags memories embedded with %s",
    async (_label, overrides) => {
      const { owner, model } = await seedRetrieval(pool);
      const result = await new RecallRepository(
        pool,
        variant(model, overrides),
      ).recall(owner, "Monolith");
      expect(result.evidence.map((m) => m.quote)).toEqual(
        expect.arrayContaining(fixtureSources.slice(0, 2)),
      );
      expect(result.evidence.every((m) => m.relevance.semantic === 0)).toBe(
        true,
      );
      expect(result.uncertainties.filter((u) => u === note)).toHaveLength(1);
      expect(result.uncertainties).not.toContain(unavailableNote);
    },
  );

  it("does not flag memories embedded with the current model and dimensions", async () => {
    const { owner, model } = await seedRetrieval(pool);
    const result = await new RecallRepository(pool, model).recall(
      owner,
      "Monolith",
    );
    expect(result.evidence.length).toBeGreaterThan(0);
    expect(result.uncertainties).not.toContain(note);
    expect(result.uncertainties).not.toContain(unavailableNote);
  });

  it("flags only when a selected memory lacks a matching embedding (mixed and missing rows)", async () => {
    const { owner, model } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    // Cedar memories were embedded by a different worker model.
    await pool.query(
      "UPDATE memory_embeddings e SET model='worker-model-b' FROM memories m WHERE m.owner_id=e.owner_id AND m.id=e.memory_id AND m.owner_id=$1 AND m.subject='Cedar'",
      [owner],
    );
    const monolith = await repo.recall(owner, "Monolith");
    expect(monolith.evidence.length).toBeGreaterThan(0);
    expect(monolith.evidence.some((m) => m.relevance.semantic > 0)).toBe(true);
    expect(monolith.uncertainties).not.toContain(note);
    const cedar = await repo.recall(owner, "Cedar");
    expect(cedar.evidence.length).toBeGreaterThan(0);
    expect(cedar.evidence.every((m) => m.relevance.semantic === 0)).toBe(true);
    expect(cedar.uncertainties.filter((u) => u === note)).toHaveLength(1);
    // A missing embedding row (never embedded) behaves the same way.
    await pool.query(
      "DELETE FROM memory_embeddings e USING memories m WHERE m.owner_id=e.owner_id AND m.id=e.memory_id AND m.owner_id=$1 AND m.subject='Monolith'",
      [owner],
    );
    const missing = await repo.recall(owner, "Monolith");
    expect(missing.evidence.length).toBeGreaterThan(0);
    expect(missing.uncertainties.filter((u) => u === note)).toHaveLength(1);
  });

  it("only considers the selected (returned) evidence when deciding to flag", async () => {
    const { owner, model } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    await pool.query(
      "UPDATE memory_embeddings e SET model='worker-model-b' FROM memories m WHERE m.owner_id=e.owner_id AND m.id=e.memory_id AND m.owner_id=$1 AND m.subject<>'Monolith'",
      [owner],
    );
    const result = await repo.recall(owner, "Monolith", 2);
    expect(result.evidence).toHaveLength(2);
    expect(result.evidence.every((m) => m.relevance.semantic > 0)).toBe(true);
    expect(result.uncertainties).not.toContain(note);
  });

  it("emits only the existing note, not this one, when the query embedding fails", async () => {
    const { owner, model } = await seedRetrieval(pool);
    const failing: OwnerModel = {
      ...variant(model, { embeddingModel: "worker-model-b" }),
      async embed(): ReturnType<typeof model.embed> {
        throw new Error("model_http_error");
      },
    };
    const result = await new RecallRepository(pool, failing).recall(
      owner,
      "Monolith",
    );
    expect(result.evidence.length).toBeGreaterThan(0);
    expect(result.uncertainties.filter((u) => u.includes("Semantic"))).toEqual([
      unavailableNote,
    ]);
  });

  it("never puts memory ids or text in the note", async () => {
    const { owner, model } = await seedRetrieval(pool);
    const result = await new RecallRepository(
      pool,
      variant(model, { embeddingModel: "worker-model-b" }),
    ).recall(owner, "Monolith");
    const found = result.uncertainties.find((u) => u === note)!;
    expect(found).toBe(note);
    for (const m of result.evidence) {
      expect(found).not.toContain(m.id);
      expect(found).not.toContain(m.captureId);
      expect(found).not.toContain(m.quote);
      expect(found).not.toContain(m.text);
    }
    expect(found).not.toContain("worker-model-b");
    expect(found).not.toContain("Monolith");
  });
});
