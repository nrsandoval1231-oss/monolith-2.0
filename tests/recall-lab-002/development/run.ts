import { answer, candidates, score, type Mode, type Reading } from "./reader";
import { generate, seed, type Example } from "./cases";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const train = generate("train", 800),
  dev = generate("dev", 400);
const prompts = new Set(train.map((x) => x.question));
assert(dev.every((x) => !prompts.has(x.question)));
const histories = new Set(
  [...train, ...dev].map((x) => hash(JSON.stringify(x.notes))),
);
assert.equal(histories.size, train.length + dev.length);
const grounded = (r: Reading, ex: Example) =>
  r.answer === ex.expected &&
  r.citations.length === ex.supports.length &&
  r.citations.every((c, i) => c.id === ex.supports[i]);
function trainRanker() {
  const examples = train.flatMap((ex) =>
    candidates(ex.question, ex.notes).map((p) => ({
      x: p.x,
      y: Number(grounded(p.result, ex)),
    })),
  );
  const w = examples[0].x.map(() => 0);
  for (let epoch = 0; epoch < 12; epoch++) {
    for (const { x, y } of examples) {
      const error = y - 1 / (1 + Math.exp(-score(x, w)));
      const rate = 0.08 / (1 + epoch * 0.15);
      for (let i = 0; i < w.length; i++)
        w[i] += rate * (error * x[i] - 0.00001 * w[i]);
    }
  }
  return w;
}
const weights = trainRanker();
const history = [];
let retained: Mode | undefined;
let incumbent: boolean[] = [];
const sum = (bits: boolean[]) => bits.filter(Boolean).length;
for (const mode of ["extract", "structured", "learned", "hybrid"] as const) {
  const categories: Record<
    string,
    { n: number; exact: number; grounded: number }
  > = {};
  const failures: Record<string, number> = {};
  const predictions: Reading[] = [];
  const results = dev.map((ex) => {
    const prediction = answer(ex.question, ex.notes, mode, weights);
    predictions.push(prediction);
    for (const c of prediction.citations) {
      const text = ex.notes[c.id].text;
      assert(
        c.start >= 0 &&
          c.end <= text.length &&
          c.end > c.start &&
          text.slice(c.start, c.end) === c.quote,
      );
    }
    assert.equal(prediction.answer === null, prediction.citations.length === 0);
    if (prediction.answer !== null)
      assert(prediction.citations.at(-1)?.quote.includes(prediction.answer));
    const exact = prediction.answer === ex.expected;
    const success = grounded(prediction, ex);
    const cat = (categories[ex.kind] ??= { n: 0, exact: 0, grounded: 0 });
    cat.n++;
    cat.exact += +exact;
    cat.grounded += +success;
    if (!success) {
      const issue = exact
        ? "wrong support"
        : ex.expected === null
          ? "unsupported answer"
          : prediction.answer === null
            ? "missed answer"
            : ex.kind === "bridge"
              ? "failed join"
              : ["earliest", "update"].includes(ex.kind)
                ? "wrong revision"
                : "wrong value";
      failures[issue] = (failures[issue] ?? 0) + 1;
    }
    return success;
  });
  const paired = retained
    ? {
        against: retained,
        gains: sum(results.map((ok, i) => ok && !incumbent[i])),
        losses: sum(results.map((ok, i) => !ok && incumbent[i])),
      }
    : null;
  if (!retained || sum(results) > sum(incumbent)) {
    retained = mode;
    incumbent = results;
  }
  history.push({
    mode,
    exact: Object.values(categories).reduce((s, x) => s + x.exact, 0),
    grounded: sum(results),
    paired,
    retained,
    failures,
    categories,
    predictionsSha256: hash(JSON.stringify(predictions)),
  });
}
const receipt = {
  seed,
  train: train.length,
  dev: dev.length,
  trainHash: hash(JSON.stringify(train)),
  devHash: hash(JSON.stringify(dev)),
  uniqueTrainPrompts: prompts.size,
  uniqueDevPrompts: new Set(dev.map((x) => x.question)).size,
  weights,
  history,
  retained,
  sources: Object.fromEntries(
    ["cases.ts", "reader.ts", "run.ts"].map((s) => [
      s,
      hash(readFileSync(new URL(s, import.meta.url), "utf8")),
    ]),
  ),
};
writeFileSync(
  new URL("receipt.json", import.meta.url),
  JSON.stringify(receipt, null, 2) + "\n",
);
console.table(
  history.map(({ mode, exact, grounded, retained }) => ({
    mode,
    exact,
    grounded,
    retained,
  })),
);
