/** Diagnostic only. No generation, judgment or changes to the official harness score. */
import type { Reading } from "./development/reader";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  captures,
  history,
  loadCorpus,
  privatePath,
  reference,
  sha256,
  dataset,
} from "../longmemeval/corpus";
import { verifyCases } from "../longmemeval/proof";
import { read, type Feature } from "./development/ledger";
import { replay } from "./evaluation/check";
import { result, verifyRow } from "./evaluation/audit";
import { respond } from "./development/span";
import bank from "./development/conversation.json";
import lab from "../recall-lab/receipts/clean/audit.json";
import experiment from "./development/competition.json";

const hash = (x: unknown) => sha256(JSON.stringify(x));
const here = fileURLToPath(new URL(".", import.meta.url));
const operators: Feature[] = [
  "values",
  "composition",
  "totals",
  "calendar",
  "changes",
];
const normalize = (s: string) =>
  s.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();

async function main() {
  const [root, output, variant, ...extra] = process.argv.slice(2);
  assert(!extra.length && (!variant || variant === "--conversation"));
  const mode = bank.champion;
  assert(
    mode === "lexical" ||
      mode === "guarded" ||
      mode === "learned" ||
      mode === "typed",
  );
  if (variant)
    for (const [file, digest] of Object.entries(bank.source))
      assert.equal(
        sha256(readFileSync(resolve(here, "development", file))),
        digest,
      );
  assert(root && output && process.env.DATASET);
  assert.deepEqual(experiment.champion, operators);
  for (const [file, digest] of Object.entries(experiment.manifest.code))
    assert.equal(
      sha256(readFileSync(resolve(here, "development", file))),
      digest,
    );
  const dir = await privatePath(process.cwd(), root);
  const out = await privatePath(process.cwd(), output);
  const raw = readFileSync(resolve(dir, "results.jsonl"));
  const summary = JSON.parse(
    readFileSync(resolve(dir, "summary.json"), "utf8"),
  );
  assert.equal(summary.protocol.mode, "deterministic");
  assert.deepEqual(summary.protocol.configs, ["E"]);
  assert.equal(summary.rawResultsSha256, sha256(raw));
  const rows = raw
    .toString()
    .trimEnd()
    .split("\n")
    .map((line) => result.parse(JSON.parse(line)))
    .sort((a, b) => a.questionIndex - b.questionIndex);
  verifyCases(rows, ["E"], 500, { index: 1, count: 1 }, true);
  const writers = hash(rows.map((row) => row.writes[0]?.sha256));
  assert.equal(
    writers,
    lab.orderedWriterHashes.intent,
    "Must match Lab 001 intent on all 500 inputs",
  );
  const corpus = await loadCorpus(process.env.DATASET, false);
  const predictions = [];
  const times: number[] = [];
  let quotes = 0;
  const cpu = process.cpuUsage();
  for (const row of rows) {
    verifyRow(row, false);
    const index = row.questionIndex,
      example = corpus[index]!;
    const source = captures(history(example), index);
    const ref = reference(example);
    assert.equal(row.questionId, ref.questionId);
    assert.equal(row.kind, ref.kind);
    const [record] = replay(source, example.question, ref, row);
    assert(record);
    const trace = row.writes[0]!;
    const spans = record.items.flatMap((item, i) =>
      item.passage.map((line, j) => ({
        text: line.text,
        day: item.savedDay,
        speaker: line.speaker,
        source: trace.items[i]!.captureId,
        span: trace.items[i]!.spans[j]!,
      })),
    );
    // Isolate each delivered sentence. Exclude assistant continuations too.
    const notes = spans
      .map(({ text, day, speaker }, id) => ({ text, day, id, speaker }))
      .filter(
        (n) =>
          (!n.speaker || n.speaker === "You") &&
          !/^ChatGPT(?::| · )/u.test(n.text),
      )
      .map(({ text, day, id }) => ({ text, day, id }));
    const start = performance.now();
    const lines = spans
      .map(({ text, day, speaker }, id) => ({
        text,
        day,
        id,
        assistant: speaker === "ChatGPT" || /^ChatGPT: /u.test(text),
      }))
      .filter((n) => !/^ChatGPT · Imported chat$/u.test(n.text));
    const prediction: Reading = variant
      ? respond(record.question, lines, mode, bank.weights)
      : read(record.question, notes, operators);
    times.push(performance.now() - start);
    const citations = prediction.citations.map((c) => {
      const s = spans[c.id]!;
      assert(
        c.start >= 0 &&
          c.end <= s.text.length &&
          c.start < c.end &&
          s.text.slice(c.start, c.end) === c.quote,
      );
      const start = s.span.start + Array.from(s.text.slice(0, c.start)).length,
        end = start + Array.from(c.quote).length;
      assert(
        end <= s.span.end &&
          Array.from(source.find((v) => v.id === s.source)!.text)
            .slice(start, end)
            .join("") === c.quote,
      );
      quotes++;
      return { captureId: s.source, start, end, quote: c.quote };
    });
    assert.equal(prediction.answer === null, !citations.length);
    predictions.push({
      index,
      writer: trace.sha256,
      delivered: spans.length,
      eligible: variant ? lines.length : notes.length,
      answer: prediction.answer,
      citations,
    });
  }
  // Freeze predictions before scoring. Never pass references or grading outputs to a reader.
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const save = (file: string, value: string) =>
    writeFileSync(resolve(out, file), value, { flag: "wx", mode: 0o600 });
  const data = predictions.map((p) => JSON.stringify(p) + "\n").join("");
  save("predictions.jsonl", data);
  const byKind: Record<
    string,
    {
      total: number;
      answered: number;
      literalMatches: number;
      abstentions: number;
    }
  > = {};
  const judgments = predictions
    .map(({ index, answer }) => {
      const { kind, answer: target, abstention } = reference(corpus[index]!);
      const m = (byKind[kind] ??= {
        total: 0,
        answered: 0,
        literalMatches: 0,
        abstentions: 0,
      });
      m.total++;
      m.answered += +(answer !== null);
      m.abstentions += +(answer === null);
      const exact = abstention
        ? null
        : answer !== null && normalize(answer) === normalize(target);
      if (exact) m.literalMatches++;
      return { index, exact, explicitAbstention: answer === null };
    })
    .map((j) => JSON.stringify(j) + "\n")
    .join("");
  save("literal.jsonl", judgments);
  const spent = process.cpuUsage(cpu);
  times.sort((a, b) => a - b);
  const receipt = {
    status: "DIAGNOSTIC",
    officialAccuracy: "PENDING",
    dataset,
    run: summary.rawResultsSha256,
    writers,
    experiment: hash(variant ? bank : experiment),
    script: sha256(readFileSync(fileURLToPath(import.meta.url))),
    operators: variant ? [mode] : operators,
    byKind,
    quotes,
    predictions: sha256(data),
    literal: sha256(judgments),
    readerMs: { median: times[249], p95: times[474], max: times[499] },
    replayAndReadCpuUs: spent.user + spent.system,
    processMaxRssKiB: process.resourceUsage().maxRSS,
    inferenceCalls: 0,
    costMicrousd: 0,
  };
  save("diagnostic.json", JSON.stringify(receipt, null, 2) + "\n");
  console.log(receipt);
}
main().catch(() => {
  console.error(
    "Prediction audit failed. Verify receipt, freeze and fresh output directory.",
  );
  process.exitCode = 1;
});
