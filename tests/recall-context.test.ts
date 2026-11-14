import { beforeAll, beforeEach, afterAll, describe, it, expect } from "vitest";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "../packages/db/src/captures";
import { RecallRepository } from "../packages/db/src/recall";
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
  it("documents the original bug: the old concatenated scaffold leaked the prior topic and recency", async () => {
    const { owner } = await seedRetrieval(pool);
    const repo = new RecallRepository(pool, null);
    const legacy = await repo.recall(
      owner,
      `Prior question (retrieval context): ${cedarQuestion}
Current question: ${interfaceQuestion}`,
    );
    expect(mentionsCedar(legacy)).toBe(true);
    expect(legacy.evidence.some((e) => e.relevance.recency > 0)).toBe(true);
    const split = await repo.recall(
      owner,
      interfaceQuestion,
      8,
      undefined,
      cedarQuestion,
    );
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
