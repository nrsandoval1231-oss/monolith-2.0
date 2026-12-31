import { expect, test } from "vitest";
import { read, type Feature } from "./ledger";

const enabled: Feature[] = [
  "values",
  "calendar",
  "totals",
  "composition",
  "changes",
];
const notes = [
  "You: I spent $0.10 on film on 2024-02-28.",
  "ChatGPT: On 2024-03-05, I spent $27 on film.",
  "You: On 2024-03-01, I paid $0.20 for film.",
  "You: I spent $0.10 on film on 2024-02-28.",
].map((text, id) => ({ id, text, day: "2025-01-01" }));
test("events use explicit dates, exact cents and every operand once", () => {
  const r = read("What was my overall spending on film?", notes, enabled);
  expect(r.answer).toBe("$0.30");
  expect(r.citations.map((c) => c.quote)).toEqual([
    notes[0].text,
    notes[2].text,
  ]);
  expect(
    read(
      "How many days between my first and last payments for film?",
      notes,
      enabled,
    ).answer,
  ).toBe("2");
});
test("reject conflicting daily totals and impossible dates", () => {
  for (const text of [
    "You: On 2024-03-01, I paid $0.30 for film.",
    "You: On 2024-02-30, I paid $1 for film.",
  ]) {
    expect(
      read(
        "How much did I spend in total on film?",
        [...notes, { id: 4, text, day: "2024-03-03" }],
        enabled,
      ),
    ).toEqual({ answer: null, citations: [] });
  }
});
test("relocation normalization never changes the cited text", () => {
  const text = "You: Orion relocated to London.";
  const r = read(
    "Where is Orion held?",
    [{ id: 1, text, day: "2025-01-02" }],
    enabled,
  );
  expect(r.answer).toBe("London");
  expect(r.citations[0].quote).toBe(text);
});
