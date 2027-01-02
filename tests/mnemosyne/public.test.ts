import { describe, expect, it } from "vitest";
import { summarize, timingByKind, verifyExtractive } from "./public";

describe("public diagnostic aggregation", () => {
  const row = {
    kind: "test",
    target: " A  B ",
    abstention: false,
    prediction: { answer: "a b", evidence: ["0"] },
    ids: ["0"],
    deliveredEvidence: true,
    intactEvidence: false,
  };
  it("separates literal matches, source integrity and evidence availability", () => {
    expect(
      summarize([
        row,
        {
          ...row,
          abstention: true,
          deliveredEvidence: null,
          intactEvidence: null,
          prediction: { answer: null, evidence: [] },
        },
      ]),
    ).toEqual({
      test: {
        total: 2,
        answered: 1,
        abstained: 1,
        literalMatches: 1,
        evidenceAvailable: 1,
        evidenceIntact: 0,
        evidenceEvaluable: 1,
        cited: 1,
        intactCitations: 1,
      },
    });
  });
  it("rejects missing or duplicate source references", () => {
    expect(() =>
      summarize([
        { ...row, prediction: { answer: "a", evidence: ["missing"] } },
      ]),
    ).toThrow();
    expect(() =>
      summarize([
        { ...row, prediction: { answer: "a", evidence: ["0", "0"] } },
      ]),
    ).toThrow();
  });
  it("checks exact extractive citation offsets and aggregates reader time", () => {
    const notes = [{ id: "0", text: "A useful passage." }];
    const reading = {
      answer: "useful",
      citations: [{ id: 0, start: 2, end: 8, quote: "useful" }],
    };
    expect(verifyExtractive(reading, notes)).toEqual({
      answer: "useful",
      evidence: ["0"],
    });
    expect(() =>
      verifyExtractive(
        {
          ...reading,
          citations: [{ ...reading.citations[0]!, quote: "wrong" }],
        },
        notes,
      ),
    ).toThrow();
    expect(
      timingByKind([
        { ...row, readerMs: 3 },
        { ...row, readerMs: 1 },
      ]),
    ).toEqual({
      test: { median: 1, p95: 3, max: 3 },
    });
  });
});
