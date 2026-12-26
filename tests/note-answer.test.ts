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
  // A name that only the question uses is not evidence.
  expect(check("Zed is the owner.", [1], "Is Zed the owner?")).toBe(0);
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
    dropped: 0,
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
  ).toEqual({ claims: [], missing: [], disposition: "unknown", dropped: 1 });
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
        savedDay: "2026-03-05",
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
  expect(noteSelectionSchema(2).required).toEqual(["1", "2"]);
  expect(validateNoteSelection({ "1": "m", "2": "n" }, 2)).toEqual([
    true,
    false,
  ]);
  for (const bad of [
    null,
    [],
    {},
    { "1": "y" },
    { "1": "y", "2": "yes" },
    { "1": "y", "3": "n" },
    { "1": "y", "2": "n", "3": "n" },
  ])
    expect(validateNoteSelection(bad, 2)).toBeNull();
});

/** Each row: the cited sentences, then the claim; all sentences are cited. */
const correct: Array<[string[], string]> = [
  [
    ["HOA voted down the fence variance 5-2."],
    "The HOA voted down the fence variance 5-2.",
  ],
  [
    ["HOA voted down the fence variance 5-2."],
    "The HOA did not approve the fence variance.",
  ],
  [["The call is at 3pm."], "The call is at 3:00 PM."],
  [["The call is at 3pm."], "The call is at 15:00."],
  [["The call is at 15:00."], "The call is at 3 PM."],
  [["The call is at 15:00."], "The call is at 3pm."],
  [["The call is at 3:00 PM."], "The call is at 15:00."],
  [["The train leaves at 9:30 a.m."], "The train leaves at 09:30."],
  [["Lunch is at noon."], "Lunch is at 12:00 PM."],
  [["The alarm rings at 7:15."], "The alarm rings at 7:15 AM."],
  [["The dose is 40 mg."], "Around 40 mg is the dose."],
  [["The fence needs 40 posts."], "Almost 40 posts are needed."],
  [["All six staff signed the form."], "Everyone on staff signed the form."],
  [["The fee is 200 dollars."], "Roughly 200 dollars is the fee."],
  [["We water it twice a week."], "You water it 2 times a week."],
  [["We water it two times a week."], "You water it twice a week."],
  [["We water it 2 times a week."], "You water it twice a week."],
  [["She called once."], "She called 1 time."],
  [["Order a dozen bolts."], "Order 12 bolts."],
  [["She has no known allergies."], "She has no known allergies."],
  [
    ["The lease doesn't state a deposit."],
    "The lease does not state a deposit.",
  ],
  [
    ["The report does not mention a leak."],
    "The report does not mention a leak.",
  ],
  [
    ["No duration is recorded for the kickoff."],
    "No duration is recorded for the kickoff.",
  ],
  [
    ["The wifi code is not listed in the welcome notes."],
    "The wifi code is not listed in the welcome notes.",
  ],
  [
    ["Marco is not coming; Julie will handle the north gate."],
    "Julie will handle the north gate.",
  ],
  [["Marco is not coming, so Julie takes the gate."], "Julie takes the gate."],
  [["Do not forget the pump is due Friday."], "The pump is due Friday."],
  [["Rent is due no later than the 5th."], "Rent is due on the 5th."],
  [["The crew will not start until Monday."], "The crew will start Monday."],
  [["We only have two spares."], "We have two spares."],
  [["The pump is not red. It is blue."], "The pump is blue."],
  [["The meeting was cancelled."], "The meeting was cancelled."],
  [["The meeting was cancelled."], "The meeting was not held."],
  [["The gate inspection did not happen."], "The gate was not inspected."],
  [
    ["The sofa is 84 inches. The wall is 80 inches."],
    "The 84 inch sofa will not fit the 80 inch wall.",
  ],
  [
    ["The bag weighs 25 kg. The limit is 23 kg."],
    "The bag is not under the limit: 25 kg against 23 kg.",
  ],
  [["Priya Raman approved the pump order PO-4471."], "Priya approved PO-4471."],
  [
    ["The Kestrel job was renamed Osprey.", "The Osprey load is 2.1 MW."],
    "The Kestrel job's load is 2.1 MW.",
  ],
  [["Kestrel's load is 2.1 MW."], "The load of Kestrel is 2.1 MW."],
  [["The invoice is $12,500."], "The invoice is 12500 dollars."],
  [["The invoice is 12.5k."], "The invoice is 12500."],
  [
    ["The permit was issued on March 14."],
    "The permit was issued on 14 March.",
  ],
  [["The valve on the 3rd floor leaks."], "The third floor valve leaks."],
  [["The tank holds 500 litres."], "The tank holds 500 litres of water."],
  [["Bring three chairs."], "Bring 3 chairs."],
  [["Sam said the roof may leak."], "Sam said the roof may leak."],
  [["The code for the shed is 4471."], "The shed code is 4471."],
];
const wrong: Array<[string[], string]> = [
  [
    ["HOA voted down the fence variance 5-2."],
    "The HOA approved the fence variance.",
  ],
  [["The call is at 3pm."], "The call is at 3:00 AM."],
  [["The call is at 3pm."], "The call is at 4pm."],
  [["The call is at 3pm."], "The call is at 14:00."],
  [["The call is at 3:30 pm."], "The call is at 3 PM."],
  [["Lunch is at noon."], "Lunch is at 1:00 PM."],
  [["The dose is 40 mg."], "Around 50 mg is the dose."],
  [["The fence needs 40 posts."], "Almost 14 posts are needed."],
  [["We water it twice a week."], "You water it 3 times a week."],
  [["We water it two times a week."], "You water it five times a week."],
  [["Order a dozen bolts."], "Order 20 bolts."],
  [["The pump order was approved."], "The pump order was not approved."],
  [["The pump order was not approved."], "The pump order was approved."],
  [["The gate inspection did not happen."], "The gate inspection happened."],
  [["The lease was never signed."], "The lease was signed."],
  [["The meeting was cancelled."], "The meeting was held."],
  [["The 3rd valve is not installed yet."], "The 3rd valve is installed."],
  [
    ["We won't renew the hosting contract."],
    "We will renew the hosting contract.",
  ],
  [["The roof has no leak."], "The roof has a leak."],
  [
    ["The pump is 40 kW. The fan is 5 kW."],
    "The pump is not 40 kW, unlike the 5 kW fan.",
  ],
  [["The kickoff is in May."], "There is no record of the kickoff duration."],
  [
    ["The lease was never signed."],
    "The notes do not say when the lease was signed.",
  ],
  [
    ["She has no known allergies."],
    "The notes do not mention her allergies or address.",
  ],
  [["The kickoff is in May."], "The duration is not specified."],
  [
    ["Priya Raman approved the pump order PO-4471."],
    "Marco approved the pump order.",
  ],
  [
    ["Priya Raman approved the pump order PO-4471."],
    "Priya Nolan approved the pump order.",
  ],
  [["Priya Raman approved the pump order PO-4471."], "Priya approved PO-4417."],
  [["The Osprey load is 2.1 MW."], "The Kestrel job's load is 2.1 MW."],
  [["The invoice is $12,500."], "The invoice is 13500 dollars."],
  [["The invoice is 12.5k."], "The invoice is 125000."],
  [
    ["The permit was issued on March 14."],
    "The permit was issued on March 24.",
  ],
  [
    ["The permit was issued on March 14."],
    "The permit was issued on April 14.",
  ],
  [["The tank holds 500 litres."], "The tank holds 5000 litres."],
  [["Bring three chairs."], "Bring 4 chairs."],
  [["The code for the shed is 4471."], "The shed code is 4417."],
  [["The code for the shed is 4471."], "The Garage code is 4471."],
  [["The shelf is 68 inches."], "The shelf is 86 inches."],
  [["The order ships from Lyon."], "The order ships from Paris."],
  [["The order ships from Lyon."], "Sofia ships the order from Lyon."],
  [["The order ships from Lyon."], "Zed ships the order from Lyon."],
  [["The dog is called Biscuit."], "The dog is called Waffle."],
  [["The warranty lasts 2 years."], "The warranty lasts 5 years."],
  [["We have two spares."], "We have seven spares."],
];

test("correct paraphrases survive the guards", () => {
  expect(correct.length).toBeGreaterThanOrEqual(40);
  expect(
    correct
      .filter(([notes, claim]) => !kept(claim, notes))
      .map((row) => row[1]),
  ).toEqual([]);
});

test("wrong claims do not survive the guards", () => {
  expect(wrong.length).toBeGreaterThanOrEqual(40);
  expect(
    wrong.filter(([notes, claim]) => kept(claim, notes)).map((row) => row[1]),
  ).toEqual([]);
});

test("names and numbers only the question has are not evidence, except a variant spelling", () => {
  const rename = [
    "The Kestrel job was renamed Osprey.",
    "Osprey load is 2.1 MW.",
  ];
  const asked = "What is the load of the Kestrel job?";
  expect(kept("The Kestrel job's load is 2.1 MW.", rename, "", asked)).toBe(1);
  expect(
    kept("The Kestrel job's load is 2.1 MW.", [rename[1]!], "", asked),
  ).toBe(0);
  expect(kept("The Osprey load is 9 MW.", rename, "", "Is it 9 MW?")).toBe(0);
  const spelled = ["Katherine signed the form."];
  expect(
    kept("Yes, Katharine signed the form.", spelled, "", "Did Katharine sign?"),
  ).toBe(1);
  expect(
    kept("Yes, Kathmandu signed the form.", spelled, "", "Did Kathmandu sign?"),
  ).toBe(0);
});

test("dropped claims are counted, downgrade the answer and keep missing phrases honest", () => {
  const notes: NoteAnswerInput = {
    question: "When is Ana booked?",
    notes: [
      {
        savedAt: "2026-03-05T09:00:00.000Z",
        lines: [
          { n: 1, text: "Ana is booked for May 4." },
          { n: 2, text: "Ana moved to May 11." },
        ],
      },
    ],
  };
  const claim = (text: string, cites: number[]) => ({ text, cites, calc: "" });
  const reply = (missing: string[]) =>
    validateNoteAnswer(
      {
        claims: [
          claim("Ana is booked for May 4.", [1]),
          claim("Ana moved to May 12.", [2]),
        ],
        missing,
        disposition: "answered",
      },
      notes,
    );
  expect(reply([])).toMatchObject({ disposition: "partial", dropped: 1 });
  expect(reply(["venue", "Hall 9 booking with Zed"]).missing).toEqual([
    "venue",
    "part of what you asked",
  ]);
});

test("without the owner's day only written dates are annotated", () => {
  const message = noteAnswerMessage({
    question: "When?",
    notes: [
      {
        savedAt: "2026-03-05T23:30:00.000Z",
        lines: [{ n: 1, text: "Due tomorrow, review March 11." }],
      },
    ],
  });
  expect(message).toContain("## Note saved 2026-03-05 (Thursday)");
  expect(message).toContain("{March 11 = Wed Mar 11, 2026");
  expect(message).not.toContain("tomorrow =");
});

test("figures and names are repaired or dropped by how much they risk", () => {
  const run = (
    claim: string,
    notes: string[][],
    cites: number[],
    calc = "",
  ) => {
    let n = 0;
    return validateNoteAnswer(
      {
        claims: [{ text: claim, cites, calc }],
        missing: [],
        disposition: "answered",
      },
      {
        question: "What about it?",
        notes: notes.map((lines) => ({
          savedAt: "2026-03-05T12:00:00.000Z",
          lines: lines.map((text) => ({ n: ++n, text })),
        })),
      },
    );
  };
  // A name elsewhere in the same note is cited too.
  expect(
    run(
      "Marco quoted 900 dollars.",
      [["It will be 900 dollars.", "Marco sent the quote."]],
      [1],
    ).claims,
  ).toEqual([{ text: "Marco quoted 900 dollars.", lines: [1, 2] }]);
  // One person in another's place.
  expect(
    run(
      "Marta is allergic to nuts.",
      [["Priya is allergic to nuts."], ["Marta likes nuts."]],
      [1],
    ).claims,
  ).toEqual([]);
  // Note numbers are removed, and an absence clause costs only itself.
  const cut = run(
    "The fee is 200 dollars (note 3), but the due date is not specified.",
    [["The fee is 200 dollars."]],
    [1],
  );
  expect(cut.claims.map((c) => c.text)).toEqual(["The fee is 200 dollars."]);
  expect(cut.disposition).toBe("partial");
  expect(cut.missing).toHaveLength(1);
  // The interval is not what is left of it.
  const filter = [["The filter was changed.", "It lasts 90 days."]];
  expect(run("The filter has 90 days left.", filter, [1, 2]).claims).toEqual(
    [],
  );
});

/** What the notes say, a claim that keeps to it, and the claim that turns it around. */
const permissions: Array<[string[], string, string]> = [
  [
    [
      "Nadia can water the orchids, but should not repot them while I am away.",
      "Nadia has a spare key.",
    ],
    "Nadia can water the orchids.",
    "Nadia was allowed to repot the orchids while you were away.",
  ],
  [
    [
      "Tom may borrow the trailer but must not tow it on the motorway.",
      "Tom returns in June.",
    ],
    "Tom may borrow the trailer.",
    "Tom is allowed to tow the trailer on the motorway.",
  ],
  [
    ["The landlord declined the request to paint the kitchen green."],
    "The landlord declined the request to paint the kitchen green.",
    "The landlord approved painting the kitchen green.",
  ],
  [
    [
      "Interns cannot sign purchase orders.",
      "Interns can draft purchase orders.",
    ],
    "Interns can draft purchase orders.",
    "Interns can sign purchase orders.",
  ],
  [
    [
      "The dentist said Leo is not allowed to eat popcorn with the brace.",
      "Leo got the brace fitted.",
    ],
    "Leo is not allowed to eat popcorn with the brace.",
    "Leo was cleared to eat popcorn with the brace.",
  ],
  [
    [
      "The committee voted down the proposal to close the library on Mondays.",
      "The committee met.",
    ],
    "The committee voted down closing the library on Mondays.",
    "The committee approved closing the library on Mondays.",
  ],
  [
    ["Grandad refused to sell the orchard to the developer."],
    "Grandad refused to sell the orchard to the developer.",
    "Grandad agreed to sell the orchard to the developer.",
  ],
  [
    [
      "The venue prohibits candles on the tables.",
      "The venue allows flowers on the tables.",
    ],
    "The venue allows flowers on the tables.",
    "The venue allows candles on the tables.",
  ],
  [
    [
      "Residents may park in bay C overnight.",
      "Visitors should not park in bay C.",
    ],
    "Residents may park in bay C overnight.",
    "Residents should not park in bay C overnight.",
  ],
  [
    ["Sam can use the studio on Fridays.", "The studio rate did not change."],
    "Sam can use the studio on Fridays.",
    "Sam cannot use the studio on Fridays.",
  ],
  [
    ["The vet approved swimming for Juno after the stitches come out."],
    "The vet approved swimming for Juno.",
    "The vet did not approve swimming for Juno.",
  ],
  [
    [
      "The club agreed to lend us the marquee.",
      "The club did not agree to lend us the generator.",
    ],
    "The club agreed to lend the marquee.",
    "The club declined to lend the marquee.",
  ],
  [
    [
      "Priti is authorised to order toner.",
      "Priti is not authorised to order laptops.",
    ],
    "Priti is not authorised to order laptops.",
    "Priti is authorised to order laptops.",
  ],
];

test("a permission is never turned into a refusal, or a refusal into a permission", () => {
  expect(permissions.length).toBeGreaterThanOrEqual(12);
  for (const [notes, right, turned] of permissions) {
    expect(kept(right, notes), right).toBe(1);
    expect(kept(turned, notes), turned).toBe(0);
  }
});

function answer(
  claim: string,
  notes: Array<
    Array<string | [string, "owner correction" | "marked outdated by owner"]>
  >,
  cites: number[],
  savedDay = "2026-03-05",
  question = "What about it?",
) {
  let n = 0;
  return validateNoteAnswer(
    {
      claims: [{ text: claim, cites, calc: "" }],
      missing: [],
      disposition: "answered",
    },
    {
      question,
      notes: notes.map((lines) => ({
        savedAt: `${savedDay}T12:00:00.000Z`,
        savedDay,
        lines: lines.map((line) =>
          typeof line === "string"
            ? { n: ++n, text: line }
            : { n: ++n, text: line[0], label: line[1] },
        ),
      })),
    },
  );
}
const released = (...args: Parameters<typeof answer>) =>
  answer(...args).claims.map((claim) => claim.text);

test("a value the owner corrected or marked outdated is only given as history", () => {
  const corrected = [
    [
      "Swim practice is at 5:15 pm.",
      ["Swim practice is at 6:00 pm now.", "owner correction"],
    ] as Parameters<typeof answer>[1][number],
  ];
  expect(released("Swim practice is at 5:15 pm.", corrected, [1])).toEqual([]);
  expect(released("Swim practice is at 6:00 pm.", corrected, [2])).toHaveLength(
    1,
  );
  expect(
    released("Swim practice was previously at 5:15 pm.", corrected, [1]),
  ).toHaveLength(1);
  const outdated: Parameters<typeof answer>[1] = [
    [["The door code is 4411.", "marked outdated by owner"]],
    ["The door code is 9027."],
  ];
  expect(released("The door code is 4411.", outdated, [1])).toEqual([]);
  expect(released("The door code is 4411.", outdated, [1, 2])).toEqual([]);
  expect(released("The door code is 9027.", outdated, [2])).toHaveLength(1);
  expect(released("The old door code was 4411.", outdated, [1])).toHaveLength(
    1,
  );
});

test("note numbers, absences and counted days are read as a person would", () => {
  const one = [["The fee is 200 dollars."]];
  for (const [claim, shown] of [
    ["The fee is 200 dollars (note 14-15).", "The fee is 200 dollars."],
    ["The fee is 200 dollars (implied by note 12).", "The fee is 200 dollars."],
    [
      "Note [11] says the fee is 200 dollars.",
      "The note says the fee is 200 dollars.",
    ],
    [
      "The fee is 200 dollars, but this was not cited as a reason for leaving.",
      "The fee is 200 dollars.",
    ],
  ] as const)
    expect(released(claim, one, [1])).toEqual([shown]);
  expect(
    released(
      "Ines's garden talk was never recorded in these notes.",
      [["Ines gave the garden talk.", "No recording exists."]],
      [1, 2],
    ),
  ).toHaveLength(1);
  expect(
    released(
      "The shed policy has not been adopted.",
      [["A draft covers the shed.", "It has not been adopted."]],
      [1, 2],
    ),
  ).toHaveLength(1);
  const counted = [
    ["Ravi borrowed the drill on June 3 and returned it two days later."],
  ];
  expect(
    released("Ravi returned the drill on June 5.", counted, [1], "2026-07-01"),
  ).toHaveLength(1);
  expect(
    released("Ravi returned the drill on June 4.", counted, [1], "2026-07-01"),
  ).toEqual([]);
  // A place no cited note has, and the question does not use, is taken out.
  expect(
    released(
      "The gutter of the Depot floods the lane.",
      [["Our gutter floods the lane."], ["The Depot opens at nine."]],
      [1],
    ),
  ).toEqual(["The gutter floods the lane."]);
});

type Notes = Parameters<typeof answer>[1];
const shownLines = (...args: Parameters<typeof answer>) =>
  answer(...args).claims.map((claim) => claim.lines);

/** The claim, the one sentence it cites, and a sentence of another note about someone or something else. */
const acrossNotes: Array<[string, string, string]> = [
  [
    "Tom's flight to Denver leaves at 6:40 pm.",
    "Tom's flight to Denver is booked.",
    "Ana's flight to Boston leaves at 6:40 pm.",
  ],
  [
    "Maya's rent is $1,450.",
    "Maya's rent is due on the first.",
    "Leo's rent is $1,450.",
  ],
  [
    "The kitchen quote from Alder is $4,200.",
    "Alder sent the kitchen quote.",
    "The bathroom quote from Birch is $4,200, kitchen tiles extra.",
  ],
  [
    "The Honda needs an oil change at 62000 miles.",
    "The Honda needs an oil change.",
    "The Subaru needs an oil change at 62000 miles.",
  ],
  [
    "Your landlord raised the rent to $1,450.",
    "The landlord raised the rent.",
    "My sister's landlord raised the rent to $1,450.",
  ],
  ["Tom paid $90.", "Tom paid $60.", "Tom's sister paid $30 for lunch."],
];

test("a figure or time is never taken from a note the claim does not cite", () => {
  expect(
    acrossNotes
      .filter(
        ([claim, cited, other]) =>
          released(claim, [[cited], [other]], [1]).length,
      )
      .map((row) => row[0]),
  ).toEqual([]);
});

test("a sum is not made from sentences the claim does not cite", () => {
  const notes = [["Tom paid $60.", "Tom's sister paid $30 for lunch."]];
  expect(released("Tom paid $90.", notes, [1])).toEqual([]);
});

test("the sentence of the same note that supplies a figure is cited, unless it is about someone else", () => {
  expect(
    shownLines(
      "The permit fee was $90.",
      [["The permit was approved.", "The fee was $90."]],
      [1],
    ),
  ).toEqual([[1, 2]]);
  const rent = [["Maya's rent is due on the first.", "Leo's rent is $1,450."]];
  const ben = [["Ben came over.", "Ana is allergic to shellfish."]];
  for (const cites of [[1], [1, 2]]) {
    expect(released("Maya's rent is $1,450.", rent, cites)).toEqual([]);
    expect(released("Ben is allergic to shellfish.", ben, cites)).toEqual([]);
  }
  expect(released("Leo's rent is $1,450.", rent, [2])).toHaveLength(1);
  expect(released("Ana is allergic to shellfish.", ben, [2])).toHaveLength(1);
});

test.each([
  [
    "Tom is allergic to penicillin.",
    "Tom is allergic to penicillin.",
    "Tom is not allergic to penicillin.",
  ],
  [
    "The plumber's invoice was paid.",
    "The plumber's invoice was paid.",
    "The plumber's invoice was never paid.",
  ],
  [
    "Rosa has a parking permit.",
    "Rosa has a parking permit.",
    "No, Rosa has no parking permit.",
  ],
])("a correction that negates drops %s", (claim, original, fix) => {
  const notes: Notes = [[original, [fix, "owner correction"]]];
  for (const cites of [[1], [1, 2]])
    expect(released(claim, notes, cites)).toEqual([]);
});

test("a correction that cannot be compared is cited and leaves the answer partial", () => {
  const result = answer(
    "Dana borrowed the ladder.",
    [
      [
        "Dana borrowed the ladder.",
        ["Actually it was his brother.", "owner correction"],
      ],
    ],
    [1],
  );
  expect(result.claims.map((c) => c.lines)).toEqual([[1, 2]]);
  expect(result.disposition).toBe("partial");
});

/** What the note says, and a claim that says it happened, is allowed or is so. */
const turned: Array<[string, string]> = [
  [
    "Omar failed to renew the fishing licence.",
    "Omar renewed the fishing licence.",
  ],
  [
    "Omar has yet to renew the fishing licence.",
    "Omar renewed the fishing licence.",
  ],
  [
    "Omar refused to renew the fishing licence.",
    "Omar renewed the fishing licence.",
  ],
  ["Lena might buy the car.", "Lena bought the car."],
  ["Lena may buy the car.", "Lena bought the car."],
  ["Lena could buy the car.", "Lena bought the car."],
  ["Lena plans to buy the car.", "Lena bought the car."],
  ["Lena hopes to buy the car.", "Lena bought the car."],
  ["The deal was rejected.", "The deal was approved."],
  ["The request was denied.", "The request was approved."],
  ["The deal was approved.", "The deal was rejected."],
  ["The request was approved.", "The request was denied."],
  [
    "You should avoid aspirin with warfarin.",
    "You should take aspirin with warfarin.",
  ],
  [
    "You should take aspirin with warfarin.",
    "You should avoid aspirin with warfarin.",
  ],
];

test("failing, avoiding and intending are not doing, in either direction", () => {
  expect(
    turned
      .filter(([note, claim]) => kept(claim, [note]))
      .map(([note, claim]) => `${note} -> ${claim}`),
  ).toEqual([]);
  expect(
    [...new Set(turned.map((row) => row[0]))].filter(
      (note) => !kept(note, [note]),
    ),
  ).toEqual([]);
});

test.each([
  ["The keys of the Annex are.", "The keys are with Sam."],
  ["The keys are at the Annex.", "The keys are with Sam."],
])("a claim stripped to a bare verb is dropped: %s", (claim, note) => {
  expect(released(claim, [[note]], [1])).toEqual([]);
});

test("a stripped claim makes the answer partial, and note numbers leave one article", () => {
  const stripped = answer(
    "The pump of the Annex was serviced.",
    [["The pump was serviced."]],
    [1],
  );
  expect(stripped.claims.map((c) => c.text)).toEqual([
    "The pump was serviced.",
  ]);
  expect(stripped.disposition).toBe("partial");
  expect(
    released(
      "As the note [1] says, the fee is 200 dollars.",
      [["The fee is 200 dollars."]],
      [1],
    ),
  ).toEqual(["As the note says, the fee is 200 dollars."]);
});

test("plural note ranges written with any dash are removed", () => {
  const notes = [
    [
      "Utility service slipped.",
      "May need 5–10 MW of temporary power by June.",
      "No commitment.",
    ],
  ];
  for (const tail of [
    "(notes 2–3)",
    "(notes 2 — 3)",
    "(notes 2 to 3)",
    "(see notes 2, and 3)",
  ])
    expect(
      released(
        `A potential need for 5–10 MW of temporary power by June was mentioned but no commitment was made ${tail}.`,
        notes,
        [2, 3],
      ),
    ).toEqual([
      "A potential need for 5–10 MW of temporary power by June was mentioned but no commitment was made.",
    ]);
});

/** The claim, then the cited notes: the hard fact belongs to a sentence about something else. */
const borrowed: Array<[string, string[][], number[]]> = [
  [
    "The utility service was initially delayed and expected in June, but Jo updated it to September.",
    [
      [
        "Riverside call with Jo.",
        "Utility service slipped.",
        "May need 5–10 MW of temporary power by June.",
        "No commitment.",
      ],
      [
        "Riverside update.",
        "Jo says utility service is now expected in September.",
        "Temporary power is still an option.",
      ],
    ],
    [1, 6],
  ],
  [
    "The dentist appointment is in October.",
    [
      [
        "The dentist appointment was moved.",
        "Order the new blinds by October.",
      ],
    ],
    [1, 2],
  ],
  [
    "The ferry leaves on July 8.",
    [
      [
        "The ferry tickets are booked.",
        "The museum membership renews on July 8.",
      ],
    ],
    [1, 2],
  ],
  [
    "The gutter repair costs $340.",
    [["The gutter repair still needs a quote.", "Paid the orthodontist $340."]],
    [1, 2],
  ],
  [
    "Choir rehearsal starts at 6:30 am.",
    [["Choir rehearsal is in the hall.", "The bakery opens at 6:30 am."]],
    [1, 2],
  ],
  [
    "The storage lease ends on August 14.",
    [
      [
        "The storage lease is up for renewal.",
        "Car registration expires August 14.",
      ],
    ],
    [1, 2],
  ],
];

test("a hard fact is not borrowed from a sentence about something else", () => {
  expect(
    borrowed
      .filter(([claim, notes, cites]) => released(claim, notes, cites).length)
      .map((row) => row[0]),
  ).toEqual([]);
});

/** A terse follow-on sentence holds the fact, and the sentence before it or the title names the subject. */
const followOn: Array<[string, string[]]> = [
  [
    "The replacement filter is part no. 8801.",
    ["I ordered the replacement filter.", "Part no. 8801."],
  ],
  [
    "The blue hatchback is $612 out the door.",
    ["Looked at the blue hatchback.", "$612 out the door."],
  ],
  ["The ski cabin costs $780.", ["The ski cabin is booked.", "It costs $780."]],
  [
    "Nadia's dentist is Tuesday at 3 pm.",
    ["Dentist for Nadia.", "Tuesday at 3pm."],
  ],
  [
    "The passport renewal is due August 3.",
    ["Passport renewal", "Due by August 3."],
  ],
];

test("a terse follow-on sentence still supports its fact", () => {
  expect(
    followOn
      .filter(([claim, note]) => !released(claim, [note], [1, 2]).length)
      .map((row) => row[0]),
  ).toEqual([]);
});

test("a name may be written in short when six letters or more agree", () => {
  const note = [["Tallybook moved over.", "As of today we're on Postgres."]];
  expect(
    released("Tallybook is currently on PostgreSQL.", note, [2]),
  ).toHaveLength(1);
  expect(released("Tallybook is currently on Postfix.", note, [2])).toEqual([]);
});

test("the day a note was saved dates what it reports, never a plan", () => {
  const ask = (claim: string, line: string) =>
    released(claim, [[line]], [1], "2026-03-16", "When did we get in?");
  expect(
    ask("We moved in on March 16, 2026 (Mon Mar 16, 2026).", "We are IN."),
  ).toHaveLength(1);
  expect(ask("We moved in on March 16, 2026.", "We will be in soon.")).toEqual(
    [],
  );
  expect(
    ask("We moved in on March 16, 2026 (Tue Mar 16, 2026).", "We are IN."),
  ).toEqual([]);
});

/** What a note saved on 2026-03-05 says, the claim with an invented year, and one that keeps to the note. */
const years: Array<[string, string, string]> = [
  [
    "Picked up the telescope today, May 4.",
    "You picked up the telescope on May 4, 2024.",
    "You picked up the telescope on May 4.",
  ],
  [
    "The chimney was swept on February 10.",
    "The chimney was swept on February 10, 2023.",
    "The chimney was swept on February 10, 2026.",
  ],
  [
    "Adopted the greyhound last year.",
    "You adopted the greyhound in 2022.",
    "You adopted the greyhound in 2025.",
  ],
  [
    "The kayak permit runs out on June 30 next year.",
    "The kayak permit runs out on June 30, 2026.",
    "The kayak permit runs out on June 30, 2027.",
  ],
  [
    "The beehive inspection is due April 9.",
    "The beehive inspection is due April 9, 2028.",
    "The beehive inspection is due April 9, 2026.",
  ],
  [
    "The cello was restrung in 2021.",
    "The cello was restrung in 2019.",
    "The cello was restrung in 2021.",
  ],
];

test("a year nothing gives is not stated", () => {
  for (const [note, invented, right] of years) {
    expect(released(invented, [[note]], [1]), invented).toEqual([]);
    expect(released(right, [[note]], [1]), right).toHaveLength(1);
  }
});

/** The note, the owner's correction, a claim of what was set aside, and claims that must survive. */
const setAside: Array<[string, string, string, string[]]> = [
  [
    "The dog walker comes at 11 am.",
    "The dog walker comes at 2 pm, not 11.",
    "The dog walker comes at 11 am.",
    ["The dog walker comes at 2 pm.", "The dog walker comes at 2 pm, not 11."],
  ],
  [
    "Pottery class is on Monday.",
    "Pottery class is on Thursday instead of Monday.",
    "Pottery class is on Monday.",
    [
      "Pottery class is on Thursday.",
      "Pottery class was previously on Monday.",
    ],
  ],
  [
    "The boat slip is number 14.",
    "The boat slip is no longer 14, it is 22.",
    "The boat slip is number 14.",
    ["The boat slip is 22."],
  ],
  [
    "The retainer is $900.",
    "The retainer was $900, now $750.",
    "The retainer is $900.",
    ["The retainer is $750."],
  ],
  [
    "Priya hosts the book swap.",
    "Noor hosts the book swap, not Priya.",
    "Priya hosts the book swap.",
    ["Noor hosts the book swap."],
  ],
  [
    "The recital hall holds 80 chairs.",
    "The recital hall holds 65 chairs rather than 80.",
    "The recital hall holds 80 chairs.",
    ["The recital hall holds 65 chairs."],
  ],
];

test("a value a correction only denies is not given as current", () => {
  for (const [note, fix, wrong, right] of setAside) {
    const notes: Notes = [[note, [fix, "owner correction"]]];
    for (const cites of [[1], [1, 2]])
      expect(released(wrong, notes, cites), wrong).toEqual([]);
    for (const claim of right)
      expect(released(claim, notes, [1, 2]), claim).toHaveLength(1);
  }
});

/** Who the figure's sentence opens with, then someone else in the claim. */
const swapped: Array<[string[], string, string]> = [
  [
    ["Petra paid the movers $600.", "Lior carried boxes."],
    "Lior paid the movers $600.",
    "Petra paid the movers $600.",
  ],
  [
    ["Anil bought the tickets for $84.", "Greta picked the seats."],
    "Greta bought the tickets for $84.",
    "Anil bought the tickets for $84.",
  ],
  [
    ["Sunniva sent the florist $210.", "Bram chose the tulips."],
    "Bram sent the florist $210.",
    "Sunniva sent the florist $210.",
  ],
  [
    ["Yusuf ran 14 miles.", "Carmen timed him."],
    "Carmen ran 14 miles.",
    "Yusuf ran 14 miles.",
  ],
  [
    ["Dagny owes the co-op $35.", "Ravi keeps the ledger."],
    "Ravi owes the co-op $35.",
    "Dagny owes the co-op $35.",
  ],
  [
    ["Kwame won 3 ribbons.", "Elodie drove the van."],
    "Elodie won 3 ribbons.",
    "Kwame won 3 ribbons.",
  ],
];

test("a figure does not pass to another person, even when both sentences are cited", () => {
  for (const [note, wrong, right] of swapped) {
    expect(released(wrong, [note], [1, 2]), wrong).toEqual([]);
    expect(released(right, [note], [1]), right).toHaveLength(1);
  }
});

/** The note, the owner's correction, and a claim from the note alone. */
const overruled: Array<[string, string, string]> = [
  [
    "Dana's blood type is A positive.",
    "Blood type is O negative.",
    "Dana's blood type is A positive.",
  ],
  [
    "The spare key is under the flower pot.",
    "Moved it to the lockbox by the garage.",
    "The spare key is under the flower pot.",
  ],
  ["Mira is vegetarian.", "She eats fish and meat.", "Mira is vegetarian."],
];

test("every correction of a cited note is cited, and a claim it does not repeat is partial", () => {
  for (const [note, fix, claim] of overruled) {
    const result = answer(claim, [[note, [fix, "owner correction"]]], [1]);
    expect(
      result.claims.map((c) => c.lines),
      claim,
    ).toEqual([[1, 2]]);
    expect(result.disposition, claim).toBe("partial");
  }
  const agreeing = answer(
    "Dana's blood type is O negative.",
    [
      [
        "Dana gave blood.",
        ["Dana's blood type is O negative.", "owner correction"],
      ],
    ],
    [1],
  );
  expect(agreeing.claims.map((c) => c.lines)).toEqual([[1, 2]]);
  expect(agreeing.disposition).toBe("answered");
});

test("two names in one sentence are one subject only when it renames", () => {
  expect(
    released(
      "Biscuit needs a tooth pulled.",
      [["Took Biscuit and Pepper to the vet.", "Pepper needs a tooth pulled."]],
      [1, 2],
    ),
  ).toEqual([]);
  expect(
    released(
      "Kestrel's load is 2.1 MW.",
      [["The Kestrel job was renamed Osprey.", "Osprey's load is 2.1 MW."]],
      [1, 2],
    ),
  ).toHaveLength(1);
});
