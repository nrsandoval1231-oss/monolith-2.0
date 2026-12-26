/** Replays labelled real model claims (synthetic notes) through the claim guards. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sentences, validateNoteAnswer } from "../packages/memory/src/index.js";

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
  return validateNoteAnswer(
    {
      claims: [
        { text: claim.text, cites: [...new Set(cites)], calc: claim.calc },
      ],
      missing: [],
      disposition: "answered",
    },
    {
      question: question.question,
      ...(context ? { context } : {}),
      notes: supplied,
    },
  );
}

const load = (file: string) =>
  read<Claim>(`completion-development/${file}`).map((claim, row) => ({
    row,
    claim,
    result: replay(claim),
  }));
type Row = ReturnType<typeof load>[number];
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

  it.each([
    ["claims.jsonl", rows, 200, 20],
    ["claims-2.jsonl", later, 100, 4],
  ] as const)(
    "%s: keeps correct claims and stops incorrect ones",
    (_, set, atLeastRight, atLeastWrong) => {
      const right = losses(set);
      const wrong = passes(set);
      expect(right.of).toBeGreaterThan(atLeastRight);
      expect(wrong.of).toBeGreaterThanOrEqual(atLeastWrong);
      // Releasing a wrong claim is worse than losing a correct one. A figure is no longer taken from a
      // note the claim does not cite, or from a sentence on another subject: that costs about 9% and 5%.
      expect(
        right.rows.length / right.of,
        `dropped ${right.rows.join()}`,
      ).toBeLessThanOrEqual(0.1);
      // Too few incorrect claims later on for a rate: each one that passes is listed instead.
      if (wrong.of >= 20)
        expect(
          1 - wrong.rows.length / wrong.of,
          `passed ${wrong.rows.join()}`,
        ).toBeGreaterThanOrEqual(0.8);
    },
  );

  it("has one known gap among the later incorrect claims", () => {
    // Row 58 (dq077) is wrong and is still released: it gives another company's complaint as a reason,
    // which no rule about wording can tell. It is unsupported, not contradicted.
    const knownGaps = { dq077: 58 };
    expect(passes(later).rows).toEqual(Object.values(knownGaps));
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
