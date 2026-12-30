import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

describe("passage-grounded recall verification and zero-fabrication gate", () => {
  const pool = testPool();
  const owner = `note-answer-${randomUUID()}`;
  const otherOwner = `note-answer-other-${randomUUID()}`;

  beforeAll(async () => {
    await migrate(pool);
  });

  afterAll(async () => {
    await pool.query("DELETE FROM users WHERE id = ANY($1)", [
      [owner, otherOwner],
    ]);
    await pool.end();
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
  });
});
