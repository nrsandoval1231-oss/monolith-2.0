/** Replays labelled real model claims (synthetic notes) through the claim guards. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sentences, validateNoteAnswer } from "../packages/memory/src/index.js";

const DIR = new URL(
  "./recall-benchmark/completion-development/",
  import.meta.url,
);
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
};
const notes = new Map(
  read<{ id: string; title?: string; body: string; capturedAt: string }>(
    "corpus.jsonl",
  ).map((note) => [note.id, note]),
);
const questions = new Map(
  read<{ id: string; question: string; context?: string | string[] }>(
    "questions.jsonl",
  ).map((q) => [q.id, q]),
);

function replay(claim: Claim) {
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

describe("claim guards on real model claims", () => {
  const rows = read<Claim>("claims.jsonl").map((claim, row) => ({
    row,
    claim,
    result: replay(claim),
  }));
  // Lost: nothing shown and counted as unverified. A statement moved to "missing" is not lost.
  const lost = (r: (typeof rows)[number]) =>
    !r.result.claims.length && r.result.dropped > 0;
  const caught = (r: (typeof rows)[number]) =>
    !r.result.claims.length || r.result.disposition !== "answered";

  it("drops at most 3% of correct claims", () => {
    const correct = rows.filter((r) => r.claim.correct);
    expect(correct.length).toBeGreaterThan(200);
    const dropped = correct.filter(lost).map((r) => r.row);
    expect(
      dropped.length / correct.length,
      `rows ${dropped.join()}`,
    ).toBeLessThanOrEqual(0.03);
  });

  it("drops or downgrades at least 80% of incorrect claims", () => {
    const wrong = rows.filter((r) => !r.claim.correct);
    expect(wrong.length).toBeGreaterThan(20);
    const passed = wrong.filter((r) => !caught(r)).map((r) => r.row);
    expect(
      1 - passed.length / wrong.length,
      `rows ${passed.join()}`,
    ).toBeGreaterThanOrEqual(0.8);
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
