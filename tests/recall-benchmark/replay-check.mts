/**
 * Runs only the server check over the written claims of a saved run, against inputs rebuilt for it. No
 * model is called.
 *   tsx tests/recall-benchmark/replay-check.mts --run <run.json> --inputs <inputs.json> [--hidden <claims.json>]
 * `--hidden` lists claims that must survive; each that does not is printed with its reason.
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { EvidenceRecord } from "../../packages/contracts/src/intelligence";
import { judgeNoteAnswer } from "../../packages/memory/src/note-answer";

const { values } = parseArgs({
  options: {
    run: { type: "string" },
    inputs: { type: "string" },
    hidden: { type: "string" },
    removed: { type: "boolean" },
  },
});
const load = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const inputs = load(values.inputs!);

/** A saved input as the record it would be now: one item per note, sentences in order. */
function recordOf({ input }: any) {
  const record: EvidenceRecord = {
    question: input.question,
    ...(input.context ? { context: input.context } : {}),
    items: input.notes.map(({ lines, ...note }: any, i: number) => ({
      ...note,
      n: i + 1,
      passage: lines.map(({ n: _, ...line }: any) => line),
    })),
  };
  /** The item each old sentence number belongs to. */
  const itemOf = new Map<number, number>(
    input.notes.flatMap((note: any, i: number) =>
      note.lines.map((line: any) => [line.n, i + 1]),
    ),
  );
  return { record, itemOf };
}

/** The claims judged one at a time, so a repeat in another claim does not hide a sentence. */
function judge(record: EvidenceRecord, claim: any) {
  return judgeNoteAnswer(
    { claims: [claim], missing: [], disposition: "answered" },
    record,
  );
}

let claims = 0;
let released = 0;
const reasons = new Map<string, number>();
for (const result of load(values.run!).results) {
  const saved = inputs[result.id];
  if (!saved || !result.written) continue;
  const { record, itemOf } = recordOf(saved);
  for (const claim of result.written.claims ?? []) {
    claims++;
    const judged = judge(record, {
      text: claim.text,
      calc: claim.calc ?? "",
      cites: [...new Set(claim.cites.map((n: number) => itemOf.get(n) ?? 0))],
    });
    if (judged.claims.length && !judged.removed.length) released++;
    for (const removed of judged.removed) {
      reasons.set(removed.reason, (reasons.get(removed.reason) ?? 0) + 1);
      if (values.removed)
        console.log(
          `${result.id}: ${removed.text} [${removed.detail ?? removed.reason}]`,
        );
    }
  }
}
console.log(
  `claims ${claims}, fully released ${released}, removed sentences by reason`,
  Object.fromEntries(reasons),
);

if (values.hidden) {
  let listed = 0;
  let survived = 0;
  for (const claim of load(values.hidden)) {
    const saved = inputs[claim.q];
    if (!saved) continue;
    const { record } = recordOf(saved);
    // The cited items are those holding the listed sentences.
    const cites = claim.cited.map((sentence: string) => {
      const item = record.items.find((i) =>
        i.passage.some((line) => line.text === sentence),
      );
      return item?.n;
    });
    if (cites.some((n: number | undefined) => !n)) continue;
    listed++;
    const judged = judge(record, {
      text: claim.text,
      calc: claim.calc ?? "",
      cites: [...new Set(cites)],
    });
    if (judged.claims.length && !judged.removed.length) survived++;
    else
      console.log(
        `LOST ${claim.q}: ${claim.text}\n  ${judged.removed.map((r) => r.detail ?? r.reason).join("; ") || "no claim"}\n  calc: ${claim.calc}\n  cited: ${claim.cited.join(" | ")}`,
      );
  }
  console.log(`hidden claims of this run: ${survived} of ${listed} survive`);
}
