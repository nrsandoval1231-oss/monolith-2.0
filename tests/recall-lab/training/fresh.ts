// Post-selection check on a reserved fourth synthetic bank. Never trains or
// chooses a new strategy. Use only after committing the selection decision.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { noteAnswerMessage } from "@monolith/memory";
import type { EvidenceRecord } from "@monolith/contracts";
import { prepare, subset } from "../select";
import { sha256 } from "../../longmemeval/corpus";

const lab = "tests/recall-lab";
const read = (p: string) => readFileSync(p, "utf8");
const frozen = JSON.parse(read(lab + "/freeze.json"));
const dir = process.argv[2]!;
const generator = JSON.parse(read(dir + "/generator.json"));
const raw = read(dir + "/fresh.jsonl");
assert.equal(generator.seed, 9172501);
assert.equal(sha256(raw), generator.partitions.fresh.sha256);
assert.equal(
  generator.generator_sha256,
  sha256(read(lab + "/training/generate.py")),
);
for (const [name, hash] of Object.entries(frozen.lab))
  assert.equal(sha256(read(lab + "/" + name + ".ts")), hash);
process.env.LAB_MODELS = lab + "/receipts/training/models.json";
assert.equal(sha256(read(process.env.LAB_MODELS)), frozen.models);
assert.equal(
  sha256(read(lab + "/receipts/training/networks.json")),
  frozen.networks,
);
const results = ["intent", "fusion"].map((name) => ({
  name,
  complete: 0,
  coverage: 0,
  hits: 0,
}));
let answerable = 0,
  total = 0;
const examples = raw.trimEnd().split("\n");
assert.equal(examples.length, 250);
for (const line of examples) {
  const { question, items, positives } = JSON.parse(line) as {
    question: string;
    items: { day: string; turns: string[] }[];
    positives: [number, number][];
  };
  const sources: EvidenceRecord["items"] = items.map(({ turns, day }, i) => ({
    n: i + 1,
    source: "ChatGPT",
    savedAt: day + "T00:00:00.000Z",
    savedDay: day,
    passage: turns.map((text, j) => (j ? { text, gap: "\n\n" } : { text })),
  }));
  const limit = Math.max(
    900,
    Math.floor(
      items
        .flatMap((item) => item.turns)
        .reduce((n, s) => n + Buffer.byteLength(s) + 70, 0) / 4,
    ),
  );
  const run = prepare(question, sources);
  if (positives.length) answerable++;
  total += positives.length;
  for (const result of results) {
    const chosen = run(result.name, limit);
    const sent = chosen
      .flatMap((ids, i) =>
        ids.length ? [subset(sources[i]!, ids, i + 1)] : [],
      )
      .sort((a, b) => a.savedAt.localeCompare(b.savedAt))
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
    assert(Buffer.byteLength(message) <= limit);
    const hits = positives.filter(
      ([i, j]) =>
        chosen[i]!.includes(j) && message.includes(items[i]!.turns[j]!),
    ).length;
    result.hits += hits;
    if (positives.length && hits === positives.length) result.complete++;
    if (positives.length && positives.every(([i]) => chosen[i]!.length))
      result.coverage++;
  }
}
console.log(JSON.stringify({ generator, answerable, total, results }, null, 2));
