import { expect, it } from "vitest";
import type { MemoryConnection, MemoryEvidence } from "@monolith/contracts";
import { synthesizeGroundedAnswer } from "../packages/db/src/grounded-synthesis";

function project(subject: string, statement: string): MemoryEvidence {
  const quote = subject + " " + statement;
  return {
    id: subject,
    captureId: "capture-" + subject,
    sourceKind: "capture",
    correctionId: null,
    quote,
    spanStart: 0,
    spanEnd: quote.length,
    sourceSha256: "synthetic",
    text: quote,
    kind: "project",
    confidence: 1,
    attribution: "owner",
    hasRationale: false,
    reviewVersion: 0,
    reviewOrigin: null,
    reviewState: "unreviewed",
    temporalState: "current",
    model: "fixture",
    processingVersion: "fixture",
    extractedAt: "2026-01-01T00:00:00.000Z",
    capturedAt: "2026-01-01T00:00:00.000Z",
    entities: [subject],
    subject,
    predicate: "",
    value: "",
    score: 1,
    relevance: { semantic: 0, keyword: 1, entity: 0, recency: 0 },
  };
}

const notes = [
  project("Orloom", "executes engineering missions."),
  project("Obelisk", "governs project priorities."),
];

function connect(a: MemoryEvidence, b: MemoryEvidence): MemoryConnection {
  return {
    id: "edge",
    fromMemoryId: a.id,
    toMemoryId: b.id,
    grounded: true,
    status: "suggested",
    provenance: "inferred",
    type: "complementary_responsibilities",
    confidence: 0.9,
    rationale: "Synthetic relationship",
    evidence: [a, b].map(({ id, captureId, quote, spanStart, spanEnd }) => ({
      memoryId: id,
      captureId,
      quote,
      spanStart,
      spanEnd,
    })),
  };
}

it("includes missing lowercase projects in relationship coverage", () => {
  const links = [connect(notes[0]!, notes[1]!)];
  for (const question of [
    "How are Orloom and Obelisk and foxglove related?",
    "How are orloom, obelisk and Foxglove related?",
  ]) {
    expect(synthesizeGroundedAnswer(question, notes, links).partial).toBe(true);
  }
  expect(
    synthesizeGroundedAnswer(
      "how are orloom and obelisk related?",
      notes,
      links,
    ).partial,
  ).toBe(false);
});

it("recognizes a multiword project as a single identity", () => {
  const a = project("Cedar Valley", "delegates work to Orloom.");
  const b = project("Orloom", "executes work from Cedar Valley.");
  expect(
    synthesizeGroundedAnswer(
      "How does cedar valley relate to ORLOOM?",
      [a, b],
      [connect(a, b)],
    ).partial,
  ).toBe(false);
});

it("keeps factual comparisons scoped to their own project", () => {
  const crossed = synthesizeGroundedAnswer(
    "Orloom priorities versus Obelisk missions?",
    notes,
  );
  expect(crossed.partial).toBe(true);
  expect(crossed.facets.map((part) => part.citations)).toEqual([[], []]);
  const matched = synthesizeGroundedAnswer(
    "obelisk priorities versus ORLOOM missions?",
    notes,
  );
  expect(matched.partial).toBe(false);
  expect(matched.facets.map((part) => part.citations)).toEqual([[2], [1]]);
});

it("does not borrow another sentence's predicate from the same passage", () => {
  const mixed = project(
    "Orloom",
    "executes missions. Obelisk governs priorities.",
  );
  mixed.entities.push("Obelisk");
  const response = synthesizeGroundedAnswer(
    "Orloom priorities versus Obelisk priorities?",
    [mixed],
  );
  expect(response.facets.map((part) => part.citations)).toEqual([[], [1]]);
});

it("retains a missing comparison project even when only its peer was retrieved", () => {
  const budget = project("Obelisk", "budget is $42.");
  for (const question of [
    "Orloom budget versus Obelisk budget?",
    "orloom budget vs. obelisk budget?",
    "budget for cedar valley versus budget for obelisk?",
  ]) {
    const result = synthesizeGroundedAnswer(question, [budget]);
    expect(result.partial).toBe(true);
    expect(result.facets.map((part) => part.citations)).toEqual([[], [1]]);
  }
  const both = synthesizeGroundedAnswer(
    "orloom budget versus obelisk budget?",
    [budget, project("Orloom", "budget is $14.")],
  );
  expect(both.partial).toBe(false);
  expect(both.facets.map((part) => part.citations)).toEqual([[2], [1]]);
});
