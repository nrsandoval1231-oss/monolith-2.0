import { describe, expect, it } from "vitest";
import { synthesizeGroundedAnswer } from "../packages/db/src/grounded-synthesis";
import type { MemoryEvidence, MemoryConnection } from "@monolith/contracts";

function source(
  id: string,
  quote: string,
  entities: string[] = [],
): MemoryEvidence {
  return {
    id,
    captureId: `capture-${id}`,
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
    entities,
    subject: "",
    predicate: "",
    value: "",
    score: 1,
    relevance: { semantic: 0, keyword: 1, entity: 0, recency: 0 },
  };
}

describe("grounded recall synthesis", () => {
  it("maps compound question facets to exact cited passages and returns useful partial answers", () => {
    const evidence = [
      source(
        "a",
        "Obelisk records owner decisions and governs the portfolio.",
        ["Obelisk"],
      ),
      source("b", "Orloom executes authorized engineering missions.", [
        "Orloom",
      ]),
    ];
    const result = synthesizeGroundedAnswer(
      "What does Obelisk do, but who independently verifies engineering work?",
      evidence,
    );
    expect(result.facets).toHaveLength(2);
    expect(result.facets[0]).toMatchObject({ citations: [1], supported: true });
    expect(result.facets[1]).toMatchObject({ citations: [], supported: false });
    expect(result.answer).toContain("[1]");
    expect(result.answer).toContain("do not establish");
    expect(result.partial).toBe(true);
  });

  it("does not invent a relationship or infer identity from a shared name", () => {
    const result = synthesizeGroundedAnswer(
      "How are Orloom and Orion related?",
      [
        source("a", "Orloom runs the Orion system."),
        source("b", "Orion is a constellation."),
      ],
    );
    expect(result.partial).toBe(true);
    expect(result.answer).toContain(
      "do not establish how these sources relate",
    );
    expect(result.answer).toContain("Source passage");
    expect(result.answer).toContain("[1]");
  });

  it("does not promote standalone excerpts into confirmed connections", () => {
    const passages = [
      source("a", "Obelisk governs the portfolio."),
      source("b", "Orloom executes engineering missions."),
      source("c", "Foxglove independently verifies work."),
    ];
    const abstained = synthesizeGroundedAnswer(
      "How are Obelisk, Orloom and Foxglove related?",
      passages,
    );
    expect(abstained.partial).toBe(true);
    const explicit = source(
      "d",
      "Obelisk governs, Orloom executes, and Foxglove independently verifies each engineering mission.",
    );
    const supported = synthesizeGroundedAnswer(
      "How are Obelisk, Orloom and Foxglove related?",
      [explicit],
    );
    expect(supported.partial).toBe(true);
    expect(supported.answer).toContain("I cannot infer a relationship");
    expect(supported.facets[0]).toMatchObject({
      citations: [1],
      supported: true,
    });
    expect(supported.answer).toContain(explicit.quote);
  });

  it("labels owner-reviewed evidence without changing the cited passage", () => {
    const evidence = [source("a", "The current executor is Orloom.")];
    evidence[0]!.reviewState = "accepted";
    const result = synthesizeGroundedAnswer("Who executes Orloom?", evidence);
    expect(result.answer).toContain("Owner-reviewed interpretation");
    expect(result.answer).toContain("“The current executor is Orloom.” [1]");
  });
});

describe("temporal synthesis", () => {
  it("labels a superseded accepted passage as superseded", () => {
    const old = source("old", "Aster and Lyra use database Alpha.", [
      "Aster",
      "Lyra",
    ]);
    old.temporalState = "superseded";
    old.reviewState = "accepted";
    const result = synthesizeGroundedAnswer(
      "What database do Aster and Lyra use?",
      [old],
    );
    expect(result.answer).toContain("superseded source");
    expect(result.answer).not.toContain("current, owner-attributed");
  });
});

describe("independent request coverage", () => {
  it("answers a supported question and marks an unsupported question after a question mark", () => {
    const evidence = [source("cedar", "Cedar uses PostgreSQL.", ["Cedar"])];
    const result = synthesizeGroundedAnswer(
      "What database does Cedar use? What is the budget for Cedar?",
      evidence,
    );
    expect(result.facets).toHaveLength(2);
    expect(result.facets[0]).toMatchObject({ citations: [1], supported: true });
    expect(result.facets[0]?.text).toContain("Cedar uses PostgreSQL.");
    expect(result.facets[1]).toMatchObject({ citations: [], supported: false });
    expect(result.partial).toBe(true);
  });

  it("does not let complete relationship evidence hide an unsupported factual clause", () => {
    const a = source("obelisk", "Obelisk delegates work to Orloom.", [
      "Obelisk",
      "Orloom",
    ]);
    const b = source("orloom", "Orloom executes work delegated by Obelisk.", [
      "Orloom",
      "Obelisk",
    ]);
    const relationship: MemoryConnection = {
      id: "delegation",
      fromMemoryId: a.id,
      toMemoryId: b.id,
      grounded: true,
      status: "accepted",
      provenance: "explicit",
      type: "delegation",
      confidence: 1,
      rationale: "Synthetic paired passages",
      evidence: [a, b].map((item) => ({
        memoryId: item.id,
        captureId: item.captureId,
        quote: item.quote,
        spanStart: item.spanStart,
        spanEnd: item.spanEnd,
      })),
    };
    const result = synthesizeGroundedAnswer(
      "How are Obelisk and Orloom related, but what is their budget?",
      [a, b],
      [relationship],
    );
    expect(
      result.facets.some(
        (part) => part.supported && part.text.includes("delegation"),
      ),
    ).toBe(true);
    expect(result.facets.at(-1)).toMatchObject({
      citations: [],
      supported: false,
    });
    expect(result.partial).toBe(true);
  });

  it("keeps follow-up retrieval grounded in the new evidence and exact citation span", () => {
    const prior = source("prior", "Cedar used SQLite in 2024.", ["Cedar"]);
    prior.temporalState = "superseded";
    const current = source("current", "Cedar now uses PostgreSQL.", ["Cedar"]);
    const result = synthesizeGroundedAnswer("What does Cedar use now?", [
      prior,
      current,
    ]);
    expect(result.partial).toBe(false);
    expect(result.facets[0]?.citations).toEqual([2]);
    expect(result.answer).toContain("“Cedar now uses PostgreSQL.” [2]");
    expect(result.answer).not.toContain("SQLite");
  });
});

it("keeps a three-project question partial until a connected component supplies all three", () => {
  const notes = [
    source("a", "Obelisk delegates engineering missions to Orloom."),
    source("b", "Orloom executes engineering missions delegated by Obelisk."),
    source("c", "Foxglove independently verifies work delivered by Orloom."),
  ];
  const link = (a: MemoryEvidence, b: MemoryEvidence): MemoryConnection => ({
    id: a.id + b.id,
    fromMemoryId: a.id,
    toMemoryId: b.id,
    grounded: true,
    status: "suggested",
    provenance: "explicit",
    type: "delegation",
    confidence: 0.9,
    rationale: "Synthetic",
    evidence: [a, b].map((item) => ({
      memoryId: item.id,
      captureId: item.captureId,
      quote: item.quote,
      spanStart: item.spanStart,
      spanEnd: item.spanEnd,
    })),
  });
  const question = "How are Obelisk, Orloom and Foxglove related?";
  const first = link(notes[0]!, notes[1]!);
  const partial = synthesizeGroundedAnswer(question, notes, [first]);
  expect(partial.partial).toBe(true);
  expect(partial.answer).toContain("suggested, stated in the notes");
  expect(partial.answer).toContain(
    "do not establish a connection covering every requested project",
  );
  const full = synthesizeGroundedAnswer(question, notes, [
    first,
    link(notes[2]!, notes[1]!),
  ]);
  expect(full.partial).toBe(false);
  expect(new Set(full.facets.flatMap((part) => part.citations))).toEqual(
    new Set([1, 2, 3]),
  );
  const stale = link(notes[2]!, notes[1]!);
  stale.evidence[0]!.spanStart = 99;
  expect(
    synthesizeGroundedAnswer(question, notes, [first, stale]).partial,
  ).toBe(true);
  const intersects = synthesizeGroundedAnswer(
    "Where do the Obelisk, Orloom and Foxglove duties intersect?",
    notes,
    [first],
  );
  expect(intersects.partial).toBe(true);
  expect(intersects.facets.at(-1)).toMatchObject({
    text: expect.stringContaining("do not establish where"),
    supported: false,
    citations: [],
  });
});
