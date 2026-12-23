import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const [questionsFile, outputFile, reportFile] = process.argv.slice(2);
if (!questionsFile || !outputFile || !reportFile) {
  throw new Error(
    "Pass labeled public questions JSONL, traced runner JSONL, and a new report path",
  );
}
const readJsonl = (value) => value.trim().split(/\r?\n/u).map(JSON.parse);
const questionText = await readFile(questionsFile, "utf8");
const receipt = JSON.parse(
  await readFile(outputFile + ".receipt.json", "utf8"),
);
if (
  createHash("sha256").update(questionText).digest("hex") !==
  receipt.hashes.questions
) {
  throw new Error("Traced result belongs to another question set");
}
const questions = readJsonl(questionText);
const outputs = readJsonl(await readFile(outputFile, "utf8"));
const byQuestion = new Map(outputs.map((row) => [row.id, row]));
const observed = new Set(
  receipt.ingestion_coverage
    ?.filter(
      ({ source, processed, memories }) => source && processed && memories > 0,
    )
    .map(({ note_id }) => note_id),
);
if (
  !observed.size ||
  outputs.length !== questions.length ||
  byQuestion.size !== outputs.length ||
  questions.some(({ id }) => !byQuestion.has(id))
) {
  throw new Error(
    "Traced result lacks ingestion coverage or complete unique question results",
  );
}

const depths = [1, 5, 10, 20, 50];
const names = [
  "ingestion",
  "shortlist",
  "validation",
  "ranking",
  "support_filter",
  "evidence_selection",
  "citations",
];
const rows = [];
for (const { id, relevantNoteIds: expected } of questions) {
  if (!Array.isArray(expected))
    throw new Error("Public questions require relevance labels");
  const result = byQuestion.get(id);
  if (!result.trace?.length) throw new Error("Missing trace on question " + id);
  const get = (stage) =>
    result.trace
      .filter((event) => event.stage === stage)
      .map(({ noteIds }) => noteIds);
  const rankLists = get("ranking");
  // Interleave subrequest ranks, so recall at K still uses at most K notes per question.
  const topRanked = new Set();
  for (
    let index = 0;
    index < Math.max(0, ...rankLists.map((list) => list.length));
    index++
  ) {
    for (const list of rankLists) if (list[index]) topRanked.add(list[index]);
  }
  const visited = Object.fromEntries(
    names.slice(1, -1).map((stage) => [stage, new Set(get(stage).flat())]),
  );
  visited.ingestion = observed;
  // The final response may remap or invalidate results after collecting subrequest traces.
  visited.evidence_selection = new Set(result.retrieved_ids);
  visited.citations = new Set(result.evidence_ids);
  const firstMissing = expected.length
    ? names.find(
        (stage) => !expected.every((noteId) => visited[stage].has(noteId)),
      )
    : null;
  rows.push({
    id,
    expected,
    first_source_loss: firstMissing ?? null,
    complete_at_stage: Object.fromEntries(
      names.map((stage) => [
        stage,
        expected.length > 0 &&
          expected.every((noteId) => visited[stage].has(noteId)),
      ]),
    ),
    cited: result.evidence_ids,
    direct: result.direct_ids,
    reported_missing: result.missing_evidence,
    atK: Object.fromEntries(
      depths.map((k) => {
        const top = new Set([...topRanked].slice(0, k));
        return [k, expected.filter((noteId) => top.has(noteId)).length];
      }),
    ),
  });
}
const eligible = rows.filter(({ expected }) => expected.length > 0);
const required = eligible.reduce(
  (total, { expected }) => total + expected.length,
  0,
);
const aggregate = {
  questions: rows.length,
  applicable: eligible.length,
  required,
  earliest_failure: Object.fromEntries(
    [...names, "none"].map((stage) => [
      stage,
      eligible.filter(
        ({ first_source_loss }) => (first_source_loss ?? "none") === stage,
      ).length,
    ]),
  ),
  required_source_recall_at_k: Object.fromEntries(
    depths.map((k) => {
      const recovered = eligible.reduce((total, { atK }) => total + atK[k], 0);
      return [
        k,
        {
          recovered,
          required,
          complete: eligible.filter(
            ({ atK, expected }) => atK[k] === expected.length,
          ).length,
        },
      ];
    }),
  ),
};
await writeFile(
  reportFile,
  JSON.stringify(
    {
      revision: receipt.revision,
      hashes: receipt.hashes,
      aggregate,
      rows,
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
console.log(JSON.stringify(aggregate));
