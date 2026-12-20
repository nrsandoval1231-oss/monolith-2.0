import { expect, test } from "vitest";
import { recallEvidenceIntent } from "../packages/db/src/recall-intent";

test("independent verification requires an assertion of independent review", () => {
  const { filter } = recallEvidenceIntent(
    "Name the team that reviews maintenance evidence outside the installation group.",
  );
  expect(filter?.("Wren independently audits completed maintenance.")).toBe(
    true,
  );
  expect(filter?.("Dove preserves reviews and maintenance evidence.")).toBe(
    false,
  );
  expect(filter?.("Dove does not independently audit maintenance.")).toBe(
    false,
  );
});

test("execution and uncertainty queries reject lexical decoys", () => {
  const execution = recallEvidenceIntent(
    "Which group carries out authorized maintenance assignments?",
  );
  expect(execution.filter?.("Wren implements the authorized repairs.")).toBe(
    true,
  );
  expect(
    execution.filter?.("Dove independently reviews completed repairs."),
  ).toBe(false);
  const uncertainty = recallEvidenceIntent("Which duties remain unassigned?");
  expect(
    uncertainty.filter?.("Responsibility for weekly repairs is still unclear."),
  ).toBe(true);
  expect(
    uncertainty.filter?.("It remains unclear who attended the meeting."),
  ).toBe(false);
});

test("a counterfactual can cite a known role without asserting a consequence", () => {
  const intent = recallEvidenceIntent(
    "What would happen if independent verification failed?",
  );
  const role = "Wren independently verifies maintenance records.";
  expect(intent.filter?.(role)).toBe(true);
  expect(intent.consequence?.(role)).toBe(false);
  expect(
    intent.consequence?.(
      "If independent verification fails, we cannot predict the outcome.",
    ),
  ).toBe(false);
  expect(
    intent.consequence?.(
      "If independent verification fails, then perhaps the release is delayed.",
    ),
  ).toBe(false);
  expect(
    intent.consequence?.(
      "If independent verification fails, the release must stop.",
    ),
  ).toBe(true);
});

test("a first-name role request requires a full identity asserting that role", () => {
  const intent = recallEvidenceIntent("Which Lin owns the security audit?");
  expect(intent.identitiesOf("Lin Park owns the security audit.")).toEqual([
    "Lin Park",
  ]);
  expect(
    intent.identitiesOf("The security audit mentions Lin and ownership."),
  ).toEqual([]);
  expect(
    intent.identitiesOf("Lin Park does not own the security audit."),
  ).toEqual([]);
  expect(
    intent.identitiesOf(
      "Lin Park owns the security audit. Lin Chen owns the security audit.",
    ),
  ).toEqual(["Lin Park", "Lin Chen"]);
  expect(
    intent.identitiesOf(
      "Lin Park owns the server inventory. The security audit starts Tuesday.",
      (clause) => /security audit/u.test(clause),
    ),
  ).toEqual([]);
  expect(intent.roleObject).toBe(" the security audit?");
});
