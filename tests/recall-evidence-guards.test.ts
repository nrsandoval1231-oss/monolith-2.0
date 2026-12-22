import { expect, test } from "vitest";
import { recallEvidenceIntent } from "../packages/db/src/recall-intent";
import {
  directRoleObject,
  semanticRecallRanking,
} from "../packages/db/src/recall";
import {
  classifyNoteRelationship,
  isRelationshipPassageEligible,
} from "../packages/memory/src/note-relationships";

test("questions are not affirmative evidence of roles or identities", () => {
  const role = recallEvidenceIntent("Who independently verifies the build?");
  expect(role.filter?.("Does Wren independently verify the build?")).toBe(
    false,
  );
  expect(
    role.filter?.("Who verifies the build? Wren independently verifies it."),
  ).toBe(true);
  const person = recallEvidenceIntent("Which Lin owns the security audit?");
  expect(person.identitiesOf("Lin Park owns the security audit?")).toEqual([]);
  expect(
    person.identitiesOf(
      "Lin Park owns the security audit? Lin Chen owns the security audit.",
    ),
  ).toEqual(["Lin Chen"]);
});

test("counterfactual evidence must assert a matching condition", () => {
  const success = recallEvidenceIntent(
    "What if independent verification passes?",
  );
  const failure = recallEvidenceIntent(
    "What happens if independent verification fails?",
  );
  const stop = "If independent verification fails, the release must stop.";
  const go = "If independent verification passes, the release will proceed.";
  expect(success.consequence?.(stop)).toBe(false);
  expect(success.consequence?.(go)).toBe(true);
  expect(failure.consequence?.(stop)).toBe(true);
  expect(failure.consequence?.(go)).toBe(false);
  expect(
    failure.consequence?.(
      "If independent verification fails, the release must stop?",
    ),
  ).toBe(false);
  expect(
    recallEvidenceIntent(
      "What if independent verification does not fail?",
    ).consequence?.(stop),
  ).toBe(false);
});

test("semantic ranking cannot reward missing signals or depend on database order", () => {
  const candidate = (id: string, score: number, missing = false) => ({
    m: { id },
    row: { semantic_own: score, no_embedding: missing },
  });
  const entries = [
    candidate("b", 0.7),
    candidate("a", 0.7),
    candidate("c", 0.9),
    candidate("x", 0),
    candidate("y", 0, true),
  ];
  expect(semanticRecallRanking(entries)).toEqual(["c", "a", "b"]);
  expect(semanticRecallRanking(entries.reverse())).toEqual(["c", "a", "b"]);
});

test.each([
  [
    "Aster requires Beryl.",
    "Beryl isn’t required by Aster anymore.",
    "Beryl is a prerequisite for Aster.",
  ],
  [
    "Aster requires Beryl.",
    "Aster no longer requires Beryl.",
    "Beryl is a prerequisite for Aster.",
  ],
  [
    "Aster replaces Beryl.",
    "Aster no longer replaces Beryl.",
    "Beryl is replaced by Aster.",
  ],
  [
    "Aster supersedes Beryl.",
    "Aster doesn’t supersede Beryl.",
    "Beryl was superseded by Aster.",
  ],
])(
  "withdrawals prevent deterministic and remote support for %s",
  (original, withdrawal, counterpart) => {
    const evidence = (quote: string) => ({
      quote,
      kind: "project",
      entities: ["Aster", "Beryl"],
      collections: [],
      capturedAt: "2026-01-01",
    });
    const prior = evidence(original);
    const withdrawn = evidence(original + " " + withdrawal);
    const other = evidence(counterpart);
    expect(classifyNoteRelationship(prior, other)).toMatchObject({
      provenance: "explicit",
    });
    expect(isRelationshipPassageEligible(withdrawn.quote)).toBe(false);
    expect(classifyNoteRelationship(withdrawn, other)).toBeNull();
    expect(classifyNoteRelationship(other, withdrawn)).toBeNull();
  },
);

test("calendar May is evidence while modal may is not", () => {
  const who = recallEvidenceIntent("Who independently verifies maintenance?");
  expect(
    who.filter?.("Wren independently verifies maintenance every May."),
  ).toBe(true);
  expect(who.filter?.("Team 3 may independently verify maintenance.")).toBe(
    false,
  );
  expect(
    who.filter?.("Wren independently verifies maintenance on 3 May."),
  ).toBe(true);
  expect(
    who.filter?.("Wren may independently verify maintenance every May."),
  ).toBe(false);
  expect(
    recallEvidenceIntent("Which Lin owns the security audit?").identitiesOf(
      "Lin Park owns the security audit starting May 1.",
    ),
  ).toEqual(["Lin Park"]);
});

test.each([
  "unless cancelled",
  "if approved",
  "uncertain",
  "subject to approval",
])("trailing condition %s prevents a grounded role", (condition) => {
  const evidence = (quote: string, label: string) => ({
    quote,
    collections: [{ kind: "project", label }],
    capturedAt: "2026-01-01",
  });
  const first = evidence(
    "Alpha governs bridge inspections, " + condition + ".",
    "Alpha",
  );
  const second = evidence("Beta executes bridge inspections.", "Beta");
  expect(isRelationshipPassageEligible(first.quote)).toBe(false);
  expect(classifyNoteRelationship(first, second)).toBeNull();
});

test("a leader of a project's competitor does not lead the project", () => {
  expect(directRoleObject("it", "at")).toBe(true);
  expect(directRoleObject("them", "")).toBe(true);
  expect(directRoleObject("its", "competitor")).toBe(false);
  expect(directRoleObject("their", "competitor")).toBe(false);
  expect(directRoleObject("juniper", "s")).toBe(false);
});
