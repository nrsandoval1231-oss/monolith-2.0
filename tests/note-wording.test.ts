import { describe, expect, it } from "vitest";
import { judgeNoteAnswer, sentences } from "../packages/memory/src/index.js";

/** Whether the guards leave standing a claim citing every line of these notes. */
function shown(
  notes: string[],
  claim: string,
  { question = "", calc = "" } = {},
) {
  let n = 0;
  const numbered = notes.map((body) =>
    sentences(body).map(({ text }) => ({ n: ++n, text })),
  );
  const judged = judgeNoteAnswer(
    {
      claims: [
        {
          text: claim,
          cites: numbered.flatMap((lines) => lines.map((line) => line.n)),
          calc,
        },
      ],
      missing: [],
      disposition: "answered",
    },
    {
      question,
      notes: numbered.map((lines) => ({
        savedAt: "2026-02-10T12:00:00.000Z",
        savedDay: "2026-02-10",
        lines,
      })),
    },
  );
  return judged.settle([]).verdicts[0]?.outcome !== "rejected";
}

type Case = [
  rule: string,
  notes: string[],
  right: string,
  wrong: string,
  options?: { question?: string; calc?: string },
];

const both: Case[] = [
  [
    '"no." is "number"',
    ["Serial no. of the mower is KT-4471."],
    "The serial no. of the mower is KT-4471.",
    "The mower has no serial number KT-4471.",
  ],
  [
    "an exception the question makes",
    ["Kitchen tap washer is 12mm. Bath tap washer is 19mm."],
    "The kitchen tap washer (not the bath one) is 12mm.",
    "The kitchen tap washer (not the bath one) is 19mm.",
    { question: "what size is the kitchen washer, not the bath one?" },
  ],
  [
    "the right form beside the wrong one",
    ['The invoice must say "Ashby Arts Society" not "Ashby Arts".'],
    "The invoice must say Ashby Arts Society.",
    'The invoice must say "Ashby Arts".',
  ],
  [
    "compact durations",
    ["Drive north took 4h20.", "Drive south took 3h55."],
    "The drive north took 25 minutes longer than the drive south.",
    "The drive north took 35 minutes longer than the drive south.",
    { calc: "260 - 235 = 25" },
  ],
  [
    "account endings",
    ["Holiday fund ends 8820."],
    "The last four digits of the holiday fund are 8820.",
    "The last four digits of the holiday fund are 8802.",
  ],
  [
    "a figure with a leading point",
    ["Set the gauge .032 for the plug."],
    "Set the gauge .032 for the plug.",
    "Set the gauge .023 for the plug.",
  ],
  [
    "a bracket that only converts",
    ["The proof timer is 5400 seconds."],
    "The proof timer is 5400 seconds (1.5 hours).",
    "The proof timer is 5400 seconds (2 hours).",
  ],
  [
    "a day fixed by its weekday",
    ["Skip hire ends Fri 13th."],
    "The skip hire ends on February 13, 2026.",
    "The skip hire ends on March 13, 2026.",
  ],
  [
    "a day counted from the note's own",
    ["Boiler checked today, next one in 12 months."],
    "The next boiler check is due February 10, 2027.",
    "The next boiler check is due February 10, 2028.",
  ],
  [
    "a percentage off",
    ["Stall fee is 80.", "Early bookers get 25% off."],
    "With 25% off, the stall fee comes to 60.",
    "With 25% off, the stall fee comes to 55.",
    { calc: "80 - (80 * 0.25) = 60" },
  ],
  [
    "compared ranges",
    ["Our leave is May 4-9.", "Sam's leave is May 18-22."],
    "They do not overlap; May 9 is before May 18.",
    "They overlap; May 18 is before May 9.",
  ],
  [
    "a label the question names",
    ["Flow was 40, pressure 3, after the refit."],
    "In bay 6 the flow was 40 after the refit.",
    "In bay 6 the flow was 46 after the refit.",
    { question: "what was the flow in bay 6 after the refit?" },
  ],
  [
    "initials spelled out",
    ["Dana's MCL is healing."],
    "Dana's medial collateral ligament (MCL) is healing.",
    "Dana's medial collateral ligament (ACL) is healing.",
  ],
  [
    "a direction",
    ["Priya lent me the drill and I gave it back."],
    "I gave the drill back.",
    "The drill was given back to Priya's brother.",
  ],
  [
    "a list's own items",
    ["Addresses: desk 10.2.0.5, projector 10.2.0.9."],
    "The projector address is 10.2.0.9.",
    "The projector address is 10.2.0.5.",
  ],
  [
    '"lunchtime" for lunch',
    ["Lunch noise in the canteen was 81 dBA."],
    "Lunchtime noise in the canteen was 81 dBA.",
    "Lunchtime noise in the canteen was 18 dBA.",
  ],
  [
    "a day late",
    ["Sent the form a day late."],
    "The form was sent 1 day late.",
    "The form was sent 2 days late.",
  ],
  [
    "a note reference before a date",
    ["Fuse swapped 2026-01-14."],
    "The fuse was swapped (note 4, 2026-01-14).",
    "The fuse was swapped (note 4, 2026-01-19).",
  ],
  [
    "the question's longer name",
    ["Oakes paid 45."],
    "Oakes Dairy paid 45.",
    "Tanner Dairy paid 45.",
    { question: "did Oakes Dairy pay?" },
  ],
  [
    "IP for an address",
    ["The printer is at 192.168.1.20."],
    "The Printer IP address is 192.168.1.20.",
    "The Printer IP address is 192.168.1.21.",
  ],
];

describe("wording the guards read", () => {
  it.each(both)("%s", (_, notes, right, wrong, options) => {
    expect({ right: shown(notes, right, options) }).toEqual({ right: true });
    expect({ wrong: shown(notes, wrong, options) }).toEqual({ wrong: false });
  });

  it("does not turn a gift round", () => {
    const notes = ["The council gave the bins back."];
    expect(shown(notes, "The council gave the bins back.")).toBe(true);
    expect(shown(notes, "The bins were given back to the council.")).toBe(
      false,
    );
  });
});
