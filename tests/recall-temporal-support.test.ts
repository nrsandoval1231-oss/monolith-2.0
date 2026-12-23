import { expect, test } from "vitest";
import {
  findExplicitDateReplacement,
  findPriorChangeEvidence,
  supportsDatedTopic,
} from "../packages/db/src/recall-temporal-support";

const termInClause = (term: string, clause: string) =>
  clause
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.some((word) => word === term || word === `${term}s`) ?? false;
const dated = (clause: string) => /\b(?:2027-01-\d+|July \d+)\b/iu.test(clause);

test("a date must appear with the full requested event in one assertion", () => {
  const topics = ["latest", "release", "review", "date"];
  expect(
    supportsDatedTopic(
      "We need another release review. The launch stays July 10, 2027.",
      topics,
      termInClause,
      dated,
    ),
  ).toBe(false);
  expect(
    supportsDatedTopic(
      "Review the training materials by July 10; release approval is open.",
      topics,
      termInClause,
      dated,
    ),
  ).toBe(false);
  expect(
    supportsDatedTopic(
      "The release review is scheduled for July 11, 2027 instead of July 10.",
      topics,
      termInClause,
      dated,
    ),
  ).toBe(true);
  expect(
    supportsDatedTopic(
      "Can we put the release review on July 11?",
      topics,
      termInClause,
      dated,
    ),
  ).toBe(false);
});

test("transition words do not hide an event date or its earlier plan", () => {
  const topics = ["launch", "moved"];
  for (const quote of [
    "The launch was initially planned for 2027-01-12.",
    "The onboarding sequence was revised. The launch moved to 2027-01-19.",
  ])
    expect(supportsDatedTopic(quote, topics, termInClause, dated)).toBe(true);
});

test("subject scope is checked on the dated assertion and its immediate antecedent", () => {
  const scope = (clause: string, prior: string | undefined) =>
    /\bTamarack\b/u.test(clause) ||
    (clause.startsWith("The launch") &&
      /^Tamarack established\b/u.test(prior ?? ""));
  expect(
    supportsDatedTopic(
      "Tamarack reports to Ash. The launch for Ash is July 10, 2027.",
      ["launch"],
      termInClause,
      dated,
      { assertScope: scope },
    ),
  ).toBe(false);
  expect(
    supportsDatedTopic(
      "Tamarack established the launch plan. The launch stays July 10, 2027.",
      ["launch"],
      termInClause,
      dated,
      { assertScope: scope },
    ),
  ).toBe(true);
});

test("a withdrawn scheduled date cannot supply a current date", () => {
  for (const quote of [
    "Tamarack launch is no longer scheduled for July 10, 2027.",
    "Tamarack launch on July 10, 2027 was canceled.",
  ]) {
    expect(supportsDatedTopic(quote, ["launch"], termInClause, dated)).toBe(
      false,
    );
    expect(
      supportsDatedTopic(quote, ["launch"], termInClause, dated, {
        allowWithdrawn: true,
      }),
    ).toBe(true);
  }
});

const passage = (
  captureId: string,
  quote: string,
  capturedAt = "2027-01-10",
) => ({
  captureId,
  quote,
  capturedAt,
  entities: ["Tamarack"],
  attribution: "owner" as const,
  temporalState: "current" as const,
});
const prior = passage(
  "old",
  "Tamarack initially planned 14 guests for the open house.",
);
const rationale = passage(
  "reason",
  "Tamarack revised decision: invite five guests instead of fourteen because the room is smaller.",
  "2027-01-15",
);

const followup = {
  question: "Why?",
  priorQuestion: "How did the Tamarack guest count change?",
  entities: ["Tamarack"],
  facetTerms: ["guest", "count", "change"],
  termInClause,
  rationale: [rationale],
  eligible: [prior, rationale],
};

test("a rationale can cite the earlier exact value from a separate eligible note", () => {
  expect(findPriorChangeEvidence(followup)).toBe(prior);
  const original = passage(
    "initial",
    "Tamarack guest count was originally set at fourteen.",
  );
  const reason = passage(
    "change",
    "Tamarack guest count changed from 14 to 5 due to room capacity.",
    "2027-01-15",
  );
  expect(
    findPriorChangeEvidence({
      ...followup,
      rationale: [reason],
      eligible: [original, reason],
    }),
  ).toBe(original);
});

test.each([
  "Tamarack planned eight guests on July 14.",
  "Tamarack planned 14 staff and eight guests.",
  "Tamarack planned up to 14 guests.",
  "Tamarack invited 14 guests even if no budget was approved.",
  "Tamarack tracked the event. Northwood initially planned 14 guests.",
  "Tamarack guest count was planned for room 14.",
  "Tamarack initially planned 14 guests?",
])("an incompatible passage cannot be prior evidence: %s", (quote) => {
  expect(
    findPriorChangeEvidence({
      ...followup,
      eligible: [passage("decoy", quote), rationale],
    }),
  ).toBeUndefined();
});

test.each([
  "Tamarack revised decision: invite five guests instead of fourteen. Staff changed shifts because of traffic.",
  "Tamarack ordered five radios instead of fourteen for guests because the room is smaller.",
  "Tamarack discussed guests and then ordered five radios instead of fourteen because of costs.",
  "Tamarack could invite five guests instead of fourteen because the room is smaller.",
  "Tamarack guest count changed from fourteen hundred to five due to room capacity.",
])(
  "a causal transition must explicitly concern the counted facet: %s",
  (quote) => {
    expect(
      findPriorChangeEvidence({
        ...followup,
        rationale: [passage("decoy", quote, "2027-01-15")],
      }),
    ).toBeUndefined();
  },
);

test("independent questions and ambiguous prior plans receive no supplemental citation", () => {
  expect(
    findPriorChangeEvidence({
      ...followup,
      question: "Why was the printer moved?",
    }),
  ).toBeUndefined();
  expect(
    findPriorChangeEvidence({ ...followup, eligible: [rationale] }),
  ).toBeUndefined();
  expect(
    findPriorChangeEvidence({ ...followup, rationale: [] }),
  ).toBeUndefined();
  expect(
    findPriorChangeEvidence({
      ...followup,
      rationale: [rationale, { ...rationale, captureId: "other-change" }],
    }),
  ).toBeUndefined();
  expect(
    findPriorChangeEvidence({
      ...followup,
      eligible: [prior, { ...prior, captureId: "also-planned" }],
    }),
  ).toBeUndefined();
  expect(
    findPriorChangeEvidence({
      ...followup,
      eligible: [{ ...prior, capturedAt: "2027-01-17" }],
    }),
  ).toBeUndefined();
});

test("explicit date replacement can label one matching earlier absolute date", () => {
  const earlier = {
    id: "old-date",
    ...passage(
      "original-plan",
      "Tamarack release review was scheduled for 2027-07-10.",
    ),
  };
  const correction = {
    id: "new-date",
    ...passage(
      "updated-plan",
      "Correction to the Tamarack release review: July 11, 2027 replaces July 10, 2027.",
      "2027-01-15",
    ),
  };
  const inputs = {
    evidence: [earlier, correction],
    entities: ["Tamarack"],
    focusTerms: ["latest", "release", "review", "date"],
    termInClause,
  };
  expect(findExplicitDateReplacement(inputs)).toEqual({
    replacement: "new-date",
    superseded: "old-date",
    previousDate: "July 10, 2027",
    revisedDate: "July 11, 2027",
  });
  expect(
    findExplicitDateReplacement({
      ...inputs,
      evidence: [
        earlier,
        {
          ...correction,
          quote: correction.quote.replace("July 10, 2027", "July 10"),
        },
      ],
    }),
  ).toMatchObject({
    replacement: "new-date",
    superseded: undefined,
    previousDate: "July 10",
  });
});

test.each([
  "Tamarack training review was moved from July 10, 2027 to July 11, 2027.",
  "Tamarack release review is scheduled for July 11, 2027.",
  "Tamarack release review might be moved from July 10, 2027 to July 11, 2027.",
  "Tamarack release review is postponed. July 11, 2027 replaces July 10, 2027 for the training review.",
])(
  "does not use recency, an adjacent event or speculation as a confirmed change: %s",
  (quote) => {
    expect(
      findExplicitDateReplacement({
        evidence: [{ id: "proposed", ...passage("some-plan", quote) }],
        entities: ["Tamarack"],
        focusTerms: ["latest", "release", "review", "date"],
        termInClause,
      }),
    ).toBeUndefined();
  },
);
