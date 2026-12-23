import { expect, test } from "vitest";
import type { MemoryConnection, MemoryEvidence } from "@monolith/contracts";
import {
  asksForIdentifierRecord,
  recallIdentifiers,
  identifierStatusClaims,
} from "../packages/db/src/recall-identifiers";
import { supportsPossessiveRole } from "../packages/db/src/recall-roles";
import { declaredAliases } from "../packages/db/src/recall-aliases";
import { findRelationshipPath } from "../packages/db/src/recall-graph-paths";

test("identifiers retain internal punctuation and do not match longer identifiers", () => {
  expect(recallIdentifiers("Find ＰＸ-521, PX-521A or px/521.")).toEqual([
    "px-521",
    "px-521a",
    "px/521",
  ]);
  expect(recallIdentifiers("2027-04-25, 03:25, 271.5 and office")).toEqual([]);
});

test("an adjacent definition can bind a role across a list of other entities", () => {
  expect(
    supportsPossessiveRole(
      "Quince Shelf is an inventory service, independent of Indigo and Heath. Its primary maintainer is Arun Silva.",
      ["Quince Shelf"],
      "maintains",
    ),
  ).toBe(true);
  expect(
    supportsPossessiveRole(
      "Quince Shelf is an inventory service, independent of Indigo and Heath. Its primary maintainer is Arun Silva.",
      ["Indigo"],
      "maintains",
    ),
  ).toBe(false);
});

test.each([
  "Its primary maintainer is to be selected.",
  "Its maintainer was Arun Silva.",
  "Its maintainer is unknown.",
  "Its maintainer is Arun Silva?",
  "The Indigo team also attended. Its maintainer is Arun Silva.",
])("does not infer a current role from %s", (claim) => {
  expect(
    supportsPossessiveRole(
      "Quince Shelf is an inventory service. " + claim,
      ["Quince Shelf"],
      "maintains",
    ),
  ).toBe(false);
});

function node(subject: string, quote: string) {
  return {
    id: subject,
    captureId: subject,
    subject,
    quote,
    temporalState: "current",
    attribution: "owner",
    spanStart: 0,
    spanEnd: [...quote].length,
  } as MemoryEvidence;
}

function dependency(
  from: MemoryEvidence,
  to: MemoryEvidence,
): MemoryConnection {
  return {
    id: from.id + ":" + to.id,
    fromMemoryId: from.id,
    toMemoryId: to.id,
    type: "dependency",
    grounded: true,
    status: "suggested",
    direction: "from_to",
    provenance: "explicit",
    confidence: 1,
    rationale: "Test assertion",
    evidence: [from, to].map((item) => ({
      captureId: item.captureId,
      memoryId: item.id,
      quote: item.quote,
      noteVersion: 0,
      spanStart: item.spanStart,
      spanEnd: item.spanEnd,
    })),
  };
}

test("a bounded dependency path needs attributable evidence for both hops", () => {
  const lhs = node("Alder Kiln", "Alder Kiln depends on Birch Press.");
  const middle = node(
    "Birch Press",
    "Alder Kiln depends on Birch Press. Birch Press depends on Conifer Yard.",
  );
  const rhs = node("Conifer Yard", "Birch Press depends on Conifer Yard.");
  const request = {
    left: "alder kiln",
    right: "conifer yard",
    scope: "dependency",
  } as const;
  const sources = [lhs, middle, rhs];
  const first = dependency(lhs, middle);
  const second = dependency(middle, rhs);
  const path = findRelationshipPath(request, sources, [first, second], 5);
  expect(path?.links).toEqual([first, second]);
  expect(path?.synthesis.facets.map(({ citations }) => citations)).toEqual([
    [1],
    [2],
    [3],
  ]);
  expect(
    findRelationshipPath(request, sources, [first, second], 2),
  ).toBeUndefined();
  expect(
    findRelationshipPath(
      request,
      sources,
      [first, { ...second, status: "rejected" }],
      5,
    ),
  ).toBeUndefined();
  expect(
    findRelationshipPath(
      { ...request, left: request.right, right: request.left },
      sources,
      [first, second],
      5,
    ),
  ).toBeUndefined();
});

test("the projection endpoints cannot stand in for different named assertions", () => {
  const src = node(
    "Alder Kiln",
    "Alder Kiln keeps the notes. Wren depends on Crow.",
  );
  const dst = node(
    "Conifer Yard",
    "Conifer Yard keeps the schedule. Wren depends on Crow.",
  );
  expect(
    findRelationshipPath(
      { left: "alder kiln", right: "conifer yard", scope: "dependency" },
      [src, dst],
      [dependency(src, dst)],
      5,
    ),
  ).toBeUndefined();
});

test("alternate names require an affirmative owner declaration and unambiguous target", () => {
  const source = {
    ...node(
      "Fox Run",
      "Fox Run (also known as Quartz Hall) collects incident reports.",
    ),
    entities: ["Fox Run", "Quartz Hall"],
  };
  const collision = {
    ...node("Maple Strand", "Maple Strand is also known as Quartz Hall."),
    entities: ["Maple Strand", "Quartz Hall"],
  };
  expect(declaredAliases([source])("Quartz Hall")).toBe("Fox Run");
  expect(
    declaredAliases([{ ...source, attribution: "third_party" }])("Quartz Hall"),
  ).toBeUndefined();
  expect(declaredAliases([source, collision])("Quartz Hall")).toBeUndefined();
});

test("record lookup and a specific identifier status require different evidence", () => {
  const ids = ["px-521"];
  const statesIdentifierStatus = (quote: string, references: string[]) =>
    identifierStatusClaims(quote, references).length > 0;
  expect(asksForIdentifierRecord("What did I record under PX-521?", ids)).toBe(
    true,
  );
  expect(
    asksForIdentifierRecord("What is the shipping cost of PX-521?", ids),
  ).toBe(false);
  expect(statesIdentifierStatus("PX-521 status: in progress.", ids)).toBe(true);
  expect(statesIdentifierStatus("PX-521A is in progress.", ids)).toBe(false);
  expect(statesIdentifierStatus("PX-521 is open-source.", ids)).toBe(false);
  expect(
    statesIdentifierStatus("PX-521 is closed. That was only a proposal.", ids),
  ).toBe(false);
  expect(
    statesIdentifierStatus("PX-521 references QM-52. QM-52 is closed.", ids),
  ).toBe(false);
});

test("an immediately retracted proposed alias cannot bind a current entity", () => {
  const proposal = {
    ...node(
      "Fox Run",
      "Fox Run is also known as Quartz Hall. That was only a proposed name.",
    ),
    entities: ["Fox Run", "Quartz Hall"],
  };
  expect(declaredAliases([proposal])("Quartz Hall")).toBeUndefined();
});
