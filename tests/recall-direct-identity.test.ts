import { expect, test } from "vitest";
import { CaptureRepository } from "@monolith/db";
import { migrate } from "@monolith/db/migrate";
import { ProcessingRepository } from "@monolith/db/processing";
import { fixtureModel } from "@monolith/memory";
import type { OwnerModel } from "@monolith/contracts";
import { RecallRepository } from "../packages/db/src/recall";
import { testPool } from "./db";

test("unprocessed owner text can disprove a unique role even at display limit one", async () => {
  const pool = testPool();
  const owner = crypto.randomUUID();
  const model: OwnerModel = {
    ...fixtureModel(),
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
            source: "capture",
            kind: "fact",
            start: 0,
            end: quote.length,
            quote,
            subject: "Lin Park",
            predicate: "owns",
            value: "security audit",
            entities: ["Lin Park"],
            attribution: "owner",
            temporal: "current",
            confidence: 1,
            durable: true,
          },
        ],
      };
    },
  };
  try {
    await migrate(pool);
    const capture = new CaptureRepository(pool, {
      processingVersion: model.version,
    });
    const save = (originalText: string) =>
      capture.create(owner, {
        originalText,
        capturedAt: new Date().toISOString(),
        idempotencyKey: crypto.randomUUID(),
      });
    await save("Lin Park owns the security audit.");
    expect(await new ProcessingRepository(pool, model).runBatch(owner, 1)).toBe(
      1,
    );
    const query = () =>
      new RecallRepository(pool, null).recall(
        owner,
        "Which Lin owns the security audit?",
        1,
      );
    await save("Lin Chen owns the server inventory.");
    const known = await query();
    expect(known.evidence.map((m) => m.subject)).toEqual(["Lin Park"]);
    expect(known.missingEvidence).toBe(false);
    await save("Lin Chen owns the security audit starting May 1.");
    const ambiguous = await query();
    expect(ambiguous.evidence).toEqual([]);
    expect(ambiguous.missingEvidence).toBe(true);
    expect(ambiguous.answer).toContain("which Lin");
    expect(ambiguous.directPassages).toHaveLength(1);
  } finally {
    await pool.query("DELETE FROM users WHERE id=$1", [owner]);
    await pool.end();
  }
});
