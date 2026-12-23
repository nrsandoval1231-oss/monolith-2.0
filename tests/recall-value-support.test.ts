import { expect, test } from "vitest";
import {
  matchesValueClaim,
  recallValueIntent,
} from "../packages/db/src/recall-value-support";

function supports(
  question: string,
  quote: string,
  entities: string[] = [],
): boolean {
  const intent = recallValueIntent(question);
  if (!intent) throw new Error(`No value intent: ${question}`);
  return matchesValueClaim(intent, quote, [], entities);
}

test.each([
  "Lantern approved the Padstone operating budget at $1,200.",
  "I estimated the Padstone budget at USD 1,200. The estimate is only provisional.",
  "The budget for Padstone is €1,200.",
  "Padstone budget: 1200.",
  "Padstone budget for its work is $125.",
  "Freya reports the Padstone budget is 400 dollars. This is her estimate, not a confirmed budget.",
])("accepts a sourced amount and retains its qualifiers: %s", (quote) => {
  expect(supports("What is the confirmed Padstone budget?", quote)).toBe(true);
});

test.each([
  "Padstone needs a budget review before the launch.",
  "Padstone tracks the Holloway budget of $950.",
  "Padstone discussed its upcoming budget. Holloway approved its budget at $950.",
  "Padstone budget for 2027 has to be approved.",
  "The previously approved Padstone budget of $900 was withdrawn.",
  "Was the Padstone budget $900?",
])(
  "a mentioned or withdrawn budget cannot supply a current amount: %s",
  (quote) => {
    expect(
      supports("What is Padstone’s budget?", quote, ["Padstone", "Holloway"]),
    ).toBe(false);
  },
);

test("a payment amount must cover the requested expense", () => {
  expect(
    supports(
      "How much did Padstone pay for signage?",
      "Padstone paid $690 for signage.",
    ),
  ).toBe(true);
  expect(
    supports(
      "How much did Padstone pay for signage?",
      "Padstone paid $690 for storage. The signs were ordered separately.",
    ),
  ).toBe(false);
  expect(
    supports(
      "What was the price of the trial?",
      "The trial was free of charge.",
    ),
  ).toBe(true);
});

test.each([
  "Velvet Ridge acquired Monument Bridge.",
  "Velvet Ridge purchased Monument Bridge for $3 million.",
  "Monument Bridge was acquired by Velvet Ridge in 2027.",
  "Monument Bridge was bought by Velvet Ridge on May 6, 2027.",
])(
  "finds the explicitly identified acquiring company in either voice: %s",
  (quote) => {
    expect(supports("Which company acquired Monument Bridge?", quote)).toBe(
      true,
    );
  },
);

test.each([
  "Monument Bridge launched a new company wiki.",
  "Monument Bridge acquired Velvet Ridge.",
  "Velvet Ridge did not acquire Monument Bridge.",
  "Velvet Ridge was rumored to have acquired Monument Bridge.",
  "Velvet Ridge acquired Monument Bridge South.",
  "Someone purchased Monument Bridge.",
  "Velvet Ridge acquired Monument Bridge, but the acquisition was canceled.",
  "Velvet Ridge acquired Monument Bridge?",
])(
  "does not confuse an unrelated company, direction, or qualified acquisition: %s",
  (quote) => {
    expect(supports("Which company acquired Monument Bridge?", quote)).toBe(
      false,
    );
  },
);

test("distinguishes the acquired target, purchaser, and seller", () => {
  expect(
    supports(
      "Which company did Velvet Ridge acquire?",
      "Velvet Ridge acquired Monument Bridge.",
    ),
  ).toBe(true);
  expect(
    supports(
      "Which company did Velvet Ridge acquire?",
      "Monument Bridge acquired Velvet Ridge.",
    ),
  ).toBe(false);
  expect(
    supports("Who sold Monument Bridge?", "Velvet Ridge sold Monument Bridge."),
  ).toBe(true);
  expect(
    supports(
      "Who acquired Monument Bridge?",
      "Velvet Ridge sold Monument Bridge.",
    ),
  ).toBe(false);
  expect(
    recallValueIntent("Which team approves the renovation budget?"),
  ).toBeUndefined();
});

test.each([
  "If Velvet Ridge budget is $800, we can proceed.",
  "Velvet Ridge budget is $800. That was only a hypothetical.",
  "Velvet Ridge budget is $800. Finance revised that number but did not record the new one.",
])("does not use conditional or retracted amounts in %s", (quoted) => {
  expect(supports("What is the Velvet Ridge budget?", quoted)).toBe(false);
});
