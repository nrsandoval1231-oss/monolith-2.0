import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [runtime, notePath, questionPath, model, python, output] =
  process.argv.slice(2);
if (![runtime, notePath, questionPath, model, python, output].every(Boolean))
  throw new Error(
    "Pass runtime, notes JSONL, questions JSONL, MiniLM dir, Python, and a new output directory",
  );
const readJsonl = async (path) =>
  (await readFile(path, "utf8")).trim().split(/\r?\n/u).map(JSON.parse);
const encode = (rows) =>
  rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
const notes = await readJsonl(notePath);
const questions = (await readJsonl(questionPath)).filter(
  ({ expected }) =>
    expected && typeof expected.availableAfterNoteId === "string",
);
if (!questions.length)
  throw new Error("Public questions require a predeclared availability cutoff");
const outputDir = resolve(output);
await mkdir(outputDir);
const runner = fileURLToPath(new URL("run.mjs", import.meta.url));
const snapshots = [];
for (const { id, question, context, expected, relevantNoteIds } of questions) {
  if (!/^[a-z0-9_-]+$/iu.test(id))
    throw new Error("Invalid public question ID");
  const cutoff = notes.findIndex(
    (note) => note.id === expected.availableAfterNoteId,
  );
  if (cutoff < 1)
    throw new Error("Expected cutoff must identify a note after the first");
  for (const [phase, count] of [
    ["before", cutoff],
    ["after", cutoff + 1],
  ]) {
    const prefix = join(outputDir, id + "-" + phase);
    const corpus = prefix + ".notes.jsonl";
    const prompts = prefix + ".questions.jsonl";
    const result = prefix + ".result.jsonl";
    await writeFile(corpus, encode(notes.slice(0, count)), { flag: "wx" });
    await writeFile(prompts, encode([{ id, question, context }]), {
      flag: "wx",
    });
    const run = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        runner,
        "--runtime",
        runtime,
        "--notes",
        corpus,
        "--questions",
        prompts,
        "--model",
        model,
        "--python",
        python,
        "--output",
        result,
      ],
      { encoding: "utf8", env: process.env },
    );
    if (run.error || run.status !== 0)
      throw new Error(
        "Snapshot " +
          id +
          "/" +
          phase +
          " failed: " +
          (run.error ?? run.stderr),
      );
    const [response] = await readJsonl(result);
    const receipt = JSON.parse(
      await readFile(result + ".receipt.json", "utf8"),
    );
    snapshots.push({
      id,
      phase,
      count,
      cutoff: expected.availableAfterNoteId,
      required: relevantNoteIds,
      response,
      receipt,
    });
  }
}
const summary = {
  method:
    "Each run independently replays the exact corpus prefix in original note order through PostgreSQL and the processing worker.",
  snapshots,
};
await writeFile(
  join(outputDir, "summary.json"),
  JSON.stringify(summary, null, 2) + "\n",
  { flag: "wx" },
);
console.log(
  JSON.stringify({ questions: questions.length, snapshots: snapshots.length }),
);
