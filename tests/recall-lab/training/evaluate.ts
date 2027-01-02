import type { EvidenceRecord } from "@monolith/contracts";
import { noteAnswerMessage } from "@monolith/memory";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { vectors, predict, neural } from "../learn";
import { prepare, subset } from "../select";
import { sha256 } from "../../longmemeval/corpus";

type Example = {
  question: string;
  items: { turns: string[]; day: string }[];
  positives: [number, number][];
  budget?: number;
};
const [dir, phase, ...names] = process.argv.slice(2);
assert(
  dir?.startsWith(".tmp/") &&
    (phase === "features" ||
      phase === "dev" ||
      phase === "stress" ||
      phase === "sealed"),
);
const read = (name: string) => readFileSync(dir + "/" + name, "utf8");
const save = (name: string, data: string) => {
  writeFileSync(dir + "/" + name + ".part", data, { mode: 0o600 });
  renameSync(dir + "/" + name + ".part", dir + "/" + name);
};
if (phase !== "features") {
  process.env.LAB_MODELS = dir + "/models.json";
  const models = JSON.parse(read("models.json"));
  if (phase === "sealed") {
    const frozen = JSON.parse(
      readFileSync("tests/recall-lab/freeze.json", "utf8"),
    );
    assert.equal(frozen.networks, sha256(read("networks.json")));
    assert.equal(frozen.models, sha256(read("models.json")));
    assert.deepEqual(names, frozen.strategies);
    assert.equal(sha256(read("sealed.jsonl")), frozen.sealed);
    for (const [path, hash] of Object.entries(frozen.lab))
      assert.equal(
        sha256(readFileSync("tests/recall-lab/" + path + ".ts")),
        hash,
      );
  }
  assert(names.length);
  const nets = JSON.parse(read("networks.json"));
  const check = JSON.parse(read("neural-parity.json"));
  for (const [key, net] of Object.entries(nets))
    neural(net as Parameters<typeof neural>[0], check.x).forEach((p, i) =>
      assert(Math.abs(p - check[key][i]) < 0.00001, "PyTorch parity: " + key),
    );

  // Check that serialization from sklearn preserves both probability estimates.
  const test = JSON.parse(read("parity.json"));
  for (const model of ["gb", "mlp"] as const)
    test.x.forEach((x: number[], i: number) =>
      assert(Math.abs(test[model][i] - predict(models, model, x)) < 1e-8),
    );
}
for (const part of phase === "features"
  ? ["train", "dev"]
  : [phase === "stress" ? "dev" : phase]) {
  const data = read(part + ".jsonl");
  const examples = data
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Example);
  const results = names.map((name) => ({
    name,
    complete: 0,
    conversations: 0,
    hits: 0,
    ms: [] as number[],
    bytes: 0,
  }));
  let total = 0,
    answerable = 0;
  const features: string[] = [];
  for (const { question, items, positives, budget } of examples) {
    const passages = items.flatMap(({ turns, day }, rank) =>
      turns.map((text, position) => ({
        text,
        day,
        rank,
        position,
        owner: text.startsWith("You: "),
        chars: Array.from(text).length + 70,
      })),
    );
    const cost = passages.map((r) => Buffer.byteLength(r.text) + 70);
    const limit =
      budget ??
      Math.max(
        900,
        Math.floor(
          cost.reduce((a, b) => a + b, 0) * (phase === "stress" ? 0.07 : 0.25),
        ),
      );
    if (phase === "features") {
      const x = vectors(question, passages);
      const y = passages.map((r) =>
        Number(positives.some(([a, b]) => r.rank === a && r.position === b)),
      );
      assert.equal(
        y.reduce<number>((a, b) => a + b, 0),
        positives.length,
      );
      features.push(JSON.stringify({ x, y, cost, budget: limit }));
      continue;
    }
    const sources: EvidenceRecord["items"] = items.map(({ turns, day }, i) => ({
      n: i + 1,
      source: "ChatGPT",
      savedAt: day + "T00:00:00.000Z",
      savedDay: day,
      passage: turns.map((text, j) => (j ? { text, gap: "\n\n" } : { text })),
    }));
    const start = performance.now();
    const select = prepare(question, sources);
    const prepareMs = performance.now() - start;
    total += positives.length;
    if (positives.length) answerable++;
    for (const result of results) {
      const begin = performance.now();
      const chosen = select(result.name, limit);
      result.ms.push(prepareMs + performance.now() - begin);
      const sent = chosen
        .flatMap((ids, i) =>
          ids.length ? [subset(sources[i]!, ids, i + 1)] : [],
        )
        .sort((a, b) => a.savedAt.localeCompare(b.savedAt) || a.n - b.n)
        .map((item, i) => ({ ...item, n: i + 1 }));
      const message = noteAnswerMessage({
        question,
        items: sent,
        delivery: {
          selected: items.length,
          omitted: items.length - sent.length,
          partial: sent.filter((item) => item.omittedLines).length,
          unavailable: 0,
        },
      });
      const bytes = Buffer.byteLength(message);
      assert(bytes <= limit);
      result.bytes += bytes;
      const hits = positives.filter(([i, j]) => chosen[i]!.includes(j)).length;
      result.hits += hits;
      if (positives.length && hits === positives.length) result.complete++;
      if (positives.length && positives.every(([i]) => chosen[i]!.length))
        result.conversations++;
    }
  }
  if (phase === "features")
    save(part + "-features.jsonl", features.join("\n") + "\n");
  else {
    const summary = {
      part,
      phase,
      sources: Object.fromEntries(
        ["learn", "select", "research", "training/evaluate"].map((name) => [
          name,
          sha256(readFileSync("tests/recall-lab/" + name + ".ts")),
        ]),
      ),
      sha256: sha256(data),
      questions: examples.length,
      answerable,
      total,
      networks: sha256(read("networks.json")),
      models: sha256(read("models.json")),
      results: results.map(({ ms, ...r }) => ({
        ...r,
        p95Ms: ms.sort((a, b) => a - b)[Math.ceil(0.95 * ms.length) - 1],
      })),
      resources: process.resourceUsage(),
    };
    save(phase + "-competition.json", JSON.stringify(summary, null, 2) + "\n");
    console.log(summary);
  }
}
