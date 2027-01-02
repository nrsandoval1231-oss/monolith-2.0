import { dirname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { once } from "node:events";
import assert from "node:assert/strict";
import {
  existsSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { loadCorpus, sha256, dataset } from "../longmemeval/corpus";
import { fileSha256, codeManifest } from "../longmemeval/proof";
import type { WriterMetrics } from "../longmemeval/metrics";
import { budget } from "./replay";

const [command, root, output, ...strategies] = process.argv.slice(2);
const precompute = command === "precompute";
const confirm = command === "confirm";
const stage = precompute || confirm ? "final" : command;
assert(
  (stage === "dev" || stage === "final") &&
    root &&
    output?.startsWith(".tmp/") &&
    strategies.length,
);
const sealed = new Set(
  Array.from({ length: 500 }, (_, i) => i)
    .sort((a, b) =>
      sha256("recall-lab-001/" + a).localeCompare(
        sha256("recall-lab-001/" + b),
      ),
    )
    .slice(0, 100),
);
type Control = {
  questionIndex: number;
  questionId: string;
  kind: string;
  config: string;
  writes: WriterMetrics[];
  citations: { total: number; exact: number; invalidClaimReferences: number };
};
type Score = Pick<
  WriterMetrics,
  | "intactMessages"
  | "deliveredConversations"
  | "representedMessages"
  | "rankedMessages"
  | "bytes"
  | "sha256"
> & { name: string; ms?: number; prepareMs?: number };
type Entry = { i: number; kind: string; results: Score[]; input: string };
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const save = (p: string, data: unknown) => {
  writeFileSync(p + ".part", JSON.stringify(data, null, 2) + "\n", {
    mode: 0o600,
  });
  renameSync(p + ".part", p);
};
mkdirSync(output, { recursive: true, mode: 0o700 });
const lab = Object.fromEntries(
  [
    "run",
    "replay",
    "select",
    "research",
    "worker",
    "learn",
    "training/evaluate",
  ].map((name) => [
    name,
    sha256(readFileSync("tests/recall-lab/" + name + ".ts")),
  ]),
);
const code = await codeManifest(process.cwd());
const protocol = {
  stage,
  networks: process.env.LAB_MODELS
    ? await fileSha256(join(dirname(process.env.LAB_MODELS), "networks.json"))
    : null,
  models: process.env.LAB_MODELS
    ? await fileSha256(process.env.LAB_MODELS)
    : null,
  lab,
  code,
  strategies,
  budget,
  dataset,
  split: sha256(JSON.stringify([...sealed])),
  node: process.version,
};
if (existsSync(output + "/protocol.json"))
  assert.deepEqual(read(output + "/protocol.json"), protocol);
else save(output + "/protocol.json", protocol);
if (stage === "final") {
  if (!precompute) {
    const summary = read(root + "/all/summary.json");
    assert.equal(
      summary.rawResultsSha256,
      await fileSha256(root + "/all/results.jsonl"),
    );
    assert.deepEqual(summary.protocol.code, code);
  }
  const frozen = read("tests/recall-lab/freeze.json");
  assert.deepEqual(frozen.lab, lab);
  assert.equal(frozen.networks, protocol.networks);
  assert.equal(frozen.models, protocol.models);
  assert.equal(frozen.split, protocol.split);
  assert.deepEqual(frozen.code, code);
  assert.equal(frozen.budget, budget);
  if (confirm)
    assert(strategies.every((name) => frozen.strategies.includes(name)));
  else {
    assert.equal(frozen.primary, strategies[0]);
    assert.deepEqual(frozen.strategies, strategies);
  }
}
const corpus = await loadCorpus(process.env.DATASET!, false);
const started = performance.now();
const entries: Entry[] = [];
function report() {
  entries.sort((a, b) => a.i - b.i);
  function board(rows: Entry[]) {
    return Object.fromEntries(
      ["A", "B", ...strategies].map((name, k) => {
        const scores = rows.map((r) => r.results[k]!);
        const pair = (
          metric: "intactMessages" | "deliveredConversations",
          base = 1,
        ) => ({
          total: scores.filter((s) => s[metric]).length,
          gains: scores.filter(
            (s, i) => s[metric] && !rows[i]!.results[base]![metric],
          ).length,
          losses: scores.filter(
            (s, i) => !s[metric] && rows[i]!.results[base]![metric],
          ).length,
        });
        const pct = (v: number[]) =>
          v.sort((a, b) => a - b)[Math.ceil(0.95 * v.length) - 1];
        return [
          name,
          {
            intact: pair("intactMessages"),
            coverage: pair("deliveredConversations"),
            vsFirst: pair("intactMessages", 2),
            retrievalMiss: scores.filter((s) => s.rankedMessages === false)
              .length,
            absent: scores.filter(
              (s) => s.rankedMessages && !s.representedMessages,
            ).length,
            fragmented: scores.filter(
              (s) => s.representedMessages && !s.intactMessages,
            ).length,
            p95Bytes: pct(scores.map((s) => s.bytes)),
            p95Ms:
              k > 1 ? pct(scores.map((s) => s.ms! + s.prepareMs!)) : undefined,
            hash: sha256(JSON.stringify(scores.map((s) => s.sha256))),
          },
        ];
      }),
    );
  }
  const group = (rows: Entry[]) => ({
    n: rows.length,
    answerable: rows.filter((r) => r.kind !== "abstention").length,
    board: board(rows),
  });
  const grouped = (rows: Entry[]) => ({
    ...group(rows),
    categories: Object.fromEntries(
      [...new Set(rows.map((r) => r.kind))]
        .sort()
        .map((kind) => [kind, group(rows.filter((r) => r.kind === kind))]),
    ),
  });
  save(output + "/leaderboard.json", {
    ...grouped(entries),
    ...(stage === "final"
      ? { validation: grouped(entries.filter((r) => sealed.has(r.i))) }
      : {}),
    executionMs: performance.now() - started,
    resources: process.resourceUsage(),
    commit: execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
  });
}
const expected = stage === "dev" ? 400 : 500;
const done = new Set<number>();
const workers = Array.from(
  { length: Number(process.env.WORKERS ?? 2) },
  () =>
    new Worker('require("tsx/cjs"); require("./tests/recall-lab/worker.ts")', {
      eval: true,
    }),
);
assert(workers.length);
const active = new Set<Promise<void>>();
const spare = [...workers];
const directories: string[] =
  stage === "final" && !precompute ? ["all"] : ["1", "2", "3", "4"];
while (done.size < expected) {
  const before = done.size;
  for (const dir of directories) {
    const path: string = root + "/" + dir;
    if (!existsSync(path + "/results.jsonl")) continue;
    const p = read(
      path + (dir === "all" ? "/summary.json" : "/receipt.json"),
    ).protocol;
    assert.deepEqual(p.code, code);
    assert.equal(p.mode, "deterministic");
    assert.deepEqual(p.dataset, dataset);
    const rows = readFileSync(path + "/results.jsonl", "utf8")
      .split("\n")
      .slice(0, -1)
      .map((line) => JSON.parse(line) as Control);
    for (const b of rows) {
      const i = b.questionIndex;
      if (b.config !== "B" || done.has(i) || (stage === "dev" && sealed.has(i)))
        continue;
      const a = rows.find((r) => r.questionIndex === i && r.config === "A");
      if (!a) continue;
      if (
        (precompute || stage === "dev") &&
        (!a.writes.length || !b.writes.length)
      )
        continue;
      const row = corpus[i]!;
      const input = sha256(JSON.stringify([a.writes, b.writes]));
      const file = output + "/" + i + ".json";
      if (!spare.length) await Promise.race(active);
      const worker = spare.pop()!;
      const work = async () => {
        if (!existsSync(file)) {
          console.log("replay", i);
          const controls = [a, b].map((c) => {
            assert.equal(c.questionId, row.question_id);
            assert(c.writes.length >= 1);
            assert.equal(c.citations.exact, c.citations.total);
            assert.equal(c.citations.invalidClaimReferences, 0);
            const {
              intactMessages,
              deliveredConversations,
              representedMessages,
              rankedMessages,
              sha256,
              bytes,
            } = c.writes[0]!;
            return {
              name: c.config,
              intactMessages,
              deliveredConversations,
              representedMessages,
              rankedMessages,
              sha256,
              bytes,
            };
          });
          const response = once(worker, "message");
          worker.postMessage({ row, i, control: b.writes[0], strategies });
          const [scores] = await response;
          const results = [...controls, ...scores];
          save(file, { i, kind: b.kind, results, input });
        }
        const entry = read(file);
        assert.equal(entry.input, input);
        assert.equal(entry.i, i);
        entries.push(entry);
        done.add(i);
        if (!precompute && (done.size % 10 === 0 || done.size === 1)) report();
      };
      const task = work().then(() => {
        active.delete(task);
        spare.push(worker);
      });
      active.add(task);
    }
  }
  await Promise.all(active);
  if (precompute) break;
  if (done.size === before) {
    assert(!existsSync(root + "/all/summary.json"), "Incomplete controls");
    await delay(10000);
  }
}
if (!precompute) report();
await Promise.all(workers.map((w) => w.terminate()));
if (!precompute && stage === "final") {
  const final = read(output + "/leaderboard.json");
  assert.equal(final.n, 500);
  assert.equal(final.answerable, 470);
  assert.equal(final.validation.n, 100);
  assert.equal(final.categories.abstention.n, 30);
  const candidates = strategies.map((name) => {
    const result = final.board[name];
    const passed = result.intact.total >= 400 && result.coverage.total >= 433;
    return { name, passed };
  });
  save(output + "/verdict.json", {
    primary: candidates[0],
    candidates,
    requiresIndependentRerun: true,
  });
}
