/** Replays labelled real model claims (synthetic notes) through the support check and the model check. */
import { readFileSync } from "node:fs";
import { describe, expect, it, test } from "vitest";
import { readable } from "../packages/memory/src/readable.js";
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
  /**
   * The model check's probability that the claim is supported, measured once with the local 8B model.
   * A row without one is replayed as if the check said yes: what the support check alone lets through.
   */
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

/** What is released with the recorded model check. */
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
    result: judged.settle([claim.p ?? 1]),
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
// Lost: nothing shown and counted as unverified. A statement moved to "missing" is not lost.
const lost = (r: Row) => !r.result.claims.length && r.result.dropped > 0;
// Stopped: not released, or released with the unsupported words taken out. Marking the answer partial
// does not stop a wrong claim that is still shown.
const caught = (r: Row) =>
  !r.result.claims.length || r.result.claims[0]!.text !== r.claim.text;
const measure = (rows: Row[]) => {
  const right = rows.filter((r) => r.claim.correct);
  const wrong = rows.filter((r) => !r.claim.correct);
  return {
    right: right.length,
    lost: right.filter(lost).length,
    wrong: wrong.length,
    shown: wrong.filter((r) => !caught(r)).length,
  };
};

describe("real model claims", () => {
  const sets = {
    "claims.jsonl": load("claims.jsonl"),
    // Claims from later application runs.
    "claims-2.jsonl": load("claims-2.jsonl"),
    // Short hand-written cases: joins, polarity, plans, years, people.
    "claims-3.jsonl": cases("claims-3.jsonl"),
    // Claims from a run on a set now exposed, and invented cases of the same kinds.
    "claims-4.jsonl": cases("claims-4.jsonl"),
    "claims-5.jsonl": cases("claims-5.jsonl"),
    // Sums the server can recompute but that may be put on the wrong person, direction or unit.
    "claims-calc.jsonl": cases("claims-calc.jsonl"),
    "claims-calc-unseen.jsonl": cases("claims-calc-unseen.jsonl"),
  };

  // The measured values: correct claims lost and wrong claims still shown.
  const limits: Record<keyof typeof sets, [lost: number, shown: number]> = {
    "claims.jsonl": [27, 7],
    "claims-2.jsonl": [4, 1],
    "claims-3.jsonl": [0, 2],
    "claims-4.jsonl": [6, 12],
    "claims-5.jsonl": [1, 42],
    "claims-calc.jsonl": [1, 10],
    "claims-calc-unseen.jsonl": [1, 7],
  };

  it.each(Object.keys(sets) as Array<keyof typeof sets>)("%s", (file) => {
    const got = measure(sets[file]);
    console.info(
      `${file}: lost ${got.lost}/${got.right} correct, shows ${got.shown}/${got.wrong} wrong`,
    );
    expect(got.lost).toBeLessThanOrEqual(limits[file][0]);
    expect(got.shown).toBeLessThanOrEqual(limits[file][1]);
  });

  it("releases nothing without the check", () => {
    for (const rows of Object.values(sets))
      expect(rows.filter((r) => r.alone.claims.length)).toEqual([]);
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
  }).result.claims;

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
