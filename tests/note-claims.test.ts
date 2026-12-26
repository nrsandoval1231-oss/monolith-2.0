/** Replays labelled real model claims (synthetic notes) through the claim guards. */
import { readFileSync } from "node:fs";
import { describe, expect, it, test } from "vitest";
import { readable } from "../packages/memory/src/note-answer.js";
import { judgeNoteAnswer, sentences } from "../packages/memory/src/index.js";

const DIR = new URL("./recall-benchmark/", import.meta.url);
const read = <T>(file: string): T[] =>
  readFileSync(new URL(file, DIR), "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as T);

type Claim = {
  question: string;
  text: string;
  calc: string;
  cites: [string, string][];
  shown: string[];
  correct: boolean;
  set?: string;
  /** The model check's probability that the claim is supported, measured once with the local 8B model. */
  p?: number;
};
/** A hand-written case with its own notes. */
type Case = Pick<Claim, "text" | "calc" | "correct" | "p"> & {
  notes: string[];
  saved?: string;
  /** One day for each note, where they differ. */
  savedDays?: string[];
  question?: string;
  cites: [number, number][];
};
const dataset = (name: string) => ({
  notes: new Map(
    read<{ id: string; title?: string; body: string; capturedAt: string }>(
      `${name}-development/corpus.jsonl`,
    ).map((note) => [note.id, note]),
  ),
  questions: new Map(
    read<{ id: string; question: string; context?: string | string[] }>(
      `${name}-development/questions.jsonl`,
    ).map((q) => [q.id, q]),
  ),
});
const datasets = {
  completion: dataset("completion"),
  architecture: dataset("architecture-recovery"),
};

function replay(claim: Claim) {
  const { notes, questions } =
    datasets[(claim.set ?? "completion") as keyof typeof datasets];
  const question = questions.get(claim.question)!;
  let n = 0;
  const numbered = new Map<string, number>();
  const supplied = [...claim.shown].sort().map((id) => {
    const note = notes.get(id)!;
    return {
      savedAt: note.capturedAt,
      // The day where the note was written, as the app sends it for the owner's time zone.
      savedDay: note.capturedAt.slice(0, 10),
      lines: sentences(
        note.title ? `${note.title}\n\n${note.body}` : note.body,
      ).map(({ text }) => {
        numbered.set(`${id}|${text}`, ++n);
        return { n, text };
      }),
    };
  });
  const cites = claim.cites.flatMap(([id, sentence]) => {
    const exact = numbered.get(`${id}|${sentence}`);
    if (exact) return [exact];
    const part = [...numbered].find(
      ([key]) =>
        key.startsWith(`${id}|`) &&
        (key.includes(sentence) || sentence.includes(key.slice(id.length + 1))),
    );
    return part ? [part[1]] : [];
  });
  const context = [question.context ?? []].flat().join(" ");
  return judge(claim, cites, {
    question: question.question,
    ...(context ? { context } : {}),
    notes: supplied,
  });
}

function replayCase(claim: Case) {
  let n = 0;
  const numbered = claim.notes.map((body) =>
    sentences(body).map(({ text }) => {
      // The hand cases mark a label at the end of the sentence.
      const label = /\s*\[(owner correction|marked outdated by owner)\]$/u.exec(
        text,
      );
      return {
        n: ++n,
        text: label ? text.slice(0, label.index) : text,
        ...(label
          ? {
              label: label[1] as
                "owner correction" | "marked outdated by owner",
            }
          : {}),
      };
    }),
  );
  return judge(
    claim,
    claim.cites.flatMap(([note, at]) => numbered[note]?.[at]?.n ?? []),
    {
      question: claim.question ?? "",
      notes: numbered.map((lines, i) => {
        const saved = claim.savedDays?.[i] ?? claim.saved ?? "2026-03-10";
        return {
          savedAt: `${saved}T12:00:00.000Z`,
          savedDay: saved,
          lines,
        };
      }),
    },
  );
}

/** What is released by the guards alone, and with the recorded model check. */
function judge(
  claim: Pick<Claim, "text" | "calc" | "p">,
  cites: number[],
  input: Parameters<typeof judgeNoteAnswer>[1],
) {
  const judged = judgeNoteAnswer(
    {
      claims: [
        { text: claim.text, cites: [...new Set(cites)], calc: claim.calc },
      ],
      missing: [],
      disposition: "answered",
    },
    input,
  );
  return {
    alone: judged.settle([]),
    result: judged.settle([claim.p ?? null]),
  };
}

const load = (file: string) =>
  read<Claim>(`completion-development/${file}`).map((claim, row) => ({
    row,
    claim,
    ...replay(claim),
  }));
const cases = (file = "claims-3.jsonl") =>
  read<Case>(`completion-development/${file}`).map((claim, row) => ({
    row,
    claim,
    ...replayCase(claim),
  }));
type Row = ReturnType<typeof load | typeof cases>[number];
const guardsAlone = (rows: Row[]) =>
  rows.map((r) => ({ ...r, result: r.alone }));
// Lost: nothing shown and counted as unverified. A statement moved to "missing" is not lost.
const lost = (r: Row) => !r.result.claims.length && r.result.dropped > 0;
// Stopped: not released, or released with the unsupported words taken out. Marking the answer partial
// does not stop a wrong claim that is still shown.
const caught = (r: Row) =>
  !r.result.claims.length || r.result.claims[0]!.text !== r.claim.text;
const losses = (rows: Row[]) => {
  const correct = rows.filter((r) => r.claim.correct);
  return { of: correct.length, rows: correct.filter(lost).map((r) => r.row) };
};
const passes = (rows: Row[]) => {
  const wrong = rows.filter((r) => !r.claim.correct);
  return {
    of: wrong.length,
    rows: wrong.filter((r) => !caught(r)).map((r) => r.row),
  };
};

describe("claim guards on real model claims", () => {
  const rows = load("claims.jsonl");
  // Claims from later application runs, labelled before the guards were changed for them.
  const later = load("claims-2.jsonl");
  // Short hand-written cases: joins, polarity, plans, years, people.
  const hand = cases();
  // Sums the server can recompute but that may be put on the wrong person, direction or unit.
  const sums = cases("claims-calc.jsonl");
  const rate = (sets: Row[][]) => {
    const all = sets.map(losses);
    return (
      all.reduce((total, l) => total + l.rows.length, 0) /
      all.reduce((total, l) => total + l.of, 0)
    );
  };

  it.each([
    // A cost of the debt rules: five dropped claims (rows 100, 187, 202, 203 and 270), all about who owes
    // what on one bill, for Mom's shower.
    ["claims.jsonl", rows, 200, 28, 0.073],
    ["claims-2.jsonl", later, 100, 4, 0.03],
    ["claims-3.jsonl", hand, 30, 33, 0.07],
  ] as const)(
    "%s: keeps correct claims with the model check",
    (_, set, atLeastRight, wrong, ceiling) => {
      const right = losses(set);
      expect(right.of).toBeGreaterThanOrEqual(atLeastRight);
      expect(passes(set).of).toBe(wrong);
      expect(
        right.rows.length / right.of,
        `dropped ${right.rows.join()}`,
      ).toBeLessThanOrEqual(ceiling);
    },
  );

  it("drops at most six correct claims in a hundred across the fixtures", () => {
    expect(rate([rows, later, hand])).toBeLessThanOrEqual(0.06);
    expect(rate([rows, later])).toBeLessThanOrEqual(0.06);
  });

  it("puts recomputed figures to the check, which still believes some", () => {
    const right = losses(sums);
    const wrong = passes(sums);
    // 14, 22: the guards refuse a right sum over weights and durations.
    expect(right.rows).toEqual([3, 12, 14, 22, 36]);
    // What the check still believes. Debts, per-unit totals and another person's share are refused
    // by the guards, the right "Ana still owes you" among them: it shows the two amounts instead.
    // 42: a count of rooms multiplies a price per week; no rule can tell, and the check says yes.
    expect(wrong.rows).toEqual([17, 25, 42]);
    // Without the check nothing would stop them.
    expect(passes(guardsAlone(sums)).rows.length).toBeGreaterThan(8);
  });

  it("releases only these wrong claims", () => {
    // Known gaps the check believes. rows 32, 60: unsupported detail or wrong person. later: none. A reason
    // hand 57: "may need ... by June" told as an expected date.
    expect(passes(rows).rows).toEqual([32, 60]);
    expect(passes(later).rows).toEqual([]);
    expect(passes(hand).rows).toEqual([57]);
  });

  it("releases nothing doubtful without the check", () => {
    // What the app does when the check is off, unavailable or over budget.
    for (const set of [rows, later, hand])
      expect(
        set.filter(
          (r) =>
            r.result.verdicts[0]?.outcome === "doubtful" &&
            r.alone.claims.length,
        ),
      ).toEqual([]);
    // Without the check the same five are lost too.
    expect(rate([guardsAlone(rows)])).toBeLessThanOrEqual(0.107);
    expect(passes(guardsAlone(rows)).rows).toHaveLength(4);
    expect(passes(guardsAlone(later)).rows).toEqual([58]);
  });

  it("still catches every wrong number, date and identifier caught before", () => {
    // Rows the guards rejected before names became repairable, for a figure, date or identifier.
    const before = [111, 132, 133, 205, 242, 246, 261, 273, 274, 276, 279, 289];
    expect(
      rows
        .filter((r) => before.includes(r.row) && !caught(r))
        .map((r) => r.row),
    ).toEqual([]);
  });
});

test.each([
  ["The service was delayed as noted in [1].", "The service was delayed."],
  [
    "The service was delayed, as stated in [2] and [3].",
    "The service was delayed.",
  ],
  ["The service is delayed according to [4].", "The service is delayed."],
  ["The service is delayed (see [5]).", "The service is delayed."],
  ["The service is delayed per note 3.", "The service is delayed."],
  ["The service was delayed as noted in note 3.", "The service was delayed."],
  [
    "The delay is as mentioned in notes 2 and 3.",
    "The delay is as mentioned in the notes.",
  ],
  ["The delay is noted in [1].", "The delay is noted in the notes."],
  [
    "The crew starts Friday as recorded in [1], [2].",
    "The crew starts Friday.",
  ],
  ["The crew starts Friday based on [1].", "The crew starts Friday."],
  ["The crew starts Friday as per [1].", "The crew starts Friday."],
  ["The crew starts Friday (as stated in [1]).", "The crew starts Friday."],
  ["The crew starts Friday [1, 2].", "The crew starts Friday."],
  ["The crew starts Friday [1-3].", "The crew starts Friday."],
  ["According to [4], the crew starts Friday.", "The crew starts Friday."],
  ["As stated in [2] and [3], the fee is $40.", "The fee is $40."],
  ["In note 3: the fee is $40.", "The fee is $40."],
  ["The fee, according to [4], is $40.", "The fee is $40."],
  [
    "The fee is $40, as noted in [1], and is unpaid.",
    "The fee is $40, and is unpaid.",
  ],
  [
    "Marco agreed in [1] that the fee is $40.",
    "Marco agreed that the fee is $40.",
  ],
  ["[2] says the fee is $40.", "The note says the fee is $40."],
  ["Notes [1] and [2] say the fee is $40.", "The notes say the fee is $40."],
  ["The fee is $40 as described in [2] and in [3].", "The fee is $40."],
  ["The fee is $40 as confirmed by [2].", "The fee is $40."],
  [
    "The service was delayed as noted in.",
    "The service was delayed as noted in.",
  ],
  ["Priya checked in.", "Priya checked in."],
  ["The service is delayed (sentence 2).", "The service is delayed."],
  [
    "The delay was noted in the March 3, 2026 note.",
    "The delay was noted in the March 3, 2026 note.",
  ],
  [
    "Service is now due in September, per the updated note from March 18, 2026.",
    "Service is now due in September.",
  ],
  ["The tenants moved in [1].", "The tenants moved in."],
  ["The office is open from [1] to 5 pm.", ""],
  ["The plan was approved per [1] and others disagreed.", ""],
  [
    "The report was turned in notes 3 days late.",
    "The report was turned in notes 3 days late.",
  ],
  ["You were seen by [2].", ""],
  ["You logged in [1].", "You logged in."],
  ["The plumber dug in [2].", "The plumber dug in."],
  ["It was written in [3].", ""],
  [
    "Priya is who the letter was described by.",
    "Priya is who the letter was described by.",
  ],
  [
    "The lease began [2024] and was signed.",
    "The lease began [2024] and was signed.",
  ],
  ["The leak is not mentioned in [1].", ""],
  ["She has hepatitis a.", "She has hepatitis a."],
  ["The plumber came by [2].", "The plumber came by."],
  [
    "The date was updated to September (note saved 2026-12-26).",
    "The date was updated to September.",
  ],
  [
    "The service was delayed as noted in the initial note (saved 2026-03-03).",
    "The service was delayed.",
  ],
  [
    "The service was delayed as noted in the March 3 note.",
    "The service was delayed.",
  ],
  [
    "The fee is on the card, according to the note on the fridge.",
    "The fee is on the card, according to the note on the fridge.",
  ],
  [
    "The lease ends in June (signed March 3, 2025).",
    "The lease ends in June (signed March 3, 2025).",
  ],
  [
    "The lights dimmed with the motor kicking on, as noted in note 13.",
    "The lights dimmed with the motor kicking on.",
  ],
  [
    "The meetings are mentioned in notes 4, 16, and others, without a date.",
    "The meetings are mentioned in the notes, without a date.",
  ],
  ["Sam is the person to talk to.", "Sam is the person to talk to."],
  ["The crew is waiting on [2].", ""],
  ["The crew was delayed because [2].", ""],
])("a claim is read without its references: %s", (claim, expected) => {
  expect(readable(claim)).toBe(expected);
});

const offline = (text: string, calc: string, notes: string[]) =>
  replayCase({
    text,
    calc,
    correct: false,
    notes,
    cites: notes.map((_, i) => [i, 0] as [number, number]),
  }).alone.claims;

test.each(["You owe the framer $450.", "Your debt to the framer is $450."])(
  "a worked-out debt is never stated: %s",
  (text) => {
    expect(
      offline(text, "900 - 450 = 450", [
        "The framer quoted $900.",
        "Paid the framer $450.",
      ]),
    ).toEqual([]);
  },
);

test.each([
  ["You owe Ana $200.", ""],
  ["Ana is still to be paid $200.", "300 - 100 = 200"],
  ["The $200 is due to Ana.", "300 - 100 = 200"],
])("a sum of money lending notes do not write is refused: %s", (text, calc) => {
  expect(
    offline(text, calc, ["Ana lent you $300.", "You paid Ana back $100."]),
  ).toEqual([]);
});

test.each([
  ["The fines due to the library come to $5.", "The library fines are $5."],
  ["You have to pay $450 each time.", "You pay $450 each time."],
])("a written sum passes: %s", (text, note) => {
  expect(offline(text, "", [note])).toHaveLength(1);
});

test("a step using an earlier result has used its figures", () => {
  expect(
    offline("The key and refund come to $95.", "40 + 15 = 55; 55 + 40 = 95", [
      "Paid $40 for the key.",
      "Still waiting on the $15 refund.",
    ]),
  ).toEqual([]);
});

test.each([
  [
    "Dinner came to $60 with the tip.",
    "50 * 0.2 = 10; 50 + 10 = 60",
    "Dinner was $50 plus a 20% tip.",
  ],
  [
    "The quote comes to $880 with tax.",
    "800 * 10% = 80; 800 + 80 = 880",
    "The quote is $800 plus 10% tax.",
  ],
])(
  "adding a share of a figure to it uses the figure once: %s",
  (text, calc, note) => {
    expect(offline(text, calc, [note])).toHaveLength(1);
  },
);

describe("wording the guards used to withhold", () => {
  // claims-4: claims from a run on a set now exposed. claims-5: invented cases of the same kinds,
  // written before the rules were changed. both replay with the check values recorded for them.
  it.each([
    ["claims-4.jsonl", 201, 12, 23, 10],
    ["claims-5.jsonl", 50, 12, 69, 11],
  ] as const)("%s", (file, right, lost, wrong, released) => {
    const set = cases(file);
    expect(losses(set).of).toBe(right);
    expect(losses(set).rows.length).toBeLessThanOrEqual(lost);
    expect(passes(set).of).toBe(wrong);
    expect(passes(set).rows.length).toBeLessThanOrEqual(released);
  });
});
