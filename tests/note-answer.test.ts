import { expect, test } from "vitest";
import type { NoteAnswerInput } from "@monolith/contracts";
import {
  noteAnswerMessage,
  sentences,
  validateNoteAnswer,
  validateSearchPlan,
  noteSelectionSchema,
  validateNoteSelection,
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
      claims: [{ text, cites, calc: "" }],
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
  const claim = { text: "We have two spares.", cites: [4, 4, 99], calc: "" };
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
        claims: [{ text: "Spare.", cites: long.lines, calc: "" }],
        missing: [],
        disposition: "answered",
      },
      nine,
    ).claims,
  ).toEqual([]);
  const many = Array.from({ length: 20 }, (_, i) => ({
    text: `We have two spares${" indeed".repeat(i)}.`,
    cites: [4],
    calc: "",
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
        claims: [{ text, cites, calc: "" }],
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
        claims: [{ text: "Marco left.", cites: [1], calc: "" }],
        missing: [],
        disposition: "conflict",
      },
      input(),
    ),
  ).toEqual({ claims: [], missing: [], disposition: "unknown" });
});

/** One note per sentence, all saved on Thursday 2026-03-05; the claim cites every one. */
function kept(
  claim: string,
  notes: string[],
  calc = "",
  question = "What about it?",
) {
  return validateNoteAnswer(
    {
      claims: [{ text: claim, cites: notes.map((_, i) => i + 1), calc }],
      missing: [],
      disposition: "answered",
    },
    {
      question,
      notes: [
        {
          savedAt: "2026-03-05T09:00:00.000Z",
          lines: notes.map((text, i) => ({ n: i + 1, text })),
        },
      ],
    },
  ).claims.length;
}

test("a computed number needs a correct calculation over grounded operands", () => {
  const meter = ["The meter read 14200 today.", "It read 11340 in January."];
  const used = "You used 2860 units.";
  expect(kept(used, meter, "14200 - 11340 = 2860")).toBe(1);
  expect(kept(used, meter)).toBe(0);
  expect(kept("You used 2900 units.", meter, "14200 - 11340 = 2900")).toBe(0);
  // A correct sum over a number no note has supports nothing.
  expect(kept(used, meter, "14200 - 11340 = 2860; 9999 + 1 = 10000")).toBe(1);
  expect(kept("You used 5000 units.", meter, "14200 - 9200 = 5000")).toBe(0);
  // Unit constants need no source; a calculation of constants alone proves nothing.
  expect(
    kept("That is 48 hours.", ["The repair takes 2 days."], "2 * 24 = 48"),
  ).toBe(1);
  expect(kept("It takes 1440 minutes.", meter, "60 * 24 = 1440")).toBe(0);
  // Chains and ordinary rounding.
  expect(
    kept(
      "Each of the three pays 33.33 dollars.",
      ["Dinner was 100 dollars for three of us."],
      "100 / 3 = 33.33",
    ),
  ).toBe(1);
  expect(
    kept(
      "Annual cost is 1200 dollars, 1296 with tax.",
      ["Rent is 100 a month.", "Tax is 8%."],
      "100 * 12 = 1200, 1200 + 8% = 1296",
    ),
  ).toBe(1);
  expect(
    kept("You are at 25%.", ["20 of 80 boxes packed."], "20 / 80 = 25%"),
  ).toBe(1);
});

test("times, mixed fractions and date differences are checked", () => {
  const shift = ["I left at 11:35 am.", "I got back at 3 p.m."];
  expect(
    kept("You were out for 3 hours 25 minutes.", shift, "15:00 - 11:35 = 3:25"),
  ).toBe(1);
  expect(kept("You were out 3:25.", shift, "3:00 pm - 11:35 am = 3h 25m")).toBe(
    1,
  );
  expect(kept("You were out 4:25.", shift, "15:00 - 11:35 = 4:25")).toBe(0);
  const fit = ["The shelf is 68 inches.", "The alcove is 66 3/4 inches."];
  expect(kept("It will not fit: it needs 68 against 66 3/4 inches.", fit)).toBe(
    1,
  );
  expect(kept("It is 1 1/4 inches too wide.", fit, "68 - 66 3/4 = 1 1/4")).toBe(
    1,
  );
  expect(kept("It is 2 1/4 inches too wide.", fit, "68 - 66 3/4 = 2 1/4")).toBe(
    0,
  );
  const dates = ["The permit was filed March 2.", "It was issued March 14."];
  expect(kept("It took 12 days.", dates)).toBe(1);
  expect(kept("It took 13 days.", dates)).toBe(0);
});

test("calculation text is never executed and cannot smuggle numbers in", () => {
  const notes = ["The count is 7."];
  for (const calc of [
    "process.exit(1) = 999",
    "constructor.constructor('return 999')() = 999",
    "7 ** 999 = 999",
    "7e2 = 999",
    "7 / 0 = 999",
    "7 = 999",
    "999 = 999",
    "7 + 0x3e0 = 999",
    "(".repeat(5000) + "7" + ")".repeat(5000) + " = 999",
    "-".repeat(150) + "7 = 999",
    "7 + 992 = 999",
    "__proto__ = 999",
  ])
    expect(kept("The total is 999.", notes, calc), calc.slice(0, 40)).toBe(0);
});

test("statements that the notes lack something are removed; real negatives stay", () => {
  const notes = [
    "She has no known allergies.",
    "The lease was never signed.",
    "The kickoff is in May.",
  ];
  for (const absent of [
    "The duration is not specified.",
    "There is no record of the kickoff duration.",
    "The notes do not say how long the kickoff lasts.",
    "Your notes don't mention a venue for the kickoff.",
    "No duration is recorded for the kickoff.",
    "The kickoff venue hasn't been mentioned.",
  ])
    expect(kept(absent, notes), absent).toBe(0);
  expect(kept("She has no allergies.", notes)).toBe(1);
  expect(kept("The lease was never signed.", notes)).toBe(1);
});

test("a negative needs a cited negative about the same thing", () => {
  const notes = [
    "The pump order was approved.",
    "The gate inspection did not happen.",
  ];
  // Another sentence's "not" no longer licenses this.
  expect(kept("The pump order was not approved.", notes)).toBe(0);
  expect(kept("The gate inspection did not happen.", notes)).toBe(1);
  expect(kept("The gate was not inspected.", notes)).toBe(1);
});

test("planner output is bounded untrusted text", () => {
  expect(
    validateSearchPlan({
      queries: ["  a\n\u0000 b ", "x".repeat(900), 7, "a b", "c", "d"],
    }),
  ).toEqual(["a b", "x".repeat(160), "c"]);
  for (const bad of [null, "q", {}, { queries: "all" }, { queries: [] }])
    expect(validateSearchPlan(bad)).toEqual([]);
});

test("annotations reach the model only, ground their dates, and lose their braces", () => {
  const notes: NoteAnswerInput = {
    question: "When is it?",
    notes: [
      {
        savedAt: "2026-03-05T09:00:00.000Z",
        lines: [
          { n: 1, text: "The review is Friday." },
          { n: 2, text: "Fix: tomorrow.", label: "owner correction" },
        ],
      },
    ],
  };
  const message = noteAnswerMessage(notes);
  expect(message).toContain(
    "[1] The review is Friday. {Friday: before = Fri Feb 27, 2026, after = Fri Mar 6, 2026}",
  );
  expect(message).toContain("[2] (owner correction) Fix: tomorrow.\n");
  const reply = (text: string) =>
    validateNoteAnswer(
      {
        claims: [{ text, cites: [1], calc: "" }],
        missing: [],
        disposition: "answered",
      },
      notes,
    ).claims.map((claim) => claim.text);
  expect(reply("The review is on Friday, March 6.")).toHaveLength(1);
  expect(reply("The review is on the 6th.")).toHaveLength(1);
  expect(reply("The review is on March 20.")).toEqual([]);
  expect(reply("The review is Friday {Friday = Fri Mar 6, 2026}.")).toEqual([
    "The review is Friday (Fri Mar 6, 2026).",
  ]);
  expect(reply("The review is {Friday}.")).toEqual(["The review is (Friday)."]);
});

test("identifiers joined differently from the cited text are dropped, and only those", () => {
  const listed = [
    "TG-4417 = CX9-208841 and TG-4471 = CX9-208814.",
    "Both arrived.",
  ];
  expect(kept("TG-4417 is CX9-208841.", listed)).toBe(1);
  expect(kept("TG-4417 is CX9-208814.", listed)).toBe(0);
  expect(kept("The serial of TG-4471 is CX9-208814.", listed)).toBe(1);
  expect(kept("TG-4417 is CX9-208841 and TG-4471 is CX9-208814.", listed)).toBe(
    1,
  );
  expect(kept("TG-4417 and TG-4471 both arrived.", listed)).toBe(1);
  const table = ["TG-4417, CX9-208841", "TG-4471, CX9-208814"];
  expect(kept("TG-4471 is CX9-208814.", table)).toBe(1);
  expect(kept("TG-4471 is CX9-208841.", table)).toBe(0);
  for (const unsure of [
    "TG-4417 and TG-4471 are CX9-208841 and CX9-208814 respectively.",
    "Tags TG-4417, TG-4471 map to CX9-208841, CX9-208814.",
    "TG-4417 then TG-4471, serials CX9-208841 then CX9-208814.",
  ])
    expect(kept("TG-4471 is CX9-208814.", [unsure]), unsure).toBe(1);
  expect(
    kept("Order 884120 is invoice 991377.", [
      "Order 884120 = invoice 991300 and order 884999 = invoice 991377.",
    ]),
  ).toBe(1);
  expect(
    kept("Order PO-884120 is invoice INV-991377.", [
      "PO-884120 = INV-991300; PO-884999 = INV-991377.",
    ]),
  ).toBe(0);
});

test("a cancellation answers a did-not-happen claim about the same subject", () => {
  const notes = ["The meeting was cancelled."];
  expect(kept("The meeting was not held.", notes)).toBe(1);
  expect(kept("The launch was not held.", notes)).toBe(0);
  expect(kept("The meeting was not cancelled.", notes)).toBe(1);
});

test("every note needs a verdict", () => {
  expect(noteSelectionSchema(2).required).toEqual(["note1", "note2"]);
  expect(validateNoteSelection({ note1: "maybe", note2: "no" }, 2)).toEqual([
    true,
    false,
  ]);
  for (const bad of [
    null,
    [],
    {},
    { note1: "yes" },
    { note1: "yes", note2: "perhaps" },
    { note1: "yes", note3: "no" },
    { note1: "yes", note2: "no", note3: "no" },
  ])
    expect(validateNoteSelection(bad, 2)).toBeNull();
});
