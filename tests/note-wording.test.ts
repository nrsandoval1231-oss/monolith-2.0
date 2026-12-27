import { describe, expect, it } from "vitest";
import { judgeNoteAnswer, sentences } from "../packages/memory/src/index.js";

type Options = { question?: string; calc?: string; saved?: string };

/** Whether the support check leaves standing a claim citing every line of these notes. */
function shown(
  notes: string[],
  claim: string,
  { question = "", calc = "", saved = "2026-02-10" }: Options = {},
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
        savedAt: `${saved}T12:00:00.000Z`,
        savedDay: saved,
        lines,
      })),
    },
  );
  return judged.settle([]).verdicts[0]?.outcome !== "rejected";
}

type Case = [
  rule: string,
  notes: string | string[],
  claim: string,
  options?: Options,
];
const list = (notes: string | string[]) => [notes].flat();

const stands: Case[] = [
  [
    "a rise after a month and a year",
    "Rent is $800. From May 2026 it rises 5%.",
    "The rent will be $840 from May 2026.",
    { calc: "800 * 0.05 = 40; 800 + 40 = 840" },
  ],
  [
    "a tip with a head count",
    "Bill was $200. The 4 of us left a 10% tip.",
    "The bill came to $220 with the tip.",
    { calc: "200 * 0.1 = 20; 200 + 20 = 220" },
  ],
  [
    "tax with a number of days",
    "Quote is $800. Add 10% tax within 30 days.",
    "The quote comes to $880 with tax.",
    { calc: "800 * 0.1 = 80; 800 + 80 = 880" },
  ],
  [
    "a percentage off over a threshold",
    "Coat is $120. Members get 25% off over $100.",
    "The coat comes to $90 for members.",
    { calc: "120 * 0.25 = 30; 120 - 30 = 90" },
  ],
  [
    "a nightly rate and parking over the same nights",
    "Room is $40 a night and parking $10 a night, for 3 nights.",
    "The room and parking come to $150.",
    { calc: "40 * 3 = 120; 10 * 3 = 30; 120 + 30 = 150" },
  ],
  [
    "two prices for the same guests",
    "5 guests. Meals are $20 each and drinks $6 each.",
    "Meals and drinks for the guests come to $130.",
    { calc: "5 * 20 = 100; 5 * 6 = 30; 100 + 30 = 130" },
  ],
  [
    "two days at the same rate",
    "Worked 8 hours Monday and 6 hours Tuesday at $20 an hour.",
    "You earned $280 for Monday and Tuesday.",
    { calc: "8 * 20 = 160; 6 * 20 = 120; 160 + 120 = 280" },
  ],
  [
    '"no." before an identifier the claim states',
    "Theo's jersey no. 23 this season.",
    "Theo's jersey number this season is 23.",
  ],
  [
    "a tip added once",
    "Dinner was $50 plus a 20% tip.",
    "Dinner came to $60 with the tip.",
    { calc: "50 * 0.2 = 10; 50 + 10 = 60" },
  ],
  [
    "tax added once",
    "Tickets are $80 plus 20% VAT.",
    "The tickets come to $96.",
    { calc: "80 * 0.2 = 16; 80 + 16 = 96" },
  ],
  [
    "packs counted",
    "Bought 6 packs of 8 rolls.",
    "You bought 48 rolls.",
    { calc: "6 * 8 = 48" },
  ],
  [
    "packs and loose ones",
    "Bought 6 packs of 8 rolls and 5 loose.",
    "You bought 53 rolls.",
    { calc: "6 * 8 = 48; 48 + 5 = 53" },
  ],
  [
    "a count of months from a check today",
    "Boiler checked today, next one in 12 months.",
    "The next boiler check is due February 10, 2027.",
  ],
  [
    '"no." is "number"',
    "Serial no. of the mower is KT-4471.",
    "The serial no. of the mower is KT-4471.",
  ],
  [
    "an exception the question makes, proved in one sentence",
    "Kitchen tap washer is 12mm. Bath tap washer is 19mm.",
    "The kitchen tap washer (not the bath one) is 12mm.",
    { question: "what size is the kitchen washer, not the bath one?" },
  ],
  [
    "the right form beside the wrong one",
    'The invoice must say "Ashby Arts Society" not "Ashby Arts".',
    "The invoice must say Ashby Arts Society.",
  ],
  [
    "compact durations compared",
    ["Drive north took 4h20.", "Drive south took 3h55."],
    "The drive north took 25 minutes longer than the drive south.",
    { calc: "260 - 235 = 25" },
  ],
  [
    "account endings",
    "Holiday fund ends 8820.",
    "The last four digits of the holiday fund are 8820.",
  ],
  [
    "a figure with a leading point",
    "Set the gauge .032 for the plug.",
    "Set the gauge .032 for the plug.",
  ],
  [
    "a bracket that only converts",
    "The proof timer is 5400 seconds.",
    "The proof timer is 5400 seconds (1.5 hours).",
  ],
  [
    "a day fixed by its weekday",
    "Skip hire ends Fri 13th.",
    "The skip hire ends on February 13, 2026.",
  ],
  [
    "a percentage off in two steps",
    ["Stall fee is 80.", "Early bookers get 25% off."],
    "With 25% off, the stall fee comes to 60.",
    { calc: "80 * 0.25 = 20; 80 - 20 = 60" },
  ],
  [
    "a percentage on its own sentence's amount",
    "Coat is $120. Hat is $40, 25% off.",
    "The hat comes to $30.",
    { calc: "40 * 0.25 = 10; 40 - 10 = 30" },
  ],
  [
    '"no. of" is a count',
    "The no. of chairs is 12.",
    "The number of chairs is 12.",
  ],
  [
    "a count after a noun that takes one",
    "Ref. no. 4471 for the claim.",
    "The ref number for the claim is 4471.",
  ],
  [
    "we returned it",
    "Ana gave us the ladder. We returned it signed.",
    "The ladder was returned to Ana.",
  ],
  [
    "a sentence that starts with the deed",
    "Omar sent the form. Emailed him the photos.",
    "The photos were sent to Omar.",
  ],
  [
    "something gone",
    "Checked the spare room. No mould.",
    "The mould is gone from the spare room.",
  ],
  [
    '"rather than" the form ruled out',
    "Paid Ferris, not Alder Plumbing.",
    "You paid Ferris rather than Alder Plumbing.",
  ],
  [
    '"lunchtime" for lunch',
    "Lunch noise was 81 dBA.",
    "Lunchtime noise was 81 dBA.",
  ],
  ["a day late", "Sent the form a day late.", "The form was sent 1 day late."],
  [
    "a note reference before a date",
    "Fuse swapped 2026-01-14.",
    "The fuse was swapped (note 4, 2026-01-14).",
  ],
  [
    "IP for an address",
    "The printer is at 192.168.1.20.",
    "The Printer IP address is 192.168.1.20.",
  ],
  [
    "one's own return",
    "Ana lent me the drill. I returned it.",
    "The drill was returned to Ana.",
  ],
  [
    "money given back by the writer",
    "Omar gave me 20. I gave it back.",
    "The 20 was given back to Omar.",
  ],
  [
    "the old place in a move",
    "Moved from 4D to 4B in May. Post goes to 4B, not 4D.",
    "You moved from 4D to 4B in May.",
  ],
  [
    "the note's own exception repeated",
    "Delivery comes Friday, not Thursday.",
    "The delivery comes on Friday, not Thursday.",
  ],
  [
    "dates in two years compared",
    "Trip is December 28.\nCourse starts January 3, 2027.",
    "The trip on December 28 is before the course on January 3.",
  ],
  [
    "a list's own items",
    "Addresses: desk 10.2.0.5, projector 10.2.0.9.",
    "The projector address is 10.2.0.9.",
  ],
  ["a person's own sum", "Ana owes 40, Ben owes 55.", "Ben owes 55."],
];

const refused: Case[] = [
  [
    "a date from the question",
    "Dentist some time in March, waiting for them to ring.",
    "The dentist is on March 14.",
    { question: "is the dentist on March 14?" },
  ],
  [
    "an amount from the question",
    "Paid Ferris the deposit.",
    "You paid Ferris 300 for the deposit.",
    { question: "did I pay Ferris 300 for the deposit?" },
  ],
  [
    "a count from the question",
    "Hall chairs: ordered.",
    "You ordered 60 chairs for the hall.",
    { question: "have we ordered 60 chairs?" },
  ],
  [
    "a line number from the question",
    "Third line runs at 40 psi.",
    "Line 2 runs at 40 psi.",
    { question: "what does line 2 run at?" },
  ],
  [
    "a longer name from the question",
    "Pell Marine paid 45.",
    "Pell Farms paid 45.",
    { question: "did Pell Farms pay?" },
  ],
  [
    "another person with the same first name",
    "Ana Ruiz has the keys.",
    "Ana Moreno has the keys.",
    { question: "does Ana Moreno have the keys?" },
  ],
  ["free initials", "PT on Tuesdays.", "Physical Therapy is on Tuesdays."],
  [
    "a person's initials",
    "Saw MS about the lease.",
    "You saw Maria Santos about the lease.",
    { question: "did I see Maria Santos?" },
  ],
  [
    "initials spelled wrong",
    "Dana's MCL is healing.",
    "Dana's medial collateral ligament (ACL) is healing.",
  ],
  [
    "tax added, with no sum shown",
    "Tickets are $80 plus 20% VAT.",
    "The tickets come to $64.",
  ],
  [
    "a total of minutes read as money",
    "Drive north took 3h10.",
    "Petrol cost $190.",
  ],
  [
    "another account's digits",
    "Holiday fund ends 8820.",
    "The last four digits of the holiday fund are 8802.",
  ],
  [
    "another day than the weekday's",
    "Skip hire ends Fri 13th.",
    "The skip hire ends on March 13, 2026.",
  ],
  [
    "another lunchtime figure",
    "Lunch noise was 81 dBA.",
    "Lunchtime noise was 18 dBA.",
  ],
  [
    "another bracket conversion",
    "The proof timer is 5400 seconds.",
    "The proof timer is 5400 seconds (2 hours).",
  ],
];

describe("how notes and claims are read", () => {
  it.each(stands)("shows: %s", (_, notes, claim, options) => {
    expect(shown(list(notes), claim, options)).toBe(true);
  });

  it.each(refused)("refuses: %s", (_, notes, claim, options) => {
    expect(shown(list(notes), claim, options)).toBe(false);
  });

  it("reads symbols in a question or note as text", () => {
    for (const odd of ["c++", "[A", "*A", "(x", "a|b"]) {
      const question = `which one, not the ${odd} one?`;
      expect(() =>
        shown(
          [`Use ${odd} here, not ${odd} there. No ${odd}. ${odd} owes 4.`],
          `The ${odd} one (not the ${odd} one) is ${odd} 4.`,
          { question },
        ),
      ).not.toThrow();
    }
  });

  it("stays quick on a long run of digits", () => {
    const digits = "1".repeat(20_000);
    let n = 0;
    const lines = sentences(digits).map(({ text }) => ({ n: ++n, text }));
    const started = performance.now();
    // One cited piece, so the check runs over the whole note rather than stopping early.
    judgeNoteAnswer(
      {
        claims: [{ text: "The code is 1.", cites: [1], calc: "" }],
        missing: [],
        disposition: "answered",
      },
      {
        question: digits,
        notes: [{ savedAt: "2026-02-10T12:00:00.000Z", lines }],
      },
    );
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});
