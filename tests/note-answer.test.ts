import { expect, test } from "vitest";
import type { NoteAnswerInput } from "@monolith/contracts";
import {
  noteAnswerMessage,
  sentences,
  validateNoteAnswer,
} from "@monolith/memory";

const texts = (value: string) => sentences(value).map((s) => s.text);

test("sentences keep abbreviations, decimals, initials, times and list markers whole", () => {
  for (const whole of [
    "Use e.g. Brass fittings.",
    "Dr. Okafor signed.",
    "Ticket No. 4 is open.",
    "It costs approx. 40 dollars.",
    "J. R. Smith called.",
    "3 p.m. call with Ana.",
    "Meet at 3 p.m. Tuesday.",
    "The pipe is 3.5 inches.",
    "1. Buy 2.5 mm cable.",
  ])
    expect(texts(whole)).toEqual([whole]);
  expect(texts("The answer was no. We left at 3 p.m. Then it rained.")).toEqual(
    ["The answer was no.", "We left at 3 p.m.", "Then it rained."],
  );
  expect(texts("- milk\n- eggs! Call Sam? Yes.")).toEqual([
    "- milk",
    "- eggs!",
    "Call Sam?",
    "Yes.",
  ]);
});

test("offsets are code points and survive emoji, CRLF and very long lines", () => {
  for (const source of [
    "  🚀 Launch moved. 😀😀 New date: Friday.\r\n\r\n  Café — done.  ",
    "word ".repeat(1000),
    "x".repeat(2000),
  ]) {
    const points = Array.from(source);
    const spans = sentences(source);
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans) {
      expect(points.slice(span.start, span.end).join("")).toBe(span.text);
      expect(span.text).toBe(span.text.trim());
      expect(Array.from(span.text).length).toBeLessThanOrEqual(600);
    }
  }
});

/** One note saved on Thursday 2026-03-05, one a week later. */
const input = (question = "What happened?"): NoteAnswerInput => ({
  question,
  notes: [
    {
      savedAt: "2026-03-05T09:00:00.000Z",
      lines: [
        { n: 1, text: "Priya Raman approved the pump order PO-4471." },
        { n: 2, text: "It is 2 MW and costs $12,500, due tomorrow." },
        { n: 3, text: "The 3rd valve is not installed yet." },
        { n: 4, text: "We have two spares." },
      ],
    },
    {
      savedAt: "2026-03-12T09:00:00.000Z",
      lines: [
        { n: 5, text: "Marco will handle the north gate." },
        { n: 6, text: "The venue for the offsite is undecided." },
      ],
    },
  ],
});
const check = (text: string, cites: number[], question?: string) =>
  validateNoteAnswer(
    {
      claims: [{ text, cites }],
      missing: [],
      disposition: "answered",
    },
    input(question),
  ).claims.length;

test("the message groups numbered sentences under the saved date and weekday", () => {
  const message = noteAnswerMessage({
    ...input(),
    context: "Which pump?",
    notes: [
      {
        savedAt: "2026-03-05T09:00:00.000Z",
        lines: [{ n: 1, text: "Old.", label: "marked outdated by owner" }],
      },
    ],
  });
  expect(message).toBe(
    "NOTES\n\n## Note saved 2026-03-05 (Thursday)\n[1] (marked outdated by owner) Old.\n\nPREVIOUS QUESTION: Which pump?\n\nQUESTION: What happened?",
  );
});

test("supported claims survive formatting differences and derived dates", () => {
  for (const [text, cites] of [
    ["Priya Raman approved order PO-4471.", [1]],
    ["The order is 2MW and costs $12500.", [2]],
    ["The order is due on March 6.", [2]],
    ["The order is due Friday, 2026-03-06.", [2]],
    ["The third valve has not been installed.", [3]],
    ["The 3 valve is not installed.", [3]],
    ["There are 2 spares.", [4]],
    // A name from another sentence of the same cited note.
    ["Priya has two spares.", [4]],
    ["The note was saved on March 5, 2026 and records spares.", [4]],
    ["Approval was given for the pump order.", [1]],
  ] as Array<[string, number[]]>)
    expect(check(text, cites), text).toBe(1);
  expect(check("Zed is the owner.", [1], "Is Zed the owner?")).toBe(1);
});

test("unsupported numbers, names, identifiers, dates and negations are dropped", () => {
  for (const [text, cites] of [
    ["Priya Raman approved order PO-4417.", [1]],
    ["The order costs $13,500.", [2]],
    ["The order is 7 MW.", [2]],
    ["Marco approved the pump order.", [1]],
    ["Marco is the approver.", [1]],
    ["Sofia approved the pump order.", [1]],
    ["Priya Nolan approved the pump order.", [1]],
    ["The order is due on April 9.", [2]],
    ["The order is due Monday.", [2]],
    ["There are five spares.", [4]],
    ["Priya did not approve the pump order.", [1]],
    ["Who approved it?", [1]],
    ["Cites nothing real.", [99]],
  ] as Array<[string, number[]]>)
    expect(check(text, cites), text).toBe(0);
});

test("reply shape is strict and claims are bounded and deduplicated", () => {
  for (const bad of [
    null,
    {},
    { claims: [], missing: [], disposition: "maybe" },
    { claims: [], missing: [1], disposition: "unknown" },
    { claims: [{ text: "x" }], missing: [], disposition: "answered" },
    { claims: [], missing: [], disposition: "unknown", extra: 1 },
  ])
    expect(() => validateNoteAnswer(bad, input())).toThrow(
      "invalid_note_answer",
    );
  const claim = { text: "We have two spares.", cites: [4, 4, 99] };
  const long = {
    n: 0,
    lines: Array.from({ length: 9 }, (_, i) => i + 1),
  };
  expect(
    validateNoteAnswer(
      { claims: [claim, claim], missing: ["x"], disposition: "answered" },
      input(),
    ),
  ).toEqual({
    claims: [{ text: claim.text, lines: [4] }],
    missing: [],
    disposition: "answered",
  });
  const nine = input();
  nine.notes[0]!.lines = long.lines.map((n) => ({ n, text: "Spare." }));
  expect(
    validateNoteAnswer(
      {
        claims: [{ text: "Spare.", cites: long.lines }],
        missing: [],
        disposition: "answered",
      },
      nine,
    ).claims,
  ).toEqual([]);
  const many = Array.from({ length: 20 }, (_, i) => ({
    text: `We have two spares${" indeed".repeat(i)}.`,
    cites: [4],
  }));
  expect(
    validateNoteAnswer(
      { claims: many, missing: [], disposition: "answered" },
      input(),
    ).claims,
  ).toHaveLength(12);
});

test("unknown abstains unless a claim records that the matter is undecided", () => {
  const reply = (text: string, cites: number[]) =>
    validateNoteAnswer(
      {
        claims: [{ text, cites }],
        missing: ["a".repeat(300), "b", "c", "d", "e"],
        disposition: "unknown",
      },
      input(),
    );
  expect(reply("We have two spares.", [4])).toMatchObject({
    claims: [],
    disposition: "unknown",
  });
  const undecided = reply("The venue for the offsite is undecided.", [6]);
  expect(undecided.disposition).toBe("partial");
  expect(undecided.claims).toHaveLength(1);
  expect(undecided.missing).toHaveLength(4);
  expect(undecided.missing[0]).toHaveLength(200);
  // Everything dropped is a full abstention whatever the model said.
  expect(
    validateNoteAnswer(
      {
        claims: [{ text: "Marco left.", cites: [1] }],
        missing: [],
        disposition: "conflict",
      },
      input(),
    ),
  ).toEqual({ claims: [], missing: [], disposition: "unknown" });
});
