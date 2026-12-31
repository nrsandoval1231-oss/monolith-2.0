// No evaluation input, checkpoint or operator feedback is accepted by this loop.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  renameSync,
  appendFileSync,
} from "node:fs";
import { generate } from "./cases";
import { accounts, perturbations } from "./longitudinal";
import { read, type Feature } from "./ledger";
import { answer, type Mode, type Reading } from "./reader";

const hash = (data: string) => createHash("sha256").update(data).digest("hex");
const digest = (data: unknown) => hash(JSON.stringify(data));
const base = new URL(".", import.meta.url);
const code = Object.fromEntries(
  [
    "ledger.ts",
    "longitudinal.ts",
    "cases.ts",
    "reader.ts",
    "compete.ts",
    "receipt.json",
  ].map((file) => [file, hash(readFileSync(new URL(file, base), "utf8"))]),
);
const receipt = JSON.parse(readFileSync(new URL("receipt.json", base), "utf8"));
assert.equal(code["reader.ts"], receipt.sources["reader.ts"]);
const examples = [...generate("dev", 400), ...accounts(), ...perturbations()];
const train = generate("train", 800);
assert.equal(digest(train), receipt.trainHash);
const questions = new Set(train.map((ex) => ex.question));
assert(examples.every((ex) => !questions.has(ex.question)));
const manifest = {
  code,
  train: receipt.trainHash,
  dev: digest(examples),
  n: examples.length,
};
const archive = ".tmp/lab002/experiments/" + digest(manifest);
mkdirSync(archive, { recursive: true, mode: 0o700 });
function keep(name: string, data: unknown) {
  const file = archive + "/" + name + ".json",
    value = JSON.stringify(data, null, 2) + "\n";
  if (existsSync(file)) assert.equal(readFileSync(file, "utf8"), value);
  else {
    const tmp = file + "." + process.pid + ".tmp";
    writeFileSync(tmp, value, { mode: 0o600 });
    renameSync(tmp, file);
  }
}
keep("manifest", manifest);
type Candidate = Mode | Feature[];
const trials: {
  method: Candidate;
  against: Candidate | null;
  grounded: number;
  gains: number;
  losses: number;
  predictions: string;
  errors: Record<string, number>;
}[] = [];
let champion: Candidate = "extract";
let incumbent: boolean[] = [];
function evaluate(method: Candidate) {
  const key = Array.isArray(method) ? method.join("-") : method;
  const path = archive + "/" + key + ".json";
  const cache: Reading[] | undefined = existsSync(path)
    ? JSON.parse(readFileSync(path, "utf8"))
    : undefined;
  if (cache) assert.equal(cache.length, examples.length);
  const results: Reading[] = [];
  const errors: Record<string, number> = {};
  const start = performance.now();
  const successes = examples.map((ex, i) => {
    const r = cache
      ? cache[i]!
      : Array.isArray(method)
        ? read(ex.question, ex.notes, method)
        : answer(ex.question, ex.notes, method, receipt.weights);
    results.push(r);
    for (const c of r.citations) {
      assert(
        c.end > c.start &&
          c.start >= 0 &&
          c.end <= ex.notes[c.id]!.text.length &&
          ex.notes[c.id]!.text.slice(c.start, c.end) === c.quote,
      );
    }
    assert.equal(r.answer === null, !r.citations.length);
    const correct =
      r.answer === ex.expected &&
      r.citations.length === ex.supports.length &&
      r.citations.every((c, i) => c.id === ex.supports[i]);
    if (!correct) errors[ex.kind] = (errors[ex.kind] ?? 0) + 1;
    return correct;
  });
  const elapsedMs = performance.now() - start;
  keep(key, results);
  appendFileSync(
    archive + "/runtime.jsonl",
    JSON.stringify({
      key,
      cached: !!cache,
      elapsedMs,
      rssBytes: process.memoryUsage.rss(),
      predictions: digest(results),
    }) + "\n",
    { mode: 0o600 },
  );
  const gains = successes.filter((v, i) => v && !incumbent[i]).length;
  const losses = successes.filter((v, i) => !v && incumbent[i]).length;
  const trial = {
    method,
    against: incumbent.length ? champion : null,
    gains,
    losses,
    errors,
    grounded: successes.filter(Boolean).length,
    predictions: digest(results),
  };
  trials.push(trial);
  console.log(key, trial.grounded, Math.round(elapsedMs) + "ms");
  return { trial, successes };
}
function retain(attempt: ReturnType<typeof evaluate>) {
  if (attempt.trial.gains <= attempt.trial.losses) return false;
  champion = attempt.trial.method;
  incumbent = attempt.successes;
  keep("retained-" + trials.length, {
    champion,
    results: attempt.trial.predictions,
  });
  return true;
}
for (const method of ["extract", "structured", "learned", "hybrid"] as const)
  retain(evaluate(method));
assert.equal(
  champion,
  "structured",
  "Re-evaluate the base reader before extending it",
);
const operators: Record<Feature, string[]> = {
  composition: ["variation"],
  changes: ["update", "earliest"],
  values: ["oldest", "newest"],
  calendar: ["interval"],
  totals: ["sum", "count", "conflict"],
};
let chosen: Feature[] = [];
while (incumbent.includes(false)) {
  const misses = new Set(
    examples.filter((_, i) => !incumbent[i]).map((ex) => ex.kind),
  );
  const proposals = (Object.keys(operators) as Feature[])
    .filter(
      (op) => !chosen.includes(op) && operators[op].some((k) => misses.has(k)),
    )
    .map((op) => evaluate([...chosen, op]));
  const best = proposals.sort((a, b) => b.trial.grounded - a.trial.grounded)[0];
  if (!best || best.trial.losses || !retain(best)) break;
  chosen = best.trial.method as Feature[];
}
// Quantify sensitivity of the previous champion on equivalent histories.
const prior = evaluate(["values", "totals", "calendar", "changes"]);
const report = {
  priorOnVariations: 240 - (prior.trial.errors.variation ?? 0),
  manifest,
  trials,
  champion,
  remaining: incumbent.filter((x) => !x).length,
};
keep("complete", report);
writeFileSync(
  new URL("competition.json", base),
  JSON.stringify(report, null, 2) + "\n",
);
