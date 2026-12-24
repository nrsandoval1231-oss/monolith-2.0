import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { retrievalArms } from "./sprint-004-original-retrieval.mjs";

// On the 70-note, 35-question independent public development set, default
// complete source counts at K=5/10/20 were lexical 28/34/35, dense 27/31/34,
// hybrid 28/34/35, expanded 31/33/35, diversified 25/33/35. The 25 multi-source
// questions were scored separately. These counts measure source recovery,
// including counterevidence for unanswerable questions, and do not score answers.
// Run the ranking script first with the public notes and questions. Pass its
// output and the judgment key to this scorer using the documented CLI flags.

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const jsonl = (bytes) =>
  bytes.toString("utf8").split(/\r?\n/u).filter(Boolean).map(JSON.parse);

// Judgments are read only here, after ranking has finished.
export function scoreRankings(rankings, notes, questions, judgments) {
  if (
    rankings.schema !== "monolith.sprint-004.retrieval.v1" ||
    !Array.isArray(rankings.rows) ||
    !Array.isArray(rankings.arms) ||
    rankings.arms.length !== retrievalArms.length ||
    retrievalArms.some((arm) => !rankings.arms.includes(arm))
  )
    throw Error("Invalid ranking schema");
  const noteIds = new Set(notes.map((n) => n.id));
  const questionIds = new Set(questions.map((q) => q.id));
  const gold = new Map(judgments.map((j) => [j.id, j.requiredSourceNoteIds]));
  if (
    !noteIds.size ||
    !questionIds.size ||
    noteIds.size !== notes.length ||
    questionIds.size !== questions.length ||
    gold.size !== judgments.length ||
    gold.size !== questionIds.size ||
    questions.some(
      (q) =>
        !Array.isArray(gold.get(q.id)) ||
        new Set(gold.get(q.id)).size !== gold.get(q.id).length ||
        gold.get(q.id).some((id) => !noteIds.has(id)),
    )
  )
    throw Error("Invalid judgments or input IDs");
  const arms = new Map();
  for (const row of rankings.rows) {
    if (
      !questionIds.has(row.questionId) ||
      !retrievalArms.includes(row.config) ||
      !Array.isArray(row.ranked) ||
      new Set(row.ranked).size !== row.ranked.length ||
      row.ranked.some((id) => !noteIds.has(id))
    )
      throw Error("Invalid ranking row");
    if (!arms.has(row.config)) arms.set(row.config, new Map());
    const arm = arms.get(row.config);
    if (arm.has(row.questionId)) throw Error("Duplicate ranking row");
    arm.set(row.questionId, row.ranked);
  }
  const report = {};
  for (const name of retrievalArms) {
    const arm = arms.get(name);
    if (arm?.size !== questionIds.size) throw Error("Incomplete ranking arm");
    report[name] = {};
    for (const subset of ["all", "multi"]) {
      const eligible = [...gold].filter(
        ([, g]) => g.length > 0 && (subset === "all" || g.length > 1),
      );
      const stats = {
        questions: eligible.length,
        required: eligible.reduce((s, [, g]) => s + g.length, 0),
      };
      for (const k of [5, 10, 20]) {
        let recovered = 0,
          complete = 0,
          macro = 0;
        for (const [id, g] of eligible) {
          const found = new Set(arm.get(id).slice(0, k));
          const count = g.filter((n) => found.has(n)).length;
          recovered += count;
          complete += count === g.length ? 1 : 0;
          macro += count / g.length;
        }
        stats["k" + k] = {
          recovered,
          complete,
          macroRecall: eligible.length ? macro / eligible.length : null,
        };
      }
      report[name][subset] = stats;
    }
  }
  return report;
}

async function main() {
  const { values: o } = parseArgs({
    options: Object.fromEntries(
      ["notes", "questions", "judgments", "rankings", "output"].map((k) => [
        k,
        { type: "string" },
      ]),
    ),
  });
  if (
    !["notes", "questions", "judgments", "rankings", "output"].every(
      (k) => o[k],
    )
  )
    throw Error("Supply --notes --questions --judgments --rankings --output");
  const [nb, qb, jb, rb] = await Promise.all(
    [o.notes, o.questions, o.judgments, o.rankings].map((p) => readFile(p)),
  );
  const rankings = JSON.parse(rb.toString("utf8"));
  if (
    rankings.corpus?.notesSha256 !== sha256(nb) ||
    rankings.corpus?.questionsSha256 !== sha256(qb)
  )
    throw Error("Rankings do not match inputs");
  const report = scoreRankings(rankings, jsonl(nb), jsonl(qb), jsonl(jb));
  await writeFile(o.output, JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
