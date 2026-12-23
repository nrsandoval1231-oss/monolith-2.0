import { expect, test } from "vitest";
import type { MemoryConnection, MemoryEvidence } from "@monolith/contracts";
import {
  matchRelationPassage,
  parseRelationRequest,
  supportsRecallLink,
  synthesizeDirectRelation,
} from "../packages/db/src/recall-relations";

function request(question: string) {
  const parsed = parseRelationRequest(question);
  if (!parsed) throw new Error("Expected a two-endpoint relation request");
  return parsed;
}

test("quotes bind relation subjects, deliverables and polarity independently of extraction labels", () => {
  const relation = request("How do Capstan and Wakefield relate?");
  expect(
    matchRelationPassage(
      relation,
      "Wakefield depends on Capstan JSON exports. The schedule is posted separately.",
    ),
  ).toMatchObject([{ kind: "dependency", from: "wakefield", to: "capstan" }]);
  expect(
    matchRelationPassage(
      relation,
      "Capstan will draft training. Wakefield rollout follows delivery of a signed Capstan report.",
    ),
  ).toMatchObject([{ kind: "sequence", from: "wakefield", to: "capstan" }]);
  expect(
    matchRelationPassage(
      relation,
      "Mallow is a reading archive, independent of Capstan and Wakefield.",
    ),
  ).toEqual([]);
  const premise = request("How does Mallow depend on Wakefield?");
  expect(
    matchRelationPassage(
      premise,
      "Mallow is a reading archive, independent of Capstan and Wakefield.",
    ),
  ).toMatchObject([{ kind: "independence", from: "mallow", to: "wakefield" }]);
});

test("directed requests do not turn reverse dependencies into affirmative or negative answers", () => {
  const relation = request("How does Cress rely on the Pine Circuit?");
  expect(
    matchRelationPassage(relation, "Pine Circuit depends on Cress."),
  ).toEqual([]);
  expect(
    matchRelationPassage(relation, "Pine Circuit does not rely on Cress."),
  ).toEqual([]);
  expect(
    matchRelationPassage(relation, "Pine Circuit is a prerequisite for Cress."),
  ).toMatchObject([{ kind: "dependency", from: "cress", to: "pine circuit" }]);
  expect(
    matchRelationPassage(relation, "Pine Circuit is independent of Cress."),
  ).toMatchObject([{ kind: "independence" }]);
  expect(
    matchRelationPassage(relation, "Cress no longer relies on Pine Circuit."),
  ).toMatchObject([{ kind: "independence" }]);
});

test.each([
  "Cress depends on Pine Circuit East.",
  "Cress depends on Pine Circuit East's deployment.",
  "Cress depends on Pine Circuit's neighbor.",
  "Cress has documentation about Pine Circuit. Rosa depends on Cress.",
  "Does Cress depend on Pine Circuit?",
  "Cress depends on Pine Circuit if the vendor approves.",
  "Cress depends on Pine Circuit, but only if the vendor approves.",
  "Cress depends on Pine Circuit. This assumes the vendor approves.",
  "Cress might depend on Pine Circuit.",
  "Cress depends on Pine Circuit or a manual backup.",
  "Cress is independent of Pine Circuit East and Burnet.",
])("declines unrelated, conditional or ambiguous clauses in %s", (quote) => {
  expect(
    matchRelationPassage(
      request("How does Cress depend on Pine Circuit?"),
      quote,
    ),
  ).toEqual([]);
});

test("names with a possessive deliverable retain their complete scope", () => {
  const relation = request(
    "How does the Ash Archive depend on the Lark Field Notebook?",
  );
  expect(
    matchRelationPassage(
      relation,
      "The Ash Archive depends on the Lark Field Notebook's signed JSON export.",
    ),
  ).toMatchObject([
    { kind: "dependency", from: "ash archive", to: "lark field notebook" },
  ]);
});

test("pair parsing defers compound and unnamed requests to existing scope resolution", () => {
  expect(
    parseRelationRequest("How do Anise, Cicely and Lovage relate?"),
  ).toBeUndefined();
  expect(
    parseRelationRequest("Where do their responsibilities overlap?"),
  ).toBeUndefined();
  expect(
    parseRelationRequest("Does Anise depend on Cicely via Lovage?"),
  ).toBeUndefined();
});

test("synthesis preserves exact source indices and presents a scoped contradiction honestly", () => {
  const relation = request("Does Prunus depend on Rowan?");
  const forward = "Prunus depends on Rowan.";
  const denial = "Rowan is independent of Prunus.";
  const result = synthesizeDirectRelation(relation, [
    { quote: "Prunus depends on Tansy.", temporalState: "current" },
    { quote: forward, temporalState: "current" },
    { quote: "Prunus does not depend on Rowan.", temporalState: "superseded" },
    { quote: denial, temporalState: "current" },
  ]);
  expect(result).toMatchObject({
    partial: true,
    facets: [
      { citations: [2], supported: true },
      { citations: [4], supported: true },
      { citations: [], supported: false },
    ],
  });
  expect(result?.answer).toContain(`“${forward}” [2]`);
  expect(result?.answer).toContain(`“${denial}” [4]`);
  expect(result?.answer).not.toContain("Tansy");
});

test("does not infer a contradiction between one deliverable and a broad independence claim", () => {
  const result = synthesizeDirectRelation(
    request("What is the relationship between Prunus and Rowan?"),
    [
      {
        quote: "Prunus launch requires Rowan documentation.",
        temporalState: "current",
      },
      { quote: "Rowan is independent of Prunus.", temporalState: "current" },
    ],
  );
  expect(result?.partial).toBe(false);
  expect(result?.facets.map((part) => part.citations)).toEqual([[1], [2]]);
});

test("sequence evidence alone does not resolve a dependency question", () => {
  const relation = request("Does Prunus depend on Rowan?");
  const result = synthesizeDirectRelation(relation, [
    {
      quote: "Prunus launch follows delivery of the Rowan report.",
      temporalState: "current",
    },
  ]);
  expect(result).toMatchObject({
    partial: true,
    facets: [{ citations: [1], supported: true }, { supported: false }],
  });
});

test("withdrawn or historical assertions do not provide a current dependency", () => {
  const relation = request("Does Quail depend on Huron?");
  expect(
    matchRelationPassage(
      relation,
      "Quail depends on Huron. This is no longer true.",
    ),
  ).toEqual([]);
  expect(
    synthesizeDirectRelation(relation, [
      {
        quote: "Quail depends on Huron.",
        temporalState: "historical",
      },
    ])?.partial,
  ).toBe(true);
});

test("a one-way denial leaves a symmetric independence question open", () => {
  const relation = request("Are Quail and Huron independent?");
  expect(
    synthesizeDirectRelation(relation, [
      {
        quote: "Huron does not depend on Quail.",
        temporalState: "current",
      },
    ])?.partial,
  ).toBe(true);
});

test.each([
  "Cress requires a signed CSV export from Pine Circuit.",
  "Cress needs the final release checklist from Pine Circuit.",
  "Cress relies on Pine Circuit for periodic reconciliation.",
  "Pine Circuit's signed export gates the Cress launch.",
])(
  "grounds scoped dependencies without promoting the project-level inference in %s",
  (quote) => {
    const relation = request("What does Cress need from Pine Circuit?");
    expect(matchRelationPassage(relation, quote)).toEqual([
      expect.objectContaining({
        kind: "dependency",
        exactEndpoints: false,
        from: "cress",
        to: "pine circuit",
      }),
    ]);
    const result = synthesizeDirectRelation(relation, [
      { quote, temporalState: "current" },
      {
        quote: "Cress is independent of Pine Circuit.",
        temporalState: "current",
      },
    ]);
    expect(result?.answer).toContain("Scoped dependency evidence");
    expect(result?.partial).toBe(false);
  },
);

test.each([
  "Pine Circuit requires a signed CSV export from Cress.",
  "Cress requires a signed CSV export from Pine Circuit North.",
  "Cress requires a signed CSV export from Pine Circuit Archive.",
  "Cress needs a signed export from Pine Circuit if the deal is approved.",
  "Pine Circuit requires Cress for migration.",
  "Cress relies on Pine Circuit for guidance, but the agreement is tentative.",
])(
  "declines wrong-direction, wrong-entity and conditional deliverables in %s",
  (quote) => {
    expect(
      matchRelationPassage(
        request("How does Cress rely on Pine Circuit?"),
        quote,
      ),
    ).toEqual([]);
  },
);

test("screens a persisted dependency for direction and exact project endpoints", () => {
  const edge = {
    type: "dependency",
    grounded: true,
    direction: "from_to",
    status: "suggested",
    provenance: "explicit",
    fromMemoryId: "consumer",
    toMemoryId: "supplier",
  } as MemoryConnection;
  const consumer = {
    captureId: "note-consumer",
    subject: "Cress",
    quote: "Cress relies on Pine Circuit.",
    temporalState: "current",
  } as MemoryEvidence;
  const supplier = {
    captureId: "note-supplier",
    subject: "Pine Circuit",
    quote: "Pine Circuit gates Cress.",
    temporalState: "current",
  } as MemoryEvidence;
  const sources = new Map([
    ["consumer", consumer],
    ["supplier", supplier],
  ]);
  expect(supportsRecallLink(edge, sources)).toBe(true);
  expect(supportsRecallLink({ ...edge, status: "rejected" }, sources)).toBe(
    false,
  );
  expect(
    supportsRecallLink(
      { ...edge, type: "potential_conflict", grounded: undefined },
      sources,
    ),
  ).toBe(false);
  expect(
    supportsRecallLink(
      {
        ...edge,
        type: "shared_project",
        provenance: "inferred",
        status: "accepted",
      },
      sources,
    ),
  ).toBe(true);
  sources.set("supplier", {
    ...supplier,
    quote: "Pine Circuit relies on Cress.",
  });
  expect(supportsRecallLink(edge, sources)).toBe(false);
  sources.set("supplier", {
    ...supplier,
    quote: "Pine Circuit's export gates the Cress launch.",
  });
  expect(supportsRecallLink(edge, sources)).toBe(false);
});
