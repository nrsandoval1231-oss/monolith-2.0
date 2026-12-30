import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { OwnerModel } from "@monolith/contracts";
import { CaptureRepository } from "../packages/db/src/captures";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { migrate } from "../packages/db/src/migrate";
import { NoteIndex } from "../packages/db/src/note-index";
import { RecallRepository } from "../packages/db/src/recall";
import {
  anchorVerbatimQuote,
  decomposeSearchQueries,
} from "../packages/db/src/note-answer";
import { recallExtendedIdentifiers } from "../packages/db/src/recall-identifiers";
import { testPool } from "./db";
import { createModel } from "../packages/memory/src/model";
import { fixtureModel, fixtureSources } from "../packages/memory/src/fixtures";
import { ProcessingRepository } from "../packages/db/src/processing";

const usage = {
  inputTokens: 1,
  outputTokens: 1,
  embeddingTokens: 0,
  costMicrousd: 0,
};

function hashVec(text: string): number[] {
  const vec = new Array(8).fill(0);
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  for (const w of words) {
    let h = 2166136261;
    for (let i = 0; i < w.length; i++) {
      h ^= w.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    vec[(h >>> 0) % 8] += 1;
  }
  const norm = Math.sqrt(vec.reduce((a, b) => a + b * b, 0)) || 1;
  return vec.map((v) => v / norm);
}

describe("extended identifier extraction and quote anchoring", () => {
  it("extracts alphanumeric codes, space-separated numeric codes, and numeric cores without matching plain years", () => {
    const ext = recallExtendedIdentifiers(
      "Check PO 60233, unit TG-4417, permit E-25-10838, and phone 555-0148 in 2025",
    );
    expect(ext.primary).toEqual(
      expect.arrayContaining(["60233", "tg-4417", "e-25-10838", "555-0148"]),
    );
    expect(ext.primary).not.toContain("2025");
    expect(ext.secondary).toEqual(expect.arrayContaining(["4417", "10838"]));
  });

  it("anchors verbatim quotes and maps punctuation-normalized spans back to exact source offsets", () => {
    const src =
      "Marlow decided “Kestrel” is now called “Ridgeline” — effective May 20.";
    const anchored = anchorVerbatimQuote(
      src,
      '"Kestrel" is now called "Ridgeline" - effective May 20.',
    );
    expect(anchored).not.toBeNull();
    expect(
      Array.from(src).slice(anchored!.spanStart, anchored!.spanEnd).join(""),
    ).toBe(anchored!.quote);
    expect(anchored!.quote).toContain("“Ridgeline”");
  });

  it("uses code-point offsets for normalized matches following astral symbols", () => {
    const quote = "Marlow chose “Ridgeline”";
    expect(
      anchorVerbatimQuote(
        "😀 Marlow chose “Ridgeline” today.",
        'Marlow chose "Ridgeline"',
      ),
    ).toEqual({
      quote,
      spanStart: 2,
      spanEnd: 2 + Array.from(quote).length,
    });
  });

  it("decomposes comparative, schedule-conflict, and follow-up questions into bounded sub-queries", () => {
    const qs = decomposeSearchQueries(
      "Did Mina's spring concert fall on a tool library board night?",
    );
    expect(qs.length).toBeGreaterThanOrEqual(2);

    const between = decomposeSearchQueries(
      "Is there a conflict between the dental appointment and the site walkthrough?",
    );
    expect(between).toEqual(
      expect.arrayContaining(["dental appointment", "site walkthrough"]),
    );

    const sameDay = decomposeSearchQueries(
      "Is the quarterly review on the same day as the clinic visit?",
    );
    expect(sameDay.length).toBeGreaterThanOrEqual(2);
  });
});

it("rejects malformed provider answers instead of silently dropping citations", async () => {
  const model = createModel({
    MEMORY_MODE: "remote",
    RECALL_PASSAGE_ANSWERS: "true",
    MODEL_API_KEY: "test-not-a-secret",
    MODEL_BASE_URL: "https://model.invalid/v1",
    EXTRACTION_MODEL: "test",
    EMBEDDING_MODEL: "test",
    EMBEDDING_DIMENSIONS: "32",
    MODEL_TIMEOUT_MS: "1000",
    MODEL_DAILY_TOKENS: "20000",
    MODEL_DAILY_COST_MICROUSD: "100000",
    MODEL_INPUT_MICROUSD_PER_MILLION: "1000000",
    MODEL_CACHED_INPUT_MICROUSD_PER_MILLION: "500000",
    MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "1000000",
    MODEL_OUTPUT_MICROUSD_PER_MILLION: "1000000",
    MODEL_EMBEDDING_MICROUSD_PER_MILLION: "1000000",
  })!;
  const quote = "Magnolia opens on Friday.";
  const valid = { noteIndex: 1, quote };
  const request = () =>
    model.answerPassages!("test", {
      question: "When does Magnolia open?",
      notes: [
        {
          index: 1,
          capturedAt: "2025-05-20T12:00:00Z",
          dayOfWeek: "Tuesday",
          noteVersion: 1,
          text: quote,
        },
      ],
    });
  let answer: object;
  const mock = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({
      choices: [{ message: { content: JSON.stringify(answer) } }],
      usage: { prompt_tokens: 100, completion_tokens: 100 },
    }),
  );
  try {
    for (const bad of [
      { answerable: "false", citations: [valid] },
      { answerable: true, citations: [valid, { noteIndex: 1, quote: "" }] },
      { answerable: true, citations: [valid, { noteIndex: 2, quote }] },
      { answerable: true, citations: Array(9).fill(valid) },
      { answerable: false, citations: [valid] },
    ]) {
      answer = { answer: "Friday.", ...bad };
      await expect(request()).rejects.toThrow("invalid_passage_answer");
    }
    answer = { answerable: true, answer: "Friday.", citations: [valid] };
    expect((await request()).result).toMatchObject(answer);
    const submitted = JSON.parse(String(mock.mock.calls.at(-1)?.[1]?.body));
    expect(submitted.messages[0].content).toContain(
      "Leave missing years unresolved",
    );
  } finally {
    mock.mockRestore();
  }
});

describe("passage-grounded recall verification and zero-fabrication gate", () => {
  const pool = testPool();
  const owner = `note-answer-${randomUUID()}`;
  const otherOwner = `note-answer-other-${randomUUID()}`;

  const reviewOwner = `note-answer-review-${randomUUID()}`;
  const longOwner = `note-answer-long-${randomUUID()}`;

  beforeAll(async () => {
    await migrate(pool);
  });

  afterAll(async () => {
    await pool.query("DELETE FROM users WHERE id = ANY($1)", [
      [owner, otherOwner, reviewOwner, longOwner],
    ]);
    await pool.end();
  });

  it("preserves owner supersession, detects changes during synthesis and honors undo", async () => {
    const model = fixtureModel();
    const quote = fixtureSources[0];
    const {
      capture: { id },
    } = await new CaptureRepository(pool, {
      processingVersion: model.version,
    }).create(reviewOwner, {
      originalText: quote,
      capturedAt: "2025-05-20T12:00:00.000Z",
      idempotencyKey: randomUUID(),
    });
    await new ProcessingRepository(pool, model).runBatch(reviewOwner, 1);
    const reviews = new RecallRepository(pool, model);
    const memory = (await reviews.detail(reviewOwner, id))!.current[0]!;
    let version = 0;
    const mark = (decision: "superseded" | "active" | "rejected") =>
      reviews.review(reviewOwner, memory.id, {
        decision,
        expectedVersion: version++,
        idempotencyKey: randomUUID(),
      });
    await mark("superseded");
    let midAnswer: (() => Promise<unknown>) | undefined;
    const inputs: string[] = [];
    const recall = new RecallRepository(pool, {
      ...model,
      mode: "remote",
      async expandSearch(_o, input) {
        inputs.push(JSON.stringify(input.hop1Notes));
        return { result: { needsMore: false, queries: [] }, usage };
      },
      async answerPassages(_o, input) {
        inputs.push(JSON.stringify(input.notes));
        const hit = input.notes.find((n) => n.text.includes(quote));
        await midAnswer?.();
        return {
          result: {
            answerable: true,
            answer: "The original plan was a dashboard.",
            citations: [{ noteIndex: hit?.index ?? 0, quote }],
          },
          usage,
        };
      },
    });
    const ask = () =>
      recall.recall(
        reviewOwner,
        "What was the original Monolith dashboard plan?",
      );
    const historical = await ask();
    expect(inputs).toHaveLength(2);
    for (const input of inputs)
      expect(input).toMatch(/marked outdated by owner/i);
    expect(historical.evidence[0]?.temporalState).toBe("superseded");
    expect(
      historical.directPassages?.find((p) => p.captureId === id)
        ?.markedOutdated,
    ).toBe(true);
    expect(historical.answer).toMatch(/superseded|outdated/i);

    midAnswer = () => mark("active");
    expect((await ask()).missingEvidence).toBe(true);
    midAnswer = undefined;
    inputs.length = 0;
    const active = await ask();
    expect(active.evidence[0]?.temporalState).toBe("current");
    expect(inputs.join("")).not.toMatch(/marked outdated by owner/i);
    midAnswer = () => mark("rejected");
    const rejected = await ask();
    expect(rejected.missingEvidence).toBe(true);
    expect(JSON.stringify(rejected)).not.toContain(quote);
  });

  it("keeps late matching sentences and owner corrections for expansion and synthesis", async () => {
    const quote = "Magnolia gate opens on Friday.";
    const correction = "Magnolia gate actually opens on Monday.";
    const omitted = "Old estimate for freight was twenty euros.";
    const note = (
      await new CaptureRepository(pool).create(longOwner, {
        originalText:
          ("Project update " + "unrelated ".repeat(18) + ". ").repeat(15) +
          omitted +
          " " +
          ("Project update " + "unrelated ".repeat(18) + ". ").repeat(5) +
          quote,
        capturedAt: "2025-05-20T12:00:00.000Z",
        idempotencyKey: randomUUID(),
      })
    ).capture;
    await new LifecycleRepository(pool).correct(longOwner, note.id, {
      text: correction,
      expectedVersion: 0,
      idempotencyKey: randomUUID(),
    });
    const inputs: { text: string; correction?: string | null }[] = [];
    let cite = correction;
    const model: OwnerModel = {
      ...fixtureModel(),
      mode: "remote",
      dimensions: 8,
      async embed(_o, texts, role) {
        return {
          vectors: texts.map((t) =>
            hashVec(role === "query" || t.includes(quote) ? "alpha" : "beta"),
          ),
          usage,
        };
      },
      async expandSearch(_o, input) {
        inputs.push(...input.hop1Notes);
        return { result: { needsMore: false, queries: [] }, usage };
      },
      async answerPassages(_o, input) {
        inputs.push(...input.notes);
        return {
          result: {
            answerable: true,
            answer: "Monday.",
            citations: [{ noteIndex: 1, quote: cite }],
          },
          usage,
        };
      },
    };
    const recall = new RecallRepository(pool, model);
    const ask = () =>
      recall.recall(longOwner, "When does the Magnolia gate open?");
    const result = await ask();
    expect(inputs).toHaveLength(2);
    for (const input of inputs) {
      expect(input.text).toContain(quote);
      expect(input.text.length).toBeLessThanOrEqual(2400);
      expect(input.correction).toBe(correction);
    }
    expect(result.evidence[0]).toMatchObject({
      sourceKind: "correction",
      quote: correction,
    });
    // There are no shared query words. Only the closest indexed window identifies the late sentence.
    inputs.length = 0;
    expect(await new NoteIndex(pool, model).indexPending(longOwner)).toBe(1);
    await recall.recall(longOwner, "When is access permitted?");
    expect(inputs).toHaveLength(2);
    for (const input of inputs) expect(input.text).toContain(quote);

    cite = omitted;
    expect((await ask()).missingEvidence).toBe(true);
    expect(inputs.at(-1)!.text).not.toContain(omitted);
    cite = correction + " ... The gate is purple.";
    expect((await ask()).missingEvidence).toBe(true);
    model.answerPassages = async () => ({
      result: {
        answerable: false,
        answer: "Unverified Friday claim",
        abstentionReason: "Unverified reason",
        uncertainties: ["Unverified estimate"],
        citations: [],
      },
      usage,
    });
    const abstention = await ask();
    expect(abstention.missingEvidence).toBe(true);
    expect(abstention.directPassages?.[0]?.quote).toBe(correction);
    expect(JSON.stringify(abstention)).not.toContain("Unverified");

    model.expandSearch = async () => {
      await new LifecycleRepository(pool).delete(longOwner, note.id);
      return { result: { needsMore: false, queries: [] }, usage };
    };
    const synthesis = vi.spyOn(model, "answerPassages");
    const deleted = await ask();
    expect(deleted.missingEvidence).toBe(true);
    expect(deleted.directPassages).toEqual([]);
    expect(synthesis).not.toHaveBeenCalled();
  });

  it("verifies verbatim citations, executes Hop-2 alias expansion, enforces zero-fabrication gate, and blocks deleted/cross-owner leakage", async () => {
    const captures = new CaptureRepository(pool);
    const lifecycle = new LifecycleRepository(pool);

    const n1 = (
      await captures.create(owner, {
        originalText:
          'Marlow decided "Kestrel" is renamed to "Ridgeline" effective May 20.',
        capturedAt: "2025-05-20T12:00:00.000Z",
        idempotencyKey: randomUUID(),
      })
    ).capture;
    const n2 = (
      await captures.create(owner, {
        originalText: "Ridgeline confirmed load is 2.1 MW signed by Dana.",
        capturedAt: "2025-06-12T12:00:00.000Z",
        idempotencyKey: randomUUID(),
      })
    ).capture;
    const nDeleted = (
      await captures.create(owner, {
        originalText: "Secret temporary code ZQ-99112 for old site.",
        capturedAt: "2025-06-13T12:00:00.000Z",
        idempotencyKey: randomUUID(),
      })
    ).capture;
    await captures.create(otherOwner, {
      originalText: "Ridgeline secret cross-owner load is 9.9 MW.",
      capturedAt: "2025-06-14T12:00:00.000Z",
      idempotencyKey: randomUUID(),
    });

    let fabricateMode = false;
    const fakeModel: OwnerModel = {
      mode: "remote",
      model: "local-test-llm",
      embeddingModel: "local-test-embed",
      dimensions: 8,
      version: "extract-v8:test",
      async extract() {
        return {
          candidates: [],
          usage: {
            inputTokens: 1,
            outputTokens: 1,
            embeddingTokens: 0,
            costMicrousd: 0,
          },
        };
      },
      async embed(_o, texts) {
        return {
          vectors: texts.map(hashVec),
          usage: {
            inputTokens: 0,
            outputTokens: 0,
            embeddingTokens: texts.length,
            costMicrousd: 0,
          },
        };
      },
      async expandSearch(_o, input) {
        const seesRename = input.hop1Notes.some((n) =>
          n.text.includes("Ridgeline"),
        );
        const seesLoad = input.hop1Notes.some((n) => n.text.includes("2.1 MW"));
        return {
          result:
            seesRename && !seesLoad
              ? { needsMore: true, queries: ["Ridgeline confirmed load"] }
              : { needsMore: false, queries: [] },
          usage: {
            inputTokens: 10,
            outputTokens: 10,
            embeddingTokens: 0,
            costMicrousd: 0,
          },
        };
      },
      async answerPassages(_o, input) {
        if (fabricateMode) {
          return {
            result: {
              answerable: true,
              answer: "Fabricated claim with fake quote.",
              citations: [
                { noteIndex: 1, quote: "This quote does not exist anywhere." },
              ],
            },
            usage: {
              inputTokens: 10,
              outputTokens: 10,
              embeddingTokens: 0,
              costMicrousd: 0,
            },
          };
        }
        if (input.question.includes("ZQ-99112")) {
          const hit = input.notes.find((n) => n.text.includes("ZQ-99112"));
          if (hit) {
            return {
              result: {
                answerable: true,
                answer: "ZQ-99112 found.",
                citations: [{ noteIndex: hit.index, quote: "ZQ-99112" }],
              },
              usage: {
                inputTokens: 10,
                outputTokens: 10,
                embeddingTokens: 0,
                costMicrousd: 0,
              },
            };
          }
          return {
            result: {
              answerable: false,
              answer: "Code ZQ-99112 is not in your notes.",
              citations: [],
            },
            usage: {
              inputTokens: 10,
              outputTokens: 10,
              embeddingTokens: 0,
              costMicrousd: 0,
            },
          };
        }
        const nRename = input.notes.find((n) => n.text.includes("Kestrel"));
        const nLoad = input.notes.find((n) => n.text.includes("2.1 MW"));
        if (nRename && nLoad) {
          return {
            result: {
              answerable: true,
              answer:
                "Kestrel was renamed to Ridgeline, and its confirmed load is 2.1 MW.",
              citations: [
                {
                  noteIndex: nRename.index,
                  quote: '"Kestrel" is renamed to "Ridgeline"',
                },
                {
                  noteIndex: nLoad.index,
                  quote: "Ridgeline confirmed load is 2.1 MW",
                },
              ],
            },
            usage: {
              inputTokens: 20,
              outputTokens: 20,
              embeddingTokens: 0,
              costMicrousd: 0,
            },
          };
        }
        return {
          result: {
            answerable: false,
            answer: "Not recorded in your notes.",
            citations: [],
          },
          usage: {
            inputTokens: 10,
            outputTokens: 10,
            embeddingTokens: 0,
            costMicrousd: 0,
          },
        };
      },
    };

    const index = new NoteIndex(pool, fakeModel);
    await index.indexPending(owner, 20);
    await index.indexPending(otherOwner, 20);

    // Delete nDeleted AFTER indexing so vectors had to be cleaned up
    await lifecycle.delete(owner, nDeleted.id);

    const recall = new RecallRepository(pool, fakeModel);

    // 1. Multi-hop rename + load question succeeds with 2 verified verbatim citations and zero cross-owner text
    const res = await recall.recall(
      owner,
      "What is the confirmed load on the job that used to be called Kestrel?",
    );
    expect(res.missingEvidence).toBe(false);
    expect(res.answer).toContain("2.1 MW");
    expect(res.answer).not.toContain("9.9 MW");
    expect(res.evidence).toHaveLength(2);
    expect(res.evidence.map((e) => e.attribution)).toEqual([
      "uncertain",
      "uncertain",
    ]);
    expect(res.evidence.map((e) => e.captureId).sort()).toEqual(
      [n1.id, n2.id].sort(),
    );

    // 2. Deleted note never surfaces
    const delRes = await recall.recall(owner, "What is code ZQ-99112?");
    expect(delRes.missingEvidence).toBe(true);
    expect(delRes.evidence).toHaveLength(0);
    expect(JSON.stringify(delRes)).not.toContain("Secret temporary");
    expect(JSON.stringify(delRes)).not.toContain(nDeleted.id);

    // 3. Zero-fabrication gate blocks unanchored citations
    fabricateMode = true;
    const fabRes = await recall.recall(owner, "What is the confirmed load?");
    expect(fabRes.missingEvidence).toBe(true);
    expect(fabRes.evidence).toHaveLength(0);
    expect(fabRes.answer).not.toContain("Fabricated claim");

    // One remaining valid citation cannot support a two-note claim after deletion.
    fabricateMode = false;
    const answer = fakeModel.answerPassages!;
    let citationCount = 0;
    fakeModel.answerPassages = async (...args) => {
      const generated = await answer(...args);
      citationCount = generated.result.citations.length;
      await lifecycle.delete(owner, n2.id);
      generated.result.uncertainties = ["The reported 2.1 MW is approximate."];
      return generated;
    };
    const stale = await recall.recall(
      owner,
      "What is the confirmed load on the job that used to be called Kestrel?",
    );
    expect(citationCount).toBe(2);
    expect(stale.missingEvidence).toBe(true);
    expect(stale.evidence).toHaveLength(0);
    expect(JSON.stringify(stale)).not.toContain("2.1 MW");
    expect(stale.directPassages?.some((p) => p.captureId === n1.id)).toBe(true);
  });
});
