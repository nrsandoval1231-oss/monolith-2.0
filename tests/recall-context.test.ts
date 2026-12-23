import { beforeAll, beforeEach, afterAll, describe, it, expect } from "vitest";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "../packages/db/src/captures";
import { ProcessingRepository } from "../packages/db/src/processing";
import { RecallRepository } from "../packages/db/src/recall";
import { fixtureModel } from "../packages/memory/src/fixtures";
import { parseConfig } from "../packages/config/src/env";
import { createApp } from "../apps/api/src/app";
import { createIntelligence } from "../apps/api/src/intelligence";
import { seedRetrieval } from "./retrieval-fixtures";
import { testPool } from "./db";
const pool = testPool();
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());
// Topic X (Cedar database) and topic Y (interface preference) come from the fixture corpus.
const cedarQuestion = "Which database should Cedar use?";
const interfaceQuestion = "What interface do I prefer?";
const mentionsCedar = (r: { evidence: Array<{ quote: string }> }) =>
  r.evidence.some((e) => /cedar/i.test(e.quote));
describe("follow-up context is a separate low-weight signal", () => {
  it("does not retrieve the prior topic on its keywords alone (keyword-only mode)", async () => {
    const { owner } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, null);
    expect(mentionsCedar(await repo.recall(owner, cedarQuestion))).toBe(true);
    const result = await repo.recall(
      owner,
      interfaceQuestion,
      8,
      undefined,
      cedarQuestion,
    );
    expect(result.evidence.length).toBeGreaterThan(0);
    expect(mentionsCedar(result)).toBe(false);
    const nothing = await repo.recall(
      owner,
      "What is my favorite dinosaur?",
      8,
      undefined,
      cedarQuestion,
    );
    expect(nothing.evidence).toEqual([]);
    expect(nothing.missingEvidence).toBe(true);
  });
  it("returns structured cited parts through the recall repository", async () => {
    const { owner } = await seedRetrieval(pool);
    const result = await new RecallRepository(pool, null).recall(
      owner,
      "Which database should Cedar use?",
    );
    expect(result.parts?.length).toBeGreaterThan(0);
    for (const part of result.parts ?? []) {
      for (const citation of part.citations)
        expect(result.evidence[citation - 1]).toBeDefined();
    }
    expect(result.answer).toContain(result.parts![0]!.text);
  });
  it("retrieves each compound component independently and retains an unsupported component", async () => {
    const { owner } = await seedRetrieval(pool);
    const result = await new RecallRepository(pool, null).recall(
      owner,
      "Which database should Cedar use? What interface do I prefer? What is my favorite dinosaur?",
      5,
    );
    expect(result.missingEvidence).toBe(true);
    expect(result.evidence.length).toBeLessThanOrEqual(5);
    expect(result.parts).toHaveLength(3);
    expect(result.parts?.[0]?.text).toContain("Cedar");
    expect(result.parts?.[1]?.text).toMatch(/interface/i);
    expect(result.parts?.[2]).toMatchObject({
      supported: false,
      citations: [],
    });
    for (const part of result.parts ?? []) {
      for (const number of part.citations) {
        expect(part.text).toContain(result.evidence[number - 1]!.quote);
      }
    }
  });
  it("does not admit the prior topic through the combined embedding when the question has its own terms", async () => {
    const { owner, model } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, model);
    for (const current of [
      interfaceQuestion,
      "What is my favorite dinosaur?",
    ]) {
      const result = await repo.recall(
        owner,
        current,
        8,
        undefined,
        cedarQuestion,
      );
      expect(mentionsCedar(result)).toBe(false);
    }
    const followup = await repo.recall(
      owner,
      "why?",
      8,
      undefined,
      "What did we decide Cedar should use?",
    );
    expect(mentionsCedar(followup)).toBe(true);
  });
  it("binds pronouns to eligible project evidence and clarifies an ambiguous antecedent", async () => {
    const owner = crypto.randomUUID();
    const model = fixtureModel();
    const captures = new CaptureRepository(pool, {
      processingVersion: model.version,
    });
    const worker = new ProcessingRepository(pool, {
      ...model,
      async extract(_owner, source) {
        const quote = source.originalText;
        return {
          usage: {
            inputTokens: 0,
            outputTokens: 0,
            embeddingTokens: 0,
            costMicrousd: 0,
          },
          candidates: [
            {
              kind: "project",
              source: "capture",
              start: 0,
              end: [...quote].length,
              subject: quote.split(" ")[0]!,
              predicate: quote.includes("budget") ? "budget" : "purpose",
              value: quote,
              entities: [],
              temporal: "current",
              attribution: "owner",
              confidence: 0.9,
              durable: true,
            },
          ],
        };
      },
    });
    for (const originalText of [
      "Cedar is the documentation project.",
      "Cedar tracks the Atlas budget of $975.",
      "Atlas is the restoration project.",
      "Atlas budget is $400. Cedar has no approved budget.",
      "Cedar documents build steps, while Atlas budget is $900.",
      "Cedar documents build steps. Atlas maintains a fund. Its budget is $950.",
    ]) {
      await captures.create(owner, {
        originalText,
        capturedAt: "2026-03-01T00:00:00.000Z",
        idempotencyKey: crypto.randomUUID(),
      });
    }
    expect(await worker.runBatch(owner, 2)).toBe(2);
    expect(await worker.runBatch(owner, 2)).toBe(2);
    expect(await worker.runBatch(owner, 2)).toBe(2);
    const repo = new RecallRepository(pool, null);
    const prior = "What does Cedar do?";
    for (const request of [
      "What is their budget?",
      "What is its budget?",
      "Do they have a budget?",
      "Was a budget assigned to them?",
      "What was the budget for it?",
      "What is the budget for this project?",
    ]) {
      const separate = await repo.recall(owner, request, 8, undefined, prior);
      const compound = await repo.recall(owner, `${prior} ${request}`);
      expect(separate.missingEvidence, request).toBe(true);
      expect(separate.evidence, request).toEqual([]);
      expect(separate.directPassages).toEqual([]);
      expect(compound.missingEvidence).toBe(true);
      expect(compound.evidence.map((item) => item.subject)).not.toContain(
        "Atlas",
      );
      expect(compound.answer).not.toContain("$400");
      expect(compound.answer).not.toContain("$900");
      expect(compound.answer).not.toContain("$950");
      expect(compound.parts?.at(-1)?.text).not.toContain("$975");
    }
    const ambiguous = await repo.recall(
      owner,
      "How do Cedar and Atlas compare? What is their budget?",
    );
    expect(ambiguous.parts?.at(-1)).toMatchObject({
      supported: false,
      citations: [],
    });
    expect(ambiguous.answer).toContain(
      "Please clarify which project or projects you mean",
    );
    const unknown = await repo.recall(
      owner,
      "Where do their responsibilities overlap?",
    );
    expect(unknown.answer).toContain("Please clarify");
    expect(unknown.evidence).toEqual([]);
    const ownBudget = "Cedar budget is $125.";
    await captures.create(owner, {
      originalText: ownBudget,
      capturedAt: "2026-03-02T00:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    });
    expect(await worker.runBatch(owner, 1)).toBe(1);
    const supported = await repo.recall(
      owner,
      "What is their budget?",
      8,
      undefined,
      prior,
    );
    expect(supported.missingEvidence).toBe(false);
    expect(supported.evidence.map(({ quote }) => quote)).toEqual([ownBudget]);
    expect(supported.parts?.[0]?.citations).toEqual([1]);
    for (const context of [
      "What do Cedar and Willow do?",
      "What do willow and cedar do?",
    ]) {
      const external = await repo.recall(
        owner,
        "What is their budget?",
        8,
        undefined,
        context,
      );
      expect(external.answer).toContain("Please clarify");
      expect(external.evidence).toEqual([]);
      const compound = await repo.recall(
        owner,
        context + " What is their budget?",
      );
      expect(compound.parts?.at(-1)).toMatchObject({
        supported: false,
        citations: [],
        text: expect.stringContaining("Please clarify"),
      });
    }
    const ownWork = "Cedar budget for its work is $125.";
    await captures.create(owner, {
      originalText: ownWork,
      capturedAt: "2026-03-03T00:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    });
    expect(await worker.runBatch(owner, 1)).toBe(1);
    const standalone = "What budget does Cedar have for its work?";
    for (const context of [undefined, "What does Atlas do?"]) {
      const explicit = await repo.recall(
        owner,
        standalone,
        8,
        undefined,
        context,
      );
      expect(explicit.missingEvidence).toBe(false);
      expect(explicit.evidence.map((item) => item.quote)).toContain(ownWork);
      expect(explicit.answer).not.toContain("$975");
      expect(explicit.answer).not.toContain("$400");
    }
    const mixed = await repo.recall(owner, "What does Atlas do? " + standalone);
    expect(mixed.parts?.at(-1)?.text).toContain(ownWork);
  });
  it("discards a compound answer if an owner changes a decision while a later facet embeds", async () => {
    const { owner, model } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, null);
    const earlier = (await repo.recall(owner, cedarQuestion)).evidence[0]!;
    let edited = false;
    const traced: import("@monolith/db/recall").RecallTraceEvent[] = [];
    const repository = new RecallRepository(
      pool,
      {
        ...model,
        async embed(id, texts) {
          if (!edited && texts.some((text) => /interface/iu.test(text))) {
            edited = true;
            const review = await repo.review(owner, earlier.id, {
              decision: "superseded",
              expectedVersion: earlier.reviewVersion,
              idempotencyKey: crypto.randomUUID(),
            });
            expect(review).not.toBeNull();
          }
          return model.embed(id, texts);
        },
      },
      undefined,
      (event) => traced.push(event),
    );
    const answer = await repository.recall(
      owner,
      `${cedarQuestion} ${interfaceQuestion}`,
    );
    expect(edited).toBe(true);
    expect(answer.evidence).toEqual([]);
    expect(answer.missingEvidence).toBe(true);
    expect(answer.answer).toContain("owner decision changed");
    const requestId = traced[0]?.requestId;
    expect(
      traced.some(
        (event) =>
          event.parentRequestId === requestId && event.stage === "answer",
      ),
    ).toBe(true);
    expect(traced.at(-1)).toMatchObject({
      requestId,
      stage: "abstention",
      captureIds: [],
      counts: { ownerEvidenceInvalidated: 1 },
    });
  });
  it("keeps separate context from adding prior-topic matches or scaffold recency", async () => {
    const { owner } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, null);
    const split = await repo.recall(
      owner,
      interfaceQuestion,
      8,
      undefined,
      cedarQuestion,
    );
    expect(split.evidence.length).toBeGreaterThan(0);
    expect(mentionsCedar(split)).toBe(false);
    expect(split.evidence.every((e) => e.relevance.recency === 0)).toBe(true);
  });
  it("treats stopword-only questions as having no terms, but not questions with a real term", async () => {
    const { owner } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, null);
    const prior = "What did we decide Cedar should use?";
    const about = await repo.recall(
      owner,
      "What about it?",
      8,
      undefined,
      prior,
    );
    expect(mentionsCedar(about)).toBe(true);
    const change = await repo.recall(
      owner,
      "Why did that change?",
      8,
      undefined,
      prior,
    );
    expect(mentionsCedar(change)).toBe(false);
  });
  it("abstains on an unrelated follow-up with context on, with and without embeddings (staging gap)", async () => {
    const { owner, model } = await seedRetrieval(pool);
    for (const repo of [
      new RecallRepository(pool, null),
      new RecallRepository(pool, model),
    ]) {
      const result = await repo.recall(
        owner,
        "What is my favorite dinosaur?",
        8,
        undefined,
        cedarQuestion,
      );
      expect(result.evidence).toEqual([]);
      expect(result.missingEvidence).toBe(true);
    }
  });
  it("falls back to keyword-only when the second query vector is invalid", async () => {
    const { owner, model } = await seedRetrieval(pool);
    const broken = {
      ...model,
      async embed(o: string, texts: string[]) {
        const r = await model.embed(o, texts);
        return {
          ...r,
          vectors: [r.vectors[0]!, r.vectors[0]!.map(() => 0)],
        };
      },
    };
    const result = await new RecallRepository(pool, broken).recall(
      owner,
      interfaceQuestion,
      8,
      undefined,
      cedarQuestion,
    );
    expect(result.uncertainties.join(" ")).toContain(
      "Semantic matching was unavailable",
    );
    expect(result.evidence.length).toBeGreaterThan(0);
    expect(result.evidence.every((e) => e.relevance.semantic === 0)).toBe(true);
  });
  it("never lets scaffold words or a context 'current' act as search terms or recency", async () => {
    const { owner } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, null);
    const result = await repo.recall(
      owner,
      interfaceQuestion,
      8,
      undefined,
      "What is the current database for Cedar?",
    );
    expect(result.evidence.length).toBeGreaterThan(0);
    expect(result.evidence.every((e) => e.relevance.recency === 0)).toBe(true);
    // Scaffold-like vocabulary in the context is just data: with no real content it matches nothing.
    const scaffold = await repo.recall(
      owner,
      "What is my favorite dinosaur?",
      8,
      undefined,
      "Prior question retrieval context current question",
    );
    expect(scaffold.evidence).toEqual([]);
    // The current question's own recency intent is still honoured.
    const own = await repo.recall(owner, "What is the current interface?");
    expect(own.evidence.some((e) => e.relevance.recency > 0)).toBe(true);
  });
  it("lets context carry a content-free follow-up such as 'why?'", async () => {
    const { owner } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, null);
    const alone = await repo.recall(owner, "why?");
    expect(mentionsCedar(alone)).toBe(false);
    const result = await repo.recall(
      owner,
      "why?",
      8,
      undefined,
      "What did we decide Cedar should use?",
    );
    expect(result.evidence.some((e) => /PostgreSQL/.test(e.quote))).toBe(true);
  });
  it("keeps current-question evidence when more than 200 prior-topic memories match the context", async () => {
    const { owner } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, null);
    // Clone one Cedar memory 220 times with text dense in the prior topic's terms, so prior-topic matches
    // exceed the 200-row SQL pre-sort cutoff and (on the old ordering) outrank every current-question match.
    // The clones fail source validation later, but the cutoff is applied before validation, which is the point.
    const cedar = (
      await pool.query(
        "SELECT id FROM memories WHERE owner_id=$1 AND text ILIKE '%cedar should use postgresql%' LIMIT 1",
        [owner],
      )
    ).rows[0];
    expect(cedar).toBeDefined();
    const cols = (
      await pool.query(
        "SELECT string_agg(quote_ident(column_name),',' ORDER BY ordinal_position) c FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='memories' AND column_name NOT IN ('id','candidate_key') AND is_generated='NEVER'",
      )
    ).rows[0].c;
    await pool.query(
      `INSERT INTO memories(id,candidate_key,${cols}) SELECT gen_random_uuid(),coalesce(candidate_key,'k')||'-clone-'||g,${cols} FROM memories,generate_series(1,220) g WHERE id=$1`,
      [cedar.id],
    );
    await pool.query(
      "UPDATE memories SET text='Cedar storage: Cedar uses PostgreSQL; durable Cedar storage uses PostgreSQL for Cedar.' WHERE owner_id=$1 AND candidate_key LIKE '%-clone-%'",
      [owner],
    );
    const result = await repo.recall(
      owner,
      interfaceQuestion,
      8,
      undefined,
      "Should Cedar use PostgreSQL for durable Cedar storage?",
    );
    expect(result.evidence.length).toBeGreaterThan(0);
    expect(mentionsCedar(result)).toBe(false);
  });
  it("rejects over-long context at the repository boundary", async () => {
    const { owner } = await seedRetrieval(pool);
    await expect(
      new RecallRepository(pool, null).recall(
        owner,
        "why?",
        8,
        undefined,
        "x".repeat(351),
      ),
    ).rejects.toThrow("invalid_recall_input");
  });
});
describe("recall API context field", () => {
  const services = createIntelligence(pool, {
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
  const post = (body: unknown) =>
    app.request("/api/recall", {
      method: "POST",
      headers: {
        Origin: config.APP_ORIGIN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  it("validates context: too long, non-string, blank and unknown fields are 400", async () => {
    await seedRetrieval(pool, "alice");
    for (const context of ["x".repeat(351), 5, null, ["a"], { a: 1 }, "   "])
      expect((await post({ question: "why?", context })).status).toBe(400);
    expect(
      (await post({ question: "why?", context: "ok", extra: 1 })).status,
    ).toBe(400);
    expect(
      (await post({ question: "x".repeat(501), context: "ok" })).status,
    ).toBe(400);
    expect(
      (await post({ question: "why?", context: "x".repeat(350) })).status,
    ).toBe(200);
  });
  it("accepts a trimmed context and uses it for a content-free follow-up", async () => {
    await seedRetrieval(pool, "alice");
    const response = await post({
      question: "why?",
      context: "  What did we decide Cedar should use?  ",
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(
      body.evidence.some((e: { quote: string }) => /PostgreSQL/.test(e.quote)),
    ).toBe(true);
  });
  it("leaves plain-question requests unchanged", async () => {
    await seedRetrieval(pool, "alice");
    const question = "What did we decide Monolith should become, and why?";
    const plain = await (await post({ question })).json();
    const direct = await services.recall.recall("alice", question, 8);
    expect(plain).toEqual(direct);
    expect(plain.evidence.length).toBeGreaterThan(0);
  });
});
